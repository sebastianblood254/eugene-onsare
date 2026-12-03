type TBrandLogoProps = {
    width?: number;
    height?: number;
    fill?: string;
    className?: string;
};

export const BrandLogo = ({
    width = 120,
    height = 32,
    fill = 'currentColor',
    className = '',
}: TBrandLogoProps) => (
    <svg
        width={width}
        height={height}
        viewBox='0 0 120 32'
        fill='none'
        xmlns='http://www.w3.org/2000/svg'
        className={className}
        aria-label='VISION'
    >
        <text
            x='8'
            y='23'
            fontFamily='system-ui, -apple-system, sans-serif'
            fontSize='22'
            fontWeight='700'
            fill={fill}
            letterSpacing='1'
        >
            VISION
        </text>
    </svg>
);
