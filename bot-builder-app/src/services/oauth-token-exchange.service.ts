export class OAuthTokenExchangeService {
    static clearAuthInfo(): void {
        sessionStorage.removeItem('auth_info');
    }
}
