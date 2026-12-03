import { useEffect } from 'react';
import { observer as globalObserver } from '@/external/bot-skeleton/utils/observer';
import { ErrorLogger } from '@/utils/error-logger';
import { reloadPage } from '@/utils/navigation-utils';

/**
 * Handle invalid authorization without dropping the embedded VISION session.
 *
 * @returns {{ unregisterHandler: () => void }} An object containing a function to unregister the event handler
 */
export const useInvalidTokenHandler = (): { unregisterHandler: () => void } => {
    const handleInvalidToken = async () => {
        const isEmbedded = new URLSearchParams(window.location.search).get('embedded') === '1';
        if (isEmbedded) {
            window.parent.postMessage(
                { type: 'VISION_AUTH_ERROR' },
                window.location.origin
            );
            return;
        }

        try {
            const response = await fetch('/api/deriv/logout', {
                method: 'POST',
                credentials: 'same-origin',
            });
            if (!response.ok) {
                throw new Error(`VISION sign-out failed (${response.status}).`);
            }

            // Clear invalid builder state to prevent an infinite reconnect loop.
            sessionStorage.removeItem('auth_info');
            sessionStorage.removeItem('deriv_accounts');
            localStorage.removeItem('active_loginid');
            localStorage.removeItem('authToken');
            localStorage.removeItem('accountsList');
            localStorage.removeItem('clientAccounts');
            localStorage.removeItem('account_type');

            if (window.parent !== window) {
                window.parent.postMessage(
                    { type: 'VISION_AUTH_CHANGED', connected: false },
                    window.location.origin
                );
            } else {
                reloadPage();
            }
        } catch (error) {
            ErrorLogger.error('InvalidToken', 'Error handling invalid token', error);
            // Last resort: reload the page
            reloadPage();
        }
    };

    // Subscribe to the InvalidToken event
    useEffect(() => {
        globalObserver.register('InvalidToken', handleInvalidToken);

        // Cleanup the subscription when the component unmounts
        return () => {
            globalObserver.unregister('InvalidToken', handleInvalidToken);
        };
    }, []);

    // Return a function to unregister the handler manually if needed
    return {
        unregisterHandler: () => {
            globalObserver.unregister('InvalidToken', handleInvalidToken);
        },
    };
};

export default useInvalidTokenHandler;
