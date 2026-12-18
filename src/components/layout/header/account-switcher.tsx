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
import './account-switcher.scss';
import './account-pill.scss';

const AccountSwitcher = observer(({ activeAccount }: TAccountSwitcher) => {
    const [isOpen, setIsOpen] = useState(false);
    const wrapperRef = useRef<HTMLDivElement>(null);
    const { accountList, activeLoginid } = useApiBase();
    const { client, run_panel } = useStore() ?? {};

    const is_bot_running = run_panel?.is_running || api_base.is_running;
    const handleLogout = useLogout();
    const [note, setNote] = useState('');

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
    const canOpen = !is_bot_running;

    const resetDemo = async () => {
        setNote('Resetting...');
        try {
            const res: any = await api_base.api.send({ topup_virtual: 1 });
            setNote(res?.error ? res.error.message : 'Demo balance reset.');
        } catch (e: any) {
            setNote(e?.error?.message || e?.message || 'Could not reset demo balance.');
        }
    };

    return (
        <div className='ap' ref={wrapperRef}>
            <button type='button' className='ap__cashier' onClick={() => openInNewTab(standalone_routes.cashier_deposit)}>
                Cashier
            </button>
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
                        toggleDropdown();
                    }}
                >
                    <span className='ap__avatar'>{isVirtual ? 'D' : 'R'}</span>
                    <span className='ap__text'>
                        <span className='ap__id'>{activeLoginid}</span>
                        <span className='ap__bal' data-testid='dt_balance'>
                            {currency ? `${balance} ${getCurrencyDisplayCode(currency)}` : 'No currency'}
                            <i className='ap__caret' />
                        </span>
                    </span>
                    <i className={classNames('ap__arrow', { 'ap__arrow--up': isOpen })} />
                </div>
            </AccountInfoWrapper>
            {isOpen && (
                <div className='ap__menu' role='listbox'>
                    <h4 className='ap__title'>Your accounts</h4>
                    <p className='ap__sub'>Switch workspace</p>
                    {formattedAccounts.map(account => (
                        <div
                            key={account.loginid}
                            role='option'
                            aria-selected={account.isActive}
                            className={classNames('ap__acc', {
                                'ap__acc--on': account.isActive,
                                'ap__acc--demo': account.isVirtual,
                            })}
                            onClick={() => !account.isActive && handleAccountSelect(account.loginid)}
                        >
                            <span className='ap__sq'>{account.isVirtual ? 'D' : 'R'}</span>
                            <span className='ap__acc-text'>
                                <b>{account.isVirtual ? 'Demo account' : 'Real account'}</b>
                                <small>{account.loginid}</small>
                                <span>
                                    {account.currency
                                        ? `${account.balance} ${getCurrencyDisplayCode(account.currency)}`
                                        : 'No currency assigned'}
                                </span>
                            </span>
                            {account.isActive && <span className='ap__tick'>✓</span>}
                        </div>
                    ))}
                    {isVirtual && (
                        <button type='button' className='ap__reset' onClick={resetDemo}>
                            ↻ Reset demo balance
                        </button>
                    )}
                    {note && <p className='ap__note'>{note}</p>}
                    <button type='button' className='ap__out' onClick={handleLogout}>
                        ⎋ Log out
                    </button>
                </div>
            )}
        </div>
    );
});

export default AccountSwitcher;
