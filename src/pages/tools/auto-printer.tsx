import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { runInAction } from 'mobx';
import { observer } from 'mobx-react-lite';
import { WS_SERVERS } from '@/components/shared/utils/config/config';
import { api_base, LogTypes } from '@/external/bot-skeleton';
import { useStore } from '@/hooks/useStore';
import './auto-printer.scss';

type Sym = { id: string; name: string; group: string; digits: boolean };
const SYMS: Sym[] = [
    ...[['R_10', '10'], ['R_25', '25'], ['R_50', '50'], ['R_75', '75'], ['R_100', '100']].map(
        ([id, n]) => ({ id, name: `Volatility ${n} Index`, group: 'vol', digits: true })
    ),
    ...[['1HZ10V', '10'], ['1HZ25V', '25'], ['1HZ50V', '50'], ['1HZ75V', '75'], ['1HZ100V', '100'], ['1HZ150V', '150'], ['1HZ200V', '200'], ['1HZ250V', '250'], ['1HZ300V', '300']].map(
        ([id, n]) => ({ id, name: `Volatility ${n} (1s) Index`, group: 'vol1s', digits: true })
    ),
    { id: 'CRASH300N', name: 'Crash 300 Index', group: 'cb', digits: false },
    { id: 'CRASH500', name: 'Crash 500 Index', group: 'cb', digits: false },
    { id: 'CRASH1000', name: 'Crash 1000 Index', group: 'cb', digits: false },
    { id: 'BOOM300N', name: 'Boom 300 Index', group: 'cb', digits: false },
    { id: 'BOOM500', name: 'Boom 500 Index', group: 'cb', digits: false },
    { id: 'BOOM1000', name: 'Boom 1000 Index', group: 'cb', digits: false },
    { id: 'stpRNG', name: 'Step Index', group: 'step', digits: false },
    { id: 'stpRNG2', name: 'Step 200 Index', group: 'step', digits: false },
    { id: 'stpRNG3', name: 'Step 300 Index', group: 'step', digits: false },
    { id: 'stpRNG4', name: 'Step 400 Index', group: 'step', digits: false },
    { id: 'stpRNG5', name: 'Step 500 Index', group: 'step', digits: false },
    { id: 'JD10', name: 'Jump 10 Index', group: 'jump', digits: false },
    { id: 'JD25', name: 'Jump 25 Index', group: 'jump', digits: false },
    { id: 'JD50', name: 'Jump 50 Index', group: 'jump', digits: false },
    { id: 'JD75', name: 'Jump 75 Index', group: 'jump', digits: false },
    { id: 'JD100', name: 'Jump 100 Index', group: 'jump', digits: false },
];
const GROUPS: [string, string][] = [
    ['all', 'All markets'], ['vol', 'Volatility'], ['vol1s', 'Volatility (1s)'], ['cb', 'Crash / Boom'], ['step', 'Step'], ['jump', 'Jump'],
];
const MODES: [string, string][] = [
    ['auto', 'Auto (AI picks)'], ['differs', 'Digit Differs'], ['matches', 'Digit Matches'], ['overunder', 'Digit Over/Under'], ['evenodd', 'Even/Odd'], ['risefall', 'Rise/Fall'],
];
const MIN_CONF = 85; // the bot never trades below this
const WINDOW = 100;
const DAY_KEY = 'dt_printer_day';

type Cand = { type: string; barrier?: string; conf: number; ok: boolean; dur: number };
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

// every contract the AI may consider on this market, with a recent-frequency confidence
const cands = (mode: string, sym: Sym, digits: number[], prices: number[], streak: number, dur: number): Cand[] => {
    const out: Cand[] = [];
    const k = Math.max(1, streak);
    const useDigits = sym.digits && ['auto', 'differs', 'matches', 'overunder', 'evenodd'].includes(mode);
    if (useDigits) {
        const d = digits.slice(-WINDOW);
        const t = d.length;
        if (t < 50) return out;
        const tail = digits.slice(-k);
        const all = (f: (x: number) => boolean) => tail.length >= k && tail.every(f);
        const share = (f: (x: number) => boolean) => (d.filter(f).length / t) * 100;
        const dd = Math.max(1, dur);
        if (mode === 'auto' || mode === 'differs') {
            for (let n = 0; n < 10; n += 1) out.push({ type: 'DIGITDIFF', barrier: String(n), conf: 100 - share(x => x === n), ok: all(x => x !== n), dur: dd });
        }
        if (mode === 'matches') {
            for (let n = 0; n < 10; n += 1) out.push({ type: 'DIGITMATCH', barrier: String(n), conf: share(x => x === n), ok: digits[digits.length - 1] === n, dur: dd });
        }
        if (mode === 'auto' || mode === 'overunder') {
            [1, 2].forEach(b => out.push({ type: 'DIGITOVER', barrier: String(b), conf: share(x => x > b), ok: all(x => x > b), dur: dd }));
            [7, 8].forEach(b => out.push({ type: 'DIGITUNDER', barrier: String(b), conf: share(x => x < b), ok: all(x => x < b), dur: dd }));
        }
        if (mode === 'evenodd') {
            out.push({ type: 'DIGITEVEN', conf: share(x => x % 2 === 0), ok: all(x => x % 2 === 0), dur: dd });
            out.push({ type: 'DIGITODD', conf: share(x => x % 2 === 1), ok: all(x => x % 2 === 1), dur: dd });
        }
    }
    if (mode === 'risefall' || (mode === 'auto' && !sym.digits)) {
        const p = prices.slice(-51);
        if (p.length < 30) return out;
        let up = 0;
        let dn = 0;
        for (let i = 1; i < p.length; i += 1) {
            if (p[i] > p[i - 1]) up += 1;
            else if (p[i] < p[i - 1]) dn += 1;
        }
        const t = up + dn || 1;
        const mv = p.slice(-(k + 1));
        const ups = mv.length > k && mv.every((x, i) => i === 0 || x > mv[i - 1]);
        const dns = mv.length > k && mv.every((x, i) => i === 0 || x < mv[i - 1]);
        const rd = Math.max(5, dur); // Rise/Fall needs at least 5 ticks
        out.push({ type: 'CALL', conf: (up / t) * 100, ok: ups, dur: rd });
        out.push({ type: 'PUT', conf: (dn / t) * 100, ok: dns, dur: rd });
    }
    return out;
};
const topOf = (list: Cand[]): Cand | null => {
    let b: Cand | null = null;
    for (const c of list) if (!b || c.conf > b.conf) b = c;
    return b;
};

const AutoPrinter = observer(() => {
    const { client, run_panel, journal, summary_card, transactions, ui } = useStore();
    const [group, setGroup] = useState('all');
    const [mode, setMode] = useState('auto');
    const [stake, setStake] = useState('0.5');
    const [dur, setDur] = useState('1');
    const [mult, setMult] = useState('2');
    const [maxLoss, setMaxLoss] = useState('3');
    const [tp, setTp] = useState('5');
    const [sl, setSl] = useState('10');
    const [streak, setStreak] = useState('2');
    const [banner, setBanner] = useState<{ head: string; line: string } | null>(null);
    const [note, setNote] = useState('');
    const [dayPl, setDayPl] = useState(readDay());
    const [running, setRunning] = useState(false);

    const live = useRef(false);
    const busy = useRef(false);
    const phase = useRef<'scan' | 'trade'>('scan');
    const sym = useRef<Sym>(SYMS[0]);
    const digitsRef = useRef<number[]>([]);
    const pricesRef = useRef<number[]>([]);
    const pip = useRef(2);
    const stakeNow = useRef(0);
    const losses = useRef(0);
    const errs = useRef(0);
    const low = useRef(0);
    const bad = useRef<Set<string>>(new Set());
    const wsRef = useRef<WebSocket | null>(null);
    const dayRef = useRef(0);
    const cfg = useRef({ group, mode, stake, dur, mult, maxLoss, tp, sl, streak });
    cfg.current = { group, mode, stake, dur, mult, maxLoss, tp, sl, streak };
    const tickFn = useRef<() => void>(() => undefined);

    const logged = !!client.is_logged_in;
    const cur = client.currency || 'USD';

    const emit = (c: any) => {
        transactions.onBotContractEvent(c);
        summary_card.onBotContractEvent(c);
        run_panel.onBotContractEvent(c);
    };

    // ---- live ticks of the market being traded ----
    const closeWs = () => {
        try {
            wsRef.current?.close();
        } catch {
            /* ignore */
        }
        wsRef.current = null;
    };
    const openWs = (s: Sym, d: number[], p: number[]) => {
        closeWs();
        digitsRef.current = d;
        pricesRef.current = p;
        const ws = new WebSocket(WS_SERVERS.PRODUCTION.replace(/^http/, 'ws'));
        wsRef.current = ws;
        const dg = (q: number) => Number(q.toFixed(pip.current).slice(-1));
        ws.onopen = () => ws.send(JSON.stringify({ ticks_history: s.id, count: 1000, end: 'latest', style: 'ticks' }));
        ws.onmessage = e => {
            const m = JSON.parse(e.data);
            if (m.error) return;
            if (m.history) {
                pip.current = m.pip_size ?? 2;
                const pr = m.history.prices.map(Number);
                pricesRef.current = pr;
                digitsRef.current = pr.map(dg);
                ws.send(JSON.stringify({ ticks: s.id, subscribe: 1 }));
            } else if (m.tick) {
                pip.current = m.tick.pip_size ?? pip.current;
                const q = Number(m.tick.quote);
                pricesRef.current = [...pricesRef.current, q].slice(-1000);
                digitsRef.current = [...digitsRef.current, dg(q)].slice(-1000);
                tickFn.current();
            }
        };
    };

    // ---- scan every allowed market, keep the strongest signal ----
    const allowed = () => {
        const c = cfg.current;
        const digitMode = ['differs', 'matches', 'overunder', 'evenodd'].includes(c.mode);
        return SYMS.filter(s => (c.group === 'all' || s.group === c.group) && (!digitMode || s.digits) && !bad.current.has(s.id));
    };
    const scanOnce = () =>
        new Promise<{ s: Sym; c: Cand; d: number[]; p: number[] } | null>(resolve => {
            const list = allowed();
            if (!list.length) return resolve(null);
            const ws = new WebSocket(WS_SERVERS.PRODUCTION.replace(/^http/, 'ws'));
            const got: Record<string, { d: number[]; p: number[] }> = {};
            let over = false;
            const finish = () => {
                if (over) return;
                over = true;
                try {
                    ws.close();
                } catch {
                    /* ignore */
                }
                const c = cfg.current;
                let best: { s: Sym; c: Cand; d: number[]; p: number[] } | null = null;
                for (const s of list) {
                    const g = got[s.id];
                    if (!g) continue;
                    const t = topOf(cands(c.mode, s, g.d, g.p, int(c.streak), int(c.dur)));
                    if (t && (!best || t.conf > best.c.conf)) best = { s, c: t, d: g.d, p: g.p };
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
                const p = m.history.prices.map(Number);
                got[id] = { p, d: p.map((q: number) => Number(q.toFixed(ps).slice(-1))) };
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
        setBanner({ head: 'Scanning markets', line: 'Looking for 85%+ confidence' });
        while (live.current && phase.current === 'scan') {
            const r = await scanOnce();
            if (!live.current) return;
            if (r && r.c.conf >= MIN_CONF) {
                sym.current = r.s;
                low.current = 0;
                setBanner({ head: 'Suitable Market Found', line: `${r.s.name} (${r.c.conf.toFixed(1)}% confidence)` });
                openWs(r.s, r.d, r.p);
                phase.current = 'trade';
                return;
            }
            setBanner({ head: 'Scanning markets', line: r ? `Best so far ${r.s.name} (${r.c.conf.toFixed(1)}%)` : 'No market available' });
            await wait(4000);
        }
    };

    // ---- one trade ----
    const trade = async (c: Cand, amount: number): Promise<number> => {
        const s = sym.current;
        const base: Record<string, unknown> = {
            proposal: 1, amount, basis: 'stake', contract_type: c.type, currency: cur,
            duration: c.dur, duration_unit: 't', underlying_symbol: s.id,
            ...(c.barrier !== undefined ? { barrier: c.barrier } : {}),
        };
        const p = (await send(base)).proposal;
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
        const best = topOf(cands(c.mode, sym.current, digitsRef.current, pricesRef.current, int(c.streak), int(c.dur)));
        if (!best) return;
        if (best.conf < MIN_CONF) {
            low.current += 1;
            if (low.current >= 3) findLoop();
            return;
        }
        low.current = 0;
        setBanner({ head: 'Suitable Market Found', line: `${sym.current.name} (${best.conf.toFixed(1)}% confidence)` });
        if (!best.ok) return; // wait for the entry streak
        busy.current = true;
        try {
            const base = num(c.stake, 0.5);
            const amt = stakeNow.current || base;
            const bal = Number(String(client.balance).replace(/,/g, ''));
            if (Number.isFinite(bal) && amt > bal) {
                endRun(`Stake ${amt.toFixed(2)} is more than your balance (${client.balance}).`);
                return;
            }
            const profit = await trade(best, amt);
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

    function int(v: string, d = 1) {
        return Number.isFinite(parseInt(v, 10)) ? parseInt(v, 10) : d;
    }

    const start = () => {
        setNote('');
        if (!logged) return setNote('Please log in first.');
        const c = cfg.current;
        if (!(num(c.stake, 0) >= 0.35)) return setNote('Stake must be at least 0.35.');
        if (!(num(c.tp, 0) > 0) || !(num(c.sl, 0) > 0)) return setNote('Set a daily profit target and a daily loss limit.');
        const digitMode = ['differs', 'matches', 'overunder', 'evenodd'].includes(c.mode);
        if (digitMode && !['all', 'vol', 'vol1s'].includes(c.group)) return setNote('Digit contracts only work on Volatility markets.');
        if (live.current || run_panel.is_running) return setNote('Already running. Stop it with the Stop button first.');
        dayRef.current = readDay();
        setDayPl(dayRef.current);
        if (dayRef.current >= num(c.tp, 5)) return setNote('Today\'s profit target is already reached. Try again tomorrow or raise the target.');
        if (dayRef.current <= -num(c.sl, 10)) return setNote('Today\'s loss limit is already reached. Try again tomorrow or raise the limit.');
        bad.current = new Set();
        losses.current = 0;
        errs.current = 0;
        low.current = 0;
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
        <div className='dt-tool ap'>
            {toast}
            <div className='ap-card'>
                <div className='ap-title'>
                    <b>Auto Printer</b>
                    <span>AI picks the market, trades only at {MIN_CONF}%+ confidence</span>
                </div>
                <div className='ap-grid'>
                    <label>
                        <span>MARKETS</span>
                        <select disabled={running} value={group} onChange={e => setGroup(e.target.value)}>
                            {GROUPS.map(([k, v]) => (
                                <option key={k} value={k}>{v}</option>
                            ))}
                        </select>
                    </label>
                    <label>
                        <span>CONTRACT TYPE</span>
                        <select disabled={running} value={mode} onChange={e => setMode(e.target.value)}>
                            {MODES.map(([k, v]) => (
                                <option key={k} value={k}>{v}</option>
                            ))}
                        </select>
                    </label>
                    <label>
                        <span>STAKE</span>
                        <input disabled={running} inputMode='decimal' value={stake} onChange={e => setStake(dec(e.target.value))} />
                    </label>
                    <label>
                        <span>DURATION (TICKS)</span>
                        <input disabled={running} inputMode='numeric' value={dur} onChange={e => setDur(digs(e.target.value))} />
                    </label>
                    <label>
                        <span>MARTINGALE</span>
                        <input disabled={running} inputMode='decimal' value={mult} onChange={e => setMult(dec(e.target.value))} />
                    </label>
                    <label>
                        <span>MAX CONSECUTIVE LOSSES</span>
                        <input disabled={running} inputMode='numeric' value={maxLoss} onChange={e => setMaxLoss(digs(e.target.value))} />
                    </label>
                    <label>
                        <span>DAILY PROFIT TARGET</span>
                        <input disabled={running} inputMode='decimal' value={tp} onChange={e => setTp(dec(e.target.value))} />
                    </label>
                    <label>
                        <span>DAILY LOSS LIMIT</span>
                        <input disabled={running} inputMode='decimal' value={sl} onChange={e => setSl(dec(e.target.value))} />
                    </label>
                    <label>
                        <span>ENTRY STREAK</span>
                        <input disabled={running} inputMode='numeric' value={streak} onChange={e => setStreak(digs(e.target.value))} />
                    </label>
                    <label>
                        <span>MIN CONFIDENCE</span>
                        <input disabled value={`${MIN_CONF}%`} readOnly />
                    </label>
                </div>
                <button type='button' className='ap-go' disabled={running} onClick={start}>
                    SCAN FOR BEST MARKET
                </button>
                <div className='ap-day'>
                    Today: <b className={dayPl < 0 ? 'neg' : 'pos'}>{dayPl >= 0 ? '+' : ''}{dayPl.toFixed(2)}</b> {cur}
                </div>
                {note && <p className='ap-note'>{note}</p>}
            </div>
        </div>
    );
});

export default AutoPrinter;
