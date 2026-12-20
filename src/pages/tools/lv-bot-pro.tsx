import { useEffect, useMemo, useRef, useState } from 'react';
import { observer } from 'mobx-react-lite';
import { WS_SERVERS } from '@/components/shared/utils/config/config';
import { api_base } from '@/external/bot-skeleton';
import { useStore } from '@/hooks/useStore';
import './tools.scss';
import './lv-bot-pro.scss';

const SYMBOLS: [string, string][] = [
    ['R_10', 'Volatility 10 Index'], ['R_25', 'Volatility 25 Index'], ['R_50', 'Volatility 50 Index'],
    ['R_75', 'Volatility 75 Index'], ['R_100', 'Volatility 100 Index'],
    ['1HZ10V', 'Volatility 10 (1s) Index'], ['1HZ25V', 'Volatility 25 (1s) Index'],
    ['1HZ50V', 'Volatility 50 (1s) Index'], ['1HZ75V', 'Volatility 75 (1s) Index'],
    ['1HZ100V', 'Volatility 100 (1s) Index'], ['1HZ150V', 'Volatility 150 (1s) Index'],
    ['1HZ200V', 'Volatility 200 (1s) Index'], ['1HZ250V', 'Volatility 250 (1s) Index'],
    ['1HZ300V', 'Volatility 300 (1s) Index'],
];
const DEF = { market: 'R_10', on: true, entry: '6', dur: '1', stake: '2', mult: '2', o1: '1', o2: '3', u: '6', tp: '6000', sl: '6000' };

const send = async (req: Record<string, unknown>) => {
    if (!api_base.api) throw new Error('Not connected yet. Wait a few seconds and try again.');
    let res: any;
    try {
        res = await api_base.api.send(req);
    } catch (e: any) {
        throw new Error(e?.message || e?.error?.message || 'Request failed.');
    }
    if (res?.error) throw new Error(res.error.message);
    return res;
};
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
const num = (v: string, d: number) => (v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : d);
const dig = (v: string) => v.replace(/[^0-9]/g, '').slice(-1);
const dec = (v: string) => v.replace(/[^0-9.]/g, '');

const LvBotPro = observer(() => {
    const { client } = useStore();
    const [market, setMarket] = useState(DEF.market);
    const [on, setOn] = useState(DEF.on);
    const [entry, setEntry] = useState(DEF.entry);
    const [dur, setDur] = useState(DEF.dur);
    const [stake, setStake] = useState(DEF.stake);
    const [mult, setMult] = useState(DEF.mult);
    const [o1, setO1] = useState(DEF.o1);
    const [o2, setO2] = useState(DEF.o2);
    const [u, setU] = useState(DEF.u);
    const [tp, setTp] = useState(DEF.tp);
    const [sl, setSl] = useState(DEF.sl);

    const [running, setRunning] = useState(false);
    const [status, setStatus] = useState('Stopped');
    const [nextStake, setNextStake] = useState(num(DEF.stake, 2));
    const [losses, setLosses] = useState(0);
    const [profit, setProfit] = useState(0);

    const [digits, setDigits] = useState<number[]>([]);
    const [price, setPrice] = useState('');
    const [clock, setClock] = useState('');
    const pip = useRef(2);

    const runRef = useRef(false);
    const busyRef = useRef(false);
    const stakeRef = useRef(2);
    const lossRef = useRef(0);
    const profitRef = useRef(0);
    const cfg = useRef({ on, entry, dur, stake, mult, o1, o2, u, tp, sl, market });
    cfg.current = { on, entry, dur, stake, mult, o1, o2, u, tp, sl, market };

    useEffect(() => {
        document.body.classList.add('dt-dtr');
        return () => document.body.classList.remove('dt-dtr');
    }, []);

    const contractFor = (l: number) => {
        const c = cfg.current;
        if (l === 0) return { type: 'DIGITOVER', barrier: c.o1 || '1', label: `Over ${c.o1 || 1}` };
        if (l === 1) return { type: 'DIGITOVER', barrier: c.o2 || '3', label: `Over ${c.o2 || 3}` };
        return { type: 'DIGITUNDER', barrier: c.u || '6', label: `Under ${c.u || 6}` };
    };

    const stopBot = (why: string) => {
        runRef.current = false;
        setRunning(false);
        setStatus(why);
    };

    const placeTrade = async () => {
        busyRef.current = true;
        const c = contractFor(lossRef.current);
        const amount = Number(stakeRef.current.toFixed(2));
        try {
            const bal = Number(String(client.balance).replace(/,/g, ''));
            if (Number.isFinite(bal) && amount > bal) return stopBot('Stopped: not enough balance for the next stake');
            setStatus(`Trading ${c.label}, stake ${amount.toFixed(2)}`);
            const p = (
                await send({
                    proposal: 1, amount, basis: 'stake', contract_type: c.type, currency: client.currency,
                    duration: Math.max(1, Math.round(num(cfg.current.dur, 1))), duration_unit: 't',
                    underlying_symbol: cfg.current.market, barrier: String(c.barrier),
                })
            ).proposal;
            const b = (await send({ buy: p.id, price: p.ask_price })).buy;
            let pl: number | null = null;
            for (let i = 0; i < 90 && pl === null; i += 1) {
                await wait(800);
                try {
                    const oc = (await send({ proposal_open_contract: 1, contract_id: b.contract_id })).proposal_open_contract;
                    if (oc?.is_sold) pl = Number(oc.profit);
                } catch {
                    /* keep polling */
                }
            }
            if (pl === null) return stopBot('Stopped: could not read the contract result');
            profitRef.current = Number((profitRef.current + pl).toFixed(2));
            setProfit(profitRef.current);
            if (pl >= 0) {
                lossRef.current = 0;
                stakeRef.current = num(cfg.current.stake, 2);
            } else {
                lossRef.current += 1;
                stakeRef.current = Number((stakeRef.current * num(cfg.current.mult, 2)).toFixed(2));
            }
            setLosses(lossRef.current);
            setNextStake(stakeRef.current);
            if (profitRef.current >= num(cfg.current.tp, 6000)) return stopBot('Stopped: take profit reached');
            if (profitRef.current <= -num(cfg.current.sl, 6000)) return stopBot('Stopped: stop loss reached');
            if (runRef.current) {
                setStatus(`${pl >= 0 ? 'Won +' : 'Lost '}${pl.toFixed(2)} · ${cfg.current.on ? `waiting for digit ${cfg.current.entry}` : 'trading every tick'}`);
            }
        } catch (e: any) {
            stopBot(`Stopped: ${e?.message || 'trade error'}`);
        } finally {
            busyRef.current = false;
        }
    };

    const startBot = () => {
        if (!client.is_logged_in) return setStatus('Please log in first');
        if (!(num(stake, 0) >= 0.35)) return setStatus('Initial stake must be at least 0.35');
        stakeRef.current = num(stake, 2);
        lossRef.current = 0;
        profitRef.current = 0;
        setNextStake(stakeRef.current);
        setLosses(0);
        setProfit(0);
        runRef.current = true;
        setRunning(true);
        setStatus(on ? `Waiting for digit ${entry}` : 'Trading every tick');
    };

    const resetSettings = () => {
        if (running) return;
        setMarket(DEF.market); setOn(DEF.on); setEntry(DEF.entry); setDur(DEF.dur); setStake(DEF.stake);
        setMult(DEF.mult); setO1(DEF.o1); setO2(DEF.o2); setU(DEF.u); setTp(DEF.tp); setSl(DEF.sl);
        setNextStake(num(DEF.stake, 2));
        setLosses(0);
        setProfit(0);
        setStatus('Stopped');
    };

    // live ticks; the bot reacts to every new tick
    const tickRef = useRef<(d: number) => void>(() => undefined);
    tickRef.current = (d: number) => {
        if (!runRef.current || busyRef.current) return;
        if (!cfg.current.on || String(d) === cfg.current.entry) placeTrade();
    };
    useEffect(() => {
        setDigits([]);
        setPrice('');
        const ws = new WebSocket(WS_SERVERS.PRODUCTION.replace(/^http/, 'ws'));
        const dg = (q: number) => Number(q.toFixed(pip.current).slice(-1));
        const hhmmss = (t: number) => new Date(t * 1000).toLocaleTimeString('en-GB');
        ws.onopen = () => ws.send(JSON.stringify({ ticks_history: market, count: 1000, end: 'latest', style: 'ticks' }));
        ws.onmessage = e => {
            const m = JSON.parse(e.data);
            if (m.error) return;
            if (m.history) {
                pip.current = m.pip_size ?? 2;
                const p = m.history.prices.map(Number);
                setDigits(p.map(dg));
                if (p.length) setPrice(p[p.length - 1].toFixed(pip.current));
                const t = m.history.times;
                if (t?.length) setClock(hhmmss(Number(t[t.length - 1])));
                ws.send(JSON.stringify({ ticks: market, subscribe: 1 }));
            } else if (m.tick) {
                pip.current = m.tick.pip_size ?? pip.current;
                const q = Number(m.tick.quote);
                const d = dg(q);
                setPrice(q.toFixed(pip.current));
                setClock(hhmmss(Number(m.tick.epoch)));
                setDigits(x => [...x, d].slice(-1000));
                tickRef.current(d);
            }
        };
        return () => ws.close();
    }, [market]);

    useEffect(
        () => () => {
            runRef.current = false;
        },
        []
    );

    const total = digits.length || 1;
    const pct = useMemo(
        () => Array.from({ length: 10 }, (_, d) => (digits.filter(x => x === d).length / total) * 100),
        [digits, total]
    );
    const hi = pct.indexOf(Math.max(...pct));
    const lo = pct.indexOf(Math.min(...pct));
    const last = digits.length ? digits[digits.length - 1] : -1;
    const maxPct = Math.max(...pct, 1);
    const recent = digits.slice(-30);
    const next = contractFor(losses);
    const mname = SYMBOLS.find(s => s[0] === market)?.[1] || market;

    return (
        <div className='dt-tool lvp'>
            <div className='lvp-card'>
                <div className='lvp-lab lvp-lab--slate'>USE ENTRY POINT DIGIT</div>
                <button type='button' className={`lvp-toggle${on ? ' on' : ''}`} disabled={running} onClick={() => setOn(v => !v)}>
                    <span className='lvp-sw'><i /></span>
                    <b>{on ? 'ON — waits for the entry point digit' : 'OFF — trades on every tick'}</b>
                </button>

                <div className='lvp-grid'>
                    <label className='lvp-f lvp-f--green'>
                        <span>ENTRY DIGIT (SEARCH NUMBER)</span>
                        <input className='lvp-in' inputMode='numeric' value={entry} disabled={running} onChange={e => setEntry(dig(e.target.value))} />
                    </label>
                    <label className='lvp-f lvp-f--indigo'>
                        <span>DURATION (TICKS)</span>
                        <input className='lvp-in' inputMode='numeric' value={dur} disabled={running} onChange={e => setDur(dec(e.target.value))} />
                    </label>
                    <label className='lvp-f lvp-f--blue'>
                        <span>INITIAL STAKE (STAKE 5%)</span>
                        <input className='lvp-in' inputMode='decimal' value={stake} disabled={running} onChange={e => setStake(dec(e.target.value))} />
                    </label>
                    <label className='lvp-f lvp-f--blue'>
                        <span>MARTINGALE</span>
                        <input className='lvp-in' inputMode='decimal' value={mult} disabled={running} onChange={e => setMult(dec(e.target.value))} />
                    </label>
                    <label className='lvp-f lvp-f--plum'>
                        <span>OVER PREDICTION 1</span>
                        <input className='lvp-in' inputMode='numeric' value={o1} disabled={running} onChange={e => setO1(dig(e.target.value))} />
                    </label>
                    <label className='lvp-f lvp-f--plum'>
                        <span>OVER PREDICTION 2</span>
                        <input className='lvp-in' inputMode='numeric' value={o2} disabled={running} onChange={e => setO2(dig(e.target.value))} />
                    </label>
                    <label className='lvp-f lvp-f--plum'>
                        <span>UNDER PREDICTION</span>
                        <input className='lvp-in' inputMode='numeric' value={u} disabled={running} onChange={e => setU(dig(e.target.value))} />
                    </label>
                    <div className='lvp-f lvp-f--slate'>
                        <span>CONTRACT TYPE</span>
                        <div className='lvp-in lvp-in--ro'>Over / Under (digits)</div>
                    </div>
                    <label className='lvp-f lvp-f--sky'>
                        <span>TAKE PROFIT</span>
                        <input className='lvp-in' inputMode='decimal' value={tp} disabled={running} onChange={e => setTp(dec(e.target.value))} />
                    </label>
                    <label className='lvp-f lvp-f--sky'>
                        <span>STOP LOSS</span>
                        <input className='lvp-in' inputMode='decimal' value={sl} disabled={running} onChange={e => setSl(dec(e.target.value))} />
                    </label>
                </div>

                <div className='lvp-btns'>
                    <button type='button' className='lvp-run' onClick={running ? () => stopBot('Stopped') : startBot}>
                        {running ? 'Stop bot' : 'Run bot'}
                    </button>
                    <button type='button' className='lvp-reset' disabled={running} onClick={resetSettings}>
                        Reset to bot settings
                    </button>
                </div>
            </div>

            <div className='lvp-card'>
                <div className='lvp-live'>
                    <h3>LIVE MARKET</h3>
                    <select value={market} disabled={running} onChange={e => setMarket(e.target.value)}>
                        {SYMBOLS.map(([k, n]) => (
                            <option key={k} value={k}>{n}</option>
                        ))}
                    </select>
                </div>
                <div className='lvp-price'>
                    <div>
                        <small>{mname}{clock ? ` · ${clock}` : ''}</small>
                        <b>{price || '...'}</b>
                    </div>
                    <em>{last >= 0 ? last : ''}</em>
                </div>

                <div className='lvp-chart'>
                    <div className='lvp-chart__head'>
                        <b>DIGIT PERCENTAGE</b>
                        <span>Last 1000 ticks</span>
                    </div>
                    <div className='lvp-pcts'>
                        {pct.map((p, d) => (
                            <span key={d} className={d === hi ? 'g' : d === lo ? 'r' : ''}>{p.toFixed(1)}%</span>
                        ))}
                    </div>
                    <div className='lvp-bars'>
                        {pct.map((p, d) => (
                            <div key={d} className='lvp-bar'>
                                <i className={d === hi ? 'g' : d === lo ? 'r' : ''} style={{ height: `${Math.max(8, (p / maxPct) * 100)}%` }} />
                            </div>
                        ))}
                    </div>
                    <div className='lvp-nums'>
                        {Array.from({ length: 10 }, (_, d) => (
                            <span key={d} className={d === last ? 'now' : ''}>{d}</span>
                        ))}
                    </div>
                </div>

                <div className='lvp-chips'>
                    {recent.map((d, i) => (
                        <span key={i} className={on && String(d) === entry ? 'hit' : ''}>{d}</span>
                    ))}
                </div>

                <div className='lvp-stats'>
                    <div><small>NEXT STAKE</small><b>{nextStake.toFixed(2)}</b></div>
                    <div><small>LOSS COUNT</small><b>{losses}</b></div>
                    <div><small>NEXT CONTRACT</small><b>{next.label}</b></div>
                </div>

                <div className={`lvp-status${running ? ' on' : ''}`}>{status}</div>
                <p className='lvp-pl'>Profit / loss: <b className={profit >= 0 ? 'ok' : 'bad'}>{profit.toFixed(2)} {client.currency}</b></p>
            </div>
        </div>
    );
});

export default LvBotPro;
