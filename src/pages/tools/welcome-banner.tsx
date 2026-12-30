import { useEffect, useState } from 'react';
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
    useEffect(() => {
        document.body.classList.toggle('dt-banner-on', show);
        return () => document.body.classList.remove('dt-banner-on');
    }, [show]);
    // Keep the Bot Builder workspace directly under the tab bar (no overlap, no gap), whatever the
    // banner / tab heights are. Only sets CSS variables; every step is guarded.
    useEffect(() => {
        let last = '';
        const fit = () => {
            try {
                const bb = document.querySelector('.bot-builder') as HTMLElement | null;
                const list = document.querySelector('.main .dc-tabs__list') as HTMLElement | null;
                const parent = bb?.offsetParent as HTMLElement | null;
                if (!bb || !list || !parent) return;
                const is_small = window.innerWidth <= 1024;
                const orig_top = is_small ? 56 : 66;
                const new_top = Math.round(list.getBoundingClientRect().bottom - parent.getBoundingClientRect().top);
                if (!Number.isFinite(new_top) || new_top < 20 || new_top > 260) return;
                const delta = new_top - orig_top;
                const key = `${new_top}|${is_small}`;
                if (key === last) return;
                last = key;
                const root = document.documentElement.style;
                root.setProperty('--dt-bb-top', `${new_top}px`);
                root.setProperty('--dt-bb-d', `${delta}px`);
                document.body.classList.add('dt-bb-fit');
            } catch {
                /* ignore */
            }
        };
        fit();
        const id = window.setInterval(fit, 600);
        window.addEventListener('resize', fit);
        return () => {
            window.clearInterval(id);
            window.removeEventListener('resize', fit);
        };
    }, []);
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
