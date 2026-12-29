import { useEffect, useMemo, useRef, useState } from 'react';
import { WS_SERVERS } from '@/components/shared/utils/config/config';
import { api_base } from '@/external/bot-skeleton';
import './live-analysis.scss';

const WINDOWS = [100, 250, 500, 1000, 2000, 5000];

const currentSymbol = (): string => {
    try {
        const ws = (window as any).Blockly?.derivWorkspace;
        const block = ws?.getAllBlocks().find((b: any) => b.type === 'trade_definition_market');
        const s = block?.getFieldValue('SYMBOL_LIST');
        if (s) return s;
    } catch {
        /* use default */
    }
    const first: any = (api_base as any)?.active_symbols?.[0];
    return first?.underlying_symbol || first?.symbol || 'R_100';
};

const symbolName = (code: string): string => {
    const list = ((api_base as any)?.active_symbols || []) as any[];
    const f = list.find(s => (s.underlying_symbol || s.symbol) === code);
    return f?.display_name || f?.underlying_symbol_name || code;
};

const R = 20;
const C = 2 * Math.PI * R;

const Panel = ({ onClose }: { onClose: () => void }) => {
    const [symbol] = useState(currentSymbol());
    const [win, setWin] = useState(1000);
    const [digits, setDigits] = useState<number[]>([]);
    const [quotes, setQuotes] = useState<number[]>([]);
    const [status, setStatus] = useState('Connecting...');
    const pip = useRef(2);

    useEffect(() => {
        const ws = new WebSocket(WS_SERVERS.PRODUCTION.replace(/^http/, 'ws'));
        const dg = (q: number) => Number(q.toFixed(pip.current).slice(-1));
        ws.onopen = () => ws.send(JSON.stringify({ ticks_history: symbol, count: 5000, end: 'latest', style: 'ticks' }));
        ws.onerror = () => setStatus('Connection problem');
        ws.onmessage = e => {
            const m = JSON.parse(e.data);
            if (m.error) return setStatus(`Error: ${m.error.message}`);
            if (m.history) {
                pip.current = m.pip_size ?? 2;
                const p = m.history.prices.map(Number);
                setQuotes(p);
                setDigits(p.map(dg));
                setStatus('Live');
                ws.send(JSON.stringify({ ticks: symbol, subscribe: 1 }));
            } else if (m.tick) {
                pip.current = m.tick.pip_size ?? pip.current;
                const q = Number(m.tick.quote);
                setQuotes(x => [...x, q].slice(-5000));
                setDigits(x => [...x, dg(q)].slice(-5000));
            }
        };
        return () => ws.close();
    }, [symbol]);

    const data = useMemo(() => digits.slice(-win), [digits, win]);
    const qd = useMemo(() => quotes.slice(-(win + 1)), [quotes, win]);
    const total = data.length || 1;
    const pct = useMemo(
        () => Array.from({ length: 10 }, (_, d) => (data.filter(x => x === d).length / total) * 100),
        [data, total]
    );
    const hi = pct.indexOf(Math.max(...pct));
    const lo = pct.indexOf(Math.min(...pct));
    const last = data.length ? data[data.length - 1] : -1;
    const lastQuote = quotes.length ? quotes[quotes.length - 1].toFixed(pip.current) : '...';
    const even = (data.filter(d => d % 2 === 0).length / total) * 100;
    const over4 = (data.filter(d => d > 4).length / total) * 100;
    let rise = 0;
    let moves = 0;
    for (let i = 1; i < qd.length; i += 1) {
        if (qd[i] !== qd[i - 1]) {
            moves += 1;
            if (qd[i] > qd[i - 1]) rise += 1;
        }
    }
    const risePct = moves ? (rise / moves) * 100 : 50;
    const recent = data.slice(-10);

    const Row = ({ a, b, pa, ca, cb }: { a: string; b: string; pa: number; ca: string; cb: string }) => (
        <div className='la-row'>
            <div className='la-row__labels'>
                <span style={{ color: ca }}>{a} {pa.toFixed(1)}%</span>
                <span style={{ color: cb }}>{b} {(100 - pa).toFixed(1)}%</span>
            </div>
            <div className='la-row__bar'>
                <i style={{ width: `${pa}%` }} />
            </div>
        </div>
    );

    return (
        <div className='la-overlay' onClick={onClose}>
            <div className='la-panel' onClick={e => e.stopPropagation()}>
                <div className='la-head'>
                    <div>
                        <small>LIVE ANALYSIS</small>
                        <b>Digit Distribution</b>
                    </div>
                    <select value={win} onChange={e => setWin(Number(e.target.value))}>
                        {WINDOWS.map(n => <option key={n} value={n}>{n}</option>)}
                    </select>
                    <button type='button' onClick={onClose} aria-label='Close'>✕</button>
                </div>
                <div className='la-top'>
                    <div className='la-market'>
                        <small>SELECTED MARKET</small>
                        <b>{symbolName(symbol)}</b>
                        <span>{symbol}</span>
                    </div>
                    <div className='la-price'>
                        <small>CURRENT PRICE</small>
                        <b>
                            {lastQuote.slice(0, -1)}
                            <em>{lastQuote.slice(-1)}</em>
                        </b>
                    </div>
                </div>
                <div className='la-circles'>
                    {pct.map((p, d) => (
                        <div key={d} className={`la-c${d === last ? ' la-c--now' : ''}${d === hi || d === lo ? '' : ' la-c--plain'}`}>
                            {(d === hi || d === lo) && (
                                <svg viewBox='0 0 50 50'>
                                    <circle cx='25' cy='25' r={R} fill='none' stroke='#e5e7eb' strokeWidth='3' />
                                    <circle
                                        cx='25' cy='25' r={R} fill='none' strokeWidth='3' strokeLinecap='round'
                                        stroke={d === hi ? '#14b8a6' : '#ef4444'}
                                        strokeDasharray={`${(p / 20) * C} ${C}`} transform='rotate(-90 25 25)'
                                    />
                                </svg>
                            )}
                            <div className='la-c__t'><b>{d}</b><span>{p.toFixed(1)}%</span></div>
                        </div>
                    ))}
                </div>
                <div className='la-chips'>
                    {recent.map((d, i) => (
                        <span key={i} className={d % 2 === 0 ? 'e' : 'o'}>{d}</span>
                    ))}
                </div>
                <Row a='EVEN' b='ODD' pa={even} ca='#15803d' cb='#b91c1c' />
                <Row a='RISE' b='FALL' pa={risePct} ca='#15803d' cb='#b91c1c' />
                <Row a='OVER 4' b='UNDER 5' pa={over4} ca='#15803d' cb='#b91c1c' />
                <p className='la-note'>{status} · past ticks only, not a prediction</p>
            </div>
        </div>
    );
};

const LiveAnalysis = () => {
    const [open, setOpen] = useState(false);
    return (
        <>
            <span
                className='toolbar__icon'
                id='db-toolbar__live-analysis-button'
                title='Live analysis'
                onClick={() => setOpen(true)}
            >
                <svg width='16' height='16' viewBox='0 0 16 16'>
                    <circle cx='4.5' cy='4.5' r='3' fill='#22c55e' />
                    <circle cx='11.5' cy='4.5' r='3' fill='#3b82f6' />
                    <circle cx='4.5' cy='11.5' r='3' fill='#f59e0b' />
                    <circle cx='11.5' cy='11.5' r='3' fill='#ef4444' />
                </svg>
            </span>
            {open && <Panel onClose={() => setOpen(false)} />}
        </>
    );
};

export default LiveAnalysis;
