const P: Record<string, JSX.Element> = {
    home: (
        <>
            <path d='M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8' />
            <path d='M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z' />
        </>
    ),
    dashboard: (
        <>
            <rect x='3' y='3' width='7' height='9' rx='1' />
            <rect x='14' y='3' width='7' height='5' rx='1' />
            <rect x='14' y='12' width='7' height='9' rx='1' />
            <rect x='3' y='16' width='7' height='5' rx='1' />
        </>
    ),
    analysis: (
        <>
            <path d='M12 16v5' />
            <path d='M16 14v7' />
            <path d='M20 10v11' />
            <path d='m22 3-8.646 8.646a.5.5 0 0 1-.708 0L9.354 8.354a.5.5 0 0 0-.707 0L2 15' />
            <path d='M4 18v3' />
            <path d='M8 14v7' />
        </>
    ),
    dtrader: (
        <>
            <path d='M9 5v4' />
            <rect width='4' height='6' x='7' y='9' rx='1' />
            <path d='M9 15v2' />
            <path d='M17 3v2' />
            <rect width='4' height='8' x='15' y='5' rx='1' />
            <path d='M17 13v3' />
            <path d='M3 3v16a2 2 0 0 0 2 2h16' />
        </>
    ),
    risk: (
        <>
            <rect width='16' height='20' x='4' y='2' rx='2' />
            <line x1='8' x2='16' y1='6' y2='6' />
            <line x1='16' x2='16' y1='14' y2='18' />
            <path d='M16 10h.01M12 10h.01M8 10h.01M12 14h.01M8 14h.01M12 18h.01M8 18h.01' />
        </>
    ),
    bulk: (
        <>
            <path d='m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z' />
            <path d='m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65' />
            <path d='m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65' />
        </>
    ),
    zap: (
        <path d='M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z' />
    ),
    printer: (
        <>
            <path d='M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2' />
            <path d='M6 9V3a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v6' />
            <rect x='6' y='14' width='12' height='8' rx='1' />
        </>
    ),
    brain: (
        <>
            <path d='M12 5a3 3 0 1 0-5.997.125 4 4 0 0 0-2.526 5.77 4 4 0 0 0 .556 6.588A4 4 0 1 0 12 18Z' />
            <path d='M12 5a3 3 0 1 1 5.997.125 4 4 0 0 1 2.526 5.77 4 4 0 0 1-.556 6.588A4 4 0 1 1 12 18Z' />
            <path d='M12 5v13' />
        </>
    ),
    target: (
        <>
            <circle cx='12' cy='12' r='10' />
            <circle cx='12' cy='12' r='6' />
            <circle cx='12' cy='12' r='2' />
        </>
    ),
    shield: (
        <>
            <path d='M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z' />
            <path d='m9 12 2 2 4-4' />
        </>
    ),
    repeat: (
        <>
            <path d='m17 2 4 4-4 4' />
            <path d='M3 11v-1a4 4 0 0 1 4-4h14' />
            <path d='m7 22-4-4 4-4' />
            <path d='M21 13v1a4 4 0 0 1-4 4H3' />
        </>
    ),
    rocket: (
        <>
            <path d='M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09z' />
            <path d='m12 15-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z' />
            <path d='M9 12H4s.55-3.03 2-4c1.62-1.08 5 0 5 0' />
            <path d='M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5' />
        </>
    ),
    gauge: (
        <>
            <path d='m12 14 4-4' />
            <path d='M3.34 19a10 10 0 1 1 17.32 0' />
        </>
    ),
    chat: (
        <>
            <path d='M14 9a2 2 0 0 1-2 2H6l-4 4V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2z' />
            <path d='M18 9h2a2 2 0 0 1 2 2v11l-4-4h-6a2 2 0 0 1-2-2v-1' />
        </>
    ),
    bars: (
        <>
            <line x1='18' x2='18' y1='20' y2='10' />
            <line x1='12' x2='12' y1='20' y2='4' />
            <line x1='6' x2='6' y1='20' y2='14' />
        </>
    ),
};

const TabIcon = ({ n }: { n: string }) => (
    <span className='dt-chip'>
    <svg
        className='dt-ti'
        viewBox='0 0 24 24'
        width='16'
        height='16'
        fill='none'
        stroke='currentColor'
        strokeWidth='2'
        strokeLinecap='round'
        strokeLinejoin='round'
        aria-hidden='true'
    >
        {P[n]}
    </svg>
    </span>
);

export default TabIcon;
