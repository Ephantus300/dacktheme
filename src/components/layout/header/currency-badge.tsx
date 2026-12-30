const CurrencyBadge = () => (
    <svg
        className='dtc__badge'
        viewBox='0 0 44 28'
        width='40'
        height='26'
        role='img'
        aria-label='KSH USD'
        style={{ marginLeft: 8, flex: '0 0 auto' }}
    >
        <defs>
            <linearGradient id='dtc-bg' x1='0' y1='0' x2='1' y2='1'>
                <stop offset='0' stopColor='#f4f7fb' />
                <stop offset='1' stopColor='#d9e0ea' />
            </linearGradient>
        </defs>
        <rect x='5' y='1.5' width='37' height='20' rx='3' fill='url(#dtc-bg)' stroke='#c3ccd9' />
        <circle cx='33' cy='11.5' r='5' fill='none' stroke='#b4bfce' strokeWidth='1' />
        <text x='24' y='9.5' fontSize='6.5' fontWeight='700' fill='#8b97a8' fontFamily='Arial, sans-serif'>
            USD
        </text>
        <rect x='1' y='12' width='23' height='13' rx='2.5' fill='#0b6bd3' stroke='#fff' strokeWidth='1.2' />
        <text x='12.5' y='21.4' fontSize='8' fontWeight='800' fill='#fff' textAnchor='middle' fontFamily='Arial, sans-serif'>
            KSH
        </text>
    </svg>
);

export default CurrencyBadge;
