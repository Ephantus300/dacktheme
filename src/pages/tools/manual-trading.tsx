import { useEffect, useRef, useState } from 'react';
import { observer } from 'mobx-react-lite';
import { api_base } from '@/external/bot-skeleton';
import { useStore } from '@/hooks/useStore';
import './tools.scss';

const MARKETS: [string, string][] = [
    ['R_10', 'Volatility 10'], ['R_25', 'Volatility 25'], ['R_50', 'Volatility 50'], ['R_75', 'Volatility 75'],
    ['R_100', 'Volatility 100'], ['1HZ10V', 'Volatility 10 (1s)'], ['1HZ25V', 'Volatility 25 (1s)'],
    ['1HZ50V', 'Volatility 50 (1s)'], ['1HZ75V', 'Volatility 75 (1s)'], ['1HZ100V', 'Volatility 100 (1s)'],
];

const TYPES: Record<string, { a: [string, string]; b: [string, string]; digit: boolean }> = {
    'Rise/Fall': { a: ['CALL', 'Rise'], b: ['PUT', 'Fall'], digit: false },
    'Even/Odd': { a: ['DIGITEVEN', 'Even'], b: ['DIGITODD', 'Odd'], digit: false },
    'Over/Under': { a: ['DIGITOVER', 'Over'], b: ['DIGITUNDER', 'Under'], digit: true },
    'Matches/Differs': { a: ['DIGITMATCH', 'Matches'], b: ['DIGITDIFF', 'Differs'], digit: true },
};

type TLog = { id: number; text: string; result: string };

const send = async (req: Record<string, unknown>) => {
    if (!api_base.api) throw new Error('Not connected yet. Wait a few seconds and try again.');
    const res: any = await api_base.api.send(req);
    if (res?.error) throw new Error(res.error.message);
    return res;
};

const ManualTrading = observer(() => {
    const { client } = useStore();
    const [market, setMarket] = useState('R_100');
    const [type, setType] = useState('Even/Odd');
    const [stake, setStake] = useState(1);
    const [duration, setDuration] = useState(1);
    const [digit, setDigit] = useState(5);
    const [ack, setAck] = useState(false);
    const [busy, setBusy] = useState(false);
    const [msg, setMsg] = useState('');
    const [logs, setLogs] = useState<TLog[]>([]);
    const timers = useRef<ReturnType<typeof setInterval>[]>([]);
    useEffect(() => () => timers.current.forEach(clearInterval), []);

    const cfg = TYPES[type];
    const is_real = client.is_logged_in && !client.is_virtual;

    const watch = (id: number) => {
        let tries = 0;
        const t = setInterval(async () => {
            tries += 1;
            try {
                const c = (await send({ proposal_open_contract: 1, contract_id: id })).proposal_open_contract;
                if (c?.is_sold) {
                    clearInterval(t);
                    const p = Number(c.profit);
                    setLogs(l => l.map(x => (x.id === id ? { ...x, result: `${p >= 0 ? 'WON' : 'LOST'} ${p.toFixed(2)}` } : x)));
                }
            } catch {
                /* keep trying */
            }
            if (tries > 60) clearInterval(t);
        }, 1500);
        timers.current.push(t);
    };

    const trade = async ([contract_type, label]: [string, string]) => {
        setMsg('');
        if (!client.is_logged_in) return setMsg('Please log in first.');
        if (is_real && !ack) return setMsg('Tick the box to confirm you want to trade on your REAL account.');
        if (!(stake > 0)) return setMsg('Enter a stake above 0.');
        setBusy(true);
        try {
            const req: Record<string, unknown> = {
                proposal: 1,
                amount: stake,
                basis: 'stake',
                contract_type,
                currency: client.currency,
                duration,
                duration_unit: 't',
                underlying_symbol: market,
            };
            if (cfg.digit) req.barrier = String(digit);
            const p = (await send(req)).proposal;
            const ok = window.confirm(
                `${label} on ${market}\nStake: ${stake} ${client.currency}\nPayout if you win: ${p.payout}\nBuy now?`
            );
            if (!ok) return;
            const b = (await send({ buy: p.id, price: p.ask_price })).buy;
            setLogs(l => [{ id: b.contract_id, text: `${label} ${market} stake ${stake}`, result: 'Running...' }, ...l].slice(0, 10));
            watch(b.contract_id);
        } catch (e: any) {
            setMsg(e?.message || 'The trade could not be placed.');
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className='dt-tool'>
            <h2>Manual Trading</h2>
            <p>
                Account: <b>{client.is_logged_in ? `${client.loginid} (${client.is_virtual ? 'Demo' : 'REAL'})` : 'not logged in'}</b>
                {client.is_logged_in && <> &middot; Balance: {client.balance} {client.currency}</>}
            </p>
            <div className='dt-panel'>
                <div className='dt-row'>
                    <label>Market
                        <select value={market} onChange={e => setMarket(e.target.value)}>
                            {MARKETS.map(([v, n]) => <option key={v} value={v}>{n}</option>)}
                        </select>
                    </label>
                    <label>Trade type
                        <select value={type} onChange={e => setType(e.target.value)}>
                            {Object.keys(TYPES).map(t => <option key={t}>{t}</option>)}
                        </select>
                    </label>
                </div>
                <div className='dt-row'>
                    <label>Stake ({client.currency})
                        <input type='number' min='0.35' step='0.1' value={stake} onChange={e => setStake(Number(e.target.value))} />
                    </label>
                    <label>Ticks (1-10)
                        <input type='number' min='1' max='10' value={duration} onChange={e => setDuration(Number(e.target.value))} />
                    </label>
                    {cfg.digit && (
                        <label>Digit (0-9)
                            <input type='number' min='0' max='9' value={digit} onChange={e => setDigit(Number(e.target.value))} />
                        </label>
                    )}
                </div>
                {is_real && (
                    <label style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        <input type='checkbox' checked={ack} onChange={e => setAck(e.target.checked)} />
                        <span>I understand this is my REAL account and I can lose this money.</span>
                    </label>
                )}
                <div className='dt-row'>
                    <button type='button' className='dt-btn' disabled={busy} onClick={() => trade(cfg.a)}>{cfg.a[1]}</button>
                    <button type='button' className='dt-btn' disabled={busy} onClick={() => trade(cfg.b)}>{cfg.b[1]}</button>
                </div>
                {msg && <p className='dt-err'>{msg}</p>}
            </div>
            <div className='dt-panel'>
                <b>Your trades</b>
                {logs.length === 0 && <p className='dt-note'>No trades yet.</p>}
                {logs.map(l => <div key={l.id} className='dt-stats'><div>{l.text}</div><div>{l.result}</div></div>)}
            </div>
            <p className='dt-note'>Each trade asks you to confirm the price first. Test on a demo account before using real money. Trading carries a high risk of loss.</p>
        </div>
    );
});

export default ManualTrading;
