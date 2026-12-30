import { useLayoutEffect, useState } from 'react';
import './welcome-banner.scss';

const TEXT =
    'WELCOME TO DACKTHEME \u2014 MERRY CHRISTMAS AND WARM WISHES TO ALL TRADERS, STAY SAFE \u2014 YOUR HUB FOR TRADING KNOWLEDGE AND SKILLS FOR DERIV TRADING';

const WelcomeBanner = () => {
    const [show, setShow] = useState(() => {
        try {
            return sessionStorage.getItem('dt_welcome_closed') !== '1';
        } catch {
            return true;
        }
    });
    useLayoutEffect(() => {
        document.body.classList.toggle('dt-banner-on', show);
        return () => document.body.classList.remove('dt-banner-on');
    }, [show]);
    if (!show) return null;
    return (
        <div className='dt-welcome' role='status'>
            <div className='dt-welcome__track'>
                <span>{TEXT}</span>
                <span aria-hidden='true'>{TEXT}</span>
            </div>
            <button
                type='button'
                className='dt-welcome__x'
                aria-label='Close'
                onClick={() => {
                    setShow(false);
                    try {
                        sessionStorage.setItem('dt_welcome_closed', '1');
                    } catch {
                        /* ignore */
                    }
                }}
            >
                &times;
            </button>
        </div>
    );
};

export default WelcomeBanner;
