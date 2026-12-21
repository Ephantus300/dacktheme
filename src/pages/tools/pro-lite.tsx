import { useEffect, useRef, useState } from 'react';
import { runInAction } from 'mobx';
import { observer } from 'mobx-react-lite';
import { WS_SERVERS } from '@/components/shared/utils/config/config';
import { api_base, LogTypes } from '@/external/bot-skeleton';
import { useStore } from '@/hooks/useStore';
import './pro-lite.scss';

const ONES: [string, string][] = [
    ['1HZ10V', '10 (1s)'], ['1HZ15V', '15 (1s)'], ['1HZ25V', '25 (1s)'], ['1HZ30V', '30 (1s)'],
    ['1HZ50V', '50 (1s)'], ['1HZ75V', '75 (1s)'], ['1HZ90V', '90 (1s)'], ['1HZ100V', '100 (1s)'],
];
const ALL: [string, string][] = [
    ...ONES,
    ['1HZ150V', '150 (1s)'], ['1HZ200V', '200 (1s)'], ['1HZ250V', '250 (1s)'], ['1HZ300V', '300 (1s)'],
    ['R_10', '10'], ['R_25', '25'], ['R_50', '50'], ['R_75', '75'], ['R_100', '100'],
];
const nameOf = (id: string) => (ALL.find(x => x[0] === id) || [id, id])[1];

type Strat = { last: number; cond: string; val: number; trade: string; tval: number };
const COND: [string, string][] = [['lt', '< (UNDER)'], ['gt', '> (OVER)'], ['eq', '= (EQUAL)'], ['even', 'EVEN'], ['odd', 'ODD'], ['rise', 'RISE'], ['fall', 'FALL']];
const TRADE = ['OVER', 'UNDER', 'EVEN', 'ODD', 'DIFFERS', 'MATCHES', 'RISE', 'FALL'];
const needVal = (c: string) => ['lt', 'gt', 'eq'].includes(c);
const needT = (t: string) => ['OVER', 'UNDER', 'DIFFERS', 'MATCHES'].includes(t);
const isMoves = (c: string) => c === 'rise' || c === 'fall';
const condText = (s: Strat) => {
    if (s.cond === 'lt') return `< ${s.val}`;
    if (s.cond === 'gt') return `> ${s.val}`;
    if (s.cond === 'eq') return `= ${s.val}`;
    return s.cond.toUpperCase();
};
const preview = (s: Strat) =>
    `If last ${s.last} ${isMoves(s.cond) ? 'moves' : 'digits'} are ${condText(s)}, trade ${s.trade}${needT(s.trade) ? ` ${s.tval}` : ''}.`;
const newStrat = (): Strat => ({ last: 3, cond: 'lt', val: 4, trade: 'OVER', tval: 2 });

const hit = (s: Strat, digits: number[], prices: number[]) => {
    if (isMoves(s.cond)) {
        const p = prices.slice(-(s.last + 1));
        if (p.length < s.last + 1) return false;
        for (let i = 1; i < p.length; i += 1) if (s.cond === 'rise' ? !(p[i] > p[i - 1]) : !(p[i] < p[i - 1])) return false;
        return true;
    }
    const d = digits.slice(-s.last);
    if (d.length < s.last) return false;
    return d.every(x => {
        if (s.cond === 'lt') return x < s.val;
        if (s.cond === 'gt') return x > s.val;
        if (s.cond === 'eq') return x === s.val;
        if (s.cond === 'even') return x % 2 === 0;
        return x % 2 === 1;
    });
};
const contractOf = (s: Strat) => {
    const m: Record<string, string> = { OVER: 'DIGITOVER', UNDER: 'DIGITUNDER', EVEN: 'DIGITEVEN', ODD: 'DIGITODD', DIFFERS: 'DIGITDIFF', MATCHES: 'DIGITMATCH', RISE: 'CALL', FALL: 'PUT' };
    const rf = s.trade === 'RISE' || s.trade === 'FALL';
    return { type: m[s.trade], barrier: needT(s.trade) ? String(s.tval) : undefined, dur: rf ? 5 : 1 };
};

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
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
const num = (v: string, d: number) => (Number.isFinite(parseFloat(v)) ? parseFloat(v) : d);
const dec = (v: string) => v.replace(/[^0-9.]/g, '');

const Editor = ({ s, set, tag }: { s: Strat; set: (n: Strat) => void; tag: string }) => (
    <>
        <div className='pl-st__row'>
            <span>IF THE LAST</span>
            <select className='pl-box' value={s.last} onChange={e => set({ ...s, last: Number(e.target.value) })}>
                {Array.from({ length: 10 }, (_, i) => i + 1).map(n => (
                    <option key={n}>{n}</option>
                ))}
            </select>
            <span>DIGITS / MOVES ARE</span>
            <select className='pl-box pl-box--cond' value={s.cond} onChange={e => set({ ...s, cond: e.target.value })}>
                {COND.map(([k, v]) => (
                    <option key={k} value={k}>{v}</option>
                ))}
            </select>
            {needVal(s.cond) && (
                <select className='pl-box' value={s.val} onChange={e => set({ ...s, val: Number(e.target.value) })}>
                    {Array.from({ length: 10 }, (_, i) => i).map(n => (
                        <option key={n}>{n}</option>
                    ))}
                </select>
            )}
        </div>
        <div className='pl-st__row pl-st__row--then'>
            <span>THEN TRADE</span>
            <select className='pl-box pl-box--trade' value={s.trade} onChange={e => set({ ...s, trade: e.target.value })}>
                {TRADE.map(t => (
                    <option key={t}>{t}</option>
                ))}
            </select>
            {needT(s.trade) && (
                <select className='pl-box' value={s.tval} onChange={e => set({ ...s, tval: Number(e.target.value) })}>
                    {Array.from({ length: 10 }, (_, i) => i).map(n => (
                        <option key={n}>{n}</option>
                    ))}
                </select>
            )}
        </div>
        <div className='pl-st__prev' data-tag={tag}>{preview(s)}</div>
    </>
);

const ProLite = observer(() => {
    const { client, run_panel, journal, summary_card, transactions, ui } = useStore();
    const [stake, setStake] = useState('1');
    const [tp, setTp] = useState('100');
    const [sl, setSl] = useState('100');
    const [mult, setMult] = useState('2.1');
    const [tmode, setTmode] = useState('continuous');
    const [strats, setStrats] = useState<Strat[]>([newStrat()]);
    const [recOn, setRecOn] = useState(false);
    const [rec, setRec] = useState<Strat>({ last: 2, cond: 'gt', val: 4, trade: 'OVER', tval: 2 });
    const [mset, setMset] = useState<'1s' | 'all' | 'choose'>('1s');
    const [picked, setPicked] = useState<string[]>(ONES.map(x => x[0]));
    const [watch, setWatch] = useState<string[]>([]);
    const [shape, setShape] = useState<'Circles' | 'Squares'>('Circles');
    const [running, setRunning] = useState(false);
    const [status, setStatus] = useState<[string, string]>(['Idle', 'Idle']);
    const [pl, setPl] = useState(0);
    const [nextStake, setNextStake] = useState(1);
    const [note, setNote] = useState('');
    const [, setBump] = useState(0);

    const selected = mset === '1s' ? ONES.map(x => x[0]) : mset === 'all' ? ALL.map(x => x[0]) : picked;
    const live = useRef(false);
    const busy = useRef(false);
    const data = useRef<Record<string, { d: number[]; p: number[]; pip: number }>>({});
    const timer = useRef<any>(null);
    const stakeNow = useRef(1);
    const plRef = useRef(0);
    const lossFor = useRef<{ sym: string; s: Strat } | null>(null);
    const errs = useRef(0);
    const cfg = useRef({ stake, tp, sl, mult, tmode, strats, recOn, rec });
    cfg.current = { stake, tp, sl, mult, tmode, strats, recOn, rec };
    const tickFn = useRef<(sym: string) => void>(() => undefined);

    const logged = !!client.is_logged_in;
    const cur = client.currency || 'USD';

    const touch = () => {
        if (timer.current) return;
        timer.current = setTimeout(() => {
            timer.current = null;
            setBump(x => x + 1);
        }, 350);
    };
    const emit = (c: any) => {
        transactions.onBotContractEvent(c);
        summary_card.onBotContractEvent(c);
        run_panel.onBotContractEvent(c);
    };

    // ---- one public socket keeps the last ticks of every market being scanned ----
    const watching = running ? selected : watch.filter(x => selected.includes(x));
    const wkey = watching.join(',');
    useEffect(() => {
        if (!wkey) return undefined;
        const ws = new WebSocket(WS_SERVERS.PRODUCTION.replace(/^http/, 'ws'));
        wkey.split(',').forEach(() => undefined);
        ws.onopen = () =>
            wkey.split(',').forEach(s => ws.send(JSON.stringify({ ticks_history: s, count: 60, end: 'latest', style: 'ticks', subscribe: 1 })));
        ws.onmessage = e => {
            const m = JSON.parse(e.data);
            if (m.error) return;
            if (m.history) {
                const sym = m.echo_req?.ticks_history;
                const pip = m.pip_size ?? 2;
                const p = m.history.prices.map(Number);
                data.current[sym] = { p, pip, d: p.map((q: number) => Number(q.toFixed(pip).slice(-1))) };
                touch();
            } else if (m.tick) {
                const sym = m.tick.symbol;
                const cur0 = data.current[sym];
                if (!cur0) return;
                const q = Number(m.tick.quote);
                cur0.pip = m.tick.pip_size ?? cur0.pip;
                cur0.p = [...cur0.p, q].slice(-200);
                cur0.d = [...cur0.d, Number(q.toFixed(cur0.pip).slice(-1))].slice(-200);
                touch();
                tickFn.current(sym);
            }
        };
        return () => {
            try {
                ws.close();
            } catch {
                /* ignore */
            }
        };
    }, [wkey]);

    // ---- trading ----
    const endRun = (why?: string) => {
        live.current = false;
        setRunning(false);
        setStatus(['Stopped', why || 'Stopped']);
        if (run_panel.is_running) {
            run_panel.setContractStage(0);
            run_panel.setIsRunning(false);
            ui?.setAccountSwitcherDisabledMessage?.();
        }
    };
    const buyAndWait = async (sym: string, s: Strat, amount: number): Promise<number> => {
        const k = contractOf(s);
        const p = (
            await send({
                proposal: 1, amount, basis: 'stake', contract_type: k.type, currency: cur, duration: k.dur,
                duration_unit: 't', underlying_symbol: sym, ...(k.barrier !== undefined ? { barrier: k.barrier } : {}),
            })
        ).proposal;
        const b = (await send({ buy: p.id, price: p.ask_price })).buy;
        journal.onLogSuccess({ log_type: LogTypes.PURCHASE, extra: { transaction_id: b.transaction_id } });
        run_panel.setContractStage(4);
        for (let i = 0; i < 80; i += 1) {
            await wait(900);
            if (!live.current) return 0;
            try {
                const oc = (await send({ proposal_open_contract: 1, contract_id: b.contract_id })).proposal_open_contract;
                if (!oc) continue;
                emit({ ...oc, id: oc.contract_id, underlying: sym });
                if (oc.is_sold) {
                    const profit = Number(oc.profit);
                    journal.onLogSuccess({ log_type: profit > 0 ? LogTypes.PROFIT : LogTypes.LOST, extra: { currency: cur, profit } });
                    return profit;
                }
            } catch {
                /* keep polling */
            }
        }
        return 0;
    };

    tickFn.current = async (sym: string) => {
        if (!live.current || busy.current) return;
        const c = cfg.current;
        const dt = data.current[sym];
        if (!dt) return;
        let chosen: Strat | null = null;
        const lf = lossFor.current;
        if (lf && c.tmode === 'continuous') {
            // after a loss keep trading straight away, on the market that lost
            if (lf.sym !== sym) return;
            chosen = c.recOn ? c.rec : lf.s;
        } else {
            const list = lf && c.recOn ? [c.rec] : c.strats;
            chosen = list.find(s => hit(s, dt.d, dt.p)) || null;
        }
        if (!chosen) return;
        busy.current = true;
        try {
            const base = num(c.stake, 1);
            const amt = stakeNow.current || base;
            const bal = Number(String(client.balance).replace(/,/g, ''));
            if (Number.isFinite(bal) && amt > bal) return endRun(`Stake ${amt.toFixed(2)} is more than your balance (${client.balance}).`);
            setStatus(['Trading', `${nameOf(sym)}: ${preview(chosen)}`]);
            const profit = await buyAndWait(sym, chosen, amt);
            if (!live.current) return;
            errs.current = 0;
            plRef.current = Number((plRef.current + profit).toFixed(2));
            setPl(plRef.current);
            if (profit < 0) {
                lossFor.current = { sym, s: chosen };
                stakeNow.current = Number(Math.min(amt * Math.max(1, num(c.mult, 1)), 5000).toFixed(2));
            } else {
                lossFor.current = null;
                stakeNow.current = base;
            }
            setNextStake(stakeNow.current);
            if (plRef.current >= num(c.tp, 100)) return endRun(`Target profit reached (+${plRef.current.toFixed(2)}).`);
            if (plRef.current <= -num(c.sl, 100)) return endRun(`Stop loss reached (${plRef.current.toFixed(2)}).`);
            setStatus(['Scanning', 'Waiting for a strategy signal']);
        } catch (e: any) {
            errs.current += 1;
            const m = emsg(e) || 'The trade could not be placed.';
            setNote(m);
            try {
                journal.onError(m);
            } catch {
                /* ignore */
            }
            if (errs.current >= 3) endRun('Too many errors. Stopped.');
        } finally {
            busy.current = false;
        }
    };

    const execute = () => {
        setNote('');
        if (!logged) return setNote('Please log in first.');
        const c = cfg.current;
        if (!(num(c.stake, 0) >= 0.35)) return setNote('Stake must be at least 0.35.');
        if (!selected.length) return setNote('Select at least one market.');
        if (live.current || run_panel.is_running) return setNote('Already running. Stop it with the Stop button first.');
        plRef.current = 0;
        setPl(0);
        stakeNow.current = num(c.stake, 1);
        setNextStake(stakeNow.current);
        lossFor.current = null;
        errs.current = 0;
        runInAction(() => {
            run_panel.run_id = `run-${Date.now()}`;
            run_panel.setIsRunning(true);
            run_panel.toggleDrawer(true);
            run_panel.setActiveTabIndex?.(1);
            run_panel.setContractStage(1);
            run_panel.setShowBotStopMessage?.(false);
            summary_card.clear();
        });
        ui?.setAccountSwitcherDisabledMessage?.('Account switching is disabled while the bot is running. Please stop it first.');
        live.current = true;
        setRunning(true);
        setStatus(['Scanning', 'Waiting for a strategy signal']);
    };

    // the site's own Stop button turns is_running off: stop with it
    const rpRunning = run_panel.is_running;
    useEffect(() => {
        if (!rpRunning && live.current) {
            live.current = false;
            setRunning(false);
            setStatus(['Stopped', 'Stopped']);
        }
    }, [rpRunning]);
    useEffect(
        () => () => {
            if (live.current) {
                live.current = false;
                if (run_panel.is_running) {
                    run_panel.setContractStage(0);
                    run_panel.setIsRunning(false);
                    ui?.setAccountSwitcherDisabledMessage?.();
                }
            }
            if (timer.current) clearTimeout(timer.current);
        },
        // eslint-disable-next-line react-hooks/exhaustive-deps
        []
    );

    const chips = (sym: string, kind: 'd' | 'm') => {
        const dt = data.current[sym];
        const out: { t: string; c: string }[] = [];
        for (let i = 8; i >= 1; i -= 1) {
            if (!dt) {
                out.push({ t: '--', c: '' });
            } else if (kind === 'd') {
                const v = dt.d[dt.d.length - i];
                out.push({ t: v === undefined ? '--' : String(v), c: '' });
            } else {
                const a = dt.p[dt.p.length - i];
                const b = dt.p[dt.p.length - i - 1];
                out.push(a === undefined || b === undefined ? { t: '--', c: '' } : a > b ? { t: '▲', c: 'up' } : a < b ? { t: '▼', c: 'dn' } : { t: '•', c: '' });
            }
        }
        return out;
    };
    const setStrat = (i: number, n: Strat) => setStrats(strats.map((x, k) => (k === i ? n : x)));
    const toggleWatch = (id: string) => setWatch(w => (w.includes(id) ? w.filter(x => x !== id) : [...w, id]));
    const togglePick = (id: string) => setPicked(p => (p.includes(id) ? p.filter(x => x !== id) : [...p, id]));

    return (
        <div className='dt-tool pl'>
            <div className='pl-head'>
                <h2>
                    PRO <em>LITE</em>
                </h2>
                <p>
                    A Multi-Strategy Trading Bot that allows you to execute upto 5 Strategies at Once. Example: <code>If the last 4 digits are ODD, trade EVEN</code>.
                </p>
            </div>

            <div className='pl-card'>
                <label className='pl-f'>
                    <span>STAKE ( {cur} )</span>
                    <input disabled={running} inputMode='decimal' value={stake} onChange={e => setStake(dec(e.target.value))} />
                </label>
                <label className='pl-f'>
                    <span>TARGET PROFIT</span>
                    <input disabled={running} inputMode='decimal' value={tp} onChange={e => setTp(dec(e.target.value))} />
                </label>
                <label className='pl-f'>
                    <span>STOP LOSS</span>
                    <input disabled={running} inputMode='decimal' value={sl} onChange={e => setSl(dec(e.target.value))} />
                </label>
                <label className='pl-f'>
                    <span>MARTINGALE</span>
                    <input disabled={running} inputMode='decimal' value={mult} onChange={e => setMult(dec(e.target.value))} />
                </label>
                <label className='pl-f'>
                    <span>TRADING MODE</span>
                    <select disabled={running} value={tmode} onChange={e => setTmode(e.target.value)}>
                        <option value='continuous'>Trade continuously when there is a loss</option>
                        <option value='signal'>Wait for a signal after a loss</option>
                    </select>
                </label>
            </div>

            <div className='pl-build'>
                <div className='pl-build__h'>
                    <b>STRATEGY BUILDER {strats.length}/5</b>
                    <button type='button' className='pl-shape' onClick={() => setShape(shape === 'Circles' ? 'Squares' : 'Circles')}>{shape}</button>
                    <button type='button' className='pl-add' disabled={running || strats.length >= 5} onClick={() => setStrats([...strats, newStrat()])}>+ ADD STRATEGY</button>
                </div>
                {strats.map((s, i) => (
                    <div className='pl-st' key={i}>
                        <div className='pl-st__top'>
                            <b>STRATEGY {i + 1}</b>
                            <i>{isMoves(s.cond) ? 'CHECKS LAST MOVES' : 'CHECKS LAST DIGITS'}</i>
                            {strats.length > 1 && (
                                <button type='button' disabled={running} onClick={() => setStrats(strats.filter((_, k) => k !== i))}>REMOVE</button>
                            )}
                        </div>
                        <Editor s={s} set={n => setStrat(i, n)} tag='main' />
                    </div>
                ))}
            </div>

            <div className={`pl-rec${recOn ? ' on' : ''}`}>
                <div className='pl-rec__h'>
                    <div>
                        <b>RECOVERY MODE</b>
                        <span>To be used after losing main trade.</span>
                    </div>
                    <button type='button' className='pl-sw' disabled={running} onClick={() => setRecOn(!recOn)} aria-label='Recovery mode'>
                        <i />
                    </button>
                </div>
                {recOn && (
                    <div className='pl-st'>
                        <div className='pl-st__top'>
                            <b>RECOVERY STRATEGY</b>
                            <i>{isMoves(rec.cond) ? 'CHECKS LAST MOVES' : 'CHECKS LAST DIGITS'}</i>
                        </div>
                        <Editor s={rec} set={setRec} tag='rec' />
                    </div>
                )}
            </div>

            <div className='pl-card pl-mk'>
                <div className='pl-mk__h'>
                    <b>MARKETS</b>
                    <em>{selected.length} selected</em>
                </div>
                <p>Select market(s) to Execute your Strategies on.</p>
                <div className='pl-mk__tabs'>
                    <button type='button' disabled={running} className={mset === '1s' ? 'on' : ''} onClick={() => setMset('1s')}>1s Markets</button>
                    <button type='button' disabled={running} className={mset === 'all' ? 'on' : ''} onClick={() => setMset('all')}>All Markets</button>
                    <button type='button' disabled={running} className={mset === 'choose' ? 'on' : ''} onClick={() => setMset('choose')}>Choose Market</button>
                </div>
                <div className='pl-mk__chips'>
                    {(mset === 'choose' ? ALL : mset === 'all' ? ALL : ONES).map(([id, nm]) => (
                        <button
                            type='button'
                            key={id}
                            disabled={running || mset !== 'choose'}
                            className={selected.includes(id) ? 'on' : ''}
                            onClick={() => togglePick(id)}
                        >
                            {nm}
                        </button>
                    ))}
                </div>
            </div>

            {selected.map(id => (
                <div className='pl-m' key={id}>
                    <div className='pl-m__h'>
                        <b>{nameOf(id)}</b>
                        <button type='button' className={watching.includes(id) ? 'on' : ''} disabled={running} onClick={() => toggleWatch(id)}>
                            {watching.includes(id) ? 'LIVE' : 'SCAN'}
                        </button>
                    </div>
                    <div className='pl-m__r'>
                        <span>DIGITS</span>
                        <div className={`pl-chips ${shape === 'Circles' ? 'round' : ''}`}>
                            {chips(id, 'd').map((c, i) => (
                                <u key={i}>{c.t}</u>
                            ))}
                        </div>
                    </div>
                    <div className='pl-m__r'>
                        <span>RISE / FALL</span>
                        <div className={`pl-chips ${shape === 'Circles' ? 'round' : ''}`}>
                            {chips(id, 'm').map((c, i) => (
                                <u key={i} className={c.c}>{c.t}</u>
                            ))}
                        </div>
                    </div>
                </div>
            ))}

            <div className='pl-stat pl-stat--blue'>
                <small>STATUS</small>
                <b>{status[0]}</b>
                <span>{status[1]}</span>
            </div>
            <div className='pl-stat'>
                <small>SESSION P/L</small>
                <b className={pl < 0 ? 'neg' : pl > 0 ? 'pos' : ''}>{pl >= 0 ? '+' : ''}{pl.toFixed(2)} {cur}</b>
            </div>
            <div className='pl-stat'>
                <small>NEXT STAKE</small>
                <b>{nextStake.toFixed(2)} {cur}</b>
            </div>
            {note && <p className='pl-note'>{note}</p>}
            <button type='button' className='pl-go' disabled={running} onClick={execute}>
                {running ? 'EXECUTING...' : logged ? 'EXECUTE' : 'LOG IN TO EXECUTE'}
            </button>
        </div>
    );
});

export default ProLite;
