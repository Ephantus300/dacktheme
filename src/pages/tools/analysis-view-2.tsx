import { useEffect, useMemo, useRef, useState } from 'react';
import { WS_SERVERS } from '@/components/shared/utils/config/config';
import './analysis-view.scss';

const SYMBOLS: [string, string][] = [
    ['R_10', 'Volatility 10 Index'], ['R_25', 'Volatility 25 Index'], ['R_50', 'Volatility 50 Index'],
    ['R_75', 'Volatility 75 Index'], ['R_100', 'Volatility 100 Index'], ['1HZ10V', 'Volatility 10 (1s) Index'],
    ['1HZ25V', 'Volatility 25 (1s) Index'], ['1HZ50V', 'Volatility 50 (1s) Index'],
    ['1HZ75V', 'Volatility 75 (1s) Index'], ['1HZ100V', 'Volatility 100 (1s) Index'],
];
const MAX = 5000;
const WINDOWS = [50, 100, 200, 300, 500, 1000, 2000, 3000, 5000];
const SUBTABS = ['Dcircles', 'Signals', 'Analysis Tool', 'SL Tools', 'All Analysis', 'Tick Analysis'];

const Bar = ({ label, count, pct, color }: { label: string; count: number; pct: number; color: string }) => (
    <div className='ap-stat'>
        <div className='ap-stat__name'>{label}</div>
        <div className='ap-stat__num'>
            <b>{count}</b> <span>({pct.toFixed(1)}%)</span>
        </div>
        <div className='ap-bar'>
            <i style={{ width: `${Math.min(100, pct)}%`, background: color }} />
        </div>
    </div>
);

const AnalysisView = () => {
    const [sub, setSub] = useState('Dcircles');
    const [symbol, setSymbol] = useState('1HZ10V');
    const [win, setWin] = useState(1000);
    const [digits, setDigits] = useState<number[]>([]);
    const [price, setPrice] = useState('');
    const [status, setStatus] = useState('Connecting...');
    const [barrier, setBarrier] = useState(5);
    const [more, setMore] = useState(false);
    const pip = useRef(2);

    useEffect(() => {
        setDigits([]);
        setPrice('');
        setStatus('Connecting...');
        const ws = new WebSocket(WS_SERVERS.PRODUCTION.replace(/^http/, 'ws'));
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
                if (p.length) setPrice(p[p.length - 1].toFixed(pip.current));
                setStatus('Live');
                ws.send(JSON.stringify({ ticks: symbol, subscribe: 1 }));
            } else if (m.tick) {
                pip.current = m.tick.pip_size ?? pip.current;
                const q = Number(m.tick.quote);
                setPrice(q.toFixed(pip.current));
                setDigits(d => [...d, dg(q)].slice(-MAX));
            }
        };
        return () => ws.close();
    }, [symbol]);

    const data = useMemo(() => digits.slice(-win), [digits, win]);
    const total = data.length || 1;
    const counts = useMemo(() => Array.from({ length: 10 }, (_, d) => data.filter(x => x === d).length), [data]);
    const pct = counts.map(c => (c / total) * 100);
    const last = data.length ? data[data.length - 1] : -1;
    const order = [...pct.keys()].sort((a, b) => pct[b] - pct[a]);
    const green = order[0];
    const blue = order[1];
    const red = order[9];
    const orange = order[8];

    const even = data.filter(d => d % 2 === 0).length;
    const odd = data.length - even;
    const under = data.filter(d => d < barrier).length;
    const equal = data.filter(d => d === barrier).length;
    const over = data.filter(d => d > barrier).length;

    const recentEO = data.slice(-(more ? 60 : 10)).reverse();
    const recentUO = recentEO;
    const circleClass = (d: number) =>
        `${d === green ? 'green' : d === blue ? 'blue' : d === red ? 'red' : d === orange ? 'orange' : ''}${d === last ? ' cur' : ''}`;

    return (
        <div className='ap-page'>
            <div className='ap-title'>🔍 Analysis Tool</div>
            <div className='ap-subtabs'>
                {SUBTABS.map(t => (
                    <button key={t} type='button' className={t === sub ? 'on' : ''} onClick={() => setSub(t)}>{t}</button>
                ))}
            </div>
            {sub !== 'Dcircles' && sub !== 'All Analysis' && (
                <div className='ap-card'>
                    <h3>{sub}</h3>
                    <p className='ap-legend'>This section is coming soon. Dcircles and All Analysis are ready now.</p>
                </div>
            )}
            {(sub === 'Dcircles' || sub === 'All Analysis') && (
                <>
                    <div className='ap-card'>
                        <label className='ap-field'>
                            <span>📊 Select Market:</span>
                            <select value={symbol} onChange={e => setSymbol(e.target.value)}>
                                {SYMBOLS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}
                            </select>
                        </label>
                        <div className='ap-price'>
                            <b>{price || '...'}</b>
                            <em>{last >= 0 ? last : ''}</em>
                        </div>
                        <div className='ap-win'>
                            <label>🕒 Ticks window:
                                <select value={win} onChange={e => setWin(Number(e.target.value))}>
                                    {WINDOWS.map(n => <option key={n} value={n}>{n}</option>)}
                                </select>
                            </label>
                            <span>(50–5000)</span>
                        </div>
                        <div className='ap-head'>
                            <span>☰ Last {win} ticks digit distribution</span>
                            <small>{data.length}/{win}</small>
                        </div>
                        <div className='ap-circles'>
                            {pct.map((p, d) => (
                                <div key={d} className={`ap-c ${circleClass(d)}`}>
                                    <b>{d}</b>
                                    <span>{p.toFixed(1)}%</span>
                                </div>
                            ))}
                        </div>
                        <p className='ap-legend'>Pointer = current digit · Green most · Blue 2nd most · Orange 2nd least · Red least · {status}</p>
                    </div>

                    <div className='ap-two'>
                        <div className='ap-card'>
                            <h3>📊 Even/Odd</h3>
                            <Bar label='Even' count={even} pct={(even / total) * 100} color='#10b981' />
                            <Bar label='Odd' count={odd} pct={(odd / total) * 100} color='#ef4444' />
                            <h4>Recent E/O:</h4>
                            <div className='ap-dots'>
                                {recentEO.map((d, i) => (
                                    <span key={i} className={d % 2 === 0 ? 'g' : 'r'}>{d % 2 === 0 ? 'E' : 'O'}</span>
                                ))}
                            </div>
                            <button type='button' className='ap-more' onClick={() => setMore(v => !v)}>{more ? 'Less' : 'More'}</button>
                        </div>
                        <div className='ap-card'>
                            <h3>⇅ Over/Under</h3>
                            <Bar label='Under' count={under} pct={(under / total) * 100} color='#10b981' />
                            <Bar label='Equal' count={equal} pct={(equal / total) * 100} color='#6b7280' />
                            <Bar label='Over' count={over} pct={(over / total) * 100} color='#ef4444' />
                            <h4>Recent U/=/O:</h4>
                            <div className='ap-dots'>
                                {recentUO.map((d, i) => {
                                    const k = d < barrier ? 'U' : d === barrier ? '=' : 'O';
                                    return <span key={i} className={k === 'U' ? 'g' : k === '=' ? 'n' : 'r'}>{k}</span>;
                                })}
                            </div>
                            <label className='ap-barrier'>Over/Under:
                                <select value={barrier} onChange={e => setBarrier(Number(e.target.value))}>
                                    {Array.from({ length: 10 }, (_, d) => <option key={d} value={d}>{d}</option>)}
                                </select>
                            </label>
                        </div>
                    </div>
                    <p className='ap-legend'>Statistics describe past ticks only and do not predict the next one.</p>
                </>
            )}
        </div>
    );
};

export default AnalysisView;
