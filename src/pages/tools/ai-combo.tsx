import { WS_SERVERS } from '@/components/shared/utils/config/config';
import { api_base } from '@/external/bot-skeleton';

/* Runner Bot (was AI2): a 7-run cycle, one run per step: Differs, Over 0, Over 1, Differs, Under 9, Under 8, Over 1.
   Over/Under entry: Over 0 waits for digit 0 then trades after a digit above 0; Over 1 waits for 3 digits below 2 in a row (90%+ confidence);
   Under N waits for digit N+1 (digit 9 for Under 9) then trades after a digit below N.
   After any loss it switches to recovery: Over 4 (entry: digit 3 then a digit above 4) at the raised stake, until one win,
   then the cycle starts again from step 1 at the base stake.
   The engine lives outside React so it keeps running when the panel is closed. */

const SYMS = [
    'R_10', 'R_25', 'R_50', 'R_75', 'R_100',
    '1HZ10V', '1HZ25V', '1HZ50V', '1HZ75V', '1HZ100V', '1HZ150V', '1HZ200V', '1HZ250V', '1HZ300V',
];
const WIN = 100;
type Step = { kind: 'DIFF' | 'OVER' | 'UNDER'; n: number; label: string };
const STEP_DEFS: Step[] = [
    { kind: 'DIFF', n: 0, label: 'Differs' },
    { kind: 'OVER', n: 0, label: 'Over 0' },
    { kind: 'OVER', n: 1, label: 'Over 1' },
    { kind: 'DIFF', n: 0, label: 'Differs' },
    { kind: 'UNDER', n: 9, label: 'Under 9' },
    { kind: 'UNDER', n: 8, label: 'Under 8' },
    { kind: 'OVER', n: 1, label: 'Over 1' },
];
const CYCLE = STEP_DEFS.length;
const STEPS = STEP_DEFS.map(x => x.label);

const nameOf = (s: string) => {
    const a = /^R_(\d+)$/.exec(s);
    if (a) return `Volatility ${a[1]} Index`;
    const b = /^1HZ(\d+)V$/.exec(s);
    if (b) return `Volatility ${b[1]} (1s) Index`;
    return s;
};

type Plan = { sym: string; type: 'DIGITDIFF' | 'DIGITOVER' | 'DIGITUNDER'; barrier: number; label: string; conf: number | null; ready: boolean; note: string } | null;
type Cfg = { base: number; mult: number; tp: number; sl: number; minDiff: number; minOver: number };
type TLog = { id: number; text: string; win: boolean | null; pl: number };

const emsg = (e: any): string => e?.message || e?.error?.message || (typeof e === 'string' ? e : '');
const send = async (req: Record<string, unknown>) => {
    if (!api_base.api) throw new Error('Not connected yet. Wait a few seconds and try again.');
    let res: any;
    try {
        res = await api_base.api.send(req);
    } catch (e: any) {
        throw new Error(emsg(e) || 'Request failed.');
    }
    if (res?.error) throw new Error(res.error.message);
    return res;
};
const r2 = (n: number) => Math.round(n * 100) / 100;

const initial = () => ({
    running: false,
    status: 'Ready',
    plan: null as Plan,
    pl: 0,
    wins: 0,
    losses: 0,
    cycles: 0,
    idx: 0,
    rec: false,
    stake: 0,
    toast: '',
    error: '',
    logs: [] as TLog[],
});

class Engine {
    st = initial();
    cfg: Cfg = { base: 0.5, mult: 2, tp: 100, sl: 200, minDiff: 90, minOver: 4 };
    ctx = { logged: false, currency: 'USD', balance: '0' };
    digits: Record<string, number[]> = {};
    ws: WebSocket | null = null;
    users = 0;
    busy = false;
    lastEval = 0;
    errs = 0;
    listeners = new Set<() => void>();
    hooks: {
        emit?: (c: any) => void;
        bought?: (id: any) => void;
        done?: (win: boolean, profit: number) => void;
        end?: () => void;
        err?: (m: string) => void;
    } = {};
    toastTimer: ReturnType<typeof setTimeout> | null = null;

    subscribe = (fn: () => void) => {
        this.listeners.add(fn);
        return () => {
            this.listeners.delete(fn);
        };
    };
    set(patch: Partial<ReturnType<typeof initial>>) {
        this.st = { ...this.st, ...patch };
        this.listeners.forEach(f => f());
    }
    toast(text: string) {
        this.set({ toast: text });
        if (this.toastTimer) clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => this.set({ toast: '' }), 4500);
    }

    retain() {
        this.users += 1;
        this.openFeed();
    }
    release() {
        this.users = Math.max(0, this.users - 1);
        if (this.users === 0 && !this.st.running) this.closeFeed();
    }
    openFeed() {
        if (this.ws && this.ws.readyState <= 1) return;
        const ws = new WebSocket(WS_SERVERS.PRODUCTION.replace(/^http/, 'ws'));
        const pips: Record<string, number> = {};
        const dg = (sym: string, q: number) => Number(q.toFixed(pips[sym] ?? 2).slice(-1));
        ws.onopen = () =>
            SYMS.forEach(s => ws.send(JSON.stringify({ ticks_history: s, count: 200, end: 'latest', style: 'ticks', subscribe: 1 })));
        ws.onmessage = e => {
            const m = JSON.parse(e.data);
            if (m.error) return;
            if (m.history) {
                const sym = m.echo_req?.ticks_history;
                if (!sym) return;
                pips[sym] = m.pip_size ?? 2;
                this.digits[sym] = m.history.prices.map((p: any) => dg(sym, Number(p)));
            } else if (m.tick) {
                const sym = m.tick.symbol;
                pips[sym] = m.tick.pip_size ?? pips[sym] ?? 2;
                const arr = this.digits[sym] || (this.digits[sym] = []);
                arr.push(dg(sym, Number(m.tick.quote)));
                if (arr.length > 300) arr.shift();
                this.onTick();
            }
        };
        ws.onclose = () => {
            if (this.ws === ws) this.ws = null;
            if (this.users > 0 || this.st.running) setTimeout(() => this.openFeed(), 1500);
        };
        this.ws = ws;
    }
    closeFeed() {
        const w = this.ws;
        this.ws = null;
        w?.close();
    }

    /* ---------- analysis ---------- */
    // Differs: the digit that has appeared least in the last 100 ticks and not in the last 3 ticks
    bestDiff(): Plan {
        let out: { sym: string; d: number; conf: number } | undefined;
        for (const sym of SYMS) {
            const all = this.digits[sym] || [];
            if (all.length < WIN) continue;
            const a = all.slice(-WIN);
            const recent = all.slice(-3);
            const cnt = new Array(10).fill(0);
            a.forEach(x => {
                cnt[x] += 1;
            });
            for (let d = 0; d < 10; d += 1) {
                if (recent.includes(d)) continue;
                const conf = 100 - cnt[d];
                if (!out || conf > out.conf) out = { sym, d, conf };
            }
        }
        if (!out) return null;
        const ready = out.conf >= this.cfg.minDiff;
        return {
            sym: out.sym,
            type: 'DIGITDIFF',
            barrier: out.d,
            label: `Differs ${out.d}`,
            conf: out.conf,
            ready,
            note: ready ? 'Entry found' : 'Scanning...',
        };
    }
    // Over N / Under N: needs a good 100-tick win rate and the entry pattern on the last two digits
    bestRange(step: Step): Plan {
        const over = step.kind === 'OVER';
        const n = step.n;
        const natural = over ? (9 - n) * 10 : n * 10;
        // Runner Bot "Over 1": wait for 3 digits in a row below 2 with at least 90% confidence
        const runnerOver1 = over && n === 1;
        const minRate = runnerOver1 ? 90 : Math.min(99, natural + this.cfg.minOver);
        const trigDigit = over ? (n >= 1 ? n - 1 : 0) : n < 9 ? n + 1 : 9;
        const wins = (d: number) => (over ? d > n : d < n);
        let out: { sym: string; conf: number; seq: boolean } | undefined;
        for (const sym of SYMS) {
            const all = this.digits[sym] || [];
            if (all.length < WIN) continue;
            const conf = (all.slice(-WIN).filter(wins).length / WIN) * 100;
            const prev = all[all.length - 2];
            const last = all[all.length - 1];
            const seq = runnerOver1
                ? all.length >= 3 && all.slice(-3).every(d => d < 2)
                : prev === trigDigit && wins(last);
            const good = conf >= minRate && seq;
            const cur = out ? out.conf >= minRate && out.seq : false;
            if (!out || (good && !cur) || (good === cur && conf > out.conf)) out = { sym, conf, seq };
        }
        if (!out) return null;
        const ready = out.conf >= minRate && out.seq;
        return {
            sym: out.sym,
            type: over ? 'DIGITOVER' : 'DIGITUNDER',
            barrier: n,
            label: step.label,
            conf: out.conf,
            ready,
            note: ready ? 'Entry found' : 'Scanning...',
        };
    }
    makePlan(): Plan {
        if (this.st.rec) return this.bestRange({ kind: 'OVER', n: 4, label: 'Over 4 (recovery)' });
        const step = STEP_DEFS[this.st.idx] || STEP_DEFS[0];
        return step.kind === 'DIFF' ? this.bestDiff() : this.bestRange(step);
    }

    onTick() {
        const now = Date.now();
        if (now - this.lastEval < 500) return;
        this.lastEval = now;
        const plan = this.makePlan();
        if (this.st.running && !this.busy) {
            if (plan && plan.ready) {
                this.set({ plan, status: plan.note });
                this.trade(plan);
                return;
            }
            this.set({ plan, status: plan ? plan.note : 'Collecting ticks...' });
            return;
        }
        this.set({ plan });
    }

    /* ---------- control ---------- */
    start(cfg: Cfg) {
        if (!this.ctx.logged) return this.set({ error: 'Please log in first.' });
        this.cfg = cfg;
        this.errs = 0;
        this.set({ ...initial(), running: true, status: 'Scanning markets...', stake: cfg.base, logs: [] });
        this.openFeed();
    }
    stop(reason = 'Stopped') {
        const was = this.st.running;
        this.set({ running: false, status: reason });
        if (was) this.hooks.end?.();
        if (this.users === 0) this.closeFeed();
    }

    async trade(plan: NonNullable<Plan>) {
        this.busy = true;
        const stake = r2(this.st.stake);
        const label = `${plan.label} · ${nameOf(plan.sym)}`;
        try {
            const bal = parseFloat(String(this.ctx.balance).replace(/,/g, ''));
            if (Number.isFinite(bal) && stake > bal) {
                this.stop('Balance too low for the next stake');
                return;
            }
            const p = (
                await send({
                    proposal: 1, amount: stake, basis: 'stake', contract_type: plan.type, currency: this.ctx.currency,
                    duration: 1, duration_unit: 't', underlying_symbol: plan.sym, barrier: String(plan.barrier),
                })
            ).proposal;
            const b = (await send({ buy: p.id, price: p.ask_price })).buy;
            this.errs = 0;
            this.toast(`${this.st.rec ? 'Recovery' : `Run ${this.st.idx + 1}/${CYCLE}`} · ${plan.label} · ${nameOf(plan.sym)}${plan.conf !== null ? ` (${plan.conf.toFixed(1)}%)` : ''}`);
            this.hooks.bought?.(b.transaction_id);
            const id: number = b.contract_id;
            this.set({ logs: [{ id, text: `${label} · ${stake}`, win: null, pl: 0 }, ...this.st.logs].slice(0, 8) });
            let profit: number | null = null;
            for (let i = 0; i < 90 && profit === null; i += 1) {
                await new Promise(r => setTimeout(r, 800));
                try {
                    const c = (await send({ proposal_open_contract: 1, contract_id: id })).proposal_open_contract;
                    if (c) {
                        try {
                            this.hooks.emit?.({ ...c, id: c.contract_id, underlying: plan.sym, display_name: nameOf(plan.sym) });
                        } catch {
                            /* ignore */
                        }
                    }
                    if (c?.is_sold) profit = Number(c.profit);
                } catch {
                    /* keep trying */
                }
            }
            if (profit === null) throw new Error('Could not read the trade result.');
            this.settle(id, profit, stake);
        } catch (e: any) {
            this.errs += 1;
            this.set({ error: emsg(e) || 'The trade could not be placed.' });
            this.hooks.err?.(emsg(e) || 'The trade could not be placed.');
            if (this.errs >= 3) this.stop('Stopped after repeated errors');
        } finally {
            this.busy = false;
        }
    }

    settle(id: number, profit: number, stake: number) {
        const win = profit > 0;
        this.hooks.done?.(win, r2(profit));
        const pl = r2(this.st.pl + profit);
        const logs = this.st.logs.map(l => (l.id === id ? { ...l, win, pl: r2(profit) } : l));
        const patch: Partial<ReturnType<typeof initial>> = {
            pl, logs, error: '',
            wins: this.st.wins + (win ? 1 : 0),
            losses: this.st.losses + (win ? 0 : 1),
        };
        if (win) {
            if (this.st.rec) {
                // recovery won: back to step 1 at the base stake
                patch.rec = false;
                patch.idx = 0;
                patch.stake = this.cfg.base;
            } else if (this.st.idx + 1 >= CYCLE) {
                patch.idx = 0;
                patch.cycles = this.st.cycles + 1;
                patch.stake = this.cfg.base;
            } else patch.idx = this.st.idx + 1;
        } else {
            // a loss: trade Over 4 as recovery with a raised stake until one win
            patch.rec = true;
            patch.idx = 0;
            patch.stake = r2(stake * this.cfg.mult);
        }
        this.set(patch);
        if (this.st.running) {
            if (pl >= this.cfg.tp) this.stop(`Take profit reached (+${pl})`);
            else if (pl <= -this.cfg.sl) this.stop(`Stop loss reached (${pl})`);
        }
    }
}

const engine = new Engine();

export const comboEngine = engine;
export type ComboCfg = Cfg;
export const COMBO_CYCLE = CYCLE;
