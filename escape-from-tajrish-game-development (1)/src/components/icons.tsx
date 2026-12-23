import type { ReactNode } from 'react';

const I = ({ children, size = 24 }: { children: ReactNode; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);

export const IconPause = () => <I><path d="M8 5v14M16 5v14" /></I>;
export const IconTorch = () => <I><path d="M7 3h10l-2 6v11a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1V9L7 3zM7 6h10M12 12v3" /></I>;
export const IconHand = () => <I><path d="M8 12V5.5a1.5 1.5 0 0 1 3 0V11m0-1V4.5a1.5 1.5 0 0 1 3 0V11m0-4.500a1.500 1.500 0 0 1 3 0V14c0 4-2 7-5.500 7S7 19 5.500 16L4 13c-.8-1.700 1.200-2.800 2.300-1.400L8 14" /></I>;
export const IconCrouch = () => <I><circle cx="8" cy="7" r="2" /><path d="M9 11l5 1-3 4 2 4M14 12l4 3v5M4 20h16" /></I>;
export const IconJump = () => <I><path d="M12 15V4M7 9l5-5 5 5M5 20h14" /></I>;
export const IconMap = () => <I><path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14" /></I>;
export const IconHelp = () => <I><path d="M8.500 9a3.500 3.500 0 1 1 5 3.200c-1 .5-1.500 1.200-1.500 2.300M12 18.200v.1" /></I>;
export const IconEye = ({ size = 26 }: { size?: number }) => <I size={size}><path d="M2 12s3.600-6.500 10-6.500S22 12 22 12s-3.600 6.500-10 6.500S2 12 2 12z" /><circle cx="12" cy="12" r="2.600" fill="currentColor" /></I>;
export const IconHeart = () => <I size={16}><path d="M2 12h5l2-5 4 10 2-5h7" /></I>;
export const IconLungs = () => <I size={16}><path d="M4 8h9a2.500 2.500 0 1 0-2.500-2.500M4 12h13a2.500 2.500 0 1 1-2.500 2.500M4 16h6a2 2 0 1 1-2 2" /></I>;
export const ITEM_ICON: Record<string, ReactNode> = {
  'چراغ‌قوه': <I size={20}><path d="M7 3h10l-2 6v11a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1V9L7 3zM7 6h10" /></I>,
  'کارت دسترسی': <I size={20}><path d="M3 6h18v12H3zM3 10h18M7 14.500h4" /></I>,
  'کلید انبار': <I size={20}><circle cx="7.500" cy="12" r="3.500" /><path d="M11 12h10v3M17 12v2.500" /></I>,
  'فیوز F-12': <I size={20}><path d="M6 8h12v8H6zM2 12h4M18 12h4M9 12c1.500-2 3 2 6 0" /></I>,
  'کلید اضطراری': <I size={20}><path d="M4 8h7v8H4zM11 12h10v3M16.500 12v2.500" /></I>,
};
