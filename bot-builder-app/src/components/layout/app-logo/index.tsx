// Updated to use brand configuration from brand.config.json
// Logo is now customizable for white-labeling
import brandConfig from '@/../brand.config.json';
import { localize } from '@deriv-com/translations';
import { BrandLogo } from './BrandLogo';
import './app-logo.scss';

export const AppLogo = () => {
    // Get logo configuration from brand.config.json
    const logoConfig = brandConfig.platform.logo;
    const logoUrl = logoConfig.link_url || '/';
    const isEmbedded = new URLSearchParams(window.location.search).get('embedded') === '1';

    return (
        <a
            href={logoUrl}
            className='app-header__logo'
            aria-label={localize('Back to VISION')}
            onClick={event => {
                if (!isEmbedded || window.parent === window) return;
                event.preventDefault();
                window.parent.postMessage({ type: 'VISION_NAVIGATE_HOME' }, window.location.origin);
            }}
        >
            {/* [AI] Use configurable brand logo from brand.config.json */}
            <BrandLogo width={120} height={32} fill='var(--text-general)' />
            {/* [/AI] */}
        </a>
    );
};
