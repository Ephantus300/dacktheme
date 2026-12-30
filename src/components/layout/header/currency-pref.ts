import { useEffect, useState } from 'react';

export type TCcy = 'USD' | 'KES';

const PREF_KEY = 'dt_display_ccy';
const RATE_KEY = 'dt_usd_kes_rate';
const EVENT = 'dt-ccy-change';
const FALLBACK_RATE = 129;

const readPref = (): TCcy => {
    try {
        return localStorage.getItem(PREF_KEY) === 'KES' ? 'KES' : 'USD';
    } catch (e) {
        return 'USD';
    }
};

const readRate = (): number => {
    try {
        const saved = JSON.parse(localStorage.getItem(RATE_KEY) || 'null');
        if (saved && Number(saved.rate) > 0) return Number(saved.rate);
    } catch (e) {
        // use fallback
    }
    return FALLBACK_RATE;
};

let refreshed = false;
const refreshRate = () => {
    if (refreshed) return;
    refreshed = true;
    try {
        const saved = JSON.parse(localStorage.getItem(RATE_KEY) || 'null');
        if (saved && Date.now() - Number(saved.at) < 6 * 3600 * 1000) return;
    } catch (e) {
        // fetch below
    }
    fetch('https://open.er-api.com/v6/latest/USD')
        .then(r => r.json())
        .then(d => {
            const rate = Number(d?.rates?.KES);
            if (rate > 50 && rate < 400) {
                localStorage.setItem(RATE_KEY, JSON.stringify({ rate, at: Date.now() }));
                window.dispatchEvent(new Event(EVENT));
            }
        })
        .catch(() => {
            // keep the saved/fallback rate
        });
};

export const setDisplayCcy = (ccy: TCcy) => {
    try {
        localStorage.setItem(PREF_KEY, ccy);
    } catch (e) {
        // ignore
    }
    window.dispatchEvent(new Event(EVENT));
};

export const useDisplayCcy = () => {
    const [state, setState] = useState({ ccy: readPref(), rate: readRate() });
    useEffect(() => {
        refreshRate();
        const on = () => setState({ ccy: readPref(), rate: readRate() });
        window.addEventListener(EVENT, on);
        return () => window.removeEventListener(EVENT, on);
    }, []);
    return state;
};

const withCommas = (n: number) => n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

// Shows a USD balance in Kenyan shillings when the KSH side of the badge is selected.
export const convertBalance = (balance: string, currency: string | undefined, ccy: TCcy, rate: number) => {
    const code = (currency || '').toUpperCase();
    if (ccy === 'KES' && code === 'USD') {
        const n = Number(String(balance).replace(/,/g, ''));
        if (Number.isFinite(n)) return { amount: withCommas(n * rate), code: 'KES', converted: true };
    }
    return { amount: balance, code, converted: false };
};
