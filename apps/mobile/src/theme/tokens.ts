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
  macroTrack: string;
  orbA: string;
  orbB: string;
  orbC: string;
}

export const LIGHT_COLORS: ThemeColors = {
  bgCanvas: '#ECF5F7',
  bgSurface: '#FFFFFF',
  bgSubtle: '#E2EFF2',
  textPrimary: '#0F172A',
  textSecondary: '#475569',
  textInverse: '#FFFFFF',
  borderSubtle: '#D4E4E8',
  brandPrimary: '#10B981',
  brandSecondary: '#0EA5E9',
  brandPrimarySoft: '#D1FAE5',
  macroProtein: '#38BDF8',
  macroCarbs: '#F59E0B',
  macroFat: '#FB7185',
  statusOver: '#F43F5E',
  statusOverSoft: '#FFE4E6',
  statusWarning: '#D97706',
  statusWarningSoft: '#FEF3C7',
  glassSurface: 'rgba(255, 255, 255, 0.68)',
  glassSurfaceStrong: 'rgba(255, 255, 255, 0.84)',
  glassInner: 'rgba(255, 255, 255, 0.54)',
  glassBorder: 'rgba(255, 255, 255, 0.88)',
  glassSpecularRim: 'rgba(255, 255, 255, 0.96)',
  glassActivePill: 'rgba(16, 185, 129, 0.14)',
  glassShadow: 'rgba(15, 23, 42, 0.07)',
  tabBarGlass: 'rgba(255, 255, 255, 0.82)',
  macroTrack: 'rgba(15, 23, 42, 0.08)',
  orbA: 'rgba(16, 185, 129, 0.30)',
  orbB: 'rgba(14, 165, 233, 0.28)',
  orbC: 'rgba(251, 191, 36, 0.18)',
};

export const DARK_COLORS: ThemeColors = {
  bgCanvas: '#08101C',
  bgSurface: '#111A2C',
  bgSubtle: '#1A2740',
  textPrimary: '#F8FAFC',
  textSecondary: '#94A3B8',
  textInverse: '#08101C',
  borderSubtle: '#22334D',
  brandPrimary: '#34D399',
  brandSecondary: '#38BDF8',
  brandPrimarySoft: '#10352B',
  macroProtein: '#38BDF8',
  macroCarbs: '#FBBF24',
  macroFat: '#FB7185',
  statusOver: '#FB7185',
  statusOverSoft: '#3D1922',
  statusWarning: '#FBBF24',
  statusWarningSoft: '#382B12',
  glassSurface: 'rgba(17, 26, 44, 0.64)',
  glassSurfaceStrong: 'rgba(15, 23, 40, 0.82)',
  glassInner: 'rgba(255, 255, 255, 0.06)',
  glassBorder: 'rgba(255, 255, 255, 0.13)',
  glassSpecularRim: 'rgba(255, 255, 255, 0.24)',
  glassActivePill: 'rgba(52, 211, 153, 0.18)',
  glassShadow: 'rgba(0, 0, 0, 0.42)',
  tabBarGlass: 'rgba(13, 21, 37, 0.84)',
  macroTrack: 'rgba(255, 255, 255, 0.11)',
  orbA: 'rgba(16, 185, 129, 0.34)',
  orbB: 'rgba(14, 165, 233, 0.30)',
  orbC: 'rgba(99, 102, 241, 0.22)',
};

export const TYPOGRAPHY = {
  eyebrow: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.7,
    textTransform: 'uppercase',
    lineHeight: 15,
  } as TextStyle,
  pageTitle: {
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: -0.8,
    lineHeight: 33,
  } as TextStyle,
  heroNumber: {
    fontSize: 34,
    fontWeight: '800',
    letterSpacing: -1.3,
    lineHeight: 38,
  } as TextStyle,
  kpiNumber: {
    fontSize: 23,
    fontWeight: '800',
    letterSpacing: -0.6,
    lineHeight: 27,
  } as TextStyle,
  sectionTitle: {
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: -0.25,
    lineHeight: 21,
  } as TextStyle,
  cardTitle: {
    fontSize: 15,
    fontWeight: '700',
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
    fontWeight: '600',
    lineHeight: 17,
  } as TextStyle,
  micro: {
    fontSize: 11.5,
    fontWeight: '700',
    letterSpacing: 0.25,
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
        accent: isDark ? '#FBBF24' : '#D97706',
        tint: isDark ? 'rgba(251, 191, 36, 0.16)' : 'rgba(245, 158, 11, 0.13)',
      };
    case 'lunch':
      return {
        accent: isDark ? '#34D399' : '#059669',
        tint: isDark ? 'rgba(52, 211, 153, 0.16)' : 'rgba(16, 185, 129, 0.13)',
      };
    case 'dinner':
      return {
        accent: isDark ? '#38BDF8' : '#0284C7',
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

export const TABULAR_NUMS_STYLE: TextStyle = {
  fontVariant: ['tabular-nums'],
};

export function tabularNums(extra?: TextStyle): TextStyle {
  return extra ? { ...TABULAR_NUMS_STYLE, ...extra } : TABULAR_NUMS_STYLE;
}
