import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { runInAction } from 'mobx';
import { observer } from 'mobx-react-lite';
import { WS_SERVERS } from '@/components/shared/utils/config/config';
import { api_base, LogTypes } from '@/external/bot-skeleton';
import { useStore } from '@/hooks/useStore';
import './bulk-trader.scss';

const SYMBOLS: [string, string][] = [
    ['R_10', 'Volatility 10 Index'], ['R_25', 'Volatility 25 Index'], ['R_50', 'Volatility 50 Index'],
    ['R_75', 'Volatility 75 Index'], ['R_100', 'Volatility 100 Index'],
    ['1HZ10V', 'Volatility 10 (1s) Index'], ['1HZ25V', 'Volatility 25 (1s) Index'],
    ['1HZ50V', 'Volatility 50 (1s) Index'], ['1HZ75V', 'Volatility 75 (1s) Index'],
    ['1HZ100V', 'Volatility 100 (1s) Index'], ['1HZ150V', 'Volatility 150 (1s) Index'],
    ['1HZ200V', 'Volatility 200 (1s) Index'], ['1HZ250V', 'Volatility 250 (1s) Index'],
    ['1HZ300V', 'Volatility 300 (1s) Index'],
];
type Side = { type: string; label: string; barrier?: string };
const TYPES: Record<string, { a: Side; b: Side }> = {
    'Even/Odd': { a: { type: 'DIGITEVEN', label: 'EVEN' }, b: { type: 'DIGITODD', label: 'ODD' } },
    'Rise/Fall': { a: { type: 'CALL', label: 'RISE' }, b: { type: 'PUT', label: 'FALL' } },
    'Over 4/Under 5': { a: { type: 'DIGITOVER', label: 'OVER 4', barrier: '4' }, b: { type: 'DIGITUNDER', label: 'UNDER 5', barrier: '5' } },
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
const int = (v: string, d: number) => (Number.isFinite(parseInt(v, 10)) ? parseInt(v, 10) : d);
const dec = (v: string) => v.replace(/[^0-9.]/g, '');
const digs = (v: string) => v.replace(/[^0-9]/g, '');

// share of the last n ticks that favour side A / side B
const lean = (type: string, digits: number[], prices: number[], n: number): [number, number] => {
    if (type === 'Rise/Fall') {
        const p = prices.slice(-(n + 1));
        let up = 0;
        let dn = 0;
        for (let i = 1; i < p.length; i += 1) {
            if (p[i] > p[i - 1]) up += 1;
            else if (p[i] < p[i - 1]) dn += 1;
        }
        const t = up + dn || 1;
        return [(up / t) * 100, (dn / t) * 100];
    }
    const d = digits.slice(-n);
    const t = d.length || 1;
    if (type === 'Even/Odd') {
        const ev = d.filter(x => x % 2 === 0).length;
        return [(ev / t) * 100, ((d.length - ev) / t) * 100];
    }
    const ov = d.filter(x => x > 4).length;
    return [(ov / t) * 100, ((d.length - ov) / t) * 100];
};

const BulkTrader = observer(() => {
    const { client, run_panel, journal, summary_card, transactions, ui } = useStore();
    const [market, setMarket] = useState('R_100');
    const [type, setType] = useState('Even/Odd');
    const [sample, setSample] = useState('120');
    const [dur, setDur] = useState('1');
    const [every, setEvery] = useState('1');
    const [stake, setStake] = useState('0.5');
    const [bulk, setBulk] = useState('1');
    const [mult, setMult] = useState('2');
    const [minConf, setMinConf] = useState('84');
    const [info, setInfo] = useState('');

    const [digits, setDigits] = useState<number[]>([]);
    const [prices, setPrices] = useState<number[]>([]);
    const [price, setPrice] = useState('');
    const [pay, setPay] = useState<[string, string]>(['--', '--']);
    const [auto, setAuto] = useState(false);
    const [msg, setMsg] = useState('');
    const [popup, setPopup] = useState(false);
    const [scanning, setScanning] = useState(false);
    const pip = useRef(2);

    const autoRef = useRef(false);
    const busyRef = useRef(false);
    const phaseRef = useRef<'scan' | 'trade'>('trade');
    const scanModeRef = useRef(false);
    const stakeRef = useRef(0);
    const confRef = useRef(84);
    const errRef = useRef(0);
    const tickN = useRef(0);
    const cfg = useRef({ market, type, dur, stake, bulk, every, sample });
    cfg.current = { market, type, dur, stake, bulk, every, sample };
    confRef.current = Math.min(99, Math.max(50, int(minConf, 84)));
    const dRef = useRef<number[]>([]);
    const pRef = useRef<number[]>([]);
    dRef.current = digits;
    pRef.current = prices;

    const logged = !!client.is_logged_in;
    const cur = client.currency || 'USD';

    // ---------- live ticks for the chosen market ----------
    const tickRef = useRef<() => void>(() => undefined);
    useEffect(() => {
        setDigits([]);
        setPrices([]);
        setPrice('');
        const ws = new WebSocket(WS_SERVERS.PRODUCTION.replace(/^http/, 'ws'));
        const dg = (q: number) => Number(q.toFixed(pip.current).slice(-1));
        ws.onopen = () => ws.send(JSON.stringify({ ticks_history: market, count: 1000, end: 'latest', style: 'ticks' }));
        ws.onmessage = e => {
            const m = JSON.parse(e.data);
            if (m.error) return;
            if (m.history) {
                pip.current = m.pip_size ?? 2;
                const p = m.history.prices.map(Number);
                setPrices(p);
                setDigits(p.map(dg));
                if (p.length) setPrice(p[p.length - 1].toFixed(pip.current));
                ws.send(JSON.stringify({ ticks: market, subscribe: 1 }));
            } else if (m.tick) {
                pip.current = m.tick.pip_size ?? pip.current;
                const q = Number(m.tick.quote);
                setPrice(q.toFixed(pip.current));
                setPrices(x => [...x, q].slice(-1000));
                setDigits(x => [...x, dg(q)].slice(-1000));
                tickRef.current();
            }
        };
        return () => ws.close();
    }, [market]);

    const n = Math.min(1000, Math.max(20, int(sample, 120)));
    const pcts = useMemo(() => {
        const d = digits.slice(-n);
        const t = d.length || 1;
        return Array.from({ length: 10 }, (_, k) => (d.filter(x => x === k).length / t) * 100);
    }, [digits, n]);
    const order = pcts.map((p, i) => [p, i]).sort((a, b) => b[0] - a[0]).map(x => x[1]);
    const rank = (d: number) => order.indexOf(d);
    const last = digits.length ? digits[digits.length - 1] : -1;
    const [pa, pb] = lean(type, digits, prices, n);
    const def = TYPES[type];

    // ---------- payout shown on the two buy buttons ----------
    useEffect(() => {
        if (!logged) return setPay(['--', '--']);
        const amount = Number(stake);
        if (!(amount >= 0.35)) return setPay(['--', '--']);
        let dead = false;
        const t = setTimeout(async () => {
            const one = async (s: Side) => {
                try {
                    const p = (
                        await send({
                            proposal: 1, amount, basis: 'stake', contract_type: s.type, currency: cur,
                            duration: Math.max(1, int(dur, 1)), duration_unit: 't', underlying_symbol: market,
                            ...(s.barrier ? { barrier: s.barrier } : {}),
                        })
                    ).proposal;
                    return ((Number(p.payout) - amount) / amount).toFixed(2);
                } catch {
                    return '--';
                }
            };
            const r = await Promise.all([one(def.a), one(def.b)]);
            if (!dead) setPay([r[0], r[1]]);
        }, 700);
        return () => {
            dead = true;
            clearTimeout(t);
        };
    }, [market, type, stake, dur, logged, cur]);

    // ---------- trading ----------
    const emit = (c: any) => {
        transactions.onBotContractEvent(c);
        summary_card.onBotContractEvent(c);
        run_panel.onBotContractEvent(c);
    };

    const placeBulk = async (side: 'a' | 'b', stakeOverride?: number): Promise<number> => {
        const c = cfg.current;
        const s = TYPES[c.type][side];
        const amount = Number(Number(stakeOverride ?? c.stake).toFixed(2));
        const count = Math.min(20, Math.max(1, int(c.bulk, 1)));
        if (!logged) throw new Error('Please log in first.');
        if (!(amount >= 0.35)) throw new Error('Stake must be at least 0.35.');
        const bal = Number(String(client.balance).replace(/,/g, ''));
        if (Number.isFinite(bal) && amount * count > bal) throw new Error(`Your stake (${(amount * count).toFixed(2)}) is more than your balance (${client.balance}).`);
        const sym = c.market;
        const buyOne = async () => {
            const p = (
                await send({
                    proposal: 1, amount, basis: 'stake', contract_type: s.type, currency: cur,
                    duration: Math.max(1, int(c.dur, 1)), duration_unit: 't', underlying_symbol: sym,
                    ...(s.barrier ? { barrier: s.barrier } : {}),
                })
            ).proposal;
            const b = (await send({ buy: p.id, price: p.ask_price })).buy;
            journal.onLogSuccess({ log_type: LogTypes.PURCHASE, extra: { transaction_id: b.transaction_id } });
            run_panel.setContractStage(4);
            return b.contract_id as number;
        };
        const res = await Promise.allSettled(Array.from({ length: count }, buyOne));
        const ids = res.filter(r => r.status === 'fulfilled').map(r => (r as PromiseFulfilledResult<number>).value);
        if (!ids.length) throw new Error(emsg((res[0] as PromiseRejectedResult).reason) || 'The trade could not be placed.');
        const profits = await Promise.all(
            ids.map(async id => {
                for (let i = 0; i < 70; i += 1) {
                    await wait(900);
                    try {
                        const oc = (await send({ proposal_open_contract: 1, contract_id: id })).proposal_open_contract;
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
            })
        );
        return profits.reduce((x, y) => x + y, 0);
    };

    const endRun = () => {
        autoRef.current = false;
        setAuto(false);
        setInfo('');
        if (run_panel.is_running) {
            run_panel.setContractStage(0);
            run_panel.setIsRunning(false);
            ui?.setAccountSwitcherDisabledMessage?.();
        }
    };
    const beginRun = () => {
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
        errRef.current = 0;
        tickN.current = 0;
        autoRef.current = true;
        phaseRef.current = 'trade';
        stakeRef.current = Number(cfg.current.stake);
        setAuto(true);
    };

    // each tick: when it is time, trade the stronger side
    tickRef.current = async () => {
        if (!autoRef.current || busyRef.current || phaseRef.current !== 'trade') return;
        tickN.current += 1;
        if (tickN.current % Math.max(1, int(cfg.current.every, 1)) !== 0) return;
        busyRef.current = true;
        try {
            const [a, b] = lean(cfg.current.type, dRef.current, pRef.current, Math.min(1000, Math.max(20, int(cfg.current.sample, 120))));
            if (scanModeRef.current && Math.max(a, b) < confRef.current) {
                phaseRef.current = 'scan';
                findLoop();
                return;
            }
            const base = Number(cfg.current.stake);
            const amt = stakeRef.current || base;
            const profit = await placeBulk(a >= b ? 'a' : 'b', amt);
            const m = Math.max(1, Number(mult) || 1);
            stakeRef.current = profit < 0 ? Number(Math.min(amt * m, 5000).toFixed(2)) : base;
            errRef.current = 0;
        } catch (e: any) {
            errRef.current += 1;
            setMsg(emsg(e) || 'The trade could not be placed.');
            try {
                journal.onError(emsg(e) || 'The trade could not be placed.');
            } catch {
                /* ignore */
            }
            if (errRef.current >= 3) endRun();
        } finally {
            busyRef.current = false;
        }
    };

    const rpRunning = run_panel.is_running;
    useEffect(() => {
        // the site's own Stop button turns is_running off: stop the auto trader with it
        if (!rpRunning && autoRef.current) {
            autoRef.current = false;
            setAuto(false);
            setInfo('');
        }
    }, [rpRunning]);
    useEffect(
        () => () => {
            if (autoRef.current) {
                autoRef.current = false;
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

    const manual = async (side: 'a' | 'b') => {
        setMsg('');
        try {
            run_panel.toggleDrawer(true);
            run_panel.setActiveTabIndex?.(1);
            await placeBulk(side);
        } catch (e: any) {
            setMsg(emsg(e) || 'The trade could not be placed.');
        }
    };
    const startAuto = () => {
        setMsg('');
        if (!logged) return setMsg('Please log in first.');
        if (!(Number(stake) >= 0.35)) return setMsg('Stake must be at least 0.35.');
        if (autoRef.current) return;
        scanModeRef.current = false;
        beginRun();
        setInfo('Trading this market');
    };

    // ---------- Auto trader: scan every market, pick the strongest lean, trade it automatically ----------
    const scanOnce = () =>
        new Promise<{ sym: string; score: number; d: number[]; p: number[] } | null>(resolve => {
            const ws = new WebSocket(WS_SERVERS.PRODUCTION.replace(/^http/, 'ws'));
            const got: Record<string, { d: number[]; p: number[] }> = {};
            let over = false;
            const finish = () => {
                if (over) return;
                over = true;
                ws.close();
                const cnt = Math.min(1000, Math.max(20, int(cfg.current.sample, 120)));
                let best: { sym: string; score: number; d: number[]; p: number[] } | null = null;
                for (const sym of Object.keys(got)) {
                    const [x, y] = lean(cfg.current.type, got[sym].d, got[sym].p, cnt);
                    const score = Math.max(x, y);
                    if (!best || score > best.score) best = { sym, score, d: got[sym].d, p: got[sym].p };
                }
                resolve(best);
            };
            const timer = setTimeout(finish, 6000);
            ws.onopen = () =>
                SYMBOLS.forEach(([s]) => ws.send(JSON.stringify({ ticks_history: s, count: 1000, end: 'latest', style: 'ticks' })));
            ws.onmessage = e => {
                const m = JSON.parse(e.data);
                if (!m.history) return;
                const sym = m.echo_req?.ticks_history;
                const ps = m.pip_size ?? 2;
                const p = m.history.prices.map(Number);
                got[sym] = { p, d: p.map((q: number) => Number(q.toFixed(ps).slice(-1))) };
                if (Object.keys(got).length >= SYMBOLS.length) {
                    clearTimeout(timer);
                    finish();
                }
            };
            ws.onerror = () => {
                clearTimeout(timer);
                finish();
            };
        });

    const nameOf = (k: string) => (SYMBOLS.find(x => x[0] === k) || [k, k])[1];
    const findLoop = async () => {
        setScanning(true);
        setInfo('Scanning markets');
        while (autoRef.current && phaseRef.current === 'scan') {
            const r = await scanOnce();
            if (!autoRef.current) break;
            if (r && r.score >= confRef.current) {
                cfg.current.market = r.sym;
                dRef.current = r.d;
                pRef.current = r.p;
                setMarket(r.sym);
                setInfo(`Suitable Market Found: ${nameOf(r.sym)} (${r.score.toFixed(1)}% confidence)`);
                phaseRef.current = 'trade';
                break;
            }
            setInfo(`Scanning markets${r ? ` (best so far ${r.score.toFixed(1)}%)` : ''}`);
            await wait(3000);
        }
        setScanning(false);
    };
    const startScan = () => {
        setMsg('');
        if (!logged) return setMsg('Please log in first.');
        if (!(Number(stake) >= 0.35)) return setMsg('Stake must be at least 0.35.');
        if (autoRef.current) return setMsg('Already running. Stop it with the Stop button first.');
        setPopup(false);
        scanModeRef.current = true;
        beginRun();
        phaseRef.current = 'scan';
        findLoop();
    };

    const viewTrades = () => {
        run_panel.toggleDrawer(true);
        run_panel.setActiveTabIndex?.(1);
    };

    const arc = (d: number) => {
        const r = rank(d);
        if (digits.length === 0) return '';
        if (r === 0) return 'hi';
        if (r === 1) return 'hi2';
        if (r === 9) return 'lo';
        if (r === 8) return 'lo2';
        return '';
    };

    const modal = popup
        ? createPortal(
              <div className='btm-ov' onClick={() => setPopup(false)}>
                  <div className='btm' onClick={e => e.stopPropagation()}>
                      <div className='btm__h'>
                          <b>AUTO TRADER</b>
                          <button type='button' onClick={() => setPopup(false)} aria-label='Close'>✕</button>
                      </div>
                      <div className='btm__b'>
                          <label>
                              <span>STAKE</span>
                              <input inputMode='decimal' value={stake} onChange={e => setStake(dec(e.target.value))} />
                          </label>
                          <label>
                              <span>NO. OF BULK TRADES</span>
                              <input inputMode='numeric' value={bulk} onChange={e => setBulk(digs(e.target.value))} />
                          </label>
                          <label>
                              <span>MARTINGALE</span>
                              <input inputMode='decimal' value={mult} onChange={e => setMult(dec(e.target.value))} />
                          </label>
                          <label>
                              <span>MIN CONFIDENCE %</span>
                              <input inputMode='numeric' value={minConf} onChange={e => setMinConf(digs(e.target.value))} />
                          </label>
                          <label>
                              <span>TRADE TYPE</span>
                              <select value={type} onChange={e => setType(e.target.value)}>
                                  {Object.keys(TYPES).map(k => (
                                      <option key={k}>{k}</option>
                                  ))}
                              </select>
                          </label>
                          {msg && <p className='btm__e'>{msg}</p>}
                          <button type='button' className='btm__go' disabled={scanning || auto} onClick={startScan}>
                              {scanning ? 'SCANNING...' : 'SCAN FOR BEST MARKET'}
                          </button>
                      </div>
                  </div>
              </div>,
              document.body
          )
        : null;

    return (
        <div className='bt'>
            <div className='bt-in'>
                <div className='bt-tick'>
                    <small>CURRENT TICK</small>
                    <b>{price || '...'}</b>
                </div>
                <button type='button' className='bt-bar' onClick={viewTrades}>View trades</button>
                <button type='button' className='bt-bar bt-bar--ai' onClick={() => { setMsg(''); setPopup(true); }}>AUTO TRADER</button>

                <input className='bt-in1 bt-half' inputMode='numeric' value={sample} onChange={e => setSample(digs(e.target.value))} />

                <div className='bt-digits'>
                    {Array.from({ length: 10 }, (_, d) => (
                        <div key={d} className={`bt-d ${arc(d)}${d === last ? ' now' : ''}`}>
                            {d === last && <i className='bt-ptr' />}
                            <em>{d}</em>
                            <span>{pcts[d].toFixed(1)}%</span>
                            <u />
                        </div>
                    ))}
                </div>

                <div className='bt-2'>
                    <label>
                        <span>MARKET</span>
                        <select value={market} onChange={e => setMarket(e.target.value)}>
                            {SYMBOLS.map(([k, v]) => (
                                <option key={k} value={k}>{v}</option>
                            ))}
                        </select>
                    </label>
                    <label>
                        <span>TRADE TYPE</span>
                        <select value={type} onChange={e => setType(e.target.value)}>
                            {Object.keys(TYPES).map(k => (
                                <option key={k}>{k}</option>
                            ))}
                        </select>
                    </label>
                </div>

                <label className='bt-1'>
                    <span>NUMBER OF TICKS</span>
                    <input inputMode='numeric' value={dur} onChange={e => setDur(digs(e.target.value))} />
                </label>

                <div className='bt-3'>
                    <label>
                        <span>TICKS</span>
                        <input inputMode='numeric' value={every} onChange={e => setEvery(digs(e.target.value))} />
                    </label>
                    <label>
                        <span>STAKE</span>
                        <input inputMode='decimal' value={stake} onChange={e => setStake(dec(e.target.value))} />
                    </label>
                    <label>
                        <span>NO. OF BULK TRADES</span>
                        <input inputMode='numeric' value={bulk} onChange={e => setBulk(digs(e.target.value))} />
                    </label>
                </div>

                <div className='bt-buy'>
                    <button type='button' className='bt-b bt-b--a' onClick={() => manual('a')}>
                        <div className='bt-b__t'>
                            <i><s /><s /><s /><s /></i>
                            <b>{def.a.label}</b>
                            <strong>{pay[0]}</strong>
                        </div>
                        <div className='bt-b__p'>{pa.toFixed(2)}%</div>
                    </button>
                    <button type='button' className='bt-b bt-b--b' onClick={() => manual('b')}>
                        <div className='bt-b__t'>
                            <i><s /><s /><s /></i>
                            <b>{def.b.label}</b>
                            <strong>{pay[1]}</strong>
                        </div>
                        <div className='bt-b__p'>{pb.toFixed(2)}%</div>
                    </button>
                </div>

                <button type='button' className={`bt-bar bt-bar--auto${auto ? ' on' : ''}`} onClick={startAuto} disabled={auto}>
                    Trade this market
                </button>
                {info && !popup && <p className='bt-info'>{info}</p>}
                {msg && !popup && <p className='bt-msg'>{msg}</p>}
            </div>
            {modal}
        </div>
    );
});

export default BulkTrader;
