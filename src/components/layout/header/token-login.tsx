import { useState } from 'react';
import { createPortal } from 'react-dom';
import { DerivWSAccountsService } from '@/services/derivws-accounts.service';
import './token-login.scss';

// Deriv's REST API needs the app id header when you log in with an API token.
// This adds it to every request made to Deriv's trading API (harmless for the normal login).
if (typeof window !== 'undefined' && !(window as any).__dtFetchPatched) {
    (window as any).__dtFetchPatched = true;
    const orig = window.fetch.bind(window);
    window.fetch = (input: any, init?: any) => {
        try {
            const url: string = typeof input === 'string' ? input : input?.href || input?.url || '';
            const id = process.env.NEXT_PUBLIC_DERIV_APP_ID;
            if (id && /derivws\.com/.test(url)) {
                const h = new Headers(init?.headers || (input && input.headers) || undefined);
                if (!h.has('Deriv-App-ID')) h.set('Deriv-App-ID', id);
                return orig(input, { ...(init || {}), headers: h });
            }
        } catch {
            /* fall through to the normal request */
        }
        return orig(input, init);
    };
}

const loginWithToken = async (raw: string) => {
    const token = raw.trim();
    if (token.length < 8) throw new Error('Please paste your full API token.');
    DerivWSAccountsService.clearCache();
    DerivWSAccountsService.clearStoredAccounts();
    let accounts: any[] = [];
    try {
        accounts = await DerivWSAccountsService.fetchAccountsList(token);
    } catch {
        throw new Error('That token was not accepted. Check that it is correct, still active, and has Read and Trade access.');
    }
    if (!accounts || accounts.length === 0) throw new Error('No trading accounts were found for this token.');
    localStorage.setItem(
        'auth_info',
        JSON.stringify({ access_token: token, token_type: 'Bearer', expires_in: 0, expires_at: 0, scope: 'trade', refresh_token: '' })
    );
    const first = accounts[0];
    localStorage.setItem('active_loginid', first.account_id);
    localStorage.setItem('account_type', first.account_id.startsWith('VRT') ? 'demo' : 'real');
    window.location.href = window.location.origin;
};

const LoginChooser = ({ onClose, onDeriv, disabled }: { onClose: () => void; onDeriv: () => void; disabled?: boolean }) => {
    const [token, setToken] = useState('');
    const [show, setShow] = useState(false);
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState('');

    const go = async () => {
        setErr('');
        setBusy(true);
        try {
            await loginWithToken(token);
        } catch (e: any) {
            setErr(e?.message || 'Could not log in with that token.');
            setBusy(false);
        }
    };

    return createPortal(
        <div className='tl-overlay' onClick={onClose}>
            <div className='tl-card' onClick={e => e.stopPropagation()}>
                <button type='button' className='tl-x' onClick={onClose} aria-label='Close'>✕</button>
                <h3>Log in</h3>
                <button type='button' className='tl-main' disabled={disabled} onClick={onDeriv}>Continue with Deriv</button>
                <div className='tl-or'><span>or</span></div>
                <label>
                    API token
                    <div className='tl-field'>
                        <input
                            type={show ? 'text' : 'password'}
                            value={token}
                            placeholder='Paste your API token'
                            autoComplete='off'
                            onChange={e => setToken(e.target.value)}
                            onKeyDown={e => e.key === 'Enter' && !busy && go()}
                        />
                        <button type='button' onClick={() => setShow(s => !s)}>{show ? 'Hide' : 'Show'}</button>
                    </div>
                </label>
                <button type='button' className='tl-alt' disabled={busy || !token.trim()} onClick={go}>
                    {busy ? 'Checking...' : 'Log in with API token'}
                </button>
                {err && <p className='tl-err'>{err}</p>}
                <p className='tl-note'>
                    Use a token with Read and Trade access from your Deriv account. It is kept on this device only.
                </p>
            </div>
        </div>,
        document.body
    );
};

export default LoginChooser;
