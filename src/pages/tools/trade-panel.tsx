import { useEffect, useMemo, useRef, useState } from 'react';
import { observer } from 'mobx-react-lite';
import { WS_SERVERS } from '@/components/shared/utils/config/config';
import { api_base } from '@/external/bot-skeleton';
import { useStore } from '@/hooks/useStore';
import './dtrader.scss';

type TSym = { code: string; name: string; group: string };
type TType = {
    id: string;
    name: string;
    cat: string;
    ico: [string, string];
    a?: [string, string];
    b?: [string, string];
    barrier?: 'digit' | 'offset' | 'same' | 'strike';
    dur?: 'ticks' | 'both' | 'min';
    single?: boolean;
    toggle?: boolean;
    soon?: boolean;
};

const FALLBACK: TSym[] = [
    ['R_10', 'Volatility 10 Index'], ['R_25', 'Volatility 25 Index'], ['R_50', 'Volatility 50 Index'],
    ['R_75', 'Volatility 75 Index'], ['R_100', 'Volatility 100 Index'], ['1HZ10V', 'Volatility 10 (1s) Index'],
    ['1HZ25V', 'Volatility 25 (1s) Index'], ['1HZ50V', 'Volatility 50 (1s) Index'],
    ['1HZ75V', 'Volatility 75 (1s) Index'], ['1HZ100V', 'Volatility 100 (1s) Index'],
].map(([code, name]) => ({ code, name, group: 'Derived' }));

const TYPES: TType[] = [
    { id: 'accu', name: 'Accumulators', cat: '', ico: ['accu', 'accu'], a: ['ACCU', 'Buy'], single: true },
    { id: 'vanilla', name: 'Call/Put', cat: 'Vanillas', ico: ['rise', 'fall'], a: ['VANILLALONGCALL', 'Call'], b: ['VANILLALONGPUT', 'Put'], barrier: 'strike', dur: 'min', single: true, toggle: true },
    { id: 'turbo', name: 'Turbos', cat: 'Turbos', ico: ['rise', 'fall'], soon: true },
    { id: 'md', name: 'Matches/Differs', cat: 'Digits', ico: ['match', 'match'], a: ['DIGITMATCH', 'Matches'], b: ['DIGITDIFF', 'Differs'], barrier: 'digit', dur: 'ticks' },
    { id: 'eo', name: 'Even/Odd', cat: 'Digits', ico: ['even', 'odd'], a: ['DIGITEVEN', 'Even'], b: ['DIGITODD', 'Odd'], dur: 'ticks' },
    { id: 'ou', name: 'Over/Under', cat: 'Digits', ico: ['over', 'under'], a: ['DIGITOVER', 'Over'], b: ['DIGITUNDER', 'Under'], barrier: 'digit', dur: 'ticks' },
    { id: 'rf', name: 'Rise/Fall', cat: 'Ups & Downs', ico: ['rise', 'fall'], a: ['CALL', 'Rise'], b: ['PUT', 'Fall'], dur: 'both' },
    { id: 'hl', name: 'Higher/Lower', cat: 'Ups & Downs', ico: ['higher', 'lower'], a: ['CALL', 'Higher'], b: ['PUT', 'Lower'], barrier: 'offset', dur: 'min' },
    { id: 'tnt', name: 'Touch/No Touch', cat: 'Touch & No Touch', ico: ['rise', 'fall'], a: ['ONETOUCH', 'Touch'], b: ['NOTOUCH', 'No Touch'], barrier: 'same', dur: 'both' },
];

const CATS = ['', 'Vanillas', 'Turbos', 'Digits', 'Ups & Downs', 'Touch & No Touch'];

const TICK_DUR = Array.from({ length: 10 }, (_, i) => `t${i + 1}`);
const MIN_DUR = ['m1', 'm2', 'm3', 'm5', 'm10', 'm15', 'm30', 'm60'];
const durLabel = (d: string) => (d[0] === 't' ? `${d.slice(1)} tick${d.slice(1) === '1' ? '' : 's'}` : `${d.slice(1)} min${d.slice(1) === '1' ? '' : 's'}`);

const emsg = (e: any): string => e?.message || e?.error?.message || (typeof e === 'string' ? e : '');

const send = async (req: Record<string, unknown>) => {
    if (!api_base.api) throw new Error('Not connected yet. Wait a few seconds and try again.');
    let res: any;
    try {
        res = await api_base.api.send(req);
    } catch (e: any) {
        throw new Error(emsg(e) || 'Request failed. Please try again.');
    }
    if (res?.error) throw new Error(res.error.message);
    return res;
};

const Ico = ({ k, c = '#ec3f3f' }: { k: string; c?: string }) => {
    const p = { stroke: c, strokeWidth: 1.7, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, fill: 'none' };
    let body: any;
    switch (k) {
        case 'match':
            body = <g {...p}><path d='M8 1.5v4M8 10.5v4M1.5 8h4M10.5 8h4M3.4 3.4l2.4 2.4M10.2 10.2l2.4 2.4M12.6 3.4l-2.4 2.4M5.8 10.2l-2.4 2.4' /></g>;
            break;
        case 'even':
            body = <g fill={c}><rect x='2' y='2' width='5' height='5' rx='1' /><rect x='9' y='2' width='5' height='5' rx='1' /><rect x='2' y='9' width='5' height='5' rx='1' /><rect x='9' y='9' width='5' height='5' rx='1' /></g>;
            break;
        case 'odd':
            body = <g fill={c}><path d='M8 2l3 5H5z' /><path d='M4.5 9l3 5h-6zM11.5 9l3 5h-6z' /></g>;
            break;
        case 'over':
        case 'higher':
            body = <g {...p}><path d='M3 12L13 4M8 4h5v5' />{k === 'higher' && <path d='M2 14h3M7 14h3' />}</g>;
            break;
        case 'under':
        case 'lower':
            body = <g {...p}><path d='M3 4l10 8M13 7v5H8' />{k === 'lower' && <path d='M2 2h3M7 2h3' />}</g>;
            break;
        case 'accu':
            body = <g {...p}><path d='M2 12l3-3 3 2 5-6M3 14h10' /></g>;
            break;
        case 'rise':
            body = <g {...p}><path d='M2 12l4-4 3 3 5-6M10 5h4v4' /></g>;
            break;
        case 'fall':
            body = <g {...p}><path d='M2 4l4 4 3-3 5 6M10 11h4V7' /></g>;
            break;
        default:
            body = <g {...p}><path d='M2 12l4-4 3 3 5-6' /></g>;
    }
    return <svg viewBox='0 0 16 16' width='100%' height='100%'>{body}</svg>;
};

const R = 21;
const C = 2 * Math.PI * R;

const TradePanel = observer(() => {
    const { client } = useStore();
    const [symbols, setSymbols] = useState<TSym[]>(FALLBACK);
    const [market, setMarket] = useState('1HZ100V');
    const [typeId, setTypeId] = useState('eo');
    const [dur, setDur] = useState('t5');
    const [stakeTxt, setStakeTxt] = useState('1');
    const [digit, setDigit] = useState(5);
    const [offset, setOffset] = useState('0.50');
    const [growth, setGrowth] = useState('0.05');
    const [tp, setTp] = useState(false);
    const [tpAmt, setTpAmt] = useState('1');
    const [vside, setVside] = useState<0 | 1>(0);
    const [strike, setStrike] = useState('+0.00');
    const [info, setInfo] = useState<{ maxPayout?: string; maxTicks?: string; perPoint?: string }>({});
    const [open, setOpen] = useState<{ id: number; label: string; profit: number; canSell: boolean } | null>(null);
    const [digits, setDigits] = useState<number[]>([]);
    const [quotes, setQuotes] = useState<number[]>([]);
    const [pipSize, setPipSize] = useState(2);
    const [payouts, setPayouts] = useState<[string, string]>(['-', '-']);
    const [err, setErr] = useState('');
    const [busy, setBusy] = useState(false);
    const [toast, setToast] = useState<{ text: string; ok: boolean } | null>(null);
    const [sheet, setSheet] = useState<'' | 'types' | 'markets'>('');
    const [q, setQ] = useState('');
    const pip = useRef(2);
    const timers = useRef<ReturnType<typeof setInterval>[]>([]);
    useEffect(() => () => timers.current.forEach(clearInterval), []);
    // full screen: hide the bottom run bar while this tab is open
    useEffect(() => {
        document.body.classList.add('dt-dtr');
        return () => document.body.classList.remove('dt-dtr');
    }, []);

    const cfg = TYPES.find(t => t.id === typeId) as TType;
    const stake = Number(stakeTxt) || 0;

    // every market Deriv offers
    useEffect(() => {
        const map = (list: any[]) =>
            list
                .map(x => ({
                    code: x.underlying_symbol || x.symbol,
                    name: x.display_name || x.underlying_symbol_name || x.underlying_symbol || x.symbol,
                    group: x.market_display_name || x.market || 'Other',
                }))
                .filter(x => x.code);
        const fromApi = () => {
            const list = (api_base.active_symbols || []) as any[];
            if (list.length) {
                const m = map(list);
                if (m.length) setSymbols(m);
                return true;
            }
            return false;
        };
        let n = 0;
        const t = setInterval(() => {
            n += 1;
            if (fromApi() || n > 40) clearInterval(t);
        }, 750);
        const ws = new WebSocket(WS_SERVERS.PRODUCTION.replace(/^http/, 'ws'));
        ws.onopen = () => ws.send(JSON.stringify({ active_symbols: 'brief', product_type: 'basic' }));
        ws.onmessage = e => {
            const m = JSON.parse(e.data);
            if (m.active_symbols?.length && !(api_base.active_symbols || []).length) setSymbols(map(m.active_symbols));
            ws.close();
        };
        return () => {
            clearInterval(t);
            ws.close();
        };
    }, [client.loginid]);

    // keep the duration valid for the chosen trade type
    useEffect(() => {
        const ok = cfg.dur === 'ticks' ? TICK_DUR : cfg.dur === 'min' ? MIN_DUR : [...TICK_DUR, ...MIN_DUR];
        if (!ok.includes(dur)) setDur(cfg.dur === 'min' ? 'm1' : 't5');
    }, [typeId]); // eslint-disable-line react-hooks/exhaustive-deps

    // live ticks (read-only public feed)
    useEffect(() => {
        setDigits([]);
        setQuotes([]);
        const ws = new WebSocket(WS_SERVERS.PRODUCTION.replace(/^http/, 'ws'));
        const dg = (v: number) => Number(v.toFixed(pip.current).slice(-1));
        ws.onopen = () => ws.send(JSON.stringify({ ticks_history: market, count: 1000, end: 'latest', style: 'ticks' }));
        ws.onmessage = e => {
            const m = JSON.parse(e.data);
            if (m.error) return;
            if (m.history) {
                pip.current = m.pip_size ?? 2;
                setPipSize(pip.current);
                const p = m.history.prices.map(Number);
                setQuotes(p);
                setDigits(p.map(dg));
                ws.send(JSON.stringify({ ticks: market, subscribe: 1 }));
            } else if (m.tick) {
                pip.current = m.tick.pip_size ?? pip.current;
                const v = Number(m.tick.quote);
                setQuotes(x => [...x, v].slice(-1000));
                setDigits(x => [...x, dg(v)].slice(-1000));
            }
        };
        return () => ws.close();
    }, [market]);

    const pct = useMemo(
        () => Array.from({ length: 10 }, (_, d) => (digits.filter(x => x === d).length / (digits.length || 1)) * 100),
        [digits]
    );
    const hi = pct.indexOf(Math.max(...pct));
    const lo = pct.indexOf(Math.min(...pct));
    const last = digits.length ? digits[digits.length - 1] : -1;
    const price = quotes.length ? quotes[quotes.length - 1] : null;
    const prev = quotes.length > 1 ? quotes[quotes.length - 2] : null;
    const diff = price !== null && prev !== null ? price - prev : 0;
    const diffPct = price ? (Math.abs(diff) / price) * 100 : 0;
    const sym = symbols.find(s => s.code === market) || { code: market, name: market, group: '' };
    const badge = (/(\d+)/.exec(sym.name) || [])[1] || sym.code.slice(0, 3);
    const isDigits = cfg.cat === 'Digits';

    const sideIdx: 0 | 1 = cfg.toggle ? vside : 0;
    const buildReq = (contract_type: string, side: 0 | 1) => {
        const r: Record<string, unknown> = {
            proposal: 1,
            amount: stake,
            basis: 'stake',
            contract_type,
            currency: client.currency,
            underlying_symbol: market,
        };
        if (cfg.id === 'accu') {
            r.growth_rate = Number(growth);
            if (tp && Number(tpAmt) > 0) r.limit_order = { take_profit: Number(tpAmt) };
            return r;
        }
        r.duration = Number(dur.slice(1));
        r.duration_unit = dur[0];
        if (cfg.barrier === 'digit') r.barrier = String(digit);
        if (cfg.barrier === 'offset') r.barrier = `${side === 0 ? '+' : '-'}${offset}`;
        if (cfg.barrier === 'same') r.barrier = `+${offset}`;
        if (cfg.barrier === 'strike') r.barrier = strike;
        return r;
    };

    // live payouts
    useEffect(() => {
        setPayouts(['-', '-']);
        setInfo({});
        setErr('');
        if (cfg.soon || !client.is_logged_in || !(stake > 0)) return;
        const t = setTimeout(async () => {
            const sides: (0 | 1)[] = cfg.single ? [sideIdx] : [0, 1];
            const out = await Promise.all(
                sides.map(i => {
                    const x = (i === 0 ? cfg.a : cfg.b) as [string, string];
                    return send(buildReq(x[0], i)).then(
                        r => ({ v: Number(r.proposal.payout).toFixed(2), e: '', p: r.proposal }),
                        (e: any) => ({ v: '-', e: emsg(e), p: null as any })
                    );
                })
            );
            setPayouts(cfg.single ? [out[0].v, '-'] : [out[0].v, out[1].v]);
            setErr(out[0].e || (out[1] ? out[1].e : ''));
            const p = out[0].p;
            if (p) {
                setInfo({
                    maxPayout: p.contract_details?.maximum_payout !== undefined ? Number(p.contract_details.maximum_payout).toLocaleString('en-US', { minimumFractionDigits: 2 }) : undefined,
                    maxTicks: p.contract_details?.maximum_ticks !== undefined ? String(p.contract_details.maximum_ticks) : undefined,
                    perPoint: p.display_number_of_contracts ? String(p.display_number_of_contracts) : undefined,
                });
            }
        }, 500);
        return () => clearTimeout(t);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [market, typeId, dur, stakeTxt, digit, offset, strike, growth, tp, tpAmt, vside, client.is_logged_in, client.loginid]);

    const watch = (id: number, label: string, track: boolean) => {
        let tries = 0;
        const t = setInterval(async () => {
            tries += 1;
            try {
                const c = (await send({ proposal_open_contract: 1, contract_id: id })).proposal_open_contract;
                if (track && c) setOpen({ id, label, profit: Number(c.profit), canSell: !!c.is_valid_to_sell && !c.is_sold });
                if (c?.is_sold) {
                    clearInterval(t);
                    const p = Number(c.profit);
                    const text = `${p >= 0 ? 'WON +' : 'LOST '}${p.toFixed(2)}`;
                    setOpen(null);
                    setToast({ text: `${label}: ${text} ${client.currency}`, ok: p >= 0 });
                    setTimeout(() => setToast(null), 6000);
                }
            } catch {
                /* keep trying */
            }
            if (tries > (track ? 3000 : 80)) clearInterval(t);
        }, track ? 1000 : 1500);
        timers.current.push(t);
    };

    const closeNow = async () => {
        if (!open) return;
        try {
            await send({ sell: open.id, price: 0 });
        } catch (e: any) {
            setErr(e?.message || 'Could not close the position.');
        }
    };

    const trade = async (clicked: 0 | 1) => {
        const side: 0 | 1 = cfg.single ? sideIdx : clicked;
        const x = (side === 0 ? cfg.a : cfg.b) as [string, string];
        setErr('');
        if (!client.is_logged_in) return setErr('Please log in first.');
        if (!(stake > 0)) return setErr('Enter a stake above 0.');
        const bal = parseFloat(String(client.balance).replace(/,/g, ''));
        if (Number.isFinite(bal) && stake > bal) return setErr(`Your stake (${stake}) is more than your balance (${bal}).`);
        setBusy(true);
        try {
            const p = (await send(buildReq(x[0], side))).proposal;
            const b = (await send({ buy: p.id, price: p.ask_price })).buy;
            const label = `${x[1]}${cfg.barrier === 'digit' ? ` ${digit}` : ''}${cfg.id === 'accu' ? '' : ` ${durLabel(dur)}`}`;
            watch(b.contract_id, label, cfg.id === 'accu');
        } catch (e: any) {
            setErr(emsg(e) || 'The trade could not be placed.');
        } finally {
            setBusy(false);
        }
    };

    // line chart (non digit types)
    const chart = useMemo(() => {
        const pts = quotes.slice(-70);
        if (pts.length < 2) return null;
        const mx = Math.max(...pts);
        const mn = Math.min(...pts);
        const pad = (mx - mn || 1) * 0.12;
        const top = mx + pad;
        const bot = mn - pad;
        const y = (v: number) => ((top - v) / (top - bot)) * 100;
        const line = pts.map((v, i) => `${i ? 'L' : 'M'}${(i / (pts.length - 1)) * 100} ${y(v)}`).join(' ');
        const labels = Array.from({ length: 5 }, (_, i) => top - ((top - bot) * (i + 0.5)) / 5);
        return { line, area: `${line} L100 100 L0 100 Z`, labels, y, top, bot, lastY: y(pts[pts.length - 1]) };
    }, [quotes]);

    const fmt = (v: number | null) => (v === null ? '...' : v.toFixed(pipSize));
    const grouped = useMemo(() => {
        const g: Record<string, TSym[]> = {};
        const s = q.trim().toLowerCase();
        symbols
            .filter(x => !s || x.name.toLowerCase().includes(s))
            .forEach(x => (g[x.group] = g[x.group] || []).push(x));
        return g;
    }, [symbols, q]);

    const durs = cfg.dur === 'ticks' ? TICK_DUR : cfg.dur === 'min' ? MIN_DUR : [...TICK_DUR, ...MIN_DUR];

    return (
        <div className='dtr'>
            <button type='button' className='dtr__market' onClick={() => { setQ(''); setSheet('markets'); }}>
                <span className='dtr__badge'>
                    <b>{badge}</b>
                    <svg viewBox='0 0 24 12' width='22' height='11'>
                        <g fill='#5b8fa8'><rect x='2' y='4' width='3' height='7' /><rect x='8' y='1' width='3' height='9' /><rect x='14' y='3' width='3' height='8' /><rect x='20' y='2' width='3' height='7' /></g>
                    </svg>
                </span>
                <span className='dtr__mtxt'>
                    <b>{sym.name}</b>
                    <small>
                        {fmt(price)} - {Math.abs(diff).toFixed(pipSize)} ({diffPct.toFixed(2)}%){' '}
                        <i style={{ color: diff >= 0 ? '#4bb4b3' : '#ec3f3f' }}>{diff >= 0 ? '▲' : '▼'}</i>
                    </small>
                </span>
                <svg viewBox='0 0 24 24' width='16' height='16' fill='none' stroke='#333' strokeWidth='1.6'><path d='M6 9l6 6 6-6' /></svg>
            </button>

            <div className='dtr__chart'>
                {isDigits ? (
                    <div className='dtr__circles'>
                        {pct.map((p, d) => {
                            const sel = cfg.barrier === 'digit' && d === digit;
                            return (
                                <div key={d} className={`dtr__c${d === last ? ' dtr__c--now' : ''}${sel ? ' dtr__c--sel' : ''}`}>
                                    <svg viewBox='0 0 50 50'>
                                        <circle cx='25' cy='25' r={R} fill='none' stroke='#e3e3e3' strokeWidth='4.5' />
                                        <circle
                                            cx='25' cy='25' r={R} fill='none' strokeWidth='4.5' strokeLinecap='round'
                                            stroke={d === hi ? '#4bb4b3' : d === lo ? '#ec3f3f' : '#8d8d8d'}
                                            strokeDasharray={`${(p / 20) * C} ${C}`} transform='rotate(90 25 25)'
                                        />
                                    </svg>
                                    <div className='dtr__ct'><b>{d}</b><span>{p.toFixed(1)}%</span></div>
                                    {d === last && <i className='dtr__ptr' />}
                                </div>
                            );
                        })}
                    </div>
                ) : chart ? (
                    <>
                        <svg className='dtr__svg' viewBox='0 0 100 100' preserveAspectRatio='none'>
                            <defs>
                                <linearGradient id='dtrg' x1='0' y1='0' x2='0' y2='1'>
                                    <stop offset='0' stopColor='#d9d9d9' />
                                    <stop offset='1' stopColor='#f7f7f7' />
                                </linearGradient>
                            </defs>
                            {[10, 30, 50, 70, 90].map(y => <line key={y} x1='0' x2='100' y1={y} y2={y} stroke='#e6e6e6' strokeWidth='1' vectorEffect='non-scaling-stroke' />)}
                            <path d={chart.area} fill='url(#dtrg)' />
                            <path d={chart.line} fill='none' stroke='#111' strokeWidth='1.2' vectorEffect='non-scaling-stroke' />
                        </svg>
                        {chart.labels.map((v, i) => (
                            <span key={i} className='dtr__yl' style={{ top: `${10 + i * 20}%` }}>{v.toFixed(Math.max(pipSize - 1, 2))}</span>
                        ))}
                        <span className='dtr__tag' style={{ top: `${chart.lastY}%` }}>{fmt(price)}</span>
                    </>
                ) : (
                    <p className='dtr__wait'>Loading ticks...</p>
                )}
            </div>

            <div className='dtr__panel'>
                <i className='dtr__handle' />
                <span className='dtr__learn'>Learn about this trade type</span>
                <div className='dtr__trow'>
                    <button type='button' className='dtr__type' onClick={() => setSheet('types')}>
                        <span className='dtr__ic'><Ico k={cfg.ico[0]} /></span>
                        {cfg.ico[1] !== cfg.ico[0] && <span className='dtr__ic'><Ico k={cfg.ico[1]} c='#6b8f9a' /></span>}
                        <b>{cfg.name}</b>
                        <svg viewBox='0 0 24 24' width='16' height='16' fill='none' stroke='#222' strokeWidth='1.8'><path d='M9 6l6 6-6 6' /></svg>
                    </button>
                    {cfg.id === 'accu' && (
                        <select className='dtr__gr' value={growth} onChange={e => setGrowth(e.target.value)} aria-label='Growth rate'>
                            {['0.01', '0.02', '0.03', '0.04', '0.05'].map(g => <option key={g} value={g}>{Math.round(Number(g) * 100)}%</option>)}
                        </select>
                    )}
                    {cfg.toggle && (
                        <div className='dtr__seg'>
                            <button type='button' className={vside === 0 ? 'on' : ''} onClick={() => setVside(0)}>Call</button>
                            <button type='button' className={vside === 1 ? 'on' : ''} onClick={() => setVside(1)}>Put</button>
                        </div>
                    )}
                </div>

                {cfg.barrier === 'digit' && (
                    <div className='dtr__digits'>
                        {Array.from({ length: 10 }, (_, d) => (
                            <button key={d} type='button' className={d === digit ? 'on' : ''} onClick={() => setDigit(d)}>{d}</button>
                        ))}
                    </div>
                )}
                {(cfg.barrier === 'offset' || cfg.barrier === 'same') && (
                    <label className='dtr__off'>
                        <span>Barrier offset</span>
                        <input inputMode='decimal' value={offset} onChange={e => setOffset(e.target.value.replace(/[^0-9.]/g, ''))} />
                    </label>
                )}
                {cfg.barrier === 'strike' && (
                    <div className='dtr__off dtr__off--row'>
                        <span>Spot</span>
                        <input inputMode='decimal' value={strike} onChange={e => setStrike(e.target.value.replace(/[^0-9.+-]/g, ''))} />
                        <span className='dtr__lbl'>Strike price</span>
                    </div>
                )}

                {cfg.id === 'accu' ? (
                    <div className='dtr__step'>
                        <button type='button' onClick={() => setStakeTxt(String(Math.max(0.35, +(stake - 1).toFixed(2))))}>−</button>
                        <input inputMode='decimal' value={stakeTxt} onChange={e => setStakeTxt(e.target.value.replace(/[^0-9.]/g, ''))} aria-label='Stake' />
                        <em>{client.currency || 'USD'}</em>
                        <button type='button' onClick={() => setStakeTxt(String(+(stake + 1).toFixed(2)))}>+</button>
                        <span className='dtr__lbl'>Stake</span>
                    </div>
                ) : (
                    <div className='dtr__params'>
                        <select value={dur} onChange={e => setDur(e.target.value)} aria-label='Duration'>
                            {durs.map(d => <option key={d} value={d}>{durLabel(d)}</option>)}
                        </select>
                        <label className='dtr__stake'>
                            <input inputMode='decimal' value={stakeTxt} onChange={e => setStakeTxt(e.target.value.replace(/[^0-9.]/g, ''))} aria-label='Stake' />
                            <em>{client.currency || 'USD'}</em>
                        </label>
                        <span className='dtr__lbl'>Stake</span>
                    </div>
                )}

                {cfg.id === 'accu' && (
                    <>
                        <label className='dtr__tp'>
                            <input type='checkbox' checked={tp} onChange={e => setTp(e.target.checked)} />
                            <b>Take profit</b>
                            {tp && <input className='dtr__tpa' inputMode='decimal' value={tpAmt} onChange={e => setTpAmt(e.target.value.replace(/[^0-9.]/g, ''))} />}
                        </label>
                        <div className='dtr__inf'><b>Max. payout</b><span>{info.maxPayout ? `${info.maxPayout} ${client.currency}` : '-'}</span></div>
                        <div className='dtr__inf'><b>Max. ticks</b><span>{info.maxTicks ? `${info.maxTicks} ticks` : '-'}</span></div>
                    </>
                )}
                {cfg.id === 'vanilla' && (
                    <div className='dtr__inf'><b>Payout per point</b><span>{info.perPoint ? `${info.perPoint} ${client.currency}` : '-'}</span></div>
                )}

                {toast && <div className={`dtr__toast${toast.ok ? ' ok' : ''}`}>{toast.text}</div>}
                {open && (
                    <div className='dtr__pos'>
                        <span>{open.label}: <b style={{ color: open.profit >= 0 ? '#0f766e' : '#b91c1c' }}>{open.profit >= 0 ? '+' : ''}{open.profit.toFixed(2)} {client.currency}</b></span>
                        {open.canSell && <button type='button' onClick={closeNow}>Close</button>}
                    </div>
                )}

                <div className='dtr__buys'>
                    {(cfg.single ? [sideIdx] : [0, 1]).map(i => {
                        const x = (i === 0 ? cfg.a : cfg.b) as [string, string] | undefined;
                        return (
                            <button key={i} type='button' className={`dtr__buy dtr__buy--${i ? 'b' : 'a'}`} disabled={busy || !!cfg.soon} onClick={() => trade(i as 0 | 1)}>
                                <span className='dtr__bt'>
                                    <span className='dtr__bi'><Ico k={cfg.ico[i]} c='#fff' /></span>
                                    <b>{x ? x[1] : '-'}</b>
                                </span>
                                {cfg.single ? (
                                    <span className='dtr__bp dtr__bp--e' />
                                ) : (
                                    <span className='dtr__bp'>
                                        <small>Payout</small>
                                        <b>{payouts[i]} {payouts[i] === '-' ? '' : client.currency}</b>
                                    </span>
                                )}
                            </button>
                        );
                    })}
                </div>
                {err && <p className='dtr__err'>{err}</p>}
            </div>

            {sheet === 'types' && (
                <div className='dtr__sheet'>
                    <div className='dtr__sh'><b>Trade types</b><button type='button' onClick={() => setSheet('')} aria-label='Close'>✕</button></div>
                    <div className='dtr__list'>
                        {CATS.map(cat => (
                            <div key={cat || 'x'}>
                                {cat && <h4>{cat}</h4>}
                                {TYPES.filter(t => t.cat === cat).map(t => (
                                    <button
                                        key={t.id}
                                        type='button'
                                        disabled={t.soon}
                                        className={`dtr__row${t.id === typeId ? ' on' : ''}`}
                                        onClick={() => { setTypeId(t.id); setSheet(''); }}
                                    >
                                        <span className='dtr__ic'><Ico k={t.ico[0]} /></span>
                                        <span className='dtr__ic'><Ico k={t.ico[1]} c='#6b8f9a' /></span>
                                        <span>{t.name}</span>
                                        {t.soon && <em>Soon</em>}
                                    </button>
                                ))}
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {sheet === 'markets' && (
                <div className='dtr__sheet'>
                    <div className='dtr__sh'><b>Markets</b><button type='button' onClick={() => setSheet('')} aria-label='Close'>✕</button></div>
                    <input className='dtr__q' placeholder='Search markets' value={q} onChange={e => setQ(e.target.value)} />
                    <div className='dtr__list'>
                        {(Object.entries(grouped) as [string, TSym[]][]).map(([g, list]) => (
                            <div key={g}>
                                <h4>{g}</h4>
                                {list.map(s => (
                                    <button key={s.code} type='button' className={`dtr__row${s.code === market ? ' on' : ''}`} onClick={() => { setMarket(s.code); setSheet(''); }}>
                                        <span>{s.name}</span>
                                    </button>
                                ))}
                            </div>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
});

export default TradePanel;
