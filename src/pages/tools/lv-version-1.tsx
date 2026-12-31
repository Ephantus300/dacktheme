import { useEffect, useReducer, useState } from 'react';
import { runInAction } from 'mobx';
import { observer } from 'mobx-react-lite';
import { WS_SERVERS } from '@/components/shared/utils/config/config';
import { api_base, LogTypes } from '@/external/bot-skeleton';
import { useStore } from '@/hooks/useStore';
import './lv-version-1.scss';

/* Lv version 1
   - scans 13 volatility markets, one trade at a time
   - entry: the last 3 digits are all 8 or 9 (any mix, e.g. 999, 899, 889, 898, 988, 989, 998, 888)
   - then a run of 3 Under 8 trades on that market (a win continues the run, 3 wins end it)
   - a loss starts recovery: wait for 5 digits in a row under 4 (on any market), then trade Over 4
     with the stake multiplied by the martingale; one recovery win goes back to scanning at the base stake
   The engine lives outside React so it keeps running if you leave this page. */

const MARKETS: { sym: string; name: string }[] = [
    '1HZ10V', '1HZ15V', '1HZ25V', '1HZ30V', '1HZ50V', '1HZ75V', '1HZ90V', '1HZ100V',
    'R_10', 'R_25', 'R_50', 'R_75', 'R_100',
].map(sym => {
    const a = /^R_(\d+)$/.exec(sym);
    const b = /^1HZ(\d+)V$/.exec(sym);
    return { sym, name: a ? `Volatility ${a[1]} Index` : b ? `Volatility ${b[1]} (1s) Index` : sym };
});
const nameOf = (sym: string) => MARKETS.find(m => m.sym === sym)?.name || sym;
const KEEP = 1000;
const RUN_LENGTH = 3;

type Phase = 'scan' | 'run' | 'recovery';
type Cfg = { dur: number; stake: number; mult: number; under: number; over: number; tp: number };
type JLog = { id: number; t: string; text: string; kind: 'info' | 'win' | 'loss' };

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
    phase: 'scan' as Phase,
    runLeft: 0,
    sym: '',
    stake: 0,
    pl: 0,
    wins: 0,
    losses: 0,
    trades: 0,
    status: 'Stopped',
    error: '',
    journal: [] as JLog[],
});

class Engine {
    st = initial();
    cfg: Cfg = { dur: 1, stake: 0.55, mult: 2, under: 8, over: 4, tp: 10 };
    ctx = { logged: false, currency: 'USD', balance: '0' };
    digits: Record<string, number[]> = {};
    quotes: Record<string, string> = {};
    pips: Record<string, number> = {};
    ws: WebSocket | null = null;
    users = 0;
    busy = false;
    errs = 0;
    jid = 0;
    last = 0;
    timer: ReturnType<typeof setTimeout> | null = null;
    listeners = new Set<() => void>();
    hooks: {
        emit?: (c: any) => void;
        bought?: (id: any) => void;
        done?: (win: boolean, profit: number) => void;
        end?: () => void;
        err?: (m: string) => void;
    } = {};

    subscribe = (fn: () => void) => {
        this.listeners.add(fn);
        return () => {
            this.listeners.delete(fn);
        };
    };
    fire() {
        this.last = Date.now();
        this.listeners.forEach(f => f());
    }
    notify() {
        if (Date.now() - this.last > 200) this.fire();
        else if (!this.timer) {
            this.timer = setTimeout(() => {
                this.timer = null;
                this.fire();
            }, 200);
        }
    }
    set(patch: Partial<ReturnType<typeof initial>>) {
        this.st = { ...this.st, ...patch };
        this.fire();
    }
    log(text: string, kind: JLog['kind'] = 'info') {
        const t = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        this.st = { ...this.st, journal: [{ id: (this.jid += 1), t, text, kind }, ...this.st.journal].slice(0, 80) };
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
        const dg = (sym: string, q: number) => Number(q.toFixed(this.pips[sym] ?? 2).slice(-1));
        ws.onopen = () =>
            MARKETS.forEach(m =>
                ws.send(JSON.stringify({ ticks_history: m.sym, count: KEEP, end: 'latest', style: 'ticks', subscribe: 1 }))
            );
        ws.onmessage = e => {
            const m = JSON.parse(e.data);
            if (m.error) return;
            if (m.history) {
                const sym = m.echo_req?.ticks_history;
                if (!sym) return;
                this.pips[sym] = m.pip_size ?? 2;
                const prices: any[] = m.history.prices || [];
                this.digits[sym] = prices.map(p => dg(sym, Number(p)));
                if (prices.length) this.quotes[sym] = Number(prices[prices.length - 1]).toFixed(this.pips[sym]);
                this.notify();
            } else if (m.tick) {
                const sym = m.tick.symbol;
                this.pips[sym] = m.tick.pip_size ?? this.pips[sym] ?? 2;
                const arr = this.digits[sym] || (this.digits[sym] = []);
                arr.push(dg(sym, Number(m.tick.quote)));
                if (arr.length > KEEP) arr.shift();
                this.quotes[sym] = Number(m.tick.quote).toFixed(this.pips[sym]);
                this.evaluate();
                this.notify();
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

    /* ---------- patterns ---------- */
    entry(sym: string) {
        const a = this.digits[sym];
        return !!a && a.length >= 3 && a.slice(-3).every(d => d >= this.cfg.under);
    }
    lows(sym: string) {
        const a = this.digits[sym];
        return !!a && a.length >= 5 && a.slice(-5).every(d => d < this.cfg.over);
    }

    evaluate() {
        if (!this.st.running || this.busy) return;
        const { phase } = this.st;
        if (phase === 'run') {
            this.trade(this.st.sym, 'DIGITUNDER', this.cfg.under);
            return;
        }
        for (const m of MARKETS) {
            if (phase === 'scan' && this.entry(m.sym)) {
                this.log(`Entry ${(this.digits[m.sym] || []).slice(-3).join('')} on ${m.name}`);
                this.set({ phase: 'run', runLeft: RUN_LENGTH, sym: m.sym });
                this.trade(m.sym, 'DIGITUNDER', this.cfg.under);
                return;
            }
            if (phase === 'recovery' && this.lows(m.sym)) {
                this.log(`Recovery entry on ${m.name}: 5 digits under ${this.cfg.over}`);
                this.set({ sym: m.sym });
                this.trade(m.sym, 'DIGITOVER', this.cfg.over);
                return;
            }
        }
        const status =
            phase === 'recovery'
                ? `Recovery: waiting for 5 digits under ${this.cfg.over}`
                : `Scanning ${MARKETS.length} markets for 3 digits of ${this.cfg.under}+`;
        if (status !== this.st.status) this.st = { ...this.st, status };
    }

    /* ---------- control ---------- */
    start(cfg: Cfg) {
        if (!this.ctx.logged) return this.set({ error: 'Please log in first.' });
        this.cfg = cfg;
        this.errs = 0;
        this.st = { ...initial(), running: true, stake: cfg.stake, status: `Scanning ${MARKETS.length} markets...` };
        this.log('Bot started');
        this.set({});
        this.openFeed();
    }
    stop(reason = 'Stopped') {
        const was = this.st.running;
        this.log(reason);
        this.set({ running: false, status: reason });
        if (was) this.hooks.end?.();
        if (this.users === 0) this.closeFeed();
    }

    async trade(sym: string, type: 'DIGITUNDER' | 'DIGITOVER', barrier: number) {
        this.busy = true;
        const stake = Math.max(0.35, r2(this.st.stake));
        const label = `${type === 'DIGITUNDER' ? 'Under' : 'Over'} ${barrier} · ${nameOf(sym)}`;
        try {
            const bal = parseFloat(String(this.ctx.balance).replace(/,/g, ''));
            if (Number.isFinite(bal) && stake > bal) {
                this.stop('Balance too low for the next stake');
                return;
            }
            const p = (
                await send({
                    proposal: 1, amount: stake, basis: 'stake', contract_type: type, currency: this.ctx.currency,
                    duration: this.cfg.dur, duration_unit: 't', underlying_symbol: sym, barrier: String(barrier),
                })
            ).proposal;
            const b = (await send({ buy: p.id, price: p.ask_price })).buy;
            this.errs = 0;
            this.hooks.bought?.(b.transaction_id);
            this.log(`${label} · stake ${stake}`);
            this.set({ trades: this.st.trades + 1, status: `Trading ${label}` });
            const id: number = b.contract_id;
            let profit: number | null = null;
            for (let i = 0; i < 90 && profit === null; i += 1) {
                await new Promise(r => setTimeout(r, 800));
                try {
                    const c = (await send({ proposal_open_contract: 1, contract_id: id })).proposal_open_contract;
                    if (c) {
                        try {
                            this.hooks.emit?.({ ...c, id: c.contract_id, underlying: sym, display_name: nameOf(sym) });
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
            this.settle(profit, stake, type);
        } catch (e: any) {
            this.errs += 1;
            const m = emsg(e) || 'The trade could not be placed.';
            this.log(`Error: ${m}`, 'loss');
            this.set({ error: m });
            this.hooks.err?.(m);
            if (this.st.phase === 'run' && this.st.runLeft === RUN_LENGTH) this.st = { ...this.st, phase: 'scan', runLeft: 0 };
            if (this.errs >= 3) this.stop('Stopped after repeated errors');
        } finally {
            this.busy = false;
        }
    }

    settle(profit: number, stake: number, type: 'DIGITUNDER' | 'DIGITOVER') {
        const win = profit > 0;
        this.hooks.done?.(win, r2(profit));
        const pl = r2(this.st.pl + profit);
        const patch: Partial<ReturnType<typeof initial>> = {
            pl, error: '',
            wins: this.st.wins + (win ? 1 : 0),
            losses: this.st.losses + (win ? 0 : 1),
        };
        this.log(`${win ? 'Won' : 'Lost'} ${win ? '+' : ''}${r2(profit)} (total ${pl})`, win ? 'win' : 'loss');
        if (win) {
            if (type === 'DIGITOVER') {
                patch.phase = 'scan';
                patch.stake = this.cfg.stake;
                patch.runLeft = 0;
            } else {
                const left = this.st.runLeft - 1;
                patch.runLeft = left;
                if (left <= 0) {
                    patch.phase = 'scan';
                    patch.stake = this.cfg.stake;
                }
            }
        } else {
            patch.phase = 'recovery';
            patch.runLeft = 0;
            patch.stake = r2(stake * this.cfg.mult);
        }
        this.set(patch);
        if (this.st.running && pl >= this.cfg.tp) this.stop(`Take profit reached (+${pl})`);
    }
}

const engine = new Engine();

/* ------------------------------------------------------------------ */
/* UI                                                                  */
/* ------------------------------------------------------------------ */

const Field = ({ label, value, onChange, disabled }: { label: string; value: string; onChange: (v: string) => void; disabled?: boolean }) => (
    <label className='lv1-f'>
        <span>{label}</span>
        <input inputMode='decimal' value={value} disabled={disabled} onChange={e => onChange(e.target.value.replace(/[^0-9.]/g, ''))} />
    </label>
);

const LvVersion1 = observer(({ onBack }: { onBack: () => void }) => {
    const { client, run_panel, journal, summary_card, transactions, ui } = useStore();
    engine.ctx = { logged: !!client.is_logged_in, currency: client.currency || 'USD', balance: String(client.balance ?? '0') };
    engine.hooks = {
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
    const rpRunning = run_panel.is_running;
    useEffect(() => {
        // the site's own Stop button turns is_running off: stop the bot with it
        if (!rpRunning && engine.st.running) engine.stop('Stopped');
    }, [rpRunning]);
    const [, force] = useReducer((x: number) => x + 1, 0);
    useEffect(() => engine.subscribe(force), []);
    useEffect(() => {
        engine.retain();
        return () => engine.release();
    }, []);

    const [dur, setDur] = useState('1');
    const [stake, setStake] = useState('0.55');
    const [mult, setMult] = useState('2');
    const [under, setUnder] = useState('8');
    const [over, setOver] = useState('4');
    const [tp, setTp] = useState('10');
    const [pick, setPick] = useState('1HZ10V');
    const [formErr, setFormErr] = useState('');

    const st = engine.st;
    const n = (v: string) => Number(v);
    if (!st.running) {
        const u = Math.floor(n(under));
        const o = Math.floor(n(over));
        engine.cfg = { ...engine.cfg, under: u >= 1 && u <= 9 ? u : 8, over: o >= 1 && o <= 9 ? o : 4 };
    }
    const cfgUnder = engine.cfg.under;

    const go = () => {
        setFormErr('');
        if (run_panel.is_running) return setFormErr('A bot is already running. Stop it first.');
        const d = Math.floor(n(dur));
        const u = Math.floor(n(under));
        const o = Math.floor(n(over));
        if (!(d >= 1 && d <= 10)) return setFormErr('Duration must be 1 to 10 ticks.');
        if (!(n(stake) >= 0.35)) return setFormErr('Initial stake must be at least 0.35.');
        if (!(n(mult) >= 1.1)) return setFormErr('Martingale must be at least 1.1.');
        if (!(u >= 1 && u <= 9)) return setFormErr('Under prediction must be 1 to 9.');
        if (!(o >= 1 && o <= 8)) return setFormErr('Over prediction must be 1 to 8.');
        if (!(n(tp) > 0)) return setFormErr('Take profit must be above 0.');
        runInAction(() => {
            run_panel.run_id = `run-${Date.now()}`;
            run_panel.setIsRunning(true);
            run_panel.toggleDrawer(true);
            run_panel.setContractStage(1);
            run_panel.setShowBotStopMessage?.(false);
            summary_card.clear();
        });
        ui?.setAccountSwitcherDisabledMessage?.('Account switching is disabled while the bot is running. Please stop it first.');
        engine.start({ dur: d, stake: n(stake), mult: n(mult), under: u, over: o, tp: n(tp) });
    };

    const viewSym = st.running && st.sym ? st.sym : pick;
    const vd = engine.digits[viewSym] || [];
    const lastDigit = vd.length ? vd[vd.length - 1] : null;
    const counts = new Array(10).fill(0);
    vd.forEach(d => {
        counts[d] += 1;
    });
    const pct = counts.map(c => (vd.length ? (c / vd.length) * 100 : 0));
    const maxPct = Math.max(1, ...pct);
    const readyCount = MARKETS.filter(m => (st.phase === 'recovery' ? engine.lows(m.sym) : engine.entry(m.sym))).length;
    const last3 = vd.slice(-3);
    const hasEntry = last3.length === 3 && last3.every(d => d >= cfgUnder);
    const cur = engine.ctx.currency;

    return (
        <div className='lv1'>
            <div className='lv1-top'>
                <button type='button' className='lv1-back' onClick={onBack}>← Back to Free Bots</button>
                <span className='lv1-live'><i /> LIVE TOOL</span>
            </div>
            <h2 className='lv1-title'>Lv version 1</h2>
            <p className='lv1-sub'>
                One market at a time — entry when the last 3 digits are all {cfgUnder} or higher, then 3 Under {cfgUnder}s. Recovery: Over {engine.cfg.over} after 5 digits under {engine.cfg.over}.
            </p>

            <div className='lv1-card'>
                <div className='lv1-h'>PARAMETERS</div>
                <div className='lv1-l'>MARKETS</div>
                <div className='lv1-mk'>Scans all {MARKETS.length} markets — trades one at a time</div>
                <div className='lv1-grid'>
                    <Field label='Duration (ticks)' value={dur} onChange={setDur} disabled={st.running} />
                    <Field label='Initial stake' value={stake} onChange={setStake} disabled={st.running} />
                    <Field label='Martingale' value={mult} onChange={setMult} disabled={st.running} />
                    <Field label='Under prediction' value={under} onChange={setUnder} disabled={st.running} />
                    <Field label='Over prediction (after loss)' value={over} onChange={setOver} disabled={st.running} />
                    <Field label='Take profit' value={tp} onChange={setTp} disabled={st.running} />
                </div>
                {(formErr || st.error) && <p className='lv1-err'>{formErr || st.error}</p>}
                {!engine.ctx.logged && <p className='lv1-err'>Log in to run. Trades use the account selected at the top.</p>}
                <button type='button' className='lv1-run' disabled={!engine.ctx.logged || st.running} onClick={go}>
                    {st.running ? 'RUNNING' : 'RUN BOT'}
                </button>
            </div>

            <div className='lv1-card'>
                <div className='lv1-h'>ALL VOLATILITY</div>
                <div className='lv1-list'>
                    {MARKETS.map(m => {
                        const a = engine.digits[m.sym] || [];
                        const l = a.length ? a[a.length - 1] : '-';
                        const ent = st.phase === 'recovery' ? engine.lows(m.sym) : engine.entry(m.sym);
                        const tail = a.slice(-3).join('');
                        return (
                            <div
                                key={m.sym}
                                className={`lv1-row${ent ? ' lv1-row--on' : ''}${viewSym === m.sym ? ' lv1-row--sel' : ''}`}
                                onClick={() => setPick(m.sym)}
                            >
                                <b>{m.name}</b>
                                <em>{l}</em>
                                <span>{tail}</span>
                                <small>
                                    {ent
                                        ? st.phase === 'recovery'
                                            ? `Under ${engine.cfg.over} x5`
                                            : `Entry ${tail}`
                                        : st.phase === 'recovery'
                                          ? `Waiting for ${engine.cfg.over}-`
                                          : `Waiting for ${cfgUnder}+`}
                                </small>
                            </div>
                        );
                    })}
                </div>

                <div className='lv1-tick'>
                    <div>
                        <small>{nameOf(viewSym)}</small>
                        <div className='lv1-price'>{engine.quotes[viewSym] || '...'}</div>
                    </div>
                    <div className='lv1-big'>{lastDigit ?? '-'}</div>
                </div>
                <div className='lv1-strip'>
                    {vd.slice(-14).map((d, i) => (
                        <i key={`${i}-${d}`} className={d >= cfgUnder ? 'hi' : ''}>{d}</i>
                    ))}
                </div>

                <div className='lv1-dp'>
                    <div className='lv1-dp__h'>
                        <b>DIGIT %</b>
                        <span>{vd.length} TICKS</span>
                    </div>
                    <div className={`lv1-hint${hasEntry ? ' lv1-hint--on' : ''}`}>
                        <span>Last 3 digits</span>
                        <b>{last3.join('') || '-'}</b>
                        <em>{hasEntry ? `entry — run 3 Under ${cfgUnder}s` : `waiting for 3 digits of ${cfgUnder}+`}</em>
                    </div>
                    <div className='lv1-bars'>
                        {pct.map((p, d) => (
                            <div key={d} className='lv1-bar'>
                                <small>{Math.round(p)}%</small>
                                <div className='lv1-bar__t'>
                                    <div className={`lv1-bar__f${p === Math.max(...pct) && vd.length ? ' top' : ''}`} style={{ height: `${(p / maxPct) * 100}%` }} />
                                </div>
                                <i className={d >= cfgUnder ? 'hi' : ''}>{d}</i>
                            </div>
                        ))}
                    </div>
                </div>

                <div className='lv1-stats'>
                    <div><small>TRADES</small><b>{st.trades}</b></div>
                    <div><small>WINS / LOSSES</small><b>{st.wins} / {st.losses}</b></div>
                    <div><small>READY MARKETS</small><b>{readyCount}</b></div>
                    <div><small>PROFIT</small><b className={st.pl >= 0 ? 'up' : 'dn'}>{st.pl.toFixed(2)} {cur}</b></div>
                </div>
                {st.running && <p className='lv1-state'>{st.phase === 'run' ? `Run ${RUN_LENGTH - st.runLeft + 1} of ${RUN_LENGTH}: Under ${cfgUnder} · stake ${st.stake}` : st.phase === 'recovery' ? `Recovery · stake ${st.stake}` : `Scanning · stake ${st.stake}`}</p>}
                <button
                    type='button'
                    className={`lv1-bar-btn${st.running ? ' on' : ''}`}
                    onClick={() => st.running && engine.stop('Stopped')}
                >
                    {st.running ? `■ Stop · ${st.status}` : st.status}
                </button>
            </div>

            <div className='lv1-card'>
                <div className='lv1-h'>JOURNAL</div>
                <div className='lv1-jr'>
                    {st.journal.length === 0 && <p className='lv1-empty'>No activity yet.</p>}
                    {st.journal.map(j => (
                        <div key={j.id} className={j.kind}>
                            <small>{j.t}</small>
                            {j.text}
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );
});

export default LvVersion1;
