import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { runInAction } from 'mobx';
import { observer } from 'mobx-react-lite';
import { WS_SERVERS } from '@/components/shared/utils/config/config';
import { api_base, LogTypes } from '@/external/bot-skeleton';
import { useStore } from '@/hooks/useStore';
import './lv-bot.scss';
import './auto-printer.scss';

type Sym = { id: string; name: string; group: string };
const SYMS: Sym[] = [
    ...[['R_10', '10'], ['R_25', '25'], ['R_50', '50'], ['R_75', '75'], ['R_100', '100']].map(
        ([id, n]) => ({ id, name: `Volatility ${n} Index`, group: 'vol' })
    ),
    ...[['1HZ10V', '10'], ['1HZ25V', '25'], ['1HZ50V', '50'], ['1HZ75V', '75'], ['1HZ100V', '100'], ['1HZ150V', '150'], ['1HZ200V', '200'], ['1HZ250V', '250'], ['1HZ300V', '300']].map(
        ([id, n]) => ({ id, name: `Volatility ${n} (1s) Index`, group: 'vol1s' })
    ),
];
const GROUPS: [string, string][] = [['all', 'All Volatility'], ['vol', 'Volatility'], ['vol1s', 'Volatility (1s)']];
const STRATS: [string, string][] = [['eo', 'Even / Odd reversal'], ['ou', 'Over / Under reversal']];
const SIDES: [string, string][] = [['even', 'Even'], ['odd', 'Odd'], ['both', 'Both (either side)']];
const CONTRACTS: [string, string][] = [
    ...[1, 2, 3, 4, 5, 6, 7, 8].map(b => [`O${b}`, `Over ${b}`] as [string, string]),
    ...[2, 3, 4, 5, 6, 7, 8].map(b => [`U${b}`, `Under ${b}`] as [string, string]),
];
const MIN_SIGNALS = 3; // a market needs at least this many past signals to be picked
const DAY_KEY = 'dt_printer_day';

type Rule = { type: string; barrier?: string; bad: (d: number) => boolean; trig: (d: number) => boolean; badName: string };
type Strat = { rules: Rule[]; need: number };
const today = () => new Date().toLocaleDateString('en-CA');
const readDay = (): number => {
    try {
        const v = JSON.parse(localStorage.getItem(DAY_KEY) || 'null');
        return v && v.d === today() ? Number(v.pl) || 0 : 0;
    } catch {
        return 0;
    }
};
const saveDay = (pl: number) => {
    try {
        localStorage.setItem(DAY_KEY, JSON.stringify({ d: today(), pl }));
    } catch {
        /* ignore */
    }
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
const digs = (v: string) => v.replace(/[^0-9]/g, '');
const int = (v: string, d = 1) => (Number.isFinite(parseInt(v, 10)) ? parseInt(v, 10) : d);

const EVEN: Rule = { type: 'DIGITEVEN', bad: d => d % 2 === 1, trig: d => d % 2 === 0, badName: 'Odd' };
const ODD: Rule = { type: 'DIGITODD', bad: d => d % 2 === 0, trig: d => d % 2 === 1, badName: 'Even' };

const buildStrat = (strat: string, side: string, contract: string, need: number): Strat => {
    if (strat === 'eo') return { need, rules: side === 'even' ? [EVEN] : side === 'odd' ? [ODD] : [EVEN, ODD] };
    const b = Number(contract.slice(1));
    if (contract[0] === 'O') {
        return { need, rules: [{ type: 'DIGITOVER', barrier: String(b), bad: d => d < b, trig: d => d > b, badName: `low (below ${b})` }] };
    }
    return { need, rules: [{ type: 'DIGITUNDER', barrier: String(b), bad: d => d > b, trig: d => d < b, badName: `high (above ${b})` }] };
};

// does the digit at index `end` fire a rule? (it is a trigger digit, and the N digits before it were all "bad")
const fire = (st: Strat, d: number[], end: number): Rule | null => {
    if (end < st.need) return null;
    for (const r of st.rules) {
        if (!r.trig(d[end])) continue;
        let ok = true;
        for (let k = 1; k <= st.need; k += 1) {
            if (!r.bad(d[end - k])) {
                ok = false;
                break;
            }
        }
        if (ok) return r;
    }
    return null;
};
// how many "bad" digits are waiting right now (for the status line)
const waiting = (st: Strat, d: number[]): { run: number; name: string } => {
    let best = { run: 0, name: st.rules[0].badName };
    for (const r of st.rules) {
        let run = 0;
        for (let i = d.length - 1; i >= 0 && r.bad(d[i]); i -= 1) run += 1;
        if (run >= best.run) best = { run, name: r.badName };
    }
    return best;
};
// replay the last ticks: how often the signal fired and how often the next digit won
const backtest = (st: Strat, d: number[]) => {
    let n = 0;
    let w = 0;
    for (let i = st.need; i < d.length - 1; i += 1) {
        const r = fire(st, d, i);
        if (r) {
            n += 1;
            if (r.trig(d[i + 1])) w += 1;
        }
    }
    return { n, rate: n ? (w / n) * 100 : 0 };
};

const AutoPrinter = observer(() => {
    const { client, run_panel, journal, summary_card, transactions, ui } = useStore();
    const [group, setGroup] = useState('all');
    const [strat, setStrat] = useState('eo');
    const [side, setSide] = useState('both');
    const [contract, setContract] = useState('O2');
    const [stake, setStake] = useState('0.5');
    const [dur, setDur] = useState('1');
    const [mult, setMult] = useState('2');
    const [maxLoss, setMaxLoss] = useState('3');
    const [tp, setTp] = useState('5');
    const [sl, setSl] = useState('10');
    const [streak, setStreak] = useState('4');
    const [banner, setBanner] = useState<{ head: string; line: string } | null>(null);
    const [note, setNote] = useState('');
    const [dayPl, setDayPl] = useState(readDay());
    const [running, setRunning] = useState(false);

    const live = useRef(false);
    const busy = useRef(false);
    const phase = useRef<'scan' | 'trade'>('scan');
    const sym = useRef<Sym>(SYMS[0]);
    const digitsRef = useRef<number[]>([]);
    const pip = useRef(2);
    const stakeNow = useRef(0);
    const losses = useRef(0);
    const errs = useRef(0);
    const lastScan = useRef(0);
    const found = useRef({ rate: 0, n: 0 });
    const bad = useRef<Set<string>>(new Set());
    const wsRef = useRef<WebSocket | null>(null);
    const dayRef = useRef(0);
    const cfg = useRef({ group, strat, side, contract, stake, dur, mult, maxLoss, tp, sl, streak });
    cfg.current = { group, strat, side, contract, stake, dur, mult, maxLoss, tp, sl, streak };
    const tickFn = useRef<() => void>(() => undefined);

    const logged = !!client.is_logged_in;
    const cur = client.currency || 'USD';
    const stratNow = () => {
        const c = cfg.current;
        return buildStrat(c.strat, c.side, c.contract, Math.max(1, int(c.streak, 2)));
    };

    const emit = (c: any) => {
        transactions.onBotContractEvent(c);
        summary_card.onBotContractEvent(c);
        run_panel.onBotContractEvent(c);
    };

    const closeWs = () => {
        try {
            wsRef.current?.close();
        } catch {
            /* ignore */
        }
        wsRef.current = null;
    };
    const openWs = (s: Sym, d: number[]) => {
        closeWs();
        digitsRef.current = d;
        const ws = new WebSocket(WS_SERVERS.PRODUCTION.replace(/^http/, 'ws'));
        wsRef.current = ws;
        const dg = (q: number) => Number(q.toFixed(pip.current).slice(-1));
        ws.onopen = () => ws.send(JSON.stringify({ ticks_history: s.id, count: 1000, end: 'latest', style: 'ticks' }));
        ws.onmessage = e => {
            const m = JSON.parse(e.data);
            if (m.error) return;
            if (m.history) {
                pip.current = m.pip_size ?? 2;
                digitsRef.current = m.history.prices.map(Number).map(dg);
                ws.send(JSON.stringify({ ticks: s.id, subscribe: 1 }));
            } else if (m.tick) {
                pip.current = m.tick.pip_size ?? pip.current;
                digitsRef.current = [...digitsRef.current, dg(Number(m.tick.quote))].slice(-1000);
                tickFn.current();
            }
        };
    };

    // ---- scan every allowed market: replay the last 1000 ticks and keep the best signal record ----
    const allowed = () => SYMS.filter(s => (cfg.current.group === 'all' || s.group === cfg.current.group) && !bad.current.has(s.id));
    const scanOnce = () =>
        new Promise<{ s: Sym; rate: number; n: number; d: number[] } | null>(resolve => {
            const list = allowed();
            if (!list.length) return resolve(null);
            const ws = new WebSocket(WS_SERVERS.PRODUCTION.replace(/^http/, 'ws'));
            const got: Record<string, number[]> = {};
            let over = false;
            const finish = () => {
                if (over) return;
                over = true;
                try {
                    ws.close();
                } catch {
                    /* ignore */
                }
                const st = stratNow();
                let best: { s: Sym; rate: number; n: number; d: number[] } | null = null;
                for (const s of list) {
                    const d = got[s.id];
                    if (!d) continue;
                    const b = backtest(st, d);
                    if (b.n < MIN_SIGNALS) continue;
                    // small-sample safe score: (wins + 2) / (signals + 4)
                    const score = ((b.rate / 100) * b.n + 2) / (b.n + 4);
                    const cur2 = best ? ((best.rate / 100) * best.n + 2) / (best.n + 4) : -1;
                    if (score > cur2) best = { s, rate: b.rate, n: b.n, d };
                }
                resolve(best);
            };
            const timer = setTimeout(finish, 7000);
            ws.onopen = () => list.forEach(s => ws.send(JSON.stringify({ ticks_history: s.id, count: 1000, end: 'latest', style: 'ticks' })));
            ws.onmessage = e => {
                const m = JSON.parse(e.data);
                if (!m.history) return;
                const id = m.echo_req?.ticks_history;
                const ps = m.pip_size ?? 2;
                got[id] = m.history.prices.map((q: any) => Number(Number(q).toFixed(ps).slice(-1)));
                if (Object.keys(got).length >= list.length) {
                    clearTimeout(timer);
                    finish();
                }
            };
            ws.onerror = () => {
                clearTimeout(timer);
                finish();
            };
        });

    const endRun = (why?: string) => {
        live.current = false;
        setRunning(false);
        setBanner(null);
        closeWs();
        if (why) setNote(why);
        if (run_panel.is_running) {
            run_panel.setContractStage(0);
            run_panel.setIsRunning(false);
            ui?.setAccountSwitcherDisabledMessage?.();
        }
    };

    const findLoop = async () => {
        phase.current = 'scan';
        closeWs();
        setBanner({ head: 'Scanning markets', line: 'Looking for the best market for this strategy' });
        while (live.current && phase.current === 'scan') {
            const r = await scanOnce();
            if (!live.current) return;
            if (r) {
                sym.current = r.s;
                found.current = { rate: r.rate, n: r.n };
                lastScan.current = Date.now();
                setBanner({ head: 'Suitable Market Found', line: `${r.s.name} (${r.rate.toFixed(1)}% on ${r.n} recent signals)` });
                openWs(r.s, r.d);
                phase.current = 'trade';
                return;
            }
            setBanner({ head: 'Scanning markets', line: 'No market has enough signals yet. Try a shorter streak.' });
            await wait(4000);
        }
    };

    // ---- one trade ----
    const trade = async (r: Rule, amount: number, ticks: number): Promise<number> => {
        const s = sym.current;
        const req: Record<string, unknown> = {
            proposal: 1, amount, basis: 'stake', contract_type: r.type, currency: cur,
            duration: ticks, duration_unit: 't', underlying_symbol: s.id,
            ...(r.barrier !== undefined ? { barrier: r.barrier } : {}),
        };
        const p = (await send(req)).proposal;
        const b = (await send({ buy: p.id, price: p.ask_price })).buy;
        journal.onLogSuccess({ log_type: LogTypes.PURCHASE, extra: { transaction_id: b.transaction_id } });
        run_panel.setContractStage(4);
        for (let i = 0; i < 80; i += 1) {
            await wait(900);
            if (!live.current) return 0;
            try {
                const oc = (await send({ proposal_open_contract: 1, contract_id: b.contract_id })).proposal_open_contract;
                if (!oc) continue;
                emit({ ...oc, id: oc.contract_id, underlying: s.id });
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

    tickFn.current = async () => {
        if (!live.current || busy.current || phase.current !== 'trade') return;
        const c = cfg.current;
        const st = stratNow();
        const d = digitsRef.current;
        if (d.length < st.need + 2) return;
        const rule = fire(st, d, d.length - 1);
        if (!rule) {
            const w = waiting(st, d);
            setBanner({ head: 'Suitable Market Found', line: `${sym.current.name} · waiting: ${Math.min(w.run, st.need)}/${st.need} ${w.name}` });
            if (Date.now() - lastScan.current > 600000) findLoop(); // refresh the best market every 10 minutes
            return;
        }
        busy.current = true;
        try {
            const base = num(c.stake, 0.5);
            const amt = stakeNow.current || base;
            const bal = Number(String(client.balance).replace(/,/g, ''));
            if (Number.isFinite(bal) && amt > bal) {
                endRun(`Stake ${amt.toFixed(2)} is more than your balance (${client.balance}).`);
                return;
            }
            setBanner({ head: 'Entry found', line: `${sym.current.name} · ${rule.type.replace('DIGIT', '')}${rule.barrier ? ` ${rule.barrier}` : ''}` });
            const profit = await trade(rule, amt, Math.max(1, int(c.dur)));
            if (!live.current) return;
            errs.current = 0;
            dayRef.current = Number((dayRef.current + profit).toFixed(2));
            setDayPl(dayRef.current);
            saveDay(dayRef.current);
            if (profit < 0) {
                losses.current += 1;
                stakeNow.current = Number(Math.min(amt * Math.max(1, num(c.mult, 1)), 5000).toFixed(2));
            } else {
                losses.current = 0;
                stakeNow.current = base;
            }
            if (dayRef.current >= num(c.tp, 5)) return endRun(`Daily profit target reached (+${dayRef.current.toFixed(2)}). Bot stopped.`);
            if (dayRef.current <= -num(c.sl, 10)) return endRun(`Daily loss limit reached (${dayRef.current.toFixed(2)}). Bot stopped.`);
            if (losses.current >= int(c.maxLoss, 3)) return endRun(`${losses.current} losses in a row. Bot stopped to protect your balance.`);
        } catch (e: any) {
            errs.current += 1;
            const m = emsg(e) || 'The trade could not be placed.';
            setNote(m);
            try {
                journal.onError(m);
            } catch {
                /* ignore */
            }
            bad.current.add(sym.current.id);
            if (errs.current >= 4) endRun('Too many errors. Bot stopped.');
            else findLoop();
        } finally {
            busy.current = false;
        }
    };

    const start = () => {
        setNote('');
        if (!logged) return setNote('Please log in first.');
        const c = cfg.current;
        if (!(num(c.stake, 0) >= 0.35)) return setNote('Stake must be at least 0.35.');
        if (!(num(c.tp, 0) > 0) || !(num(c.sl, 0) > 0)) return setNote('Set a daily profit target and a daily loss limit.');
        if (!(int(c.streak, 0) >= 1)) return setNote('Wait-for streak must be at least 1.');
        if (live.current || run_panel.is_running) return setNote('Already running. Stop it with the Stop button first.');
        dayRef.current = readDay();
        setDayPl(dayRef.current);
        if (dayRef.current >= num(c.tp, 5)) return setNote('Today\'s profit target is already reached. Try again tomorrow or raise the target.');
        if (dayRef.current <= -num(c.sl, 10)) return setNote('Today\'s loss limit is already reached. Try again tomorrow or raise the limit.');
        bad.current = new Set();
        losses.current = 0;
        errs.current = 0;
        stakeNow.current = num(c.stake, 0.5);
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
        findLoop();
    };

    // the site's own Stop button turns is_running off: stop the printer with it
    const rpRunning = run_panel.is_running;
    useEffect(() => {
        if (!rpRunning && live.current) {
            live.current = false;
            setRunning(false);
            setBanner(null);
            closeWs();
        }
    }, [rpRunning]);
    useEffect(
        () => () => {
            closeWs();
            if (live.current) {
                live.current = false;
                if (run_panel.is_running) {
                    run_panel.setContractStage(0);
                    run_panel.setIsRunning(false);
                    ui?.setAccountSwitcherDisabledMessage?.();
                }
            }
        },
        // eslint-disable-next-line react-hooks/exhaustive-deps
        []
    );

    const toast =
        running && banner
            ? createPortal(
                  <div className='ap-toast'>
                      <b>{banner.head}</b>
                      <span>{banner.line}</span>
                  </div>,
                  document.body
              )
            : null;

    return (
        <div className='dt-tool lv apx'>
            {toast}
            <div className='lv-card'>
                <div className='lv-grid'>
                    <label>
                        Strategy
                        <select
                            disabled={running}
                            value={strat}
                            onChange={e => {
                                setStrat(e.target.value);
                                setStreak(e.target.value === 'eo' ? '4' : '2');
                            }}
                        >
                            {STRATS.map(([k, v]) => (
                                <option key={k} value={k}>{v}</option>
                            ))}
                        </select>
                    </label>
                    <label>
                        Markets
                        <select disabled={running} value={group} onChange={e => setGroup(e.target.value)}>
                            {GROUPS.map(([k, v]) => (
                                <option key={k} value={k}>{v}</option>
                            ))}
                        </select>
                    </label>
                    {strat === 'eo' ? (
                        <label>
                            Trade
                            <select disabled={running} value={side} onChange={e => setSide(e.target.value)}>
                                {SIDES.map(([k, v]) => (
                                    <option key={k} value={k}>{v}</option>
                                ))}
                            </select>
                        </label>
                    ) : (
                        <label>
                            Contract
                            <select disabled={running} value={contract} onChange={e => setContract(e.target.value)}>
                                {CONTRACTS.map(([k, v]) => (
                                    <option key={k} value={k}>{v}</option>
                                ))}
                            </select>
                        </label>
                    )}
                    <label>
                        Wait for (digits in a row)
                        <input disabled={running} inputMode='numeric' value={streak} onChange={e => setStreak(digs(e.target.value))} />
                    </label>
                    <label>
                        Stake
                        <input disabled={running} inputMode='decimal' value={stake} onChange={e => setStake(dec(e.target.value))} />
                    </label>
                    <label>
                        Duration (ticks)
                        <input disabled={running} inputMode='numeric' value={dur} onChange={e => setDur(digs(e.target.value))} />
                    </label>
                    <label>
                        Martingale
                        <input disabled={running} inputMode='decimal' value={mult} onChange={e => setMult(dec(e.target.value))} />
                    </label>
                    <label>
                        Max consecutive losses
                        <input disabled={running} inputMode='numeric' value={maxLoss} onChange={e => setMaxLoss(digs(e.target.value))} />
                    </label>
                    <label className='lv-blue'>
                        Daily profit target
                        <input disabled={running} inputMode='decimal' value={tp} onChange={e => setTp(dec(e.target.value))} />
                    </label>
                    <label className='lv-blue'>
                        Daily loss limit
                        <input disabled={running} inputMode='decimal' value={sl} onChange={e => setSl(dec(e.target.value))} />
                    </label>
                </div>
                {strat === 'eo' && (
                    <p className='lv-pl' style={{ fontSize: 12, margin: '10px 0 0' }}>
                        {(() => {
                            const n = Math.max(1, int(streak, 4));
                            const e = 'E'.repeat(n);
                            const o = 'O'.repeat(n);
                            const parts: string[] = [];
                            if (side !== 'even') parts.push(`${n} Even then 1 Odd (${e}O) → trades Odd`);
                            if (side !== 'odd') parts.push(`${n} Odd then 1 Even (${o}E) → trades Even`);
                            return `Waits for ${parts.join('  ·  ')}`;
                        })()}
                    </p>
                )}
                <button type='button' className='lv-run ap-scan' disabled={running} onClick={start}>
                    Scan for best market
                </button>
            </div>

            {running && banner && (
                <div className='lv-card'>
                    <div className='lv-status on'>{banner.head}: {banner.line}</div>
                </div>
            )}

            <p className='lv-pl'>
                Today: <b style={{ color: dayPl >= 0 ? '#15803d' : '#b91c1c' }}>{dayPl >= 0 ? '+' : ''}{dayPl.toFixed(2)} {cur}</b>
            </p>
            {note && <p className='lv-pl' style={{ color: '#b91c1c' }}>{note}</p>}
        </div>
    );
});

export default AutoPrinter;
