import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import classNames from 'classnames';
import { observer } from 'mobx-react-lite';
import { addComma, getCurrencyDisplayCode, getDecimalPlaces } from '@/components/shared';
import Text from '@/components/shared_ui/text';
import { api_base } from '@/external/bot-skeleton/services/api/api-base';
import { useApiBase } from '@/hooks/useApiBase';
import { standalone_routes } from '@/components/shared/utils/routes/routes';
import { useLogout } from '@/hooks/useLogout';
import { openInNewTab } from '@/utils/navigation-utils';
import { useStore } from '@/hooks/useStore';
import { isDemoAccount } from '@/utils/account-helpers';
import { Localize } from '@deriv-com/translations';
import { TAccountSwitcher } from './common/types';
import AccountInfoWrapper from './account-info-wrapper';
import { convertBalance, useDisplayCcy } from './currency-pref';
import './account-switcher.scss';
import './account-pill.scss';

const FLAGS: Record<string, string> = {
    USD: '\u{1F1FA}\u{1F1F8}',
    EUR: '\u{1F1EA}\u{1F1FA}',
    GBP: '\u{1F1EC}\u{1F1E7}',
    AUD: '\u{1F1E6}\u{1F1FA}',
    KES: '\u{1F1F0}\u{1F1EA}',
};

const AccountSwitcher = observer(({ activeAccount }: TAccountSwitcher) => {
    const [isOpen, setIsOpen] = useState(false);
    const display_ccy = useDisplayCcy();
    const wrapperRef = useRef<HTMLDivElement>(null);
    const { accountList, activeLoginid } = useApiBase();
    const { client, run_panel } = useStore() ?? {};

    const is_bot_running = run_panel?.is_running || api_base.is_running;
    const handleLogout = useLogout();
    const [note, setNote] = useState('');
    const [tab, setTab] = useState<'real' | 'demo'>('real');
    const [listOpen, setListOpen] = useState(true);
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        const handleClickOutside = (e: MouseEvent) => {
            if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
                setIsOpen(false);
            }
        };
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setIsOpen(false);
        };
        document.addEventListener('mousedown', handleClickOutside);
        document.addEventListener('keydown', handleKeyDown);
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
            document.removeEventListener('keydown', handleKeyDown);
        };
    }, []);

    const toggleDropdown = useCallback(() => {
        if (is_bot_running) return;
        setIsOpen(prev => !prev);
    }, [is_bot_running]);

    const handleAccountSelect = useCallback(
        (loginid: string) => {
            localStorage.setItem('active_loginid', loginid);
            client?.checkAndRegenerateWebSocket();
            setIsOpen(false);
        },
        [client]
    );

    const formattedAccounts = useMemo(() => {
        if (!accountList) return [];
        return accountList
            .map(account => ({
                loginid: account.loginid,
                currency: account.currency,
                balance: addComma(Number(account.balance ?? 0).toFixed(getDecimalPlaces(account.currency))),
                isVirtual: isDemoAccount(account.loginid),
                isActive: account.loginid === activeLoginid,
            }))
            .sort((a, b) => (a.isActive ? -1 : b.isActive ? 1 : 0));
    }, [accountList, activeLoginid]);

    if (!activeAccount) return null;

    const { currency, isVirtual, balance } = activeAccount;
    const pill_bal = convertBalance(String(balance ?? '0'), currency, display_ccy.ccy, display_ccy.rate);
    const flag = (cur?: string) => FLAGS[(cur || '').toUpperCase()] || '\u{1F310}';

    const refreshBalances = async () => {
        try {
            const b: any = await api_base.api.send({ balance: 1 });
            if (b?.balance && typeof b.balance.balance === 'number') client?.setBalance(String(b.balance.balance));
        } catch {
            /* ignore */
        }
        try {
            const all: any = await api_base.api.send({ balance: 1, account: 'all' });
            if (all?.balance) client?.setAllAccountsBalance(all.balance);
        } catch {
            /* ignore */
        }
    };

    const resetDemo = async () => {
        if (busy) return;
        if (!isVirtual) {
            setNote('Switch to your demo account first, then tap Reset balance.');
            return;
        }
        setBusy(true);
        setNote('Resetting...');
        try {
            // Deriv's new API resets demo accounts with a REST call (the old topup_virtual command is gone)
            let token = '';
            try {
                token = JSON.parse(localStorage.getItem('auth_info') || '{}')?.access_token || '';
            } catch {
                token = '';
            }
            const accountId = localStorage.getItem('active_loginid') || activeLoginid;
            if (!token || !accountId) throw new Error('Please log out and log in again, then try the reset.');
            const url = `https://api.derivws.com/trading/v1/options/accounts/${accountId}/reset-demo-balance`;
            const call = (withAppId: boolean) =>
                fetch(url, {
                    method: 'POST',
                    headers: {
                        Authorization: `Bearer ${token}`,
                        ...(withAppId ? { 'Deriv-App-ID': process.env.NEXT_PUBLIC_DERIV_APP_ID || '' } : {}),
                    },
                });
            let res = await call(false);
            if (!res.ok && [400, 401, 403].includes(res.status)) {
                try {
                    res = await call(true);
                } catch {
                    /* keep the first answer */
                }
            }
            if (!res.ok) {
                let msg = `Could not reset the demo balance (${res.status}).`;
                try {
                    const j: any = await res.json();
                    msg = j?.errors?.[0]?.message || msg;
                } catch {
                    /* no body */
                }
                throw new Error(msg);
            }
            await new Promise(r => setTimeout(r, 800));
            await refreshBalances();
            setNote('Demo balance reset.');
        } catch (e: any) {
            setNote(e?.message || e?.error?.message || 'Could not reset the demo balance.');
        } finally {
            setBusy(false);
        }
    };

    const shown = formattedAccounts.filter(a => (tab === 'demo' ? a.isVirtual : !a.isVirtual));

    return (
        <div className='ap' ref={wrapperRef}>
            <div
                role='button'
                tabIndex={0}
                className='ap__cashier'
                onClick={() => window.open('https://app.abepayy.com/?ref=MPF2OJIZ', '_blank', 'noopener,noreferrer')}
            >
                {isVirtual ? 'Deposit' : 'Withdraw'}
            </div>
            <AccountInfoWrapper>
                <div
                    data-testid='dt_acc_info'
                    id='dt_core_account-info_acc-info'
                    role='button'
                    tabIndex={0}
                    aria-expanded={isOpen}
                    className={classNames('ap__pill', { 'ap__pill--demo': isVirtual })}
                    onClick={() => {
                        setNote('');
                        setTab(isVirtual ? 'demo' : 'real');
                        toggleDropdown();
                    }}
                >
                    <span className='ap__flag'>{flag(pill_bal.converted ? 'KES' : currency)}</span>
                    <span className='ap__bal' data-testid='dt_balance'>
                        {currency
                            ? `${pill_bal.amount} ${pill_bal.converted ? 'KES' : getCurrencyDisplayCode(currency)}`
                            : 'No currency'}
                    </span>
                    <i className={classNames('ap__arrow', { 'ap__arrow--up': isOpen })} />
                </div>
            </AccountInfoWrapper>
            {isOpen && (
                <>
                <div className='ap__back' onClick={() => setIsOpen(false)} />
                <div className='ap__menu' role='listbox'>
                    <div className='ap__tabs'>
                        <div role='button' tabIndex={0} className={classNames('ap__tab', { 'ap__tab--on': tab === 'real' })} onClick={() => { setTab('real'); setNote(''); }}>
                            Real
                        </div>
                        <div role='button' tabIndex={0} className={classNames('ap__tab', { 'ap__tab--on': tab === 'demo' })} onClick={() => { setTab('demo'); setNote(''); }}>
                            Demo
                        </div>
                    </div>
                    <div role='button' tabIndex={0} className='ap__group' onClick={() => setListOpen(o => !o)}>
                        <b>{tab === 'demo' ? 'Deriv account' : 'Deriv accounts'}</b>
                        <i className={classNames('ap__arrow', 'ap__arrow--dark', { 'ap__arrow--up': listOpen })} />
                    </div>
                    {listOpen &&
                        shown.map(account => (
                            <div
                                key={account.loginid}
                                role='option'
                                aria-selected={account.isActive}
                                className={classNames('ap__acc', { 'ap__acc--on': account.isActive })}
                                onClick={() => !account.isActive && handleAccountSelect(account.loginid)}
                            >
                                <span className='ap__flag ap__flag--lg'>{flag(account.currency)}</span>
                                <span className='ap__acc-text'>
                                    <b>{account.isVirtual ? 'Demo' : getCurrencyDisplayCode(account.currency) || 'Account'}</b>
                                    <small>{account.loginid}</small>
                                </span>
                                {account.isVirtual ? (
                                    <div
                                        role='button'
                                        tabIndex={0}
                                        className='ap__reset'
                                        aria-disabled={busy}
                                        onClick={e => {
                                            e.stopPropagation();
                                            resetDemo();
                                        }}
                                    >
                                        {busy ? 'Resetting...' : 'Reset balance'}
                                    </div>
                                ) : (
                                    <span className='ap__acc-bal'>
                                        {account.currency
                                            ? (() => {
                                                  const c = convertBalance(account.balance, account.currency, display_ccy.ccy, display_ccy.rate);
                                                  return `${c.amount} ${c.converted ? 'KES' : getCurrencyDisplayCode(account.currency)}`;
                                              })()
                                            : '--'}
                                    </span>
                                )}
                            </div>
                        ))}
                    {listOpen && shown.length === 0 && <p className='ap__note'>No {tab} account found.</p>}
                    {note && <p className='ap__note'>{note}</p>}
                    <div role='button' tabIndex={0} className='ap__out' onClick={handleLogout}>
                        Logout <span className='ap__outi'>{'\u238B'}</span>
                    </div>
                </div>
                </>
            )}
        </div>
    );
});

export default AccountSwitcher;
