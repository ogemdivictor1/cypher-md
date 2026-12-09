import type { CSSProperties } from 'react';

interface IconProps {
  size?: number;
  className?: string;
  style?: CSSProperties;
}

const svg = (size: number, className: string | undefined, style: CSSProperties | undefined, children: React.ReactNode) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    style={style}
    aria-hidden="true"
  >
    {children}
  </svg>
);

export const Zap = ({ size = 20, className, style }: IconProps) => svg(size, className, style, <path d="M13 2 4.5 13.5H11l-1 8.5 8.5-11.5H12l1-8.5Z" fill="currentColor" stroke="none" />);
export const Lock = ({ size = 20, className, style }: IconProps) => svg(size, className, style, <><rect x="4.5" y="10.5" width="15" height="10" rx="2.5" /><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" /></>);
export const UserIcon = ({ size = 20, className, style }: IconProps) => svg(size, className, style, <><circle cx="12" cy="8" r="4" /><path d="M4.5 20a7.5 7.5 0 0 1 15 0" /></>);
export const ArrowLeft = ({ size = 20, className, style }: IconProps) => svg(size, className, style, <><path d="M15 5 8 12l7 7" /></>);
export const ChevronRight = ({ size = 18, className, style }: IconProps) => svg(size, className, style, <path d="m9 5 7 7-7 7" />);
export const Check = ({ size = 18, className, style }: IconProps) => svg(size, className, style, <path d="m4.5 12.5 5 5 10-11" />);
export const Plus = ({ size = 18, className, style }: IconProps) => svg(size, className, style, <><path d="M12 5v14" /><path d="M5 12h14" /></>);
export const Trash = ({ size = 18, className, style }: IconProps) => svg(size, className, style, <><path d="M4 7h16" /><path d="M9 7V5h6v2" /><path d="M6.5 7 7.5 20h9l1-13" /><path d="M10 11v5M14 11v5" /></>);
export const Megaphone = ({ size = 20, className, style }: IconProps) => svg(size, className, style, <><path d="M4 10v4a2 2 0 0 0 2 2h1l3 4v-5" /><path d="M7 10 20 5v14L7 14" /><path d="M20 9v6" /></>);
export const Tag = ({ size = 20, className, style }: IconProps) => svg(size, className, style, <><path d="M20.5 13.2 13 20.7a2 2 0 0 1-2.8 0L3.3 13.8a2 2 0 0 1-.6-1.4V4.8A1.8 1.8 0 0 1 4.5 3h7.6a2 2 0 0 1 1.4.6l7 7a2 2 0 0 1 0 2.6Z" /><circle cx="8" cy="8" r="1.4" /></>);
export const Download = ({ size = 20, className, style }: IconProps) => svg(size, className, style, <><path d="M12 3v12" /><path d="m7 10 5 5 5-5" /><path d="M4 20h16" /></>);
export const Shield = ({ size = 20, className, style }: IconProps) => svg(size, className, style, <><path d="M12 3 20 6v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3Z" /><path d="m8.5 12 2.5 2.5 4.5-4.5" /></>);
export const Wifi = ({ size = 16, className, style }: IconProps) => svg(size, className, style, <><path d="M4 9a12 12 0 0 1 16 0" /><path d="M7 12.5a8 8 0 0 1 10 0" /><path d="M10 16a4 4 0 0 1 4 0" /><circle cx="12" cy="19" r="0.8" fill="currentColor" /></>);
export const LogOut = ({ size = 20, className, style }: IconProps) => svg(size, className, style, <><path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4" /><path d="M9 12h11" /><path d="m16 8 4 4-4 4" /></>);
export const Clock = ({ size = 18, className, style }: IconProps) => svg(size, className, style, <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>);
export const Spark = ({ size = 18, className, style }: IconProps) => svg(size, className, style, <><path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M18.4 5.6l-2.8 2.8M8.4 15.6l-2.8 2.8" /></>);
export const Settings = ({ size = 18, className, style }: IconProps) => svg(size, className, style, <><circle cx="12" cy="12" r="3" /><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4" /></>);
export const X = ({ size = 18, className, style }: IconProps) => svg(size, className, style, <><path d="m6 6 12 12M18 6 6 18" /></>);
export const Phone = ({ size = 18, className, style }: IconProps) => svg(size, className, style, <path d="M7 3h10a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm4 15h2" />);
export const Calendar = ({ size = 18, className, style }: IconProps) => svg(size, className, style, <><rect x="3.5" y="5" width="17" height="16" rx="2" /><path d="M8 3v4M16 3v4M3.5 10h17" /></>);
export const Refresh = ({ size = 18, className, style }: IconProps) => svg(size, className, style, <><path d="M20 11a8 8 0 0 0-14.9-3" /><path d="M4 4v4h4" /><path d="M4 13a8 8 0 0 0 14.9 3" /><path d="M20 20v-4h-4" /></>);
export const Battery = ({ size = 18, className, style }: IconProps) => svg(size, className, style, <><rect x="2.5" y="8" width="17" height="8" rx="2" /><path d="M21 11v2" /><rect x="4.5" y="10" width="10" height="4" rx="1" fill="currentColor" stroke="none" /></>);
export const Signal = ({ size = 18, className, style }: IconProps) => svg(size, className, style, <><path d="M4 19v-3M9 19v-6M14 19v-9M19 19V6" /></>);
export const Bolt = ({ size = 20, className, style }: IconProps) => svg(size, className, style, <path d="M13 2 4.5 13.5H11l-1 8.5 8.5-11.5H12l1-8.5Z" fill="currentColor" stroke="none" />);
