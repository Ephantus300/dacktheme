import { useEffect, useMemo, useRef, useState } from 'react';
import { observer } from 'mobx-react-lite';
import { WS_SERVERS } from '@/components/shared/utils/config/config';
import { api_base } from '@/external/bot-skeleton';
import { useStore } from '@/hooks/useStore';
import './lv-bot.scss';

const SYMBOLS: [string, string][] = [
    ['R_10', 'Volatility 10 Index'], ['R_25', 'Volatility 25 Index'], ['R_50', 'Volatility 50 Index'],
    ['R_75', 'Volatility 75 Index'], ['R_100', 'Volatility 100 Index'], ['1HZ10V', 'Volatility 10 (1s) Index'],
    ['1HZ25V', 'Volatility 25 (1s) Index'], ['1HZ50V', 'Volatility 50 (1s) Index'],
    ['1HZ75V', 'Volatility 75 (1s) Index'], ['1HZ100V', 'Volatility 100 (1s) Index'],
];
const DEFAULTS = { market: 'R_10', stake: 2, mult: 2, entry: 6, tp: 6000, sl: 6000 };

type TLog = { id: number; text: string; result: string };

const send = async (req: Record<string, unknown>) => {
    if (!api_base.api) throw new Error('Not connected yet. Wait a few seconds and try again.');
    const res: any = await api_base.api.send(req);
    if (res?.error) throw new Error(res.error.message);
    return res;
};
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

// what the bot buys depends on how many losses in a row
const contractFor = (losses: number) =>
    losses === 0
        ? { type: 'DIGITOVER', barrier: '1', label: 'Over 1' }
        : losses === 1
          ? { type: 'DIGITOVER', barrier: '3', label: 'Over 3' }
          : { type: 'DIGITUNDER', barrier: '6', label: 'Under 6' };

const LvBot = observer(() => {
    const { client } = useStore();
    const [market, setMarket] = useState(DEFAULTS.market);
    const [stake0, setStake0] = useState(DEFAULTS.stake);
    const [mult, setMult] = useState(DEFAULTS.mult);
    const [entry, setEntry] = useState(DEFAULTS.entry);
    const [tp, setTp] = useState(DEFAULTS.tp);
    const [sl, setSl] = useState(DEFAULTS.sl);

    const [running, setRunning] = useState(false);
    const [status, setStatus] = useState('Stopped');
    const [nextStake, setNextStake] = useState(DEFAULTS.stake);
    const [losses, setLosses] = useState(0);
    const [profit, setProfit] = useState(0);
    const [logs, setLogs] = useState<TLog[]>([]);

    const [digits, setDigits] = useState<number[]>([]);
    const [price, setPrice] = useState('');
    const pip = useRef(2);

    const runRef = useRef(false);
    const busyRef = useRef(false);
    const stakeRef = useRef(DEFAULTS.stake);
    const lossRef = useRef(0);
    const profitRef = useRef(0);
    const cfg = useRef({ stake0, mult, entry, tp, sl, market });
    cfg.current = { stake0, mult, entry, tp, sl, market };

    const stopBot = (why: string) => {
        runRef.current = false;
        setRunning(false);
        setStatus(why);
    };

    const placeTrade = async () => {
        busyRef.current = true;
        const c = contractFor(lossRef.current);
        const stake = Number(stakeRef.current.toFixed(2));
        try {
            const bal = Number(String(client.balance).replace(/,/g, ''));
            if (stake > bal) return stopBot('Stopped: not enough balance for the next stake');
            setStatus(`Trading ${c.label}, stake ${stake}`);
            const p = (
                await send({
                    proposal: 1, amount: stake, basis: 'stake', contract_type: c.type, currency: client.currency,
                    duration: 1, duration_unit: 't', underlying_symbol: cfg.current.market, barrier: c.barrier,
                })
            ).proposal;
            const b = (await send({ buy: p.id, price: p.ask_price })).buy;
            setLogs(l => [{ id: b.contract_id, text: `${c.label} · ${cfg.current.market} · stake ${stake}`, result: 'Running...' }, ...l].slice(0, 15));
            let pl: number | null = null;
            for (let i = 0; i < 60 && pl === null; i += 1) {
                await wait(1000);
                try {
                    const oc = (await send({ proposal_open_contract: 1, contract_id: b.contract_id })).proposal_open_contract;
                    if (oc?.is_sold) pl = Number(oc.profit);
                } catch {
                    /* keep polling */
                }
            }
            if (pl === null) return stopBot('Stopped: could not read the contract result');
            setLogs(l => l.map(x => (x.id === b.contract_id ? { ...x, result: `${pl! >= 0 ? 'WON +' : 'LOST '}${pl!.toFixed(2)}` } : x)));
            profitRef.current += pl;
            setProfit(profitRef.current);
            if (pl >= 0) {
                lossRef.current = 0;
                stakeRef.current = cfg.current.stake0;
            } else {
                lossRef.current += 1;
                stakeRef.current = Number((stakeRef.current * cfg.current.mult).toFixed(2));
            }
            setLosses(lossRef.current);
            setNextStake(stakeRef.current);
            if (profitRef.current >= cfg.current.tp) return stopBot('Stopped: take profit reached');
            if (profitRef.current <= -cfg.current.sl) return stopBot('Stopped: stop loss reached');
            if (runRef.current) setStatus(`Waiting for digit ${cfg.current.entry}`);
        } catch (e: any) {
            stopBot(`Stopped: ${e?.message || 'trade error'}`);
        } finally {
            busyRef.current = false;
        }
    };

    const startBot = () => {
        if (!client.is_logged_in) return setStatus('Please log in first');
        const kind = String(client.loginid || '').startsWith('VR') ? 'DEMO' : 'REAL';
        const ok = window.confirm(
            `Start the bot on your ${kind} account ${client.loginid}?\n\nIt will place trades automatically.\nInitial stake ${stake0}, stake x${mult} after a loss.\nTake profit ${tp}, stop loss ${sl}.\n\nYou can lose money quickly with this kind of staking.`
        );
        if (!ok) return;
        stakeRef.current = stake0;
        lossRef.current = 0;
        profitRef.current = 0;
        setNextStake(stake0);
        setLosses(0);
        setProfit(0);
        runRef.current = true;
        setRunning(true);
        setStatus(`Waiting for digit ${entry}`);
    };

    const resetSettings = () => {
        if (running) return;
        setMarket(DEFAULTS.market);
        setStake0(DEFAULTS.stake);
        setMult(DEFAULTS.mult);
        setEntry(DEFAULTS.entry);
        setTp(DEFAULTS.tp);
        setSl(DEFAULTS.sl);
        setNextStake(DEFAULTS.stake);
        setLosses(0);
        setProfit(0);
        setStatus('Stopped');
    };

    // live ticks; the bot reacts to every new tick
    const tickRef = useRef<(d: number) => void>(() => undefined);
    tickRef.current = (d: number) => {
        if (runRef.current && !busyRef.current && d === cfg.current.entry) placeTrade();
    };
    useEffect(() => {
        setDigits([]);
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
                setDigits(p.map(dg));
                if (p.length) setPrice(p[p.length - 1].toFixed(pip.current));
                ws.send(JSON.stringify({ ticks: market, subscribe: 1 }));
            } else if (m.tick) {
                pip.current = m.tick.pip_size ?? pip.current;
                const q = Number(m.tick.quote);
                const d = dg(q);
                setPrice(q.toFixed(pip.current));
                setDigits(x => [...x, d].slice(-1000));
                tickRef.current(d);
            }
        };
        return () => ws.close();
    }, [market]);

    useEffect(() => () => {
        runRef.current = false;
    }, []);

    const total = digits.length || 1;
    const pct = useMemo(() => Array.from({ length: 10 }, (_, d) => (digits.filter(x => x === d).length / total) * 100), [digits, total]);
    const hi = pct.indexOf(Math.max(...pct));
    const lo = pct.indexOf(Math.min(...pct));
    const last = digits.length ? digits[digits.length - 1] : -1;
    const maxPct = Math.max(...pct, 1);
    const recent = digits.slice(-36).reverse();
    const next = contractFor(losses);
    const mname = SYMBOLS.find(s => s[0] === market)?.[1] || market;

    return (
        <div className='dt-tool lv'>
            <div className='lv-card'>
                <div className='lv-grid'>
                    <label>Market
                        <select value={market} disabled={running} onChange={e => setMarket(e.target.value)}>
                            {SYMBOLS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}
                        </select>
                    </label>
                    <label>Initial stake
                        <input type='number' min='0.35' step='0.1' value={stake0} disabled={running} onChange={e => setStake0(Number(e.target.value))} />
                    </label>
                    <label>Stake multiplier
                        <input type='number' min='1' step='0.1' value={mult} disabled={running} onChange={e => setMult(Number(e.target.value))} />
                    </label>
                    <label>Entry digit
                        <select value={entry} disabled={running} onChange={e => setEntry(Number(e.target.value))}>
                            {Array.from({ length: 10 }, (_, d) => <option key={d}>{d}</option>)}
                        </select>
                    </label>
                    <label className='lv-blue'>Take profit
                        <input type='number' min='0' value={tp} disabled={running} onChange={e => setTp(Number(e.target.value))} />
                    </label>
                    <label className='lv-blue'>Stop loss
                        <input type='number' min='0' value={sl} disabled={running} onChange={e => setSl(Number(e.target.value))} />
                    </label>
                </div>
                <div className='lv-btns'>
                    {running ? (
                        <button type='button' className='lv-run' onClick={() => stopBot('Stopped')}>Stop bot</button>
                    ) : (
                        <button type='button' className='lv-run' onClick={startBot}>Run bot</button>
                    )}
                    <button type='button' className='lv-reset' disabled={running} onClick={resetSettings}>Reset to bot settings</button>
                </div>
            </div>

            <div className='lv-card'>
                <div className='lv-live'>
                    <h3>LIVE MARKET</h3>
                    <span>{mname}</span>
                </div>
                <div className='lv-price'>
                    <b>{price || '...'}</b>
                    <em>{last >= 0 ? last : ''}</em>
                </div>
                <div className='lv-chart'>
                    <div className='lv-chart__head'><b>DIGIT PERCENTAGE</b><span>Last 1000 ticks</span></div>
                    <div className='lv-pcts'>
                        {pct.map((p, d) => (
                            <span key={d} className={d === hi ? 'g' : d === lo ? 'r' : ''}>{p.toFixed(1)}%</span>
                        ))}
                    </div>
                    <div className='lv-bars'>
                        {pct.map((p, d) => (
                            <div key={d} className='lv-bar'>
                                <i className={d === hi ? 'g' : d === lo ? 'r' : ''} style={{ height: `${Math.max(8, (p / (maxPct + 1.5)) * 100)}%` }} />
                            </div>
                        ))}
                    </div>
                    <div className='lv-nums'>
                        {Array.from({ length: 10 }, (_, d) => <span key={d} className={d === last ? 'now' : ''}>{d}</span>)}
                    </div>
                </div>
                <div className='lv-chips'>
                    {recent.map((d, i) => <span key={i} className={d === entry ? 'hit' : ''}>{d}</span>)}
                </div>
                <div className='lv-stats'>
                    <div><small>NEXT STAKE</small><b>{nextStake.toFixed(2)}</b></div>
                    <div><small>LOSS COUNT</small><b>{losses}</b></div>
                    <div><small>NEXT CONTRACT</small><b>{next.label}</b></div>
                </div>
                <div className={`lv-status${running ? ' on' : ''}`}>{status}</div>
                <p className='lv-pl'>Profit/loss this run: <b style={{ color: profit >= 0 ? '#15803d' : '#b91c1c' }}>{profit.toFixed(2)} {client.currency}</b></p>
            </div>

            <div className='lv-how'>
                <b>How it trades:</b> waits for last digit {entry}, then buys Over 1. After 1 loss → Over 3. After 2+ losses → Under 6.
                Every loss multiplies the stake by {mult}; a win resets to the initial stake {stake0}. Stops at take profit {tp} or stop loss {sl}.
                Doubling the stake after losses can lose money fast. No strategy guarantees profit.
            </div>

            {logs.length > 0 && (
                <div className='lv-card'>
                    <b>Your trades</b>
                    {logs.map(l => <div key={l.id} className='lv-log'><span>{l.text}</span><span>{l.result}</span></div>)}
                </div>
            )}
        </div>
    );
});

export default LvBot;
