import { useEffect, useRef, useState } from 'react';
import robot from './tab-loader.jpg';
import './tab-loader.scss';

const INFO: Record<number, [string, string]> = {
    0: ['Dashboard', 'Your trading overview and quick links.'],
    1: ['Bot Builder', 'Build and run your own trading bots.'],
    2: ['Charts', 'Live charts with indicators.'],
    3: ['Tutorials', 'Learn how everything works.'],
    4: ['Market analysis', 'Explore live market movements and digit statistics.'],
    5: ['Free Bots', 'Ready-made bots you can load in one tap.'],
    6: ['Quick Bot', 'Set up a trade in seconds.'],
    7: ['Hedging Tool', 'Manage opposite trades and hedging strategies.'],
    8: ['Bulk Trader', 'Run multiple trades with configurable settings.'],
    9: ['TradingView', 'Advanced charts and drawing tools.'],
    10: ['Manual Trading', 'Place trades yourself with live prices.'],
    11: ['Risk Calculator', 'Plan your stake, profit and risk.'],
    12: ['Auto Trades', 'Automated martingale trading.'],
    13: ['Ultimate Bot', 'Advanced automated trading bot.'],
    14: ['Speed Bot', 'Fast execution trading bot.'],
    15: ['LV Bot', 'Entry-digit martingale bot with live digit stats.'],
    16: ['Auto Printer', 'AI scans the markets and trades only at 85%+ confidence.'],
    17: ['Pro Lite', 'Multi-strategy bot with live market scanning.'],
    18: ['Precision Tool', 'Finds the best Over 2 / Under 7 market and tells you when to run.'],
};

const SHOW_MS = 1300;
const FADE_MS = 350;

const TabLoader = ({ tab }: { tab: number }) => {
    const [phase, setPhase] = useState<'off' | 'on' | 'fade'>('off');
    const [shown, setShown] = useState(tab);
    const first = useRef(true);

    useEffect(() => {
        if (first.current) {
            first.current = false;
            return;
        }
        setShown(tab);
        setPhase('on');
        const t1 = setTimeout(() => setPhase('fade'), SHOW_MS);
        const t2 = setTimeout(() => setPhase('off'), SHOW_MS + FADE_MS);
        return () => {
            clearTimeout(t1);
            clearTimeout(t2);
        };
    }, [tab]);

    if (phase === 'off') return null;
    const [title, text] = INFO[shown] || ['KitTraders', 'Loading your workspace.'];

    return (
        <div className={`dt-tl${phase === 'fade' ? ' dt-tl--fade' : ''}`}>
            <div className='dt-tl__box'>
                <img src={robot} alt='' />
                <div className='dt-tl__txt'>
                    <div className='dt-tl__wel'><i />WELCOME TO</div>
                    <div className='dt-tl__name'>DACKTHEME</div>
                    <div className='dt-tl__tag'>Your all-in-one trading workspace.</div>
                    <div className='dt-tl__feat'>
                        <span className='dt-tl__ico'>
                            <svg viewBox='0 0 24 24' width='100%' height='100%' fill='none' stroke='#5aa5ff' strokeWidth='2' strokeLinecap='round' strokeLinejoin='round'>
                                <polyline points='3 17 9 11 13 15 21 7' />
                                <polyline points='15 7 21 7 21 13' />
                            </svg>
                        </span>
                        <span>
                            <b>{title}</b>
                            <em>{text}</em>
                        </span>
                    </div>
                    <div className='dt-tl__wait'>
                        <span className='dt-tl__dots'><u /><u /><u /></span>
                        Please wait while we connect to the server...
                    </div>
                    <div className='dt-tl__line'><s /></div>
                </div>
            </div>
        </div>
    );
};

export default TabLoader;
