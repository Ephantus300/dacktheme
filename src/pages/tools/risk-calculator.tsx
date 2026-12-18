import { useState } from 'react';
import './tools.scss';

const RiskCalculator = () => {
    const [balance, setBalance] = useState(100);
    const [riskPct, setRiskPct] = useState(2);
    const [stake, setStake] = useState(1);
    const [payout, setPayout] = useState(95);
    const [losses, setLosses] = useState(5);
    const riskAmount = (balance * riskPct) / 100;
    const profit = (stake * payout) / 100;
    const breakeven = (100 / (100 + payout)) * 100;
    const num = (set: (n: number) => void) => (e: React.ChangeEvent<HTMLInputElement>) => set(Number(e.target.value));
    return (
        <div className='dt-tool'>
            <h2>Risk Calculator</h2>
            <p>Work out how much to risk and what a winning trade pays.</p>
            <div className='dt-panel'>
                <div className='dt-row'>
                    <label>Balance (USD)<input type='number' value={balance} onChange={num(setBalance)} /></label>
                    <label>Risk per trade (%)<input type='number' value={riskPct} onChange={num(setRiskPct)} /></label>
                </div>
                <div className='dt-row'>
                    <label>Stake (USD)<input type='number' value={stake} onChange={num(setStake)} /></label>
                    <label>Payout (%)<input type='number' value={payout} onChange={num(setPayout)} /></label>
                </div>
                <div className='dt-row'>
                    <label>Losses in a row to plan for<input type='number' value={losses} onChange={num(setLosses)} /></label>
                </div>
            </div>
            <div className='dt-stats'>
                <div>Max risk per trade: ${riskAmount.toFixed(2)}</div>
                <div>Profit if you win: ${profit.toFixed(2)}</div>
                <div>Loss if you lose: ${stake.toFixed(2)}</div>
                <div>Win rate needed to break even: {breakeven.toFixed(1)}%</div>
                <div>Stake is {((stake / (balance || 1)) * 100).toFixed(1)}% of balance</div>
                <div>{losses} losses in a row: -${(stake * losses).toFixed(2)}</div>
            </div>
            <p className='dt-note'>{stake > riskAmount ? 'Your stake is above your chosen risk limit.' : 'Your stake is within your chosen risk limit.'} Trading carries a high risk of losing money.</p>
        </div>
    );
};

export default RiskCalculator;
