import { useEffect, useMemo, useRef, useState } from 'react';
import { WS_SERVERS } from '@/components/shared/utils/config/config';
import './analysis-view.scss';

const SYMBOLS: [string, string][] = [
    ['R_10', 'Volatility 10 Index'], ['R_25', 'Volatility 25 Index'], ['R_50', 'Volatility 50 Index'],
    ['R_75', 'Volatility 75 Index'], ['R_100', 'Volatility 100 Index'], ['1HZ10V', 'Volatility 10 (1s) Index'],
    ['1HZ25V', 'Volatility 25 (1s) Index'], ['1HZ50V', 'Volatility 50 (1s) Index'],
    ['1HZ75V', 'Volatility 75 (1s) Index'], ['1HZ100V', 'Volatility 100 (1s) Index'],
];
const MAX = 1000;
const SUBTABS = ['Dcircles', 'Signals', 'Analysis Tool', 'SL Tools', 'All Analysis', 'Tick Analysis', 'Bar Analysis'];
const GRANS: [number, string][] = [[60, '1 min'], [300, '5 min'], [900, '15 min'], [3600, '1 hour']];

type Candle = { o: number; h: number; l: number; c: number };
type WideRow = { sym: string; name: string; most: number; mostP: number; least: number; leastP: number; even: number; over: number };

const wsUrl = () => WS_SERVERS.PRODUCTION.replace(/^http/, 'ws');
const nameOf = (s: string) => SYMBOLS.find(x => x[0] === s)?.[1] || s;

const Stat = ({ label, count, pct, color }: { label: string; count: number; pct: number; color: string }) => (
    <div className='an-stat'>
        <div className='an-stat__name'>{label}</div>
        <div className='an-stat__num'>
            <b>{count}</b> <span>({pct.toFixed(1)}%)</span>
        </div>
        <div className='an-bar'>
            <i style={{ width: `${Math.min(100, pct)}%`, background: color }} />
        </div>
    </div>
);

const AnalysisView = () => {
    const [sub, setSub] = useState('Dcircles');
    const [symbol, setSymbol] = useState('1HZ10V');
    const [digits, setDigits] = useState<number[]>([]);
    const [prices, setPrices] = useState<number[]>([]);
    const [price, setPrice] = useState('');
    const [status, setStatus] = useState('Connecting...');
    const [barrier, setBarrier] = useState(5);
    const [differ, setDiffer] = useState(5);
    const [moreEO, setMoreEO] = useState(false);
    const [moreUO, setMoreUO] = useState(false);
    const [moreD, setMoreD] = useState(false);
    const [flash, setFlash] = useState(true);
    const [wide, setWide] = useState(false);
    const [wideRows, setWideRows] = useState<WideRow[]>([]);
    const [gran, setGran] = useState(60);
    const [candles, setCandles] = useState<Candle[]>([]);
    const [sl, setSl] = useState({ stake: '0.5', mult: '2', payout: '95', steps: '7', win: '50' });
    const pip = useRef(2);

    /* live ticks */
    useEffect(() => {
        setDigits([]);
        setPrices([]);
        setPrice('');
        setStatus('Connecting...');
        const ws = new WebSocket(wsUrl());
        const dg = (q: number) => Number(q.toFixed(pip.current).slice(-1));
        ws.onopen = () => ws.send(JSON.stringify({ ticks_history: symbol, count: MAX, end: 'latest', style: 'ticks' }));
        ws.onerror = () => setStatus('Connection problem');
        ws.onmessage = e => {
            const m = JSON.parse(e.data);
            if (m.error) return setStatus(`Error: ${m.error.message}`);
            if (m.history) {
                pip.current = m.pip_size ?? 2;
                const p = m.history.prices.map(Number);
                setDigits(p.map(dg));
                setPrices(p);
                if (p.length) setPrice(p[p.length - 1].toFixed(pip.current));
                setStatus('Live');
                ws.send(JSON.stringify({ ticks: symbol, subscribe: 1 }));
            } else if (m.tick) {
                pip.current = m.tick.pip_size ?? pip.current;
                const q = Number(m.tick.quote);
                setPrice(q.toFixed(pip.current));
                setDigits(d => [...d, dg(q)].slice(-MAX));
                setPrices(p => [...p, q].slice(-MAX));
            }
        };
        return () => ws.close();
    }, [symbol]);

    /* loading screen when a tab opens */
    useEffect(() => {
        setFlash(true);
        const t = setTimeout(() => setFlash(false), 900);
        return () => clearTimeout(t);
    }, [sub]);

    /* candles for Bar Analysis */
    useEffect(() => {
        if (sub !== 'Bar Analysis' && sub !== 'All Analysis') return;
        setCandles([]);
        const ws = new WebSocket(wsUrl());
        ws.onopen = () =>
            ws.send(JSON.stringify({ ticks_history: symbol, count: 40, end: 'latest', style: 'candles', granularity: gran }));
        ws.onmessage = e => {
            const m = JSON.parse(e.data);
            if (m.candles) setCandles(m.candles.map((c: any) => ({ o: +c.open, h: +c.high, l: +c.low, c: +c.close })));
        };
        return () => ws.close();
    }, [sub, symbol, gran]);

    /* Wide Eye: scan every market */
    useEffect(() => {
        if (!wide) return;
        setWideRows([]);
        const ws = new WebSocket(wsUrl());
        const rows: WideRow[] = [];
        ws.onopen = () =>
            SYMBOLS.forEach(([s], i) =>
                ws.send(JSON.stringify({ ticks_history: s, count: 1000, end: 'latest', style: 'ticks', req_id: i + 1 }))
            );
        ws.onmessage = e => {
            const m = JSON.parse(e.data);
            if (!m.history) return;
            const sym = m.echo_req?.ticks_history as string;
            const pp = m.pip_size ?? 2;
            const d: number[] = m.history.prices.map((p: any) => Number(Number(p).toFixed(pp).slice(-1)));
            if (!d.length) return;
            const cnt = Array.from({ length: 10 }, (_, k) => d.filter(x => x === k).length);
            const idx = [...cnt.keys()].sort((a, b) => cnt[b] - cnt[a]);
            rows.push({
                sym,
                name: nameOf(sym),
                most: idx[0],
                mostP: (cnt[idx[0]] / d.length) * 100,
                least: idx[9],
                leastP: (cnt[idx[9]] / d.length) * 100,
                even: (d.filter(x => x % 2 === 0).length / d.length) * 100,
                over: (d.filter(x => x > 4).length / d.length) * 100,
            });
            setWideRows([...rows].sort((a, b) => SYMBOLS.findIndex(x => x[0] === a.sym) - SYMBOLS.findIndex(x => x[0] === b.sym)));
        };
        return () => ws.close();
    }, [wide]);

    const data = digits;
    const total = data.length || 1;
    const counts = useMemo(() => Array.from({ length: 10 }, (_, d) => data.filter(x => x === d).length), [data]);
    const pct = counts.map(c => (c / total) * 100);
    const last = data.length ? data[data.length - 1] : -1;
    const order = [...pct.keys()].sort((a, b) => pct[b] - pct[a]);
    const [green, blue, orange, red] = [order[0], order[1], order[8], order[9]];
    const even = data.filter(d => d % 2 === 0).length;
    const odd = data.length - even;
    const under = data.filter(d => d < barrier).length;
    const equal = data.filter(d => d === barrier).length;
    const over = data.filter(d => d > barrier).length;
    const differWins = data.filter(d => d !== differ).length;
    const circleClass = (d: number) =>
        `${d === green ? 'green' : d === blue ? 'blue' : d === red ? 'red' : d === orange ? 'orange' : ''}${d === last ? ' cur' : ''}`;
    const recent = (more: boolean) => data.slice(-(more ? 60 : 10)).reverse();
    const loading = flash || digits.length === 0;

    const launchAI = () => window.dispatchEvent(new Event('dt-open-ai'));

    /* ---------- sections ---------- */
    const dcircles = (
        <>
            <div className='an-card'>
                <label className='an-field'>
                    <span>Select Market:</span>
                    <select value={symbol} onChange={e => setSymbol(e.target.value)}>
                        {SYMBOLS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}
                    </select>
                </label>
                <div className='an-price'>
                    <b>{price || '...'}</b>
                    <em>{last >= 0 ? last : ''}</em>
                </div>
                <div className='an-head'>
                    <span>Last {MAX} ticks digit distribution</span>
                    <small>{data.length}/{MAX}</small>
                </div>
                <div className='an-circles'>
                    {pct.map((p, d) => (
                        <div key={d} className={`an-c ${circleClass(d)}`}>
                            <b>{d}</b>
                            <span>{p.toFixed(1)}%</span>
                        </div>
                    ))}
                </div>
            </div>

            <div className='an-card'>
                <h3>Even/Odd</h3>
                <Stat label='Even' count={even} pct={(even / total) * 100} color='#10b981' />
                <Stat label='Odd' count={odd} pct={(odd / total) * 100} color='#ef4444' />
                <div className='an-rowh'>
                    <h4>Recent E/O</h4>
                    <button type='button' className='an-more' onClick={() => setMoreEO(v => !v)}>{moreEO ? 'Less' : 'More'}</button>
                </div>
                <div className='an-dots'>
                    {recent(moreEO).map((d, i) => (
                        <span key={i} className={d % 2 === 0 ? 'g' : 'r'}>{d % 2 === 0 ? 'E' : 'O'}</span>
                    ))}
                </div>
            </div>

            <div className='an-card'>
                <label className='an-field an-field--row'>
                    <span>Over/Under:</span>
                    <select value={barrier} onChange={e => setBarrier(Number(e.target.value))}>
                        {Array.from({ length: 10 }, (_, d) => <option key={d} value={d}>{d}</option>)}
                    </select>
                </label>
                <Stat label='Under' count={under} pct={(under / total) * 100} color='#10b981' />
                <Stat label='Equal' count={equal} pct={(equal / total) * 100} color='#6b7280' />
                <Stat label='Over' count={over} pct={(over / total) * 100} color='#ef4444' />
                <div className='an-rowh'>
                    <h4>Recent U/=/O</h4>
                    <button type='button' className='an-more' onClick={() => setMoreUO(v => !v)}>{moreUO ? 'Less' : 'More'}</button>
                </div>
                <div className='an-dots'>
                    {recent(moreUO).map((d, i) => {
                        const k = d < barrier ? 'U' : d === barrier ? '=' : 'O';
                        return <span key={i} className={k === 'U' ? 'g' : k === '=' ? 'n' : 'r'}>{k}</span>;
                    })}
                </div>
            </div>

            <div className='an-card'>
                <label className='an-field an-field--row'>
                    <span>Differs:</span>
                    <select value={differ} onChange={e => setDiffer(Number(e.target.value))}>
                        {Array.from({ length: 10 }, (_, d) => <option key={d} value={d}>{d}</option>)}
                    </select>
                </label>
                <Stat label={`Not ${differ}`} count={differWins} pct={(differWins / total) * 100} color='#10b981' />
                <Stat label={`Equal ${differ}`} count={data.length - differWins} pct={((data.length - differWins) / total) * 100} color='#ef4444' />
                <div className='an-rowh'>
                    <h4>Recent</h4>
                    <button type='button' className='an-more' onClick={() => setMoreD(v => !v)}>{moreD ? 'Less' : 'More'}</button>
                </div>
                <div className='an-dots'>
                    {recent(moreD).map((d, i) => (
                        <span key={i} className={d !== differ ? 'g' : 'r'}>{d}</span>
                    ))}
                </div>
            </div>
        </>
    );

    const signals = (() => {
        const list: { name: string; value: string; pct: number }[] = [];
        if (data.length) {
            list.push({ name: 'Most frequent digit', value: `${order[0]}`, pct: pct[order[0]] });
            list.push({ name: 'Least frequent digit', value: `${order[9]}`, pct: pct[order[9]] });
            list.push(even >= odd ? { name: 'Even leads', value: 'Even', pct: (even / total) * 100 } : { name: 'Odd leads', value: 'Odd', pct: (odd / total) * 100 });
            let bo = 1, bu = 2, rO = 0, rU = 0;
            for (let b = 1; b <= 8; b += 1) {
                const o = (data.filter(d => d > b).length / total) * 100 - (9 - b) * 10;
                if (o > rO || b === 1) { rO = o; bo = b; }
            }
            for (let b = 2; b <= 9; b += 1) {
                const u = (data.filter(d => d < b).length / total) * 100 - b * 10;
                if (u > rU || b === 2) { rU = u; bu = b; }
            }
            list.push({ name: `Over ${bo} (vs normal)`, value: `Over ${bo}`, pct: (data.filter(d => d > bo).length / total) * 100 });
            list.push({ name: `Under ${bu} (vs normal)`, value: `Under ${bu}`, pct: (data.filter(d => d < bu).length / total) * 100 });
            list.push({ name: 'Best Differs digit', value: `Differs ${order[9]}`, pct: 100 - pct[order[9]] });
        }
        return (
            <div className='an-card'>
                <h3>Signals · {nameOf(symbol)}</h3>
                {list.map(s => (
                    <div key={s.name} className='an-sig'>
                        <div><span>{s.name}</span><b>{s.value}</b></div>
                        <div className='an-bar'><i style={{ width: `${Math.min(100, s.pct)}%`, background: '#2563eb' }} /></div>
                        <small>{s.pct.toFixed(1)}%</small>
                    </div>
                ))}
                <p className='an-note'>Based on the last {MAX} ticks only. It does not predict the next tick.</p>
            </div>
        );
    })();

    const analysisTool = (() => {
        const gaps = Array.from({ length: 10 }, (_, d) => {
            const i = data.lastIndexOf(d);
            return i < 0 ? data.length : data.length - 1 - i;
        });
        const streak = (f: (d: number) => boolean) => {
            let cur = 0, best = 0, run = 0;
            data.forEach(d => { run = f(d) ? run + 1 : 0; if (run > best) best = run; });
            for (let i = data.length - 1; i >= 0 && f(data[i]); i -= 1) cur += 1;
            return { cur, best };
        };
        const se = streak(d => d % 2 === 0), so = streak(d => d % 2 === 1);
        const su = streak(d => d < barrier), sv = streak(d => d > barrier);
        return (
            <>
                <div className='an-card'>
                    <h3>Digit gaps (ticks since last seen)</h3>
                    <div className='an-circles'>
                        {gaps.map((g, d) => (
                            <div key={d} className={`an-c${d === last ? ' cur' : ''}`}><b>{d}</b><span>{g}</span></div>
                        ))}
                    </div>
                </div>
                <div className='an-card'>
                    <h3>Streaks</h3>
                    <table className='an-tbl'>
                        <thead><tr><th /><th>Now</th><th>Longest</th></tr></thead>
                        <tbody>
                            <tr><td>Even</td><td>{se.cur}</td><td>{se.best}</td></tr>
                            <tr><td>Odd</td><td>{so.cur}</td><td>{so.best}</td></tr>
                            <tr><td>Under {barrier}</td><td>{su.cur}</td><td>{su.best}</td></tr>
                            <tr><td>Over {barrier}</td><td>{sv.cur}</td><td>{sv.best}</td></tr>
                        </tbody>
                    </table>
                </div>
            </>
        );
    })();

    const slTools = (() => {
        const n = (v: string) => Number(v) || 0;
        const base = n(sl.stake), mult = Math.max(1, n(sl.mult)), po = n(sl.payout) / 100, steps = Math.min(15, Math.max(1, Math.round(n(sl.steps)))), pw = Math.min(99, Math.max(1, n(sl.win))) / 100;
        const rows: { i: number; stake: number; cum: number; prof: number; chance: number }[] = [];
        let cum = 0;
        for (let i = 1; i <= steps; i += 1) {
            const stake = base * Math.pow(mult, i - 1);
            const prof = stake * po - cum;
            cum += stake;
            rows.push({ i, stake, cum, prof, chance: Math.pow(1 - pw, i) * 100 });
        }
        const f = (k: keyof typeof sl) => (
            <input inputMode='decimal' value={sl[k]} onChange={e => setSl({ ...sl, [k]: e.target.value.replace(/[^0-9.]/g, '') })} />
        );
        return (
            <div className='an-card'>
                <h3>SL Tools · stake plan</h3>
                <div className='an-grid'>
                    <label><span>Base stake</span>{f('stake')}</label>
                    <label><span>Multiplier</span>{f('mult')}</label>
                    <label><span>Payout %</span>{f('payout')}</label>
                    <label><span>Win chance %</span>{f('win')}</label>
                    <label><span>Losses in a row</span>{f('steps')}</label>
                </div>
                <table className='an-tbl'>
                    <thead><tr><th>Loss</th><th>Next stake</th><th>Lost so far</th><th>Win gives</th><th>Chance</th></tr></thead>
                    <tbody>
                        {rows.map(r => (
                            <tr key={r.i}>
                                <td>{r.i}</td><td>{r.stake.toFixed(2)}</td><td>{r.cum.toFixed(2)}</td>
                                <td className={r.prof >= 0 ? 'pos' : 'neg'}>{r.prof.toFixed(2)}</td><td>{r.chance.toFixed(2)}%</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
                <p className='an-note'>A stop loss at "lost so far" for the loss you can afford. The chance column is the odds of that many losses in a row.</p>
            </div>
        );
    })();

    const tickAnalysis = (() => {
        const n = Math.min(prices.length, 40);
        const rows = [];
        let up = 0, down = 0;
        for (let i = prices.length - 1; i >= Math.max(1, prices.length - 200); i -= 1) {
            if (prices[i] > prices[i - 1]) up += 1; else if (prices[i] < prices[i - 1]) down += 1;
        }
        for (let i = prices.length - 1; i >= prices.length - n && i >= 1; i -= 1) {
            const dir = prices[i] > prices[i - 1] ? 1 : prices[i] < prices[i - 1] ? -1 : 0;
            rows.push({ p: prices[i].toFixed(pip.current), d: data[i], dir });
        }
        return (
            <div className='an-card'>
                <h3>Tick Analysis · {nameOf(symbol)}</h3>
                <div className='an-two'>
                    <Stat label='Up (last 200)' count={up} pct={(up / Math.max(1, up + down)) * 100} color='#10b981' />
                    <Stat label='Down (last 200)' count={down} pct={(down / Math.max(1, up + down)) * 100} color='#ef4444' />
                </div>
                <table className='an-tbl'>
                    <thead><tr><th>Price</th><th>Digit</th><th>Move</th></tr></thead>
                    <tbody>
                        {rows.map((r, i) => (
                            <tr key={i}>
                                <td>{r.p}</td><td>{r.d}</td>
                                <td className={r.dir > 0 ? 'pos' : r.dir < 0 ? 'neg' : ''}>{r.dir > 0 ? '▲ Up' : r.dir < 0 ? '▼ Down' : '–'}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        );
    })();

    const barAnalysis = (() => {
        const hi = Math.max(...candles.map(c => c.h), 0), lo = Math.min(...candles.map(c => c.l), Infinity);
        const rng = hi - lo || 1;
        const W = 300, H = 120, bw = W / Math.max(1, candles.length);
        const y = (v: number) => H - ((v - lo) / rng) * (H - 8) - 4;
        const ups = candles.filter(c => c.c >= c.o).length;
        return (
            <div className='an-card'>
                <label className='an-field an-field--row'>
                    <span>Bar size:</span>
                    <select value={gran} onChange={e => setGran(Number(e.target.value))}>
                        {GRANS.map(([g, n]) => <option key={g} value={g}>{n}</option>)}
                    </select>
                </label>
                <svg viewBox={`0 0 ${W} ${H}`} className='an-chart'>
                    {candles.map((c, i) => {
                        const x = i * bw + bw / 2;
                        const col = c.c >= c.o ? '#10b981' : '#ef4444';
                        return (
                            <g key={i}>
                                <line x1={x} x2={x} y1={y(c.h)} y2={y(c.l)} stroke={col} strokeWidth='1' />
                                <rect x={x - bw * 0.3} y={Math.min(y(c.o), y(c.c))} width={bw * 0.6} height={Math.max(1.5, Math.abs(y(c.o) - y(c.c)))} fill={col} />
                            </g>
                        );
                    })}
                </svg>
                <div className='an-two'>
                    <Stat label='Green bars' count={ups} pct={(ups / Math.max(1, candles.length)) * 100} color='#10b981' />
                    <Stat label='Red bars' count={candles.length - ups} pct={((candles.length - ups) / Math.max(1, candles.length)) * 100} color='#ef4444' />
                </div>
                <div className='an-dots'>
                    {[...candles].reverse().slice(0, 20).map((c, i) => (
                        <span key={i} className={c.c >= c.o ? 'g' : 'r'}>{c.c >= c.o ? '▲' : '▼'}</span>
                    ))}
                </div>
            </div>
        );
    })();

    return (
        <div className='an-page'>
            <div className='an-subtabs'>
                {SUBTABS.map(t => (
                    <button key={t} type='button' className={t === sub ? 'on' : ''} onClick={() => setSub(t)}>{t}</button>
                ))}
            </div>
            <div className='an-actions'>
                <button type='button' className='an-eye' onClick={() => setWide(true)}>Wide Eye</button>
                <button type='button' className='an-ai' onClick={launchAI}>Launch AI</button>
                <span className='an-i'>i</span>
                <em className='an-live'>{status}</em>
            </div>
            <div className='an-body'>
                {sub === 'Dcircles' && dcircles}
                {sub === 'Signals' && signals}
                {sub === 'Analysis Tool' && analysisTool}
                {sub === 'SL Tools' && slTools}
                {sub === 'All Analysis' && (<>{dcircles}{signals}{analysisTool}{barAnalysis}</>)}
                {sub === 'Tick Analysis' && tickAnalysis}
                {sub === 'Bar Analysis' && barAnalysis}
                {loading && (
                    <div className='an-load'>
                        <i />
                    </div>
                )}
            </div>

            {wide && (
                <div className='an-ov' onClick={() => setWide(false)}>
                    <div className='an-modal' onClick={e => e.stopPropagation()}>
                        <div className='an-modal__h'>
                            <b>Wide Eye · all markets (last 1000 ticks)</b>
                            <button type='button' onClick={() => setWide(false)} aria-label='Close'>✕</button>
                        </div>
                        {wideRows.length === 0 && <p className='an-note'>Scanning markets...</p>}
                        {wideRows.length > 0 && (
                            <table className='an-tbl an-tbl--w'>
                                <thead><tr><th>Market</th><th>Most</th><th>Least</th><th>Even</th><th>Over 4</th></tr></thead>
                                <tbody>
                                    {wideRows.map(r => (
                                        <tr key={r.sym} onClick={() => { setSymbol(r.sym); setWide(false); }}>
                                            <td>{r.name.replace(' Index', '')}</td>
                                            <td>{r.most} <small>{r.mostP.toFixed(1)}%</small></td>
                                            <td>{r.least} <small>{r.leastP.toFixed(1)}%</small></td>
                                            <td>{r.even.toFixed(1)}%</td>
                                            <td>{r.over.toFixed(1)}%</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        )}
                        <p className='an-note'>Tap a market to open it. These numbers describe past ticks only.</p>
                    </div>
                </div>
            )}
        </div>
    );
};

export default AnalysisView;
