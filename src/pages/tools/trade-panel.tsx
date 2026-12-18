import './trade.scss';
import { useEffect, useMemo, useRef, useState } from 'react';
import { observer } from 'mobx-react-lite';
import { WS_SERVERS } from '@/components/shared/utils/config/config';
import { api_base } from '@/external/bot-skeleton';
import { useStore } from '@/hooks/useStore';
import './tools.scss';

type TSym = { code: string; name: string; group: string };

const FALLBACK: TSym[] = [
    ['R_10', 'Volatility 10 Index'], ['R_25', 'Volatility 25 Index'], ['R_50', 'Volatility 50 Index'],
    ['R_75', 'Volatility 75 Index'], ['R_100', 'Volatility 100 Index'], ['1HZ10V', 'Volatility 10 (1s) Index'],
    ['1HZ25V', 'Volatility 25 (1s) Index'], ['1HZ50V', 'Volatility 50 (1s) Index'],
    ['1HZ75V', 'Volatility 75 (1s) Index'], ['1HZ100V', 'Volatility 100 (1s) Index'],
].map(([code, name]) => ({ code, name, group: 'Derived' }));

const TYPES: Record<string, { a: [string, string]; b: [string, string]; digit: boolean }> = {
    'Even/Odd': { a: ['DIGITEVEN', 'Even'], b: ['DIGITODD', 'Odd'], digit: false },
    'Over/Under': { a: ['DIGITOVER', 'Over'], b: ['DIGITUNDER', 'Under'], digit: true },
    'Matches/Differs': { a: ['DIGITMATCH', 'Matches'], b: ['DIGITDIFF', 'Differs'], digit: true },
    'Rise/Fall': { a: ['CALL', 'Rise'], b: ['PUT', 'Fall'], digit: false },
};

type TLog = { id: number; text: string; result: string };

const send = async (req: Record<string, unknown>) => {
    if (!api_base.api) throw new Error('Not connected yet. Wait a few seconds and try again.');
    const res: any = await api_base.api.send(req);
    if (res?.error) throw new Error(res.error.message);
    return res;
};

const R = 28;
const C = 2 * Math.PI * R;

const TradePanel = observer(() => {
    const { client } = useStore();
    const [symbols, setSymbols] = useState<TSym[]>(FALLBACK);
    const [market, setMarket] = useState('R_100');
    const [type, setType] = useState('Even/Odd');
    const [ticks, setTicks] = useState(1);
    const [stake, setStake] = useState(1);
    const [digit, setDigit] = useState(5);
    const [window_size, setWindowSize] = useState(1000);
    const [ask, setAsk] = useState(true);
    const [digits, setDigits] = useState<number[]>([]);
    const [quotes, setQuotes] = useState<number[]>([]);
    const [payouts, setPayouts] = useState<[string, string]>(['-', '-']);
    const [busy, setBusy] = useState(false);
    const [msg, setMsg] = useState('');
    const [logs, setLogs] = useState<TLog[]>([]);
    const pip = useRef(2);
    const timers = useRef<ReturnType<typeof setInterval>[]>([]);
    useEffect(() => () => timers.current.forEach(clearInterval), []);

    // every market Deriv offers for this account
    useEffect(() => {
        let n = 0;
        const t = setInterval(() => {
            const list = (api_base.active_symbols || []) as any[];
            n += 1;
            if (list.length) {
                clearInterval(t);
                const mapped = list
                    .map(s => ({
                        code: s.underlying_symbol || s.symbol,
                        name: s.display_name || s.underlying_symbol_name || s.underlying_symbol || s.symbol,
                        group: s.market_display_name || s.market || 'Other',
                    }))
                    .filter(s => s.code);
                if (mapped.length) setSymbols(mapped);
            }
            if (n > 40) clearInterval(t);
        }, 750);
        return () => clearInterval(t);
    }, [client.loginid]);

    const groups = useMemo(() => {
        const g: Record<string, TSym[]> = {};
        symbols.forEach(s => (g[s.group] = g[s.group] || []).push(s));
        return g;
    }, [symbols]);

    // live ticks (read-only public feed)
    useEffect(() => {
        setDigits([]);
        setQuotes([]);
        const ws = new WebSocket(WS_SERVERS.PRODUCTION.replace(/^http/, 'ws'));
        const dg = (q: number) => Number(q.toFixed(pip.current).slice(-1));
        ws.onopen = () => ws.send(JSON.stringify({ ticks_history: market, count: 1000, end: 'latest', style: 'ticks' }));
        ws.onmessage = e => {
            const m = JSON.parse(e.data);
            if (m.error) return;
            if (m.history) {
                pip.current = m.pip_size ?? 2;
                const p = m.history.prices.map(Number);
                setQuotes(p.slice(-2));
                setDigits(p.map(dg));
                ws.send(JSON.stringify({ ticks: market, subscribe: 1 }));
            } else if (m.tick) {
                pip.current = m.tick.pip_size ?? pip.current;
                const q = Number(m.tick.quote);
                setQuotes(x => [...x.slice(-1), q]);
                setDigits(d => [...d, dg(q)].slice(-1000));
            }
        };
        return () => ws.close();
    }, [market]);

    const cfg = TYPES[type];
    const data = digits.slice(-window_size);
    const total = data.length || 1;
    const pct = Array.from({ length: 10 }, (_, d) => (data.filter(x => x === d).length / total) * 100);
    const hi = pct.indexOf(Math.max(...pct));
    const lo = pct.indexOf(Math.min(...pct));
    const last = data.length ? data[data.length - 1] : -1;
    const price = quotes.length ? quotes[quotes.length - 1] : null;
    const change = quotes.length === 2 ? quotes[1] - quotes[0] : 0;

    const buildReq = (contract_type: string) => {
        const r: Record<string, unknown> = {
            proposal: 1, amount: stake, basis: 'stake', contract_type, currency: client.currency,
            duration: ticks, duration_unit: 't', underlying_symbol: market,
        };
        if (cfg.digit) r.barrier = String(digit);
        return r;
    };

    // live payouts for both buttons
    useEffect(() => {
        setPayouts(['-', '-']);
        if (!client.is_logged_in || !(stake > 0)) return;
        const t = setTimeout(async () => {
            const out = await Promise.all(
                [cfg.a[0], cfg.b[0]].map(ct =>
                    send(buildReq(ct)).then(r => String(r.proposal.payout), () => '-')
                )
            );
            setPayouts([out[0], out[1]]);
        }, 500);
        return () => clearTimeout(t);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [market, type, ticks, stake, digit, client.is_logged_in, client.loginid]);

    const watch = (id: number) => {
        let tries = 0;
        const t = setInterval(async () => {
            tries += 1;
            try {
                const c = (await send({ proposal_open_contract: 1, contract_id: id })).proposal_open_contract;
                if (c?.is_sold) {
                    clearInterval(t);
                    const p = Number(c.profit);
                    setLogs(l => l.map(x => (x.id === id ? { ...x, result: `${p >= 0 ? 'WON +' : 'LOST '}${p.toFixed(2)}` } : x)));
                }
            } catch {
                /* keep trying */
            }
            if (tries > 80) clearInterval(t);
        }, 1500);
        timers.current.push(t);
    };

    const trade = async ([contract_type, label]: [string, string]) => {
        setMsg('');
        if (!client.is_logged_in) return setMsg('Please log in first.');
        if (!(stake > 0)) return setMsg('Enter a stake above 0.');
        setBusy(true);
        try {
            const p = (await send(buildReq(contract_type))).proposal;
            if (ask && !window.confirm(`${label} on ${market}\nStake: ${stake} ${client.currency}\nPayout: ${p.payout}\nBuy now?`)) return;
            const b = (await send({ buy: p.id, price: p.ask_price })).buy;
            setLogs(l => [{ id: b.contract_id, text: `${label} ${cfg.digit ? digit + ' ' : ''}${market} ${ticks}t stake ${stake}`, result: 'Running...' }, ...l].slice(0, 15));
            watch(b.contract_id);
        } catch (e: any) {
            setMsg(e?.message || 'The trade could not be placed.');
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className='dt-tool'>
            <div className='dt-panel'>
                <label>Market
                    <select value={market} onChange={e => setMarket(e.target.value)}>
                        {Object.entries(groups).map(([g, list]) => (
                            <optgroup key={g} label={g}>
                                {list.map(s => <option key={s.code} value={s.code}>{s.name}</option>)}
                            </optgroup>
                        ))}
                    </select>
                </label>
                <div className='dt-price'>
                    <b>{price !== null ? price.toFixed(pip.current) : '...'}</b>
                    <span style={{ color: change >= 0 ? '#16a34a' : '#dc2626' }}>
                        {change >= 0 ? '▲' : '▼'} {Math.abs(change).toFixed(pip.current)}
                    </span>
                    <span className='dt-note'>
                        {client.is_logged_in ? `${client.loginid} · ${client.balance} ${client.currency}` : 'not logged in'}
                    </span>
                </div>
            </div>

            <div className='dt-panel'>
                <div className='dt-row' style={{ justifyContent: 'space-between' }}>
                    <b>Digits</b>
                    <select value={window_size} onChange={e => setWindowSize(Number(e.target.value))}>
                        {[25, 50, 100, 250, 500, 1000].map(n => <option key={n} value={n}>last {n} ticks</option>)}
                    </select>
                </div>
                <div className='dt-digits'>
                    {pct.map((p, d) => (
                        <div key={d} className={`dt-circle${d === last ? ' dt-circle--now' : ''}`}>
                            <svg viewBox='0 0 70 70'>
                                <circle cx='35' cy='35' r={R} fill='none' stroke='#e5e7eb' strokeWidth='6' />
                                <circle
                                    cx='35' cy='35' r={R} fill='none' strokeWidth='6' strokeLinecap='round'
                                    stroke={d === hi ? '#14b8a6' : d === lo ? '#ef4444' : '#9ca3af'}
                                    strokeDasharray={`${(p / 20) * C} ${C}`} transform='rotate(90 35 35)'
                                />
                            </svg>
                            <div className='dt-circle__t'><b>{d}</b><span>{p.toFixed(1)}%</span></div>
                        </div>
                    ))}
                </div>
            </div>

            <div className='dt-panel'>
                <label>Trade type
                    <select value={type} onChange={e => setType(e.target.value)}>
                        {Object.keys(TYPES).map(t => <option key={t}>{t}</option>)}
                    </select>
                </label>
                {cfg.digit && (
                    <div className='dt-chips'>
                        {Array.from({ length: 10 }, (_, d) => (
                            <button key={d} type='button' className={d === digit ? 'on' : ''} onClick={() => setDigit(d)}>{d}</button>
                        ))}
                    </div>
                )}
                <div className='dt-chips'>
                    {Array.from({ length: 10 }, (_, i) => i + 1).map(n => (
                        <button key={n} type='button' className={n === ticks ? 'on' : ''} onClick={() => setTicks(n)}>{n}t</button>
                    ))}
                </div>
                <div className='dt-row'>
                    <button type='button' className='dt-btn' onClick={() => setStake(s => Math.max(0.35, +(s - 1).toFixed(2)))}>−</button>
                    <input style={{ flex: 1, textAlign: 'center' }} type='number' min='0.35' step='0.1' value={stake} onChange={e => setStake(Number(e.target.value))} />
                    <span>{client.currency}</span>
                    <button type='button' className='dt-btn' onClick={() => setStake(s => +(s + 1).toFixed(2))}>+</button>
                </div>
                <label style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <input type='checkbox' checked={ask} onChange={e => setAsk(e.target.checked)} />
                    <span>Ask me to confirm before buying</span>
                </label>
                <div className='dt-row'>
                    <button type='button' className='dt-buy dt-buy--a' disabled={busy} onClick={() => trade(cfg.a)}>
                        <b>{cfg.a[1]}</b><span>Payout {payouts[0]} {client.currency}</span>
                    </button>
                    <button type='button' className='dt-buy dt-buy--b' disabled={busy} onClick={() => trade(cfg.b)}>
                        <b>{cfg.b[1]}</b><span>Payout {payouts[1]} {client.currency}</span>
                    </button>
                </div>
                {msg && <p className='dt-err'>{msg}</p>}
            </div>

            <div className='dt-panel'>
                <b>Your trades</b>
                {logs.length === 0 && <p className='dt-note'>No trades yet.</p>}
                {logs.map(l => <div key={l.id} className='dt-stats'><div>{l.text}</div><div>{l.result}</div></div>)}
            </div>
            <p className='dt-note'>Trades are placed on whichever account is selected at the top, real or demo. Trading carries a high risk of loss.</p>
        </div>
    );
});

export default TradePanel;
