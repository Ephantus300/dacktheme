import { useEffect, useMemo, useRef, useState } from 'react';
import { WS_SERVERS } from '@/components/shared/utils/config/config';
import './tools.scss';

const SYMBOLS: [string, string][] = [
    ['R_10', 'Volatility 10'], ['R_25', 'Volatility 25'], ['R_50', 'Volatility 50'], ['R_75', 'Volatility 75'],
    ['R_100', 'Volatility 100'], ['1HZ10V', 'Volatility 10 (1s)'], ['1HZ25V', 'Volatility 25 (1s)'],
    ['1HZ50V', 'Volatility 50 (1s)'], ['1HZ75V', 'Volatility 75 (1s)'], ['1HZ100V', 'Volatility 100 (1s)'],
];

const AnalysisTool = () => {
    const [symbol, setSymbol] = useState('R_100');
    const [window_size, setWindowSize] = useState(1000);
    const [digits, setDigits] = useState<number[]>([]);
    const [status, setStatus] = useState('Connecting...');
    const pip = useRef(2);

    useEffect(() => {
        setDigits([]);
        setStatus('Connecting...');
        const url = WS_SERVERS.PRODUCTION.replace(/^http/, 'ws');
        const ws = new WebSocket(url);
        const toDigit = (q: number) => Number(q.toFixed(pip.current).slice(-1));
        ws.onopen = () => ws.send(JSON.stringify({ ticks_history: symbol, count: 1000, end: 'latest', style: 'ticks' }));
        ws.onerror = () => setStatus('Connection problem. Check your internet and reopen this tab.');
        ws.onmessage = e => {
            const msg = JSON.parse(e.data);
            if (msg.error) return setStatus(`Error: ${msg.error.message}`);
            if (msg.history) {
                pip.current = msg.pip_size ?? 2;
                setDigits(msg.history.prices.map((p: number) => toDigit(Number(p))));
                setStatus('Live');
                ws.send(JSON.stringify({ ticks: symbol, subscribe: 1 }));
            } else if (msg.tick) {
                pip.current = msg.tick.pip_size ?? pip.current;
                setDigits(d => [...d, toDigit(Number(msg.tick.quote))].slice(-1000));
            }
        };
        return () => ws.close();
    }, [symbol]);

    const data = useMemo(() => digits.slice(-window_size), [digits, window_size]);
    const total = data.length || 1;
    const counts = Array.from({ length: 10 }, (_, d) => data.filter(x => x === d).length);
    const pct = counts.map(c => (c / total) * 100);
    const hi = pct.indexOf(Math.max(...pct));
    const lo = pct.indexOf(Math.min(...pct));
    const last = data.length ? data[data.length - 1] : -1;
    const even = (data.filter(d => d % 2 === 0).length / total) * 100;
    const over4 = (data.filter(d => d > 4).length / total) * 100;
    const recent = data.slice(-10);

    return (
        <div className='dt-tool'>
            <h2>Analysis Tool</h2>
            <p>Live last-digit statistics from real market ticks. Status: {status}</p>
            <div className='dt-panel'>
                <div className='dt-row'>
                    <label>Market
                        <select value={symbol} onChange={e => setSymbol(e.target.value)}>
                            {SYMBOLS.map(([v, n]) => <option key={v} value={v}>{n}</option>)}
                        </select>
                    </label>
                    <label>Last ticks
                        <select value={window_size} onChange={e => setWindowSize(Number(e.target.value))}>
                            {[100, 250, 500, 1000].map(n => <option key={n} value={n}>{n}</option>)}
                        </select>
                    </label>
                </div>
                <div className='dt-digits'>
                    {pct.map((p, d) => (
                        <div key={d} className={`dt-digit${d === hi ? ' dt-digit--hi' : ''}${d === lo ? ' dt-digit--lo' : ''}${d === last ? ' dt-digit--now' : ''}`}>
                            <b>{d}</b><span>{p.toFixed(1)}%</span>
                        </div>
                    ))}
                </div>
                <p className='dt-note'>Green ring: most frequent. Red ring: least frequent. Dark circle: latest digit.</p>
            </div>
            <div className='dt-stats'>
                <div>Even: {even.toFixed(1)}%</div><div>Odd: {(100 - even).toFixed(1)}%</div>
                <div>Over 4: {over4.toFixed(1)}%</div><div>Under 5: {(100 - over4).toFixed(1)}%</div>
                <div>Hottest digit: {data.length ? hi : '-'}</div><div>Coldest digit: {data.length ? lo : '-'}</div>
            </div>
            <div className='dt-panel'>Last 10 digits: <b>{recent.join(' ') || '-'}</b></div>
            <p className='dt-note'>These are statistics of past ticks. They do not predict the next tick and do not guarantee profit.</p>
        </div>
    );
};

export default AnalysisTool;
