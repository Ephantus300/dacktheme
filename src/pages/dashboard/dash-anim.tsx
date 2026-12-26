import './dash-anim.scss';

const CANDLES = [
    { x: 30, h: 26, y: 62, up: true },
    { x: 62, h: 34, y: 50, up: false },
    { x: 94, h: 22, y: 58, up: true },
    { x: 126, h: 40, y: 40, up: true },
    { x: 158, h: 28, y: 46, up: false },
    { x: 190, h: 44, y: 30, up: true },
    { x: 222, h: 30, y: 36, up: true },
    { x: 254, h: 24, y: 44, up: false },
];

const DashAnim = () => (
    <div className='da' aria-hidden='true'>
        <svg viewBox='0 0 300 110' className='da__svg' preserveAspectRatio='xMidYMid meet'>
            <defs>
                <linearGradient id='da-bg' x1='0' y1='0' x2='1' y2='1'>
                    <stop offset='0' stopColor='#0b1f4d' />
                    <stop offset='1' stopColor='#12a4c4' />
                </linearGradient>
            </defs>
            <rect x='0' y='0' width='300' height='110' rx='14' fill='url(#da-bg)' />
            {[22, 44, 66, 88].map(y => (
                <line key={y} x1='10' x2='290' y1={y} y2={y} className='da__grid' />
            ))}
            {CANDLES.map((c, i) => (
                <g key={c.x} className='da__candle' style={{ animationDelay: `${i * 0.25}s` }}>
                    <line x1={c.x} x2={c.x} y1={c.y - 8} y2={c.y + c.h + 8} className='da__wick' />
                    <rect x={c.x - 7} y={c.y} width='14' height={c.h} rx='2' fill={c.up ? '#22c55e' : '#ef4444'} />
                </g>
            ))}
            <path
                className='da__line'
                d='M10 84 L40 70 L72 76 L104 52 L136 58 L168 36 L200 44 L232 24 L262 30 L290 14'
                pathLength='100'
            />
            <circle r='4' className='da__dot'>
                <animateMotion
                    dur='4s'
                    repeatCount='indefinite'
                    path='M10 84 L40 70 L72 76 L104 52 L136 58 L168 36 L200 44 L232 24 L262 30 L290 14'
                />
            </circle>
            <circle cx='262' cy='80' r='9' className='da__coin da__coin--1' />
            <circle cx='20' cy='28' r='6' className='da__coin da__coin--2' />
            <circle cx='282' cy='54' r='5' className='da__coin da__coin--3' />
        </svg>
    </div>
);

export default DashAnim;
