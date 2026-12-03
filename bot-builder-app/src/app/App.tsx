import { lazy, Suspense, useEffect, useRef } from 'react';
import React from 'react';
import { createBrowserRouter, createRoutesFromElements, Route, RouterProvider } from 'react-router-dom';
import ChunkLoader from '@/components/loader/chunk-loader';
import LocalStorageSyncWrapper from '@/components/localStorage-sync-wrapper';
import RoutePromptDialog from '@/components/route-prompt-dialog';
import { APP_BASE_PATH } from '@/constants/app-path';
import { useAccountSwitching } from '@/hooks/useAccountSwitching';
import { useInvalidTokenHandler } from '@/hooks/useInvalidTokenHandler';
import { useLanguageFromURL } from '@/hooks/useLanguageFromURL';
import { StoreProvider } from '@/hooks/useStore';
import { DerivWSAccountsService } from '@/services/derivws-accounts.service';
import { initializeI18n, localize, TranslationProvider } from '@deriv-com/translations';
import CoreStoreProvider from './CoreStoreProvider';
import './app-root.scss';

const isEmbedded = new URLSearchParams(window.location.search).get('embedded') === '1';
if (isEmbedded) document.body.classList.add('vision-embedded');

const clearLegacyBuilderAuth = () => {
    for (const key of ['auth_info', 'deriv_accounts', 'oauth_csrf_token', 'oauth_csrf_token_timestamp']) {
        sessionStorage.removeItem(key);
    }
    for (const key of ['active_loginid', 'authToken', 'accountsList', 'clientAccounts', 'account_type']) {
        localStorage.removeItem(key);
    }
};

clearLegacyBuilderAuth();

const Layout = lazy(() => import('../components/layout'));
const AppRoot = lazy(() => import('./app-root'));

// Translations CDN is optional — requires TRANSLATIONS_CDN_URL, R2_PROJECT_NAME, and CROWDIN_BRANCH_NAME env vars.
// Without these, the app defaults to English. See user-guide/03-white-labeling.md#translations for setup instructions.
const i18nInstance = initializeI18n({ cdnUrl: '' });

/**
 * Component wrapper to handle language URL parameter
 * Uses the useLanguageFromURL hook to process language switching
 */
const LanguageHandler = ({ children }: { children: React.ReactNode }) => {
    useLanguageFromURL();
    return <>{children}</>;
};

const router = createBrowserRouter(
    createRoutesFromElements(
        <Route
            path='/'
            element={
                <Suspense
                    fallback={<ChunkLoader message={localize('Please wait while we connect to the server...')} />}
                >
                    <TranslationProvider defaultLang='EN' i18nInstance={i18nInstance}>
                        <LanguageHandler>
                            <StoreProvider>
                                <LocalStorageSyncWrapper>
                                    <RoutePromptDialog />
                                    <CoreStoreProvider>
                                        <Layout />
                                    </CoreStoreProvider>
                                </LocalStorageSyncWrapper>
                            </StoreProvider>
                        </LanguageHandler>
                    </TranslationProvider>
                </Suspense>
            }
        >
            {/* All child routes will be passed as children to Layout */}
            <Route index element={<AppRoot />} />
        </Route>
    ),
    { basename: APP_BASE_PATH }
);

/**
 * Main App component
 *
 * The VISION server session is the source of Deriv authorization for the builder.
 */
function App() {
    useAccountSwitching();
    useInvalidTokenHandler();
    const lastParentAuthState = useRef<boolean | null>(null);

    useEffect(() => {
        if (!isEmbedded) return;

        const handleVisionAuthChange = (event: MessageEvent) => {
            if (event.origin !== window.location.origin || event.source !== window.parent) return;
            if (event.data?.type !== 'VISION_AUTH_CHANGED') return;
            if (typeof event.data.connected !== 'boolean') return;
            if (lastParentAuthState.current === event.data.connected) return;

            lastParentAuthState.current = event.data.connected;
            DerivWSAccountsService.clearCache();
            DerivWSAccountsService.clearStoredAccounts();
            clearLegacyBuilderAuth();
            window.location.reload();
        };

        window.addEventListener('message', handleVisionAuthChange);
        return () => window.removeEventListener('message', handleVisionAuthChange);
    }, []);

    return <RouterProvider router={router} />;
}

export default App;
