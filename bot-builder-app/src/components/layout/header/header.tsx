import { useCallback, useEffect, useMemo, useState } from 'react';
import clsx from 'clsx';
import { observer } from 'mobx-react-lite';
import { addComma, getDecimalPlaces } from '@/components/shared';
import Button from '@/components/shared_ui/button';
import { api_base } from '@/external/bot-skeleton/services/api/api-base';
import useActiveAccount from '@/hooks/api/account/useActiveAccount';
import { useApiBase } from '@/hooks/useApiBase';
import { useLogout } from '@/hooks/useLogout';
import { useStore } from '@/hooks/useStore';
import { isDemoAccount } from '@/utils/account-helpers';
import { requestVisionAuth } from '@/utils/navigation-utils';
import { navigateToTransfer } from '@/utils/transfer-utils';
import { Localize } from '@deriv-com/translations';
import { Header, useDevice, Wrapper } from '@deriv-com/ui';
import { AppLogo } from '../app-logo';
import AccountSwitcher from './account-switcher';
import MenuItems from './menu-items';
import MobileMenu from './mobile-menu';
import './header.scss';

const AppHeader = observer(() => {
    const { isDesktop } = useDevice();
    const { accountList, isAuthorizing, activeLoginid, setIsAuthorizing, authData } = useApiBase();
    const { client, run_panel } = useStore() ?? {};
    const [authTimeout, setAuthTimeout] = useState(false);
    const is_account_regenerating = client?.is_account_regenerating || false;
    const isVisionEmbedded = new URLSearchParams(window.location.search).get('embedded') === '1';

    // Detect OAuth callback on mount (before App.tsx cleans up the URL).
    // When ?code=...&state=... is present the full auth flow can take 7-15 s
    // (token exchange → accounts fetch → OTP → WebSocket auth), so we must
    // suppress the short fallback timeout and keep the spinner throughout.
    const [isOAuthPending, setIsOAuthPending] = useState(() => {
        const params = new URLSearchParams(window.location.search);
        return Boolean(params.get('code') && params.get('state'));
    });

    const { data: activeAccount } = useActiveAccount({
        allBalanceData: client?.all_accounts_balance,
        directBalance: client?.balance,
    });

    const handleLogout = useLogout();
    const isBotRunning = Boolean(run_panel?.is_running || api_base.is_running);
    const embeddedAccounts = useMemo(
        () =>
            (accountList ?? []).map(account => ({
                loginid: account.loginid,
                currency: account.currency || '',
                balance: addComma(Number(account.balance ?? 0).toFixed(getDecimalPlaces(account.currency))),
                isVirtual: isDemoAccount(account.loginid),
            })),
        [accountList]
    );
    const embeddedActiveAccount = useMemo(
        () =>
            activeAccount
                ? {
                      loginid: activeAccount.loginid,
                      currency: activeAccount.currency || '',
                      balance: activeAccount.balance,
                      isVirtual: activeAccount.isVirtual,
                  }
                : null,
        [activeAccount]
    );

    // Clear OAuth-pending flag once the account is set (auth succeeded)
    // or after a generous timeout in case something goes wrong.
    useEffect(() => {
        if (!isOAuthPending) return;

        if (activeLoginid) {
            setIsOAuthPending(false);
            return;
        }

        // Safety net: give up after 30 s and let the normal flow decide
        const timer = setTimeout(() => setIsOAuthPending(false), 30_000);
        return () => clearTimeout(timer);
    }, [isOAuthPending, activeLoginid]);

    // Handle direct URL access with legacy token param
    useEffect(() => {
        const urlParams = new URLSearchParams(window.location.search);
        const account_id = urlParams.get('account_id');
        if (account_id) {
            setIsAuthorizing(true);
        }
    }, [setIsAuthorizing]);

    // Fallback timeout: show login button if auth never resolves.
    // Suppressed during the OAuth callback flow (isOAuthPending = true).
    useEffect(() => {
        if (isOAuthPending) return;

        const timer = setTimeout(() => {
            if (isAuthorizing && !activeLoginid) {
                setAuthTimeout(true);
                setIsAuthorizing(false);
            }
        }, 5000);

        if (activeLoginid || !isAuthorizing) {
            if (authTimeout) setAuthTimeout(false);
            clearTimeout(timer);
        }

        return () => clearTimeout(timer);
    }, [isAuthorizing, activeLoginid, setIsAuthorizing, authTimeout, isOAuthPending]);

    const handleSignup = useCallback(() => requestVisionAuth('/signup.html'), []);
    const handleLogin = useCallback(() => requestVisionAuth('/login.html'), []);

    const handleTransfer = useCallback(() => {
        const transferCurrency = authData?.currency;
        if (!transferCurrency) {
            console.error('No currency available for transfer');
            return;
        }
        navigateToTransfer(transferCurrency);
    }, [authData?.currency]);

    useEffect(() => {
        if (!isVisionEmbedded || window.parent === window) return;
        window.parent.postMessage(
            {
                type: 'VISION_ACCOUNT_STATE',
                activeAccount: embeddedActiveAccount,
                accounts: embeddedAccounts,
                canSwitch: embeddedAccounts.length > 1 && !isBotRunning && Boolean(client),
            },
            window.location.origin
        );
    }, [client, embeddedActiveAccount, embeddedAccounts, isBotRunning, isVisionEmbedded]);

    useEffect(() => {
        if (!isVisionEmbedded) return;

        const handleVisionAccountAction = (event: MessageEvent) => {
            if (event.origin !== window.location.origin || event.source !== window.parent) return;

            if (event.data?.type === 'VISION_TRANSFER') {
                handleTransfer();
                return;
            }

            if (
                event.data?.type !== 'VISION_SELECT_ACCOUNT' ||
                typeof event.data.loginid !== 'string' ||
                isBotRunning
            ) {
                return;
            }

            const selectedAccount = accountList?.find(account => account.loginid === event.data.loginid);
            if (!selectedAccount || selectedAccount.loginid === activeLoginid || !client) return;

            localStorage.setItem('active_loginid', selectedAccount.loginid);
            client.checkAndRegenerateWebSocket();
        };

        window.addEventListener('message', handleVisionAccountAction);
        return () => window.removeEventListener('message', handleVisionAccountAction);
    }, [accountList, activeLoginid, client, handleTransfer, isBotRunning, isVisionEmbedded]);

    const renderAccountSection = useCallback(
        (position: 'left' | 'right' = 'right') => {
            // Show account switcher and logout when user is fully authenticated
            if (activeLoginid && !is_account_regenerating) {
                if (position === 'left' && !isDesktop) {
                    // For mobile left section - only account switcher
                    return (
                        <div className='auth-actions'>
                            <div className='account-info'>
                                <AccountSwitcher activeAccount={activeAccount} />
                            </div>
                        </div>
                    );
                } else if (position === 'right') {
                    // For right section - transfer button (and account switcher on desktop)
                    return (
                        <div className='auth-actions'>
                            {isDesktop && (
                                <div className='account-info'>
                                    <AccountSwitcher activeAccount={activeAccount} />
                                </div>
                            )}
                            <Button
                                primary
                                disabled={client?.is_logging_out || !authData?.currency}
                                onClick={handleTransfer}
                            >
                                <Localize i18n_default_text='Transfer' />
                            </Button>
                        </div>
                    );
                }
            }
            // Show login button only when fully settled (not during OAuth flow)
            else if (position === 'right' && isVisionEmbedded) {
                return (
                    <div className='auth-actions'>
                        <span className='vision-session-hint'>Log in from the VISION toolbar</span>
                    </div>
                );
            }
            else if (
                position === 'right' &&
                !isOAuthPending &&
                ((!is_account_regenerating && !isAuthorizing && !activeLoginid) || authTimeout)
            ) {
                return (
                    <div className='auth-actions'>
                        <Button tertiary onClick={handleLogin}>
                            <Localize i18n_default_text='Log in' />
                        </Button>
                        <Button primary_light onClick={handleSignup}>
                            <Localize i18n_default_text='Sign up' />
                        </Button>
                    </div>
                );
            }
            // Default: Show spinner during loading states or when authorizing
            else if (position === 'right') {
                return (
                    <div className='auth-actions auth-actions--loading'>
                        <svg
                            className='auth-actions__spinner'
                            viewBox='0 0 24 24'
                            fill='none'
                            xmlns='http://www.w3.org/2000/svg'
                        >
                            <circle
                                cx='12'
                                cy='12'
                                r='10'
                                stroke='currentColor'
                                strokeWidth='2.5'
                                strokeLinecap='round'
                                strokeDasharray='31.416'
                                strokeDashoffset='10'
                            />
                        </svg>
                    </div>
                );
            }

            return null;
        },
        [
            isAuthorizing,
            isDesktop,
            activeLoginid,
            client,
            activeAccount,
            authTimeout,
            is_account_regenerating,
            isOAuthPending,
            authData,
            handleLogin,
            handleSignup,
            handleTransfer,
            isVisionEmbedded,
        ]
    );

    if (client?.should_hide_header || isVisionEmbedded) return null;

    return (
        <>
            <Header
                className={clsx('app-header', {
                    'app-header--desktop': isDesktop,
                    'app-header--mobile': !isDesktop,
                })}
            >
                <Wrapper variant='left'>
                    <MobileMenu onLogout={handleLogout} />
                    <AppLogo />
                    {isDesktop ? <MenuItems /> : renderAccountSection('left')}
                </Wrapper>
                <Wrapper variant='right'>{renderAccountSection('right')}</Wrapper>
            </Header>
        </>
    );
});

export default AppHeader;
