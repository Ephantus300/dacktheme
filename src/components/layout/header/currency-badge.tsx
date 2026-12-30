import { setDisplayCcy, useDisplayCcy } from './currency-pref';

const CurrencyBadge = () => {
    const { ccy } = useDisplayCcy();
    const kes = ccy === 'KES';
    return (
        <svg
            className='dtc__badge'
            viewBox='0 0 46 30'
            width='42'
            height='27'
            role='group'
            aria-label='Choose balance currency'
            style={{ marginLeft: 8, flex: '0 0 auto', cursor: 'pointer' }}
        >
            <defs>
                <linearGradient id='dtc-g' x1='0' y1='0' x2='1' y2='1'>
                    <stop offset='0' stopColor='#eceff3' />
                    <stop offset='1' stopColor='#c9ced6' />
                </linearGradient>
            </defs>
            <rect x='1' y='3' width='44' height='24' rx='2.5' fill='#eceff3' stroke='#dfe3e8' />
            <path d='M24 6 L41 3 L44 6 L44 24 L41 27 L24 27 Z' fill='url(#dtc-g)' />
            <path d='M24 27 L41 27 L44 24 L41 21 Z' fill='#a5abb5' opacity='.6' />
            <rect x='4' y='6' width='22' height='18' fill={kes ? '#0b7bc9' : '#aeb5c0'} />
            <text x='15' y='18.5' fontSize='8.5' fontWeight='800' fill='#fff' textAnchor='middle' fontFamily='Arial, sans-serif'>
                KSH
            </text>
            <text
                x='34.5'
                y='17.5'
                fontSize='8.5'
                fontWeight='800'
                textAnchor='middle'
                fontFamily='Arial, sans-serif'
                fill={kes ? '#9aa1ad' : '#0b7bc9'}
                transform='rotate(-6 34.5 17.5)'
            >
                USD
            </text>
            <rect
                x='3'
                y='4'
                width='23'
                height='22'
                fill='transparent'
                onClick={() => setDisplayCcy('KES')}
            />
            <rect x='26' y='3' width='19' height='24' fill='transparent' onClick={() => setDisplayCcy('USD')} />
        </svg>
    );
};

export default CurrencyBadge;
