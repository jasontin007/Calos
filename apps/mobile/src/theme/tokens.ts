import type { TextStyle } from 'react-native';

export interface ThemeColors {
  bgCanvas: string;
  bgSurface: string;
  bgSubtle: string;
  textPrimary: string;
  textSecondary: string;
  textInverse: string;
  borderSubtle: string;
  brandPrimary: string;
  brandSecondary: string;
  brandPrimarySoft: string;
  ringStart: string;
  ringEnd: string;
  macroProtein: string;
  macroCarbs: string;
  macroFat: string;
  statusOver: string;
  statusOverSoft: string;
  statusWarning: string;
  statusWarningSoft: string;
  glassSurface: string;
  glassSurfaceStrong: string;
  glassInner: string;
  glassBorder: string;
  glassSpecularRim: string;
  glassActivePill: string;
  glassShadow: string;
  tabBarGlass: string;
  lgOrbBg: string;
  lgOrbInk: string;
  lgTabInk: string;
  lgTabActiveInk: string;
  lgToastBg: string;
  lgToastInk: string;
  lgToastOpaqueBg: string;
  lgToastActionInk: string;
  lgToastActionBg: string;
  lgToastActionBorder: string;
  lgToastNativeActionInk: string;
  lgLensBorder: string;
  ctaBg: string;
  ctaInk: string;
  macroTrack: string;
  orbA: string;
  orbB: string;
  orbC: string;
}

export const LIGHT_COLORS: ThemeColors = {
  bgCanvas: '#F6F7F8',
  bgSurface: '#FFFFFF',
  bgSubtle: '#ECEDEF',
  textPrimary: '#11161D',
  textSecondary: '#525B68',
  textInverse: '#FFFFFF',
  borderSubtle: 'rgba(17, 22, 29, 0.085)',
  brandPrimary: '#076E4A',
  brandSecondary: '#0E9F6E',
  brandPrimarySoft: 'rgba(10, 126, 86, 0.10)',
  ringStart: '#0E9F6E',
  ringEnd: '#14B08A',
  macroProtein: '#0369A1',
  macroCarbs: '#B45309',
  macroFat: '#C81942',
  statusOver: '#B91C1C',
  statusOverSoft: 'rgba(185, 28, 28, 0.10)',
  statusWarning: '#92400E',
  statusWarningSoft: 'rgba(180, 83, 9, 0.10)',
  glassSurface: 'rgba(255, 255, 255, 0.72)',
  glassSurfaceStrong: 'rgba(255, 255, 255, 0.88)',
  glassInner: 'rgba(17, 22, 29, 0.038)',
  glassBorder: 'rgba(17, 22, 29, 0.11)',
  glassSpecularRim: 'rgba(255, 255, 255, 0.94)',
  glassActivePill: 'rgba(255, 255, 255, 0.92)',
  glassShadow: 'rgba(17, 22, 29, 0.07)',
  tabBarGlass: 'rgba(250, 252, 251, 0.72)',
  lgOrbBg: 'rgba(250, 252, 251, 0.78)',
  lgOrbInk: '#11161D',
  lgTabInk: '#434C59',
  lgTabActiveInk: '#076E4A',
  lgToastBg: 'rgba(20, 25, 35, 0.88)',
  lgToastInk: '#F8FAFC',
  lgToastOpaqueBg: '#141923',
  lgToastActionInk: '#6EE7B7',
  lgToastActionBg: 'rgba(110, 231, 183, 0.16)',
  lgToastActionBorder: 'rgba(110, 231, 183, 0.55)',
  lgToastNativeActionInk: '#045D3E',
  lgLensBorder: 'rgba(17, 22, 29, 0.08)',
  ctaBg: '#11161D',
  ctaInk: '#FFFFFF',
  macroTrack: 'rgba(17, 22, 29, 0.08)',
  orbA: 'rgba(14, 159, 110, 0.05)',
  orbB: 'rgba(2, 132, 199, 0.04)',
  orbC: 'rgba(17, 22, 29, 0.025)',
};

export const DARK_COLORS: ThemeColors = {
  bgCanvas: '#0B0E13',
  bgSurface: '#141923',
  bgSubtle: '#1D2432',
  textPrimary: '#F3F5F8',
  textSecondary: '#9AA5B4',
  textInverse: '#0B0E13',
  borderSubtle: 'rgba(243, 245, 248, 0.10)',
  brandPrimary: '#34D399',
  brandSecondary: '#2DD4BF',
  brandPrimarySoft: 'rgba(52, 211, 153, 0.16)',
  ringStart: '#34D399',
  ringEnd: '#2DD4BF',
  macroProtein: '#38BDF8',
  macroCarbs: '#FBBF24',
  macroFat: '#FB7185',
  statusOver: '#F87171',
  statusOverSoft: 'rgba(248, 113, 113, 0.16)',
  statusWarning: '#FBBF24',
  statusWarningSoft: 'rgba(251, 191, 36, 0.16)',
  glassSurface: 'rgba(28, 35, 49, 0.68)',
  glassSurfaceStrong: 'rgba(22, 28, 40, 0.86)',
  glassInner: 'rgba(255, 255, 255, 0.055)',
  glassBorder: 'rgba(255, 255, 255, 0.14)',
  glassSpecularRim: 'rgba(255, 255, 255, 0.28)',
  glassActivePill: 'rgba(255, 255, 255, 0.15)',
  glassShadow: 'rgba(0, 0, 0, 0.45)',
  tabBarGlass: 'rgba(26, 33, 46, 0.70)',
  lgOrbBg: 'rgba(32, 42, 56, 0.74)',
  lgOrbInk: '#F3F5F8',
  lgTabInk: '#C3CCD8',
  lgTabActiveInk: '#4ADEB0',
  lgToastBg: 'rgba(243, 245, 248, 0.92)',
  lgToastInk: '#0B0E13',
  lgToastOpaqueBg: '#F3F5F8',
  lgToastActionInk: '#045D3E',
  lgToastActionBg: 'rgba(4, 93, 62, 0.11)',
  lgToastActionBorder: 'rgba(4, 93, 62, 0.42)',
  lgToastNativeActionInk: '#34D399',
  lgLensBorder: 'rgba(255, 255, 255, 0.20)',
  ctaBg: '#F3F5F8',
  ctaInk: '#0B0E13',
  macroTrack: 'rgba(243, 245, 248, 0.11)',
  orbA: 'rgba(52, 211, 153, 0.07)',
  orbB: 'rgba(45, 212, 191, 0.05)',
  orbC: 'rgba(148, 163, 184, 0.04)',
};

export const TYPOGRAPHY = {
  eyebrow: {
    fontSize: 12.5,
    fontWeight: '500',
    letterSpacing: 0.1,
    lineHeight: 16,
  } as TextStyle,
  pageTitle: {
    fontSize: 24,
    fontWeight: '700',
    letterSpacing: -0.6,
    lineHeight: 28,
  } as TextStyle,
  heroNumber: {
    fontSize: 44,
    fontWeight: '700',
    letterSpacing: -1.7,
    lineHeight: 46,
  } as TextStyle,
  kpiNumber: {
    fontSize: 22,
    fontWeight: '700',
    letterSpacing: -0.55,
    lineHeight: 26,
  } as TextStyle,
  sectionTitle: {
    fontSize: 15,
    fontWeight: '600',
    letterSpacing: -0.2,
    lineHeight: 20,
  } as TextStyle,
  cardTitle: {
    fontSize: 15,
    fontWeight: '600',
    letterSpacing: -0.15,
    lineHeight: 20,
  } as TextStyle,
  body: {
    fontSize: 15,
    fontWeight: '500',
    lineHeight: 21,
  } as TextStyle,
  caption: {
    fontSize: 12.5,
    fontWeight: '500',
    lineHeight: 17,
  } as TextStyle,
  micro: {
    fontSize: 11.5,
    fontWeight: '500',
    letterSpacing: 0.1,
    lineHeight: 15,
  } as TextStyle,
} as const;

export type MealAccentKey = 'breakfast' | 'lunch' | 'dinner' | 'snack';

export function getMealTypeAccent(
  mealType: string,
  isDark: boolean
): { accent: string; tint: string } {
  switch (mealType) {
    case 'breakfast':
      return {
        accent: isDark ? '#FBBF24' : '#B45309',
        tint: isDark ? 'rgba(251, 191, 36, 0.16)' : 'rgba(245, 158, 11, 0.13)',
      };
    case 'lunch':
      return {
        accent: isDark ? '#34D399' : '#059669',
        tint: isDark ? 'rgba(52, 211, 153, 0.16)' : 'rgba(16, 185, 129, 0.13)',
      };
    case 'dinner':
      return {
        accent: isDark ? '#38BDF8' : '#0369A1',
        tint: isDark ? 'rgba(56, 189, 248, 0.16)' : 'rgba(14, 165, 233, 0.13)',
      };
    default:
      return {
        accent: isDark ? '#C084FC' : '#7C3AED',
        tint: isDark ? 'rgba(192, 132, 252, 0.16)' : 'rgba(139, 92, 246, 0.13)',
      };
  }
}

export const SPACING = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
} as const;

export const RADII = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  pill: 9999,
} as const;

export const BENTO_SPRING = {
  damping: 18,
  stiffness: 240,
  mass: 0.9,
} as const;

export const BENTO_SPRING_SNAPPY = {
  damping: 16,
  stiffness: 320,
  mass: 0.8,
} as const;

export const BENTO_SPRING_CLAMPED = {
  damping: 26,
  stiffness: 220,
  mass: 0.9,
  overshootClamping: true,
} as const;

export const MOTION_SPRING_SNAP = {
  damping: 28,
  stiffness: 360,
  mass: 0.85,
  overshootClamping: true,
} as const;

export const MOTION_SPRING_FLOW = {
  damping: 26,
  stiffness: 220,
  mass: 0.9,
  overshootClamping: true,
} as const;

export const MOTION_BEZIER_OUT = [0.22, 1, 0.36, 1] as const;

export const MOTION_DURATION = {
  fast: 160,
  normal: 220,
  number: 280,
  ring: 420,
} as const;

export const TABULAR_NUMS_STYLE: TextStyle = {
  fontVariant: ['tabular-nums'],
};

export function tabularNums(extra?: TextStyle): TextStyle {
  return extra ? { ...TABULAR_NUMS_STYLE, ...extra } : TABULAR_NUMS_STYLE;
}
