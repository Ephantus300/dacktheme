import { useState } from 'react';
import './tools.scss';

const PAIRS: [string, string][] = [
    ['OANDA:XAUUSD', 'Gold (XAUUSD)'], ['FX:EURUSD', 'EURUSD'], ['FX:GBPUSD', 'GBPUSD'],
    ['FX:USDJPY', 'USDJPY'], ['BITSTAMP:BTCUSD', 'Bitcoin (BTCUSD)'], ['BITSTAMP:ETHUSD', 'Ethereum (ETHUSD)'],
];

const TradingViewPage = () => {
    const [symbol, setSymbol] = useState(PAIRS[0][0]);
    const src = `https://s.tradingview.com/widgetembed/?symbol=${encodeURIComponent(symbol)}&interval=5&theme=light&style=1&timezone=Africa%2FNairobi&withdateranges=1&hide_side_toolbar=0&allow_symbol_change=1`;
    return (
        <div className='dt-tool'>
            <h2>TradingView</h2>
            <label>Market
                <select value={symbol} onChange={e => setSymbol(e.target.value)}>
                    {PAIRS.map(([v, n]) => <option key={v} value={v}>{n}</option>)}
                </select>
            </label>
            <iframe className='dt-frame' title='TradingView chart' src={src} />
            <p className='dt-note'>Charts by TradingView. Deriv synthetic indices are not on TradingView; use the Charts tab for those.</p>
        </div>
    );
};

export default TradingViewPage;
