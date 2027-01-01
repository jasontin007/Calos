import React, { useEffect, useState } from 'react';
import {
  AccessibilityInfo,
  Platform,
  StyleSheet,
  View,
  type StyleProp,
  type ViewProps,
  type ViewStyle,
} from 'react-native';
import { BlurView } from 'expo-blur';
import {
  GlassContainer,
  GlassView,
  isGlassEffectAPIAvailable,
  isLiquidGlassAvailable,
  type GlassStyle,
} from 'expo-glass-effect';
import { useTheme } from '../theme/ThemeProvider';
import { RADII } from '../theme/tokens';

interface WebBackdropStyle extends ViewStyle {
  backdropFilter?: string;
  WebkitBackdropFilter?: string;
}

const WEB_GLASS_BACKDROP: WebBackdropStyle = {
  backdropFilter: 'blur(22px) saturate(180%)',
  WebkitBackdropFilter: 'blur(22px) saturate(180%)',
};

/**
 * Runtime check for Apple iOS 26+ native Liquid Glass support.
 * Safe across Android, Web, older iOS versions, and Vitest mocks.
 */
export function isNativeLiquidGlassSupported(): boolean {
  if (Platform.OS !== 'ios') {
    return false;
  }
  try {
    return Boolean(isLiquidGlassAvailable() && isGlassEffectAPIAvailable());
  } catch {
    return false;
  }
}

export interface LiquidGlassState {
  supported: boolean;
  reduceTransparency: boolean;
  liquidGlassEnabled: boolean;
}

const reduceTransparencyListeners = new Set<(enabled: boolean) => void>();
let activeReduceTransparency: boolean | null = null;
let activeOsSub: { remove?: () => void } | null = null;
let queryGeneration = 0;

function broadcastReduceTransparency(enabled: boolean): void {
  activeReduceTransparency = enabled;
  for (const listener of reduceTransparencyListeners) {
    listener(enabled);
  }
}

function subscribeReduceTransparency(
  supported: boolean,
  listener: (enabled: boolean) => void
): () => void {
  const isFirstSubscriber = reduceTransparencyListeners.size === 0;
  reduceTransparencyListeners.add(listener);
  const check = AccessibilityInfo?.isReduceTransparencyEnabled;

  if (isFirstSubscriber) {
    queryGeneration += 1;
    const gen = queryGeneration;
    activeReduceTransparency = null;

    if (typeof check === 'function') {
      try {
        void Promise.resolve(check())
          .then((enabled) => {
            if (
              gen !== queryGeneration ||
              reduceTransparencyListeners.size === 0
            ) {
              return;
            }
            broadcastReduceTransparency(Boolean(enabled));
          })
          .catch(() => {
            if (
              gen !== queryGeneration ||
              reduceTransparencyListeners.size === 0
            ) {
              return;
            }
            broadcastReduceTransparency(true);
          });
      } catch {
        broadcastReduceTransparency(true);
      }
    } else if (supported) {
      broadcastReduceTransparency(true);
    }

    const addListener = AccessibilityInfo?.addEventListener;
    if (typeof addListener === 'function') {
      activeOsSub = addListener('reduceTransparencyChanged', (enabled) => {
        if (gen !== queryGeneration) {
          return;
        }
        broadcastReduceTransparency(Boolean(enabled));
      });
    }
  } else if (activeReduceTransparency !== null) {
    listener(activeReduceTransparency);
  } else if (typeof check !== 'function' && supported) {
    broadcastReduceTransparency(true);
  }

  return () => {
    reduceTransparencyListeners.delete(listener);
    if (reduceTransparencyListeners.size === 0) {
      queryGeneration += 1;
      activeReduceTransparency = null;
      activeOsSub?.remove?.();
      activeOsSub = null;
    }
  };
}

/**
 * Tracks native Liquid Glass availability and the OS Reduce Transparency
 * accessibility setting dynamically across all iOS versions.
 * Shares one reference-counted OS query/listener across active callers and
 * fails safe to opaque solid fallback when the query rejects or is unavailable.
 */
export function useLiquidGlassState(options?: {
  enabled?: boolean;
}): LiquidGlassState {
  const enabled = options?.enabled ?? true;
  const [supported] = useState<boolean>(() =>
    enabled ? isNativeLiquidGlassSupported() : false
  );
  const [reduceTransparency, setReduceTransparency] = useState<boolean>(() =>
    enabled && Platform.OS === 'ios' && activeReduceTransparency !== null
      ? activeReduceTransparency
      : false
  );

  useEffect(() => {
    if (!enabled || Platform.OS !== 'ios') {
      return;
    }
    return subscribeReduceTransparency(supported, setReduceTransparency);
  }, [enabled, supported]);

  return {
    supported,
    reduceTransparency,
    liquidGlassEnabled: supported && !reduceTransparency,
  };
}

/**
 * Tracks whether native Liquid Glass should render, honoring the user's
 * iOS Reduce Transparency accessibility setting dynamically.
 */
export function useLiquidGlassEnabled(): boolean {
  return useLiquidGlassState().liquidGlassEnabled;
}

export interface LiquidGlassContainerProps {
  spacing?: number;
  style?: StyleProp<ViewStyle>;
  pointerEvents?: ViewProps['pointerEvents'];
  children: React.ReactNode;
}

/**
 * Groups nearby Liquid Glass floating controls so iOS 26 renders native
 * fluid merging transitions between them, falling back to View elsewhere.
 */
export function LiquidGlassContainer({
  spacing = 12,
  style,
  pointerEvents,
  children,
}: LiquidGlassContainerProps) {
  const liquidGlassEnabled = useLiquidGlassEnabled();

  if (liquidGlassEnabled) {
    return (
      <GlassContainer
        spacing={spacing}
        pointerEvents={pointerEvents}
        style={style}
      >
        {children}
      </GlassContainer>
    );
  }

  return (
    <View pointerEvents={pointerEvents} style={style}>
      {children}
    </View>
  );
}

export interface LiquidGlassSurfaceProps {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
  radius?: number;
  glassEffectStyle?: GlassStyle;
  interactive?: boolean;
  tintColor?: string;
  fallbackBg?: string;
  fallbackBorder?: string;
  opaqueFallbackBg?: string;
  blurIntensity?: number;
  glassState?: LiquidGlassState;
}

/**
 * Floating chrome surface: uses native iOS 26 GlassView when available,
 * BlurView on earlier iOS (unless Reduce Transparency is on), opaque solid
 * surface when Reduce Transparency is active, backdrop-filter blur on Web,
 * and clean translucent specular surface on Android.
 */
export function LiquidGlassSurface({
  children,
  style,
  contentStyle,
  radius = RADII.xl,
  glassEffectStyle = 'regular',
  interactive = false,
  tintColor,
  fallbackBg,
  fallbackBorder,
  opaqueFallbackBg,
  blurIntensity = 52,
  glassState,
}: LiquidGlassSurfaceProps) {
  const { colors, isDark } = useTheme();
  const internalGlassState = useLiquidGlassState({
    enabled: glassState === undefined,
  });
  const { liquidGlassEnabled, reduceTransparency } =
    glassState ?? internalGlassState;

  const flatOuter = StyleSheet.flatten(style);
  const hasExplicitHeight = flatOuter?.height !== undefined;

  if (liquidGlassEnabled) {
    return (
      <GlassView
        glassEffectStyle={glassEffectStyle}
        isInteractive={interactive}
        colorScheme={isDark ? 'dark' : 'light'}
        tintColor={tintColor}
        style={[
          styles.nativeOuter,
          { borderRadius: radius, shadowColor: colors.glassShadow },
          style,
        ]}
      >
        <View
          style={[
            styles.nativeClip,
            hasExplicitHeight ? styles.clipFill : null,
            { borderRadius: radius },
            contentStyle,
          ]}
        >
          {children}
        </View>
      </GlassView>
    );
  }

  const isIosBlurFallback = Platform.OS === 'ios' && !reduceTransparency;
  const isWebBlurFallback = Platform.OS === 'web' && !reduceTransparency;
  const resolvedBg = reduceTransparency
    ? (opaqueFallbackBg ?? colors.bgSurface)
    : (fallbackBg ??
      (Platform.OS === 'android'
        ? colors.glassSurfaceStrong
        : colors.tabBarGlass));
  const resolvedBorder = reduceTransparency
    ? colors.borderSubtle
    : (fallbackBorder ?? colors.glassBorder);

  return (
    <View
      style={[
        styles.fallbackOuter,
        {
          borderRadius: radius,
          shadowColor: isDark ? 'rgba(0, 0, 0, 0.56)' : 'rgba(17, 22, 29, 0.14)',
        },
        style,
      ]}
    >
      <View
        style={[
          styles.fallbackClip,
          hasExplicitHeight ? styles.clipFill : null,
          {
            borderRadius: radius,
            borderColor: resolvedBorder,
            backgroundColor: isIosBlurFallback ? 'transparent' : resolvedBg,
          },
          isWebBlurFallback ? WEB_GLASS_BACKDROP : null,
        ]}
      >
        {isIosBlurFallback && (
          <>
            <BlurView
              intensity={blurIntensity}
              tint={isDark ? 'dark' : 'light'}
              style={StyleSheet.absoluteFill}
            />
            <View
              pointerEvents="none"
              style={[StyleSheet.absoluteFill, { backgroundColor: resolvedBg }]}
            />
          </>
        )}
        {!reduceTransparency && (
          <View
            pointerEvents="none"
            style={[
              styles.specularRim,
              { backgroundColor: colors.glassSpecularRim },
            ]}
          />
        )}
        <View style={[hasExplicitHeight ? styles.clipFill : null, contentStyle]}>
          {children}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  nativeOuter: {
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 1,
    shadowRadius: 20,
  },
  nativeClip: {
    overflow: 'hidden',
  },
  clipFill: {
    flex: 1,
  },
  fallbackOuter: {
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 1,
    shadowRadius: 22,
    elevation: Platform.OS === 'android' ? 5 : 4,
  },
  fallbackClip: {
    overflow: 'hidden',
    borderWidth: 1,
  },
  specularRim: {
    position: 'absolute',
    top: 0,
    left: 12,
    right: 12,
    height: 1,
    opacity: 0.9,
    zIndex: 2,
  },
});
