import { useEffect, useRef, useState } from 'react';
import { WS_SERVERS } from '@/components/shared/utils/config/config';
import './precision-tool.scss';

const SYMS: [string, string][] = [
    ['R_10', 'Volatility 10'], ['R_25', 'Volatility 25'], ['R_50', 'Volatility 50'], ['R_75', 'Volatility 75'], ['R_100', 'Volatility 100'],
    ['1HZ10V', 'Volatility 10 (1s)'], ['1HZ15V', 'Volatility 15 (1s)'], ['1HZ25V', 'Volatility 25 (1s)'], ['1HZ30V', 'Volatility 30 (1s)'],
    ['1HZ50V', 'Volatility 50 (1s)'], ['1HZ75V', 'Volatility 75 (1s)'], ['1HZ90V', 'Volatility 90 (1s)'], ['1HZ100V', 'Volatility 100 (1s)'],
    ['1HZ150V', 'Volatility 150 (1s)'], ['1HZ200V', 'Volatility 200 (1s)'], ['1HZ250V', 'Volatility 250 (1s)'], ['1HZ300V', 'Volatility 300 (1s)'],
];
const nameOf = (id: string) => (SYMS.find(x => x[0] === id) || [id, id])[1];
const ZOOMS = [20, 40, 60, 120, 200];
const WIN = 100;
const READY_RATE = 72; // recent hit-rate needed before the tool says TRADE NOW

type Side = 'over' | 'under';
const fav = (side: Side, d: number) => (side === 'over' ? d > 2 : d < 7);
const rate = (side: Side, digits: number[]) => {
    const d = digits.slice(-WIN);
    return d.length ? (d.filter(x => fav(side, x)).length / d.length) * 100 : 0;
};

// the market the Bot Builder bot is currently set to (same lookup the Live Analysis popup uses)
const botMarket = (): string | null => {
    try {
        const ws = (window as any).Blockly?.derivWorkspace;
        const block = ws?.getAllBlocks().find((b: any) => b.type === 'trade_definition_market');
        const s = block?.getFieldValue('SYMBOL_LIST');
        return s || null;
    } catch {
        return null;
    }
};

type Live = { p: number[]; d: number[]; t: number[]; pip: number };
const hhmmss = (e: number) => new Date(e * 1000).toLocaleTimeString('en-GB');

const PrecisionTool = () => {
    const [best, setBest] = useState<{ sym: string; side: Side; rate: number } | null>(null);
    const [scanning, setScanning] = useState(true);
    const [bot, setBot] = useState<string | null>(null);
    const [live, setLive] = useState<Live | null>(null);
    const [zoom, setZoom] = useState(2);
    const [manual, setManual] = useState<Side | null>(null);
    const [hist, setHist] = useState<{ t: string; name: string; side: Side; digit: number }[]>([]);
    const [hint, setHint] = useState('');
    const prevReady = useRef(false);

    // follow the bot's market automatically
    useEffect(() => {
        const read = () => setBot(botMarket());
        read();
        const id = setInterval(read, 1500);
        return () => clearInterval(id);
    }, []);
    const botOk = bot && SYMS.some(x => x[0] === bot) ? bot : null;
    const analysed = botOk || best?.sym || null;

    // scan every volatility market for the best Over 2 / Under 7 hit-rate
    useEffect(() => {
        let dead = false;
        let ws: WebSocket | null = null;
        const run = () => {
            setScanning(true);
            const got: Record<string, number[]> = {};
            ws = new WebSocket(WS_SERVERS.PRODUCTION.replace(/^http/, 'ws'));
            let over = false;
            const w = ws;
            const finish = () => {
                if (over) return;
                over = true;
                try {
                    w.close();
                } catch {
                    /* ignore */
                }
                if (dead) return;
                let b: { sym: string; side: Side; rate: number } | null = null;
                Object.keys(got).forEach(sym => {
                    (['over', 'under'] as Side[]).forEach(side => {
                        const r = rate(side, got[sym]);
                        if (!b || r > b.rate) b = { sym, side, rate: r };
                    });
                });
                if (b) setBest(b);
                setScanning(false);
            };
            const timer = setTimeout(finish, 7000);
            w.onopen = () => SYMS.forEach(([s]) => w.send(JSON.stringify({ ticks_history: s, count: WIN, end: 'latest', style: 'ticks' })));
            w.onmessage = e => {
                const m = JSON.parse(e.data);
                if (!m.history) return;
                const ps = m.pip_size ?? 2;
                got[m.echo_req?.ticks_history] = m.history.prices.map((q: any) => Number(Number(q).toFixed(ps).slice(-1)));
                if (Object.keys(got).length >= SYMS.length) {
                    clearTimeout(timer);
                    finish();
                }
            };
            w.onerror = () => {
                clearTimeout(timer);
                finish();
            };
        };
        run();
        const iv = setInterval(run, 20000);
        return () => {
            dead = true;
            clearInterval(iv);
            try {
                ws?.close();
            } catch {
                /* ignore */
            }
        };
    }, []);

    // live ticks of the market being analysed
    useEffect(() => {
        setLive(null);
        setManual(null);
        if (!analysed) return undefined;
        const ws = new WebSocket(WS_SERVERS.PRODUCTION.replace(/^http/, 'ws'));
        ws.onopen = () => ws.send(JSON.stringify({ ticks_history: analysed, count: 300, end: 'latest', style: 'ticks', subscribe: 1 }));
        ws.onmessage = e => {
            const m = JSON.parse(e.data);
            if (m.error) return;
            if (m.history) {
                const pip = m.pip_size ?? 2;
                const p = m.history.prices.map(Number);
                setLive({ p, t: m.history.times.map(Number), pip, d: p.map((q: number) => Number(q.toFixed(pip).slice(-1))) });
            } else if (m.tick) {
                const q = Number(m.tick.quote);
                setLive(l => {
                    if (!l) return l;
                    const pip = m.tick.pip_size ?? l.pip;
                    return {
                        pip,
                        p: [...l.p, q].slice(-400),
                        t: [...l.t, Number(m.tick.epoch)].slice(-400),
                        d: [...l.d, Number(q.toFixed(pip).slice(-1))].slice(-400),
                    };
                });
            }
        };
        return () => {
            try {
                ws.close();
            } catch {
                /* ignore */
            }
        };
    }, [analysed]);

    const digits = live?.d || [];
    const last = digits.length ? digits[digits.length - 1] : -1;
    const win = digits.slice(-WIN);
    const pcts = Array.from({ length: 10 }, (_, k) => (win.length ? (win.filter(x => x === k).length / win.length) * 100 : 0));
    const hot = pcts.indexOf(Math.max(...pcts));
    const cold = pcts.indexOf(Math.min(...pcts));
    const rOver = rate('over', digits);
    const rUnder = rate('under', digits);
    const auto: Side = rOver >= rUnder ? 'over' : 'under';
    const side: Side = manual || auto;
    const r = side === 'over' ? rOver : rUnder;
    const tail = digits.slice(-2);
    const ready = !!live && win.length >= 50 && r >= READY_RATE && tail.length === 2 && tail.every(d => fav(side, d));

    useEffect(() => {
        if (ready && !prevReady.current && analysed) {
            setHist(h => [{ t: new Date().toLocaleTimeString('en-GB'), name: nameOf(analysed), side, digit: last }, ...h].slice(0, 6));
        }
        prevReady.current = ready;
    }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps

    // ---- chart ----
    const W = 360;
    const H = 172;
    const n = Math.min(ZOOMS[zoom], live?.p.length || 0);
    const pts = live ? live.p.slice(-n) : [];
    const times = live ? live.t.slice(-n) : [];
    let chart: any = null;
    if (pts.length > 2) {
        const mn = Math.min(...pts);
        const mx = Math.max(...pts);
        const pad = (mx - mn || 1) * 0.35;
        const lo = mn - pad;
        const hi = mx + pad;
        const X0 = 12;
        const X1 = W * 0.82;
        const xs = (i: number) => X0 + (i / (pts.length - 1)) * (X1 - X0);
        const ys = (v: number) => 18 + (1 - (v - lo) / (hi - lo)) * (H - 80);
        const line = pts.map((v, i) => `${i ? 'L' : 'M'}${xs(i).toFixed(1)},${ys(v).toFixed(1)}`).join(' ');
        const lastY = ys(pts[pts.length - 1]);
        const step = mx - mn > 20 ? 10 : 1;
        const grid = Math.round(pts[pts.length - 1] / step) * step;
        const gy = ys(grid);
        const labels = [0, 1, 2, 3].map(k => Math.round((k / 3) * (pts.length - 1)));
        chart = (
            <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio='none'>
                <defs>
                    <linearGradient id='ptg' x1='0' y1='0' x2='0' y2='1'>
                        <stop offset='0' stopColor='#cfd3da' stopOpacity='.55' />
                        <stop offset='1' stopColor='#cfd3da' stopOpacity='0' />
                    </linearGradient>
                </defs>
                {labels.map((li, k) => (
                    <line key={k} x1={xs(li)} x2={xs(li)} y1='0' y2={H - 22} stroke='#e6e8ec' strokeWidth='.7' />
                ))}
                {gy > 8 && gy < H - 40 && <line x1='0' x2={W} y1={gy} y2={gy} stroke='#e6e8ec' strokeWidth='.7' />}
                <path d={`${line} L${xs(pts.length - 1)},${H - 22} L${X0},${H - 22} Z`} fill='url(#ptg)' />
                <path d={line} fill='none' stroke='#111' strokeWidth='1.1' />
                <rect x={X1 + 6} y={lastY - 9} width={W - X1 - 8} height='18' rx='4' fill='#000' />
                <text x={X1 + 6 + (W - X1 - 8) / 2} y={lastY + 4} textAnchor='middle' fontSize='10.5' fontWeight='700' fill='#fff'>
                    {pts[pts.length - 1].toFixed(live?.pip ?? 2)}
                </text>
                {gy > 8 && gy < H - 40 && (
                    <text x={W - 6} y={gy + 12} textAnchor='end' fontSize='8.5' fill='#8b93a1'>
                        {grid.toFixed(2)}
                    </text>
                )}
                {labels.map((li, k) => (
                    <text key={k} x={Math.min(xs(li), W - 24)} y={H - 6} textAnchor={k === 0 ? 'start' : 'middle'} fontSize='8.5' fill='#8b93a1'>
                        {times[li] ? hhmmss(times[li]) : ''}
                    </text>
                ))}
            </svg>
        );
    }
    const order = pcts.map((p, i) => [p, i]).sort((a, b) => b[0] - a[0]).map(x => x[1]);
    const ring = (d: number) => (order[0] === d ? 'hi' : order[9] === d ? 'lo' : '');

    const press = () => {
        setHint(ready ? "Press the site's Run button to start your bot." : 'Wait for TRADE NOW, then press the site\'s Run button.');
        setTimeout(() => setHint(''), 3500);
    };

    return (
        <div className='dt-tool pt'>
            <div className='pt-chart'>
                <div className='pt-zoom'>
                    <button type='button' onClick={() => setZoom(z => Math.max(0, z - 1))}>+</button>
                    <button type='button' onClick={() => setZoom(2)} aria-label='Reset'>◎</button>
                    <button type='button' onClick={() => setZoom(z => Math.min(ZOOMS.length - 1, z + 1))}>−</button>
                </div>
                {chart || <div className='pt-load'>{analysed ? 'Loading ticks...' : 'Scanning markets...'}</div>}
                {live && (
                    <div className='pt-dg'>
                        {pcts.map((p, d) => (
                            <div key={d} className={`pt-c ${ring(d)}`}>
                                <b>{d}</b>
                                <span>{p.toFixed(1)}%</span>
                                {d === last && <i />}
                            </div>
                        ))}
                    </div>
                )}
            </div>

            <div className='pt-hc'>
                <span>🔥 HOT: Digit <b className='h'>{live ? hot : '-'}</b></span>
                <span>❄️ COLD: Digit <b className='c'>{live ? cold : '-'}</b></span>
            </div>

            <div className='pt-pill'>
                <button type='button' className={side === 'over' ? 'on' : ''} onClick={() => setManual('over')}>OVER 2</button>
                <button type='button' className={side === 'under' ? 'on' : ''} onClick={() => setManual('under')}>UNDER 7</button>
            </div>

            <div className='pt-sug'>
                💡 Suggest: <b>{best ? nameOf(best.sym) : scanning ? 'scanning...' : '--'}</b> Win Rate: <b>{best ? `${best.rate.toFixed(0)}%` : '--'}</b>
            </div>
            {botOk && <div className='pt-follow'>Following your bot's market: {nameOf(botOk)}</div>}
            {bot && !botOk && <div className='pt-follow'>Your bot's market isn't a Volatility index, so the tool uses the suggested market.</div>}

            <div className='pt-card'>
                <h3>Touch History</h3>
                <p className='pt-st'>{ready ? 'Entry confirmed' : live ? 'Waiting for entry...' : 'Scanning markets...'}</p>
                <button type='button' className={`pt-go ${ready ? 'go' : 'wait'}`} onClick={press}>
                    {ready ? 'TRADE NOW' : 'PREPARING...'}
                </button>
                <p className='pt-ed'>Entry Digit : {ready ? last : '--'}</p>
                {hint && <p className='pt-hint'>{hint}</p>}
                {hist.length > 0 && (
                    <ul className='pt-hist'>
                        {hist.map((h, i) => (
                            <li key={i}>
                                <span>{h.t}</span>
                                <b>{h.name}</b>
                                <em>{h.side === 'over' ? 'OVER 2' : 'UNDER 7'} · digit {h.digit}</em>
                            </li>
                        ))}
                    </ul>
                )}
            </div>
            <p className='pt-note'>Win Rate is how often this side hit in the last {WIN} ticks. It is not a prediction, so no signal can promise a win.</p>
        </div>
    );
};

export default PrecisionTool;
