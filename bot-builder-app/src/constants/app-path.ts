export const APP_BASE_PATH = '/bot-builder';

export const getOAuthRedirectURL = () => `${window.location.origin}${APP_BASE_PATH}/`;
