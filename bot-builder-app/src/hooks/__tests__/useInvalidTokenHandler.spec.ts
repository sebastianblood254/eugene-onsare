import { observer as globalObserver } from '@/external/bot-skeleton/utils/observer';
import { ErrorLogger } from '@/utils/error-logger';
import { reloadPage } from '@/utils/navigation-utils';
import { act, renderHook } from '@testing-library/react';
import { useInvalidTokenHandler } from '../useInvalidTokenHandler';

jest.mock('@/external/bot-skeleton/utils/observer', () => ({
    observer: {
        register: jest.fn(),
        unregister: jest.fn(),
    },
}));

jest.mock('@/utils/error-logger', () => ({
    ErrorLogger: {
        error: jest.fn(),
    },
}));

jest.mock('@/utils/navigation-utils', () => ({
    reloadPage: jest.fn(),
}));

describe('useInvalidTokenHandler', () => {
    const fetchMock = jest.fn();

    beforeEach(() => {
        jest.clearAllMocks();
        fetchMock.mockResolvedValue({ ok: true, status: 200 });
        global.fetch = fetchMock as typeof fetch;
        jest.spyOn(Storage.prototype, 'removeItem');
        jest.spyOn(Storage.prototype, 'clear');
    });

    afterEach(() => {
        jest.restoreAllMocks();
        window.history.replaceState({}, '', '/');
    });

    const getHandler = () => {
        renderHook(() => useInvalidTokenHandler());
        const [, handler] = (globalObserver.register as jest.Mock).mock.calls[0];
        return handler as () => Promise<void>;
    };

    it('registers and unregisters the authorization-error handler', () => {
        const { unmount } = renderHook(() => useInvalidTokenHandler());

        expect(globalObserver.register).toHaveBeenCalledWith('InvalidToken', expect.any(Function));
        unmount();
        expect(globalObserver.unregister).toHaveBeenCalledWith('InvalidToken', expect.any(Function));
    });

    it('preserves the embedded session and reports authorization errors without reloading', async () => {
        window.history.replaceState({}, '', '/?embedded=1');
        const postMessage = jest.spyOn(window, 'postMessage').mockImplementation(() => {});
        const handler = getHandler();

        await act(async () => handler());

        expect(fetchMock).not.toHaveBeenCalled();
        expect(sessionStorage.removeItem).not.toHaveBeenCalled();
        expect(localStorage.removeItem).not.toHaveBeenCalled();
        expect(reloadPage).not.toHaveBeenCalled();
        expect(postMessage).toHaveBeenCalledWith({ type: 'VISION_AUTH_ERROR' }, window.location.origin);
    });

    it('ends the shared session and removes only builder authentication state', async () => {
        const handler = getHandler();

        await act(async () => handler());

        expect(fetchMock).toHaveBeenCalledWith('/api/deriv/logout', {
            method: 'POST',
            credentials: 'same-origin',
        });
        expect(sessionStorage.removeItem).toHaveBeenCalledWith('auth_info');
        expect(sessionStorage.removeItem).toHaveBeenCalledWith('deriv_accounts');
        expect(localStorage.removeItem).toHaveBeenCalledWith('active_loginid');
        expect(localStorage.removeItem).toHaveBeenCalledWith('authToken');
        expect(localStorage.removeItem).toHaveBeenCalledWith('accountsList');
        expect(localStorage.removeItem).toHaveBeenCalledWith('clientAccounts');
        expect(localStorage.removeItem).toHaveBeenCalledWith('account_type');
        expect(sessionStorage.clear).not.toHaveBeenCalled();
        expect(localStorage.clear).not.toHaveBeenCalled();
        expect(reloadPage).toHaveBeenCalled();
    });

    it('logs a failed server sign-out and reloads without clearing browser state', async () => {
        fetchMock.mockResolvedValue({ ok: false, status: 503 });
        const handler = getHandler();

        await act(async () => handler());

        expect(ErrorLogger.error).toHaveBeenCalledWith('InvalidToken', 'Error handling invalid token', expect.any(Error));
        expect((ErrorLogger.error as jest.Mock).mock.calls[0][2].message).toBe('VISION sign-out failed (503).');
        expect(sessionStorage.removeItem).not.toHaveBeenCalled();
        expect(localStorage.removeItem).not.toHaveBeenCalled();
        expect(reloadPage).toHaveBeenCalled();
    });
});
