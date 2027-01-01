import React from 'react';
import {
  Platform,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { RADII } from '../theme/tokens';
import { LiquidGlassSurface } from './LiquidGlassSurface';

export interface GlassCardProps {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
  strong?: boolean;
  /**
   * Per iOS 26 HIG & P4: content surfaces (`default`, `hero`, `solid`) stay
   * solid high-contrast cards with subtle hairlines and soft shadows. `soft`
   * renders a quiet inset well. `glass` opts into floating Liquid Glass chrome.
   */
  variant?: 'default' | 'hero' | 'soft' | 'solid' | 'glass';
  radius?: number;
  blurOnAndroid?: boolean;
  intensity?: number;
  interactive?: boolean;
}

/**
 * Calos card primitive: solid high-contrast surfaces for content cards,
 * quiet inset wells for `soft`, and Liquid Glass chrome for `glass`.
 */
export function GlassCard({
  children,
  style,
  contentStyle,
  strong = false,
  variant = 'default',
  radius,
  blurOnAndroid = false,
  intensity = 52,
  interactive = false,
}: GlassCardProps) {
  const { colors } = useTheme();
  void blurOnAndroid;

  if (variant === 'glass') {
    return (
      <LiquidGlassSurface
        radius={radius ?? RADII.xl}
        interactive={interactive}
        blurIntensity={intensity}
        fallbackBg={strong ? colors.glassSurfaceStrong : colors.tabBarGlass}
        fallbackBorder={colors.glassBorder}
        style={style}
        contentStyle={contentStyle}
      >
        {children}
      </LiquidGlassSurface>
    );
  }

  const isSoft = variant === 'soft';
  const isHero = variant === 'hero';
  const effectiveRadius =
    radius ?? (variant === 'solid' ? 18 : isHero ? RADII.xxl : RADII.xl);

  return (
    <View
      style={[
        isSoft
          ? styles.outerSoft
          : isHero
            ? styles.outerHero
            : styles.outerSolid,
        !isSoft && { shadowColor: colors.glassShadow },
        { borderRadius: effectiveRadius },
        style,
      ]}
    >
      <View
        style={[
          styles.clipFrame,
          {
            borderRadius: effectiveRadius,
            borderColor: colors.borderSubtle,
            backgroundColor: isSoft ? colors.glassInner : colors.bgSurface,
          },
        ]}
      >
        <View style={contentStyle}>{children}</View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  outerHero: {
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 1,
    shadowRadius: 18,
    elevation: Platform.OS === 'android' ? 2 : 3,
  },
  outerSoft: {
    elevation: 0,
  },
  outerSolid: {
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 1,
    shadowRadius: 10,
    elevation: Platform.OS === 'android' ? 1 : 2,
  },
  clipFrame: {
    overflow: 'hidden',
    borderWidth: 1,
  },
});
