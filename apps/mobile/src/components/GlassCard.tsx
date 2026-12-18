import React from 'react';
import {
  Platform,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { BlurView } from 'expo-blur';
import { useTheme } from '../theme/ThemeProvider';
import { RADII } from '../theme/tokens';

export interface GlassCardProps {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
  strong?: boolean;
  variant?: 'default' | 'hero' | 'soft';
  radius?: number;
  blurOnAndroid?: boolean;
  intensity?: number;
}

/**
 * Platform-tiered frosted glass surface: native BlurView on iOS and
 * GPU-friendly translucent specular surface on Android scroll views.
 * Includes a crisp top-edge specular highlight rim across both platforms.
 */
export function GlassCard({
  children,
  style,
  contentStyle,
  strong = false,
  variant = 'default',
  radius = RADII.xl,
  blurOnAndroid = false,
  intensity = 44,
}: GlassCardProps) {
  const { colors, isDark } = useTheme();
  const isSoft = variant === 'soft';
  const useNativeBlur =
    !isSoft &&
    (Platform.OS === 'ios' || (Platform.OS === 'android' && blurOnAndroid));

  const surfaceBg = isSoft
    ? colors.glassInner
    : strong
      ? colors.glassSurfaceStrong
      : colors.glassSurface;

  const effectiveIntensity = variant === 'hero' ? Math.max(intensity, 52) : intensity;

  return (
    <View
      style={[
        isSoft ? styles.outerSoft : variant === 'hero' ? styles.outerHero : styles.outer,
        !isSoft && { shadowColor: colors.glassShadow },
        { borderRadius: radius },
        style,
      ]}
    >
      <View
        style={[
          styles.clipFrame,
          {
            borderRadius: radius,
            borderColor: colors.glassBorder,
            backgroundColor: useNativeBlur ? 'transparent' : surfaceBg,
          },
        ]}
      >
        {useNativeBlur && (
          <>
            <BlurView
              intensity={effectiveIntensity}
              tint={isDark ? 'dark' : 'light'}
              style={StyleSheet.absoluteFill}
            />
            <View
              pointerEvents="none"
              style={[StyleSheet.absoluteFill, { backgroundColor: surfaceBg }]}
            />
          </>
        )}

        <View
          pointerEvents="none"
          style={[
            styles.topSpecularRim,
            {
              backgroundColor: colors.glassSpecularRim,
              opacity: isSoft ? 0.55 : 0.9,
            },
          ]}
        />

        <View style={contentStyle}>{children}</View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: {
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 1,
    shadowRadius: 26,
    elevation: Platform.OS === 'android' ? 1.5 : 3,
  },
  outerHero: {
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 1,
    shadowRadius: 28,
    elevation: Platform.OS === 'android' ? 2.5 : 5,
  },
  outerSoft: {
    elevation: 0,
  },
  clipFrame: {
    overflow: 'hidden',
    borderWidth: 1,
  },
  topSpecularRim: {
    position: 'absolute',
    top: 0,
    left: 10,
    right: 10,
    height: 1,
    zIndex: 2,
  },
});
