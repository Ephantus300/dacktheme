import { useEffect, useReducer, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { runInAction } from 'mobx';
import { observer } from 'mobx-react-lite';
import { WS_SERVERS } from '@/components/shared/utils/config/config';
import { api_base, LogTypes } from '@/external/bot-skeleton';
import { useStore } from '@/hooks/useStore';
import { comboEngine } from './ai-combo';
import './ai-scanner.scss';
import './ai-combo.scss';

/* ------------------------------------------------------------------ */
/* Engine: lives outside React so it keeps running when the panel is closed */
/* ------------------------------------------------------------------ */

const SYMS = [
    'R_10', 'R_25', 'R_50', 'R_75', 'R_100',
    '1HZ10V', '1HZ25V', '1HZ50V', '1HZ75V', '1HZ100V', '1HZ150V', '1HZ200V', '1HZ250V', '1HZ300V',
];
const WIN = 100;

const nameOf = (s: string) => {
    const a = /^R_(\d+)$/.exec(s);
    if (a) return `Volatility ${a[1]} Index`;
    const b = /^1HZ(\d+)V$/.exec(s);
    if (b) return `Volatility ${b[1]} (1s) Index`;
    return s;
};

type Kind = 'DIFF0' | 'DIFF9' | 'OVER1' | 'OVER2' | 'OVER3' | 'OVER4' | 'UNDER7';
const KINDS: Record<Kind, { type: string; barrier: number; label: string }> = {
    DIFF0: { type: 'DIGITDIFF', barrier: 0, label: 'Differs 0' },
    DIFF9: { type: 'DIGITDIFF', barrier: 9, label: 'Differs 9' },
    OVER1: { type: 'DIGITOVER', barrier: 1, label: 'Over 1' },
    OVER2: { type: 'DIGITOVER', barrier: 2, label: 'Over 2' },
    OVER3: { type: 'DIGITOVER', barrier: 3, label: 'Over 3' },
    OVER4: { type: 'DIGITOVER', barrier: 4, label: 'Over 4' },
    UNDER7: { type: 'DIGITUNDER', barrier: 7, label: 'Under 7' },
};

type Plan = { sym: string; kind: Kind; conf: number | null; ready: boolean; stake: number; note: string } | null;
type Cfg = { base: number; mult: number; tp: number; sl: number; minConf: number; smartStake: number };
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
    mode: 'smart' as 'smart' | 'auto',
    running: false,
    status: 'Ready',
    plan: null as Plan,
    pl: 0,
    wins: 0,
    losses: 0,
    phase: 'base' as 'base' | 'recovery',
    idx: 0,
    nextStake: 0,
    toast: '',
    error: '',
    logs: [] as TLog[],
});

class Engine {
    st = initial();
    cfg: Cfg = { base: 0.5, mult: 2, tp: 100, sl: 200, minConf: 84, smartStake: 1 };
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

    /* ---------- live digit feed (public, read-only) ---------- */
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
    conf(sym: string, kind: Kind): number | null {
        const a = (this.digits[sym] || []).slice(-WIN);
        if (a.length < WIN) return null;
        const k = KINDS[kind];
        const hit = a.filter(d => (k.type === 'DIGITDIFF' ? d !== k.barrier : k.type === 'DIGITUNDER' ? d < k.barrier : d > k.barrier)).length;
        return (hit / a.length) * 100;
    }
    best(kinds: Kind[]) {
        let out: { sym: string; kind: Kind; conf: number } | undefined;
        for (const sym of SYMS) {
            for (const kind of kinds) {
                const c = this.conf(sym, kind);
                if (c !== null && (!out || c > out.conf)) out = { sym, kind, conf: c };
            }
        }
        return out;
    }
    makePlan(mode: 'smart' | 'auto'): Plan {
        const { minConf, smartStake, base } = this.cfg;
        if (mode === 'smart') {
            // Over 2 after 4 digits below 2 in a row, or Under 7 after 4 digits above 7 in a row, on any volatility
            let out: { sym: string; kind: Kind; conf: number | null } | undefined;
            for (const sym of SYMS) {
                const a = this.digits[sym] || [];
                if (a.length < 20) continue;
                const last4 = a.slice(-4);
                let kind: Kind | null = null;
                if (last4.every(d => d < 2)) kind = 'OVER2';
                else if (last4.every(d => d > 7)) kind = 'UNDER7';
                if (!kind) continue;
                const c = this.conf(sym, kind);
                // needs at least 84% confidence (win rate over the last 100 ticks) as well as the pattern
                if (c === null || c < 84) continue;
                if (!out || c > (out.conf ?? 0)) out = { sym, kind, conf: c };
            }
            if (!out) {
                return {
                    sym: '',
                    kind: 'OVER2',
                    conf: null,
                    ready: false,
                    stake: smartStake,
                    note: 'Scanning: 4 digits below 2 (Over 2) or above 7 (Under 7), with 84%+ confidence',
                };
            }
            return { sym: out.sym, kind: out.kind, conf: out.conf, ready: true, stake: smartStake, note: 'Entry found' };
        }
        if (this.st.phase === 'base') {
            const kind: Kind = (['DIFF0', 'DIFF9', 'OVER1'] as Kind[])[this.st.idx % 3];
            const b = this.best([kind]);
            if (!b) return null;
            return {
                sym: b.sym,
                kind,
                conf: b.conf,
                ready: b.conf >= minConf,
                stake: base,
                note: b.conf >= minConf ? 'Suitable market found' : `Scanning... need ${minConf}%`,
            };
        }
        // recovery: Over 4 after 3 digits below 4 in a row, or a digit 1 as the entry point
        let p: { sym: string; p: number; why: string } | undefined;
        for (const sym of SYMS) {
            const a = this.digits[sym] || [];
            if (a.length < WIN) continue;
            const last3 = a.slice(-3);
            const lows = last3.length === 3 && last3.every(d => d < 4);
            const one = a[a.length - 1] === 1;
            if (!lows && !one) continue;
            const pp = (a.slice(-WIN).filter(d => d > 4).length / WIN) * 100;
            if (!p || pp > p.p) p = { sym, p: pp, why: lows ? 'three digits below 4' : 'digit 1 entry' };
        }
        if (!p) return { sym: '', kind: 'OVER4', conf: null, ready: false, stake: this.st.nextStake, note: 'Recovery: waiting for an entry (0,1,2,3 three times, or a 1)' };
        return { sym: p.sym, kind: 'OVER4', conf: null, ready: true, stake: this.st.nextStake, note: `Entry found: ${p.why}` };
    }

    onTick() {
        const now = Date.now();
        if (now - this.lastEval < 500) return;
        this.lastEval = now;
        const mode = this.st.mode;
        const plan = this.makePlan(mode);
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
    setMode(mode: 'smart' | 'auto') {
        if (!this.st.running && this.st.mode !== mode) this.set({ mode, plan: null, status: 'Ready' });
    }
    start(mode: 'smart' | 'auto', cfg: Cfg) {
        if (!this.ctx.logged) return this.set({ error: 'Please log in first.' });
        this.cfg = cfg;
        this.errs = 0;
        this.set({
            ...initial(),
            mode,
            running: true,
            status: 'Scanning markets...',
            nextStake: cfg.base,
            logs: [],
        });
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
        const k = KINDS[plan.kind];
        const stake = r2(plan.stake);
        const label = `${k.label} · ${nameOf(plan.sym)}`;
        try {
            const bal = parseFloat(String(this.ctx.balance).replace(/,/g, ''));
            if (Number.isFinite(bal) && stake > bal) {
                this.stop('Balance too low for the next stake');
                return;
            }
            const p = (
                await send({
                    proposal: 1, amount: stake, basis: 'stake', contract_type: k.type, currency: this.ctx.currency,
                    duration: 1, duration_unit: 't', underlying_symbol: plan.sym, barrier: String(k.barrier),
                })
            ).proposal;
            const b = (await send({ buy: p.id, price: p.ask_price })).buy;
            this.errs = 0;
            this.toast(plan.conf !== null ? `${nameOf(plan.sym)} (${plan.conf.toFixed(1)}% confidence)` : `${nameOf(plan.sym)} (entry found)`);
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
            this.settle(id, profit, stake, plan);
        } catch (e: any) {
            this.errs += 1;
            this.set({ error: emsg(e) || 'The trade could not be placed.' });
            this.hooks.err?.(emsg(e) || 'The trade could not be placed.');
            if (this.errs >= 3) this.stop('Stopped after repeated errors');
        } finally {
            this.busy = false;
        }
    }

    settle(id: number, profit: number, stake: number, plan: NonNullable<Plan>) {
        const win = profit > 0;
        this.hooks.done?.(win, r2(profit));
        const pl = r2(this.st.pl + profit);
        const logs = this.st.logs.map(l => (l.id === id ? { ...l, win, pl: r2(profit) } : l));
        const patch: Partial<ReturnType<typeof initial>> = {
            pl, logs, error: '',
            wins: this.st.wins + (win ? 1 : 0),
            losses: this.st.losses + (win ? 0 : 1),
        };
        if (this.st.mode === 'auto') {
            if (this.st.phase === 'base') {
                if (win) patch.idx = (this.st.idx + 1) % 3;
                else {
                    patch.phase = 'recovery';
                    patch.nextStake = r2(stake * this.cfg.mult);
                }
            } else if (win) {
                patch.phase = 'base';
                patch.idx = 0;
                patch.nextStake = this.cfg.base;
            } else {
                patch.nextStake = r2(stake * this.cfg.mult);
            }
        }
        this.set(patch);
        if (this.st.running) {
            if (pl >= this.cfg.tp) this.stop(`Take profit reached (+${pl})`);
            else if (pl <= -this.cfg.sl) this.stop(`Stop loss reached (${pl})`);
        }
        void plan;
    }
}

const engine = new Engine();

/* ------------------------------------------------------------------ */
/* UI                                                                  */
/* ------------------------------------------------------------------ */

const Field = ({ label, value, onChange, disabled }: { label: string; value: string; onChange: (v: string) => void; disabled?: boolean }) => (
    <label className='ai-f'>
        <span>{label}</span>
        <input inputMode='decimal' value={value} disabled={disabled} onChange={e => onChange(e.target.value.replace(/[^0-9.]/g, ''))} />
    </label>
);

const Sphere = ({ title, sub }: { title: string; sub: string }) => (
    <div className='ai-sphere'>
        <svg viewBox='0 0 120 120'>
            <circle cx='60' cy='60' r='54' fill='none' stroke='#22d3ee' strokeWidth='1' strokeDasharray='3 5' className='ai-spin' />
            <circle cx='60' cy='60' r='33' fill='rgba(34,211,238,.12)' stroke='#22d3ee' strokeWidth='1.5' />
            <ellipse cx='60' cy='60' rx='33' ry='11' fill='none' stroke='#22d3ee' strokeWidth='1' />
            <ellipse cx='60' cy='60' rx='11' ry='33' fill='none' stroke='#22d3ee' strokeWidth='1' />
            <ellipse cx='60' cy='60' rx='23' ry='33' fill='none' stroke='#22d3ee' strokeWidth='1' />
            <line x1='27' y1='60' x2='93' y2='60' stroke='#22d3ee' strokeWidth='1' />
        </svg>
        <div className='ai-sphere__t'>
            <b>{title}</b>
            <span>{sub}</span>
        </div>
    </div>
);

const Robot = () => (
    <svg viewBox='0 0 24 24' width='22' height='22' fill='none' stroke='#22d3ee' strokeWidth='1.8' strokeLinecap='round' strokeLinejoin='round'>
        <rect x='4' y='8' width='16' height='11' rx='3' />
        <path d='M12 4v4M9 13v1M15 13v1' />
        <circle cx='12' cy='3.5' r='1' />
    </svg>
);

const AiScanner = observer(() => {
    const { client, run_panel, journal, summary_card, transactions, ui } = useStore();
    engine.ctx = { logged: !!client.is_logged_in, currency: client.currency || 'USD', balance: String(client.balance ?? '0') };
    const shared_hooks = {
        emit: (c: any) => {
            transactions.onBotContractEvent(c);
            summary_card.onBotContractEvent(c);
            run_panel.onBotContractEvent(c);
        },
        bought: (id: any) => {
            journal.onLogSuccess({ log_type: LogTypes.PURCHASE, extra: { transaction_id: id } });
            run_panel.setContractStage(4);
        },
        done: (win: boolean, profit: number) => {
            journal.onLogSuccess({ log_type: win ? LogTypes.PROFIT : LogTypes.LOST, extra: { currency: engine.ctx.currency, profit } });
        },
        err: (m: string) => {
            try {
                journal.onError(m);
            } catch {
                /* ignore */
            }
        },
        end: () => {
            if (run_panel.is_running) {
                run_panel.setContractStage(0);
                run_panel.setIsRunning(false);
                ui?.setAccountSwitcherDisabledMessage?.();
            }
        },
    };
    engine.hooks = shared_hooks;
    comboEngine.hooks = shared_hooks;
    comboEngine.ctx = engine.ctx;
    const rpRunning = run_panel.is_running;
    useEffect(() => {
        // the site's own Stop button turns is_running off: stop the AI with it
        if (!rpRunning && engine.st.running) engine.stop('Stopped');
        if (!rpRunning && comboEngine.st.running) comboEngine.stop('Stopped');
    }, [rpRunning]);
    const [, force] = useReducer((x: number) => x + 1, 0);
    useEffect(() => engine.subscribe(force), []);
    useEffect(() => comboEngine.subscribe(force), []);

    const [view, setView] = useState<'closed' | 'pick' | 'smart' | 'auto' | 'runner'>('closed');
    useEffect(() => {
        const open = () => setView('pick');
        window.addEventListener('dt-open-ai', open);
        return () => window.removeEventListener('dt-open-ai', open);
    }, []);
    const open = view !== 'closed';
    useEffect(() => {
        if (!open) return;
        engine.retain();
        return () => engine.release();
    }, [open]);

    useEffect(() => {
        if (view !== 'runner') return;
        comboEngine.retain();
        return () => comboEngine.release();
    }, [view]);

    const [sStake, setSStake] = useState('1');
    const [rBase, setRBase] = useState('0.5');
    const [rMult, setRMult] = useState('2');
    const [rTp, setRTp] = useState('100');
    const [rSl, setRSl] = useState('200');
    const [rDiff, setRDiff] = useState('90');
    const [rOver, setROver] = useState('4');
    const [sTp, setSTp] = useState('100');
    const [sSl, setSSl] = useState('200');
    const [aBase, setABase] = useState('0.5');
    const [aMult, setAMult] = useState('2');
    const [aTp, setATp] = useState('100');
    const [aSl, setASl] = useState('200');
    const [formErr, setFormErr] = useState('');

    // floating, draggable button
    const [pos, setPos] = useState<{ x: number; y: number }>(() => {
        try {
            const p = JSON.parse(localStorage.getItem('dt_ai_pos') || '');
            if (p && typeof p.x === 'number') return p;
        } catch {
            /* default */
        }
        return { x: window.innerWidth - 52, y: Math.round(window.innerHeight * 0.55) };
    });
    const drag = useRef<{ sx: number; sy: number; ox: number; oy: number; moved: boolean } | null>(null);
    const clamp = (v: number, a: number, b: number) => Math.min(Math.max(v, a), b);

    const st = engine.st;
    const cur = engine.ctx.currency;

    const beginRun = () => {
        runInAction(() => {
            run_panel.run_id = `run-${Date.now()}`;
            run_panel.setIsRunning(true);
            run_panel.toggleDrawer(true);
            run_panel.setContractStage(1);
            run_panel.setShowBotStopMessage?.(false);
            summary_card.clear();
        });
        ui?.setAccountSwitcherDisabledMessage?.('Account switching is disabled while the bot is running. Please stop it first.');
        setView('closed');
    };

    const go = (mode: 'smart' | 'auto' | 'runner') => {
        setFormErr('');
        const n = (v: string) => Number(v);
        if (run_panel.is_running) return setFormErr('A bot is already running. Stop it first.');
        if (mode === 'smart') {
            if (!(n(sStake) >= 0.35)) return setFormErr('Stake must be at least 0.35.');
            if (!(n(sTp) > 0) || !(n(sSl) > 0)) return setFormErr('Take profit and stop loss must be above 0.');
            beginRun();
            engine.start('smart', { ...engine.cfg, smartStake: n(sStake), tp: n(sTp), sl: n(sSl) });
        } else if (mode === 'auto') {
            if (!(n(aBase) >= 0.35)) return setFormErr('Base stake must be at least 0.35.');
            if (!(n(aMult) >= 1.1)) return setFormErr('Recovery multiplier must be at least 1.1.');
            if (!(n(aTp) > 0) || !(n(aSl) > 0)) return setFormErr('Take profit and stop loss must be above 0.');
            beginRun();
            engine.start('auto', { base: n(aBase), mult: n(aMult), tp: n(aTp), sl: n(aSl), minConf: 84, smartStake: 1 });
        } else {
            if (!(n(rBase) >= 0.35)) return setFormErr('Base stake must be at least 0.35.');
            if (!(n(rMult) >= 1.1)) return setFormErr('Recovery multiplier must be at least 1.1.');
            if (!(n(rTp) > 0) || !(n(rSl) > 0)) return setFormErr('Take profit and stop loss must be above 0.');
            const cd = Math.max(90, n(rDiff) || 90);
            const co = Math.min(8, Math.max(0, Number.isFinite(n(rOver)) ? n(rOver) : 4));
            setRDiff(String(cd));
            setROver(String(co));
            beginRun();
            comboEngine.start({ base: n(rBase), mult: n(rMult), tp: n(rTp), sl: n(rSl), minDiff: cd, minOver: co });
        }
    };

    const plan = st.plan;
    const isAuto = view === 'auto';
    const isRunner = view === 'runner';
    const cst = comboEngine.st;
    const anyRunning = st.running || cst.running;

    const cplan = cst.plan;
    const finderLine = cst.running
        ? cplan && cplan.sym
            ? `${cplan.label} · ${nameOf(cplan.sym)}${cplan.conf !== null ? ` (${cplan.conf.toFixed(1)}% confidence)` : ''}`
            : 'Scanning markets...'
        : plan && plan.sym
          ? plan.conf !== null
              ? `${KINDS[plan.kind].label} · ${nameOf(plan.sym)} (${plan.conf.toFixed(1)}% confidence)`
              : `${nameOf(plan.sym)} (entry found)`
          : 'Scanning markets...';
    const toastText = cst.toast || st.toast;

    const panel = (
        <>
            {(toastText || anyRunning) && (
                <div className='ai-toast'>
                    <b>{toastText ? 'Suitable Market Found' : 'Scanning markets'}</b>
                    <span>{toastText || finderLine}</span>
                </div>
            )}

            {view === 'pick' && (
                <div className='ai-ov' onClick={() => setView('closed')}>
                    <div className='ai-pick' onClick={e => e.stopPropagation()}>
                        <div className='ai-pick__h'>
                            <b>AI Scanner</b>
                            <button type='button' onClick={() => setView('closed')} aria-label='Close'>✕</button>
                        </div>
                        <p className='ai-pick__s'>Choose how you want to scan and trade.</p>
                        <div className='ai-opts'>
                        <button type='button' className='ai-opt' onClick={() => { engine.setMode('smart'); setView('smart'); }}>
                            <i>1</i>
                            <span><b>Smart Scanner</b></span>
                            <u>→</u>
                        </button>
                        <button type='button' className='ai-opt' onClick={() => { engine.setMode('auto'); setView('auto'); }}>
                            <i>2</i>
                            <span><b>Auto Pilot</b></span>
                            <u>→</u>
                        </button>
                        <button type='button' className='ai-opt' onClick={() => setView('runner')}>
                            <i>3</i>
                            <span><b>Runner Bot</b></span>
                            <u>→</u>
                        </button>
                        </div>
                    </div>
                </div>
            )}

            {(view === 'smart' || view === 'auto' || view === 'runner') && (
                <div className='ai-ov' onClick={() => setView('closed')}>
                    <div className='ai-dark' onClick={e => e.stopPropagation()}>
                        <div className='ai-dark__h'>
                            <Robot />
                            <b>{isRunner ? 'Runner Bot' : isAuto ? 'Auto Pilot' : 'Smart Scanner'}</b>
                            <button type='button' className='ai-back' onClick={() => setView('pick')}>BACK</button>
                            <button type='button' className='ai-x' onClick={() => setView('closed')} aria-label='Close'>✕</button>
                        </div>
                        <div className='ai-dark__body'>
                            <div className='ai-sec'>SESSION SETTINGS</div>
                            {isRunner ? (
                                <>
                                    <div className='ai-grid'>
                                        <Field label='Base stake (USD)' value={rBase} onChange={setRBase} disabled={cst.running} />
                                        <Field label='Recovery multiplier' value={rMult} onChange={setRMult} disabled={cst.running} />
                                        <Field label='Take profit (USD)' value={rTp} onChange={setRTp} disabled={cst.running} />
                                        <Field label='Stop loss (USD)' value={rSl} onChange={setRSl} disabled={cst.running} />
                                        <Field label='Differs min confidence %' value={rDiff} onChange={setRDiff} disabled={cst.running} />
                                        <Field label='Over/Under extra % above normal' value={rOver} onChange={setROver} disabled={cst.running} />
                                    </div>
                                    <div className='aic-stats'>
                                        <span>Stake <b>{cst.running ? cst.stake : rBase}</b></span>
                                        <span>W/L <b>{cst.wins}/{cst.losses}</b></span>
                                        <span>Cycles <b>{cst.cycles}</b></span>
                                        <span>P/L <b className={cst.pl >= 0 ? 'aic-up' : 'aic-dn'}>{cst.pl}</b></span>
                                    </div>
                                </>
                            ) : isAuto ? (
                                <div className='ai-grid'>
                                    <Field label='Base stake (USD)' value={aBase} onChange={setABase} disabled={st.running} />
                                    <Field label='Recovery multiplier' value={aMult} onChange={setAMult} disabled={st.running} />
                                    <Field label='Take profit (USD)' value={aTp} onChange={setATp} disabled={st.running} />
                                    <Field label='Stop loss (USD)' value={aSl} onChange={setASl} disabled={st.running} />
                                </div>
                            ) : (
                                <div className='ai-grid'>
                                    <Field label='Stake (USD)' value={sStake} onChange={setSStake} disabled={st.running} />
                                    <Field label='Take profit (USD)' value={sTp} onChange={setSTp} disabled={st.running} />
                                    <Field label='Stop loss (USD)' value={sSl} onChange={setSSl} disabled={st.running} />
                                </div>
                            )}

                            <Sphere title={isRunner ? 'RUNNER BOT' : isAuto ? 'AUTO PILOT' : 'SMART SCANNER'} sub='' />

                            {(formErr || st.error || (isRunner && cst.error)) && (
                                <p className='ai-err'>{formErr || (isRunner ? cst.error : st.error)}</p>
                            )}
                            {!engine.ctx.logged && <p className='ai-err'>Log in to start. Trades use the account selected at the top.</p>}

                            <button
                                type='button'
                                className='ai-go'
                                disabled={!engine.ctx.logged || anyRunning}
                                onClick={() => go(isRunner ? 'runner' : isAuto ? 'auto' : 'smart')}
                            >
                                <span className='ai-go__i'>▶</span>
                                <span><b>{anyRunning ? 'Running' : 'Scan Market'}</b></span>
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </>
    );

    return (
        <>
            <button
                type='button'
                className={`ai-fab${anyRunning ? ' ai-fab--on' : ''}`}
                style={{ left: pos.x, top: pos.y }}
                aria-label='AI Scanner'
                onPointerDown={e => {
                    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                    drag.current = { sx: e.clientX, sy: e.clientY, ox: pos.x, oy: pos.y, moved: false };
                }}
                onPointerMove={e => {
                    const d = drag.current;
                    if (!d) return;
                    const dx = e.clientX - d.sx;
                    const dy = e.clientY - d.sy;
                    if (Math.abs(dx) + Math.abs(dy) > 6) d.moved = true;
                    if (d.moved) setPos({ x: clamp(d.ox + dx, 4, window.innerWidth - 48), y: clamp(d.oy + dy, 60, window.innerHeight - 60) });
                }}
                onPointerUp={() => {
                    const d = drag.current;
                    drag.current = null;
                    if (!d) return;
                    if (!d.moved) setView(v => (v === 'closed' ? 'pick' : 'closed'));
                    else {
                        try {
                            localStorage.setItem('dt_ai_pos', JSON.stringify(pos));
                        } catch {
                            /* ignore */
                        }
                    }
                }}
            >
                AI
            </button>
            {createPortal(panel, document.body)}
        </>
    );
});

export default AiScanner;
