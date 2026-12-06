import { useTheme } from '@/context/ThemeContext';

export type Colors = Record<string, string>;

/** Same palette as the owner dashboard + shop setup screens. */
export const usePortalColors = (): Colors => {
  const { isDarkMode } = useTheme();
  return {
    background: isDarkMode ? '#09090B' : '#FCF8F7',
    card: isDarkMode ? '#18181B' : '#FFFFFF',
    soft: isDarkMode ? '#232326' : '#F3EFEF',
    text: isDarkMode ? '#FAFAFA' : '#242124',
    muted: isDarkMode ? '#A1A1AA' : '#777276',
    placeholder: isDarkMode ? '#52525B' : '#B8B2B5',
    border: isDarkMode ? '#27272A' : '#F0EAEA',
    track: isDarkMode ? '#27272A' : '#EDEAEA',
    pink: isDarkMode ? '#3A1522' : '#FCE0E6',
    dark: isDarkMode ? '#FAFAFA' : '#18181B',
    onDark: isDarkMode ? '#18181B' : '#FFFFFF',
    success: '#10B981',
    accent: '#BD003D',
  };
};

export const cardShadow = {
  elevation: 2,
  shadowColor: '#000',
  shadowOpacity: 0.05,
  shadowRadius: 8,
  shadowOffset: { width: 0, height: 2 },
} as const;

export const CURRENCY = '₹';

export const parsePrice = (v: any) => parseFloat(String(v ?? 0).replace(/[^\d.]/g, '')) || 0;

// Indian digit grouping: 1,23,456 (hides ".00")
export const formatINR = (n: number) => {
  const rounded = Math.round(n * 100) / 100;
  const [intPart, dec] = Math.abs(rounded).toFixed(2).split('.');
  const last3 = intPart.slice(-3);
  const rest = intPart.slice(0, -3);
  const grouped = rest ? `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${last3}` : last3;
  return `${rounded < 0 ? '-' : ''}${CURRENCY}${grouped}${dec === '00' ? '' : `.${dec}`}`;
};