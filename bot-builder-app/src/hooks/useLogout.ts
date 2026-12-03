import { useCallback } from 'react';
import { useStore } from '@/hooks/useStore';
import { ErrorLogger } from '@/utils/error-logger';

/**
 * Custom hook to handle logout functionality
 * Clears all session and local storage to reset the session
 * @returns {Function} handleLogout - Function to trigger the logout process
 */
export const useLogout = () => {
    const { client } = useStore() ?? {};

    return useCallback(async () => {
        const response = await fetch('/api/deriv/logout', {
            method: 'POST',
            credentials: 'same-origin',
        });
        if (!response.ok) {
            throw new Error(`VISION sign-out failed (${response.status}).`);
        }

        try {
            // Reset the Bot Builder account state after clearing the VISION session.
            await client?.logout();
        } catch (error) {
            ErrorLogger.error('Logout', 'Logout failed', error);
            // If logout fails, clear only auth-related storage keys
            // This preserves user preferences (theme, language, etc.) while ensuring auth data is cleared
            try {
                // Clear auth-related sessionStorage items
                sessionStorage.removeItem('auth_info');

                // Clear auth-related localStorage items
                localStorage.removeItem('active_loginid');
                localStorage.removeItem('authToken');
                localStorage.removeItem('accountsList');
                localStorage.removeItem('clientAccounts');
                localStorage.removeItem('account_type');
                sessionStorage.removeItem('auth_info');
                sessionStorage.removeItem('deriv_accounts');
            } catch (storageError) {
                ErrorLogger.error('Logout', 'Failed to clear auth storage', storageError);
            }
        }

        if (window.parent !== window) {
            window.parent.postMessage({ type: 'VISION_AUTH_CHANGED', connected: false }, window.location.origin);
        }
    }, [client]);
};
