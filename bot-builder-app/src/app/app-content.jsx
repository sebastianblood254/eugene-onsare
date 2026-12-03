import React, { Suspense, useEffect } from 'react';
import { observer } from 'mobx-react-lite';
import { ToastContainer } from 'react-toastify';
import AuthLoadingWrapper from '@/components/auth-loading-wrapper';
import ChunkLoader from '@/components/loader/chunk-loader';
import { getUrlBase } from '@/components/shared';
import Button from '@/components/shared_ui/button';
import TransactionDetailsModal from '@/components/transaction-details';
import { DBOT_TABS } from '@/constants/bot-contents';
import { api_base, ApiHelpers, ServerTime } from '@/external/bot-skeleton';
import { CONNECTION_STATUS } from '@/external/bot-skeleton/services/api/observables/connection-status-stream';
import { useApiBase } from '@/hooks/useApiBase';
import useDevMode from '@/hooks/useDevMode';
import { useStore } from '@/hooks/useStore';
import useThemeSwitcher from '@/hooks/useThemeSwitcher';
import { ThemeProvider } from '@deriv-com/quill-ui';
import { setSmartChartsPublicPath } from '@deriv-com/smartcharts-champion';
import { localize } from '@deriv-com/translations';
import Audio from '../components/audio';
import BlocklyLoading from '../components/blockly-loading';
import BotStopped from '../components/bot-stopped';
import Main from '../pages/main';
import './app.scss';
import 'react-toastify/dist/ReactToastify.css';
import '../components/bot-notification/bot-notification.scss';

const BotBuilder = React.lazy(() => import('../pages/bot-builder'));

const AppContent = observer(() => {
    const [is_api_initialized, setIsApiInitialized] = React.useState(false);
    const [is_loading, setIsLoading] = React.useState(true);
    const [active_symbols_error, setActiveSymbolsError] = React.useState(false);

    const store = useStore();
    const { app, transactions, common, client, dashboard } = store;
    const { is_dark_mode_on } = useThemeSwitcher();

    const { recovered_transactions, recoverPendingContracts } = transactions;
    const is_subscribed_to_msg_listener = React.useRef(false);
    const msg_listener = React.useRef(null);
    const active_symbols_poll_interval = React.useRef(null);
    const active_symbols_timeout = React.useRef(null);
    const is_vision_embedded = new URLSearchParams(window.location.search).get('embedded') === '1';
    const initial_view = window.location.hash.slice(1);
    const [has_opened_bot_builder, setHasOpenedBotBuilder] = React.useState(
        !is_vision_embedded ? dashboard.active_tab === DBOT_TABS.BOT_BUILDER : initial_view === 'bot_builder'
    );
    const defer_initial_builder_load = React.useRef(
        is_vision_embedded && initial_view === 'dashboard' && dashboard.active_tab === DBOT_TABS.BOT_BUILDER
    );
    const { connectionStatus } = useApiBase();

    // Initialize dev mode keyboard shortcuts
    useDevMode();

    // NOTE: Disabled Intercom until further notice
    // const token = V2GetActiveToken() ?? null;
    // useIntercom(token);

    useEffect(() => {
        if (defer_initial_builder_load.current) {
            if (dashboard.active_tab !== DBOT_TABS.BOT_BUILDER) {
                defer_initial_builder_load.current = false;
            }
            return;
        }
        if (dashboard.active_tab === DBOT_TABS.BOT_BUILDER) {
            setHasOpenedBotBuilder(true);
        }
    }, [dashboard.active_tab]);

    useEffect(() => {
        if (connectionStatus === CONNECTION_STATUS.OPENED) {
            setIsApiInitialized(true);
            common.setSocketOpened(true);
        } else if (connectionStatus !== CONNECTION_STATUS.OPENED) {
            common.setSocketOpened(false);
        }
    }, [common, connectionStatus]);

    useEffect(() => {
        if (is_api_initialized) return undefined;

        const timeout_id = setTimeout(() => {
            setIsLoading(false);
            setActiveSymbolsError(true);
        }, 15000);

        return () => clearTimeout(timeout_id);
    }, [is_api_initialized]);

    const { current_language } = common;
    const html = document.documentElement;
    React.useEffect(() => {
        html?.setAttribute('lang', current_language.toLowerCase());
        html?.setAttribute('dir', current_language.toLowerCase() === 'ar' ? 'rtl' : 'ltr');
    }, [current_language, html]);

    const handleMessage = React.useCallback(
        ({ data }) => {
            if (data?.msg_type === 'proposal_open_contract' && !data?.error) {
                const { proposal_open_contract } = data;
                if (
                    proposal_open_contract?.status !== 'open' &&
                    !recovered_transactions?.includes(proposal_open_contract?.contract_id)
                ) {
                    recoverPendingContracts(proposal_open_contract);
                }
            }
        },
        [recovered_transactions, recoverPendingContracts]
    );

    React.useEffect(() => {
        setSmartChartsPublicPath(getUrlBase('/js/smartcharts/'));
    }, []);

    React.useEffect(() => {
        // Check if api is initialized and then subscribe to the api messages
        // Also we should only subscribe to the messages once user is logged in
        // And is not already subscribed to the messages
        if (!is_subscribed_to_msg_listener.current && client.is_logged_in && is_api_initialized && api_base?.api) {
            is_subscribed_to_msg_listener.current = true;
            msg_listener.current = api_base.api.onMessage()?.subscribe(handleMessage);
        }
        return () => {
            if (is_subscribed_to_msg_listener.current && msg_listener.current) {
                is_subscribed_to_msg_listener.current = false;
                msg_listener.current.unsubscribe?.();
            }
        };
    }, [is_api_initialized, client.is_logged_in, client.loginid, handleMessage, connectionStatus]);

    const init = () => {
        ServerTime.init(common);
        app.setDBotEngineStores();
        ApiHelpers.setInstance(app.api_helpers_store);
    };

    const clearActiveSymbolTimers = () => {
        if (active_symbols_poll_interval.current) {
            clearInterval(active_symbols_poll_interval.current);
            active_symbols_poll_interval.current = null;
        }
        if (active_symbols_timeout.current) {
            clearTimeout(active_symbols_timeout.current);
            active_symbols_timeout.current = null;
        }
    };

    const failActiveSymbolLoading = error => {
        clearActiveSymbolTimers();
        console.error('Failed to initialize Deriv market data:', error);
        setIsLoading(false);
        setActiveSymbolsError(true);
    };

    const changeActiveSymbolLoadingState = () => {
        init();
        clearActiveSymbolTimers();
        setIsLoading(true);
        setActiveSymbolsError(false);

        const retrieveActiveSymbols = () => {
            const active_symbols = ApiHelpers?.instance?.active_symbols;
            if (!active_symbols) return false;

            clearActiveSymbolTimers();
            try {
                active_symbols
                    .retrieveActiveSymbols(true)
                    .then(() => {
                        setIsLoading(false);
                        setActiveSymbolsError(false);
                    })
                    .catch(failActiveSymbolLoading);
            } catch (error) {
                failActiveSymbolLoading(error);
            }
            return true;
        };

        if (retrieveActiveSymbols()) return;

        active_symbols_poll_interval.current = setInterval(() => {
            retrieveActiveSymbols();
        }, 1000);
        active_symbols_timeout.current = setTimeout(() => {
            failActiveSymbolLoading(new Error('Timed out waiting for market data initialization.'));
        }, 15000);
    };

    React.useEffect(() => {
        if (is_api_initialized) {
            init();
            setIsLoading(true);
            if (!client.is_logged_in) {
                changeActiveSymbolLoadingState();
            }
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [is_api_initialized]);

    React.useEffect(() => {
        if (client.is_logged_in && is_api_initialized) {
            changeActiveSymbolLoadingState();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [is_api_initialized, client.loginid]);

    React.useEffect(
        () => () => {
            clearActiveSymbolTimers();
        },
        []
    );

    const is_bot_builder_active = dashboard.active_tab === DBOT_TABS.BOT_BUILDER;
    const bot_builder_loading_class = `bot-builder bot-builder--loading${
        is_bot_builder_active ? ' bot-builder--active' : ''
    }`;

    return (
        <AuthLoadingWrapper>
            <ThemeProvider theme={is_dark_mode_on ? 'dark' : 'light'}>
                <BlocklyLoading />
                <div className='bot-dashboard bot' data-testid='dt_bot_dashboard'>
                    <Audio />
                    <Main />
                    {has_opened_bot_builder &&
                        (is_loading || active_symbols_error ? (
                            <div className={bot_builder_loading_class}>
                                {active_symbols_error ? (
                                    <div className='bot-builder__initialization-error' role='alert'>
                                        <p>
                                            {localize(
                                                'Unable to load market data. Check your connection, then try again.'
                                            )}
                                        </p>
                                        <Button
                                            secondary
                                            small
                                            text={localize('Retry')}
                                            type='button'
                                            onClick={changeActiveSymbolLoadingState}
                                        />
                                    </div>
                                ) : (
                                    <ChunkLoader message={localize('Initializing Deriv Bot account...')} />
                                )}
                            </div>
                        ) : (
                            <Suspense
                                fallback={
                                    <div className={bot_builder_loading_class}>
                                        <ChunkLoader message={localize('Loading Bot Builder...')} />
                                    </div>
                                }
                            >
                                <BotBuilder />
                            </Suspense>
                        ))}
                    <BotStopped />
                    <TransactionDetailsModal />
                    <ToastContainer limit={3} draggable={false} />
                </div>
            </ThemeProvider>
        </AuthLoadingWrapper>
    );
});

export default AppContent;
