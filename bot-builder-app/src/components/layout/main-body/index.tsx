import { useEffect } from 'react';
import { useStore } from '@/hooks/useStore';
import { useDevice } from '@deriv-com/ui';
import './main-body.scss';

type TMainBodyProps = {
    children: React.ReactNode;
};

const MainBody: React.FC<TMainBodyProps> = ({ children }) => {
    const current_theme = localStorage.getItem('visionTheme') ?? localStorage.getItem('theme') ?? 'light';
    const store = useStore();
    const setDarkMode = store?.ui?.setDarkMode;
    const setDevice = store?.ui?.setDevice;
    const { isDesktop, isMobile, isTablet } = useDevice();

    useEffect(() => {
        const body = document.querySelector('body');
        if (!body) return;

        const applyTheme = (theme: string | null) => {
            if (theme !== 'light' && theme !== 'dark') return;
            body.classList.toggle('theme--light', theme === 'light');
            body.classList.toggle('theme--dark', theme === 'dark');
            document.documentElement.dataset.theme = theme;
            document.documentElement.style.colorScheme = theme;
            setDarkMode?.(theme === 'dark');
        };

        applyTheme(current_theme);
        const syncTheme = (event: StorageEvent) => {
            if (event.key === 'theme' || event.key === 'visionTheme') applyTheme(event.newValue);
        };
        window.addEventListener('storage', syncTheme);
        return () => window.removeEventListener('storage', syncTheme);
    }, [current_theme, setDarkMode]);

    useEffect(() => {
        if (!setDevice) return;
        if (isMobile) {
            setDevice('mobile');
        } else if (isTablet) {
            setDevice('tablet');
        } else {
            setDevice('desktop');
        }
    }, [isDesktop, isMobile, isTablet, setDevice]);

    return <div className='main-body'>{children}</div>;
};

export default MainBody;
