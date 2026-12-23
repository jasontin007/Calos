import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { Sparkles } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../theme/ThemeProvider';
import { RADII, SPACING } from '../theme/tokens';
import { GlassCard } from './GlassCard';

export interface AiScanningOverlayProps {
  mode: 'photo' | 'label' | 'text';
  photoUri?: string | null;
  textPreview?: string | null;
  compact?: boolean;
  stageLabel?: string;
}

const STAGE_CYCLE_MS = 1400;

/**
 * Animated Liquid Glass AI scanning transition: shutter flash, laser scan beam,
 * diagonal glass sheen, cycling recognition stage pill, and skeleton shimmer
 * preview matching the upcoming Review card.
 */
export function AiScanningOverlay({
  mode,
  photoUri,
  textPreview,
  compact = false,
  stageLabel,
}: AiScanningOverlayProps) {
  const { colors, isDark } = useTheme();
  const { t } = useTranslation();
  const reducedMotion = useReducedMotion();

  const [stageIndex, setStageIndex] = useState(0);
  const stages = useMemo(
    () => [
      t('capture.scanStage1'),
      t('capture.scanStage2'),
      t('capture.scanStage3'),
    ],
    [t]
  );

  const boxWidthSv = useSharedValue(320);
  const boxHeightSv = useSharedValue(compact ? 52 : 240);
  const flashOpacitySv = useSharedValue(reducedMotion ? 0 : 0.85);
  const beamProgressSv = useSharedValue(0);
  const sheenProgressSv = useSharedValue(0);
  const shimmerProgressSv = useSharedValue(0);

  useEffect(() => {
    if (compact || stageLabel) {
      return;
    }
    setStageIndex(0);
    const timer = setInterval(() => {
      setStageIndex((prev) => (prev + 1) % stages.length);
    }, STAGE_CYCLE_MS);
    return () => clearInterval(timer);
  }, [compact, stageLabel, stages.length]);

  useEffect(() => {
    cancelAnimation(flashOpacitySv);
    cancelAnimation(beamProgressSv);
    cancelAnimation(sheenProgressSv);
    cancelAnimation(shimmerProgressSv);

    if (reducedMotion) {
      flashOpacitySv.value = 0;
      beamProgressSv.value = 0.5;
      sheenProgressSv.value = 0;
      shimmerProgressSv.value = 0.5;
      return () => {
        cancelAnimation(flashOpacitySv);
        cancelAnimation(beamProgressSv);
        cancelAnimation(sheenProgressSv);
        cancelAnimation(shimmerProgressSv);
      };
    }

    if (!compact) {
      flashOpacitySv.value = 0.85;
      flashOpacitySv.value = withTiming(0, {
        duration: 340,
        easing: Easing.out(Easing.cubic),
      });

      beamProgressSv.value = 0;
      beamProgressSv.value = withRepeat(
        withTiming(1, {
          duration: 1150,
          easing: Easing.inOut(Easing.sin),
        }),
        -1,
        true
      );
    }

    sheenProgressSv.value = 0;
    sheenProgressSv.value = withRepeat(
      withTiming(1, {
        duration: 1450,
        easing: Easing.inOut(Easing.quad),
      }),
      -1,
      false
    );

    shimmerProgressSv.value = 0;
    shimmerProgressSv.value = withRepeat(
      withTiming(1, {
        duration: 1150,
        easing: Easing.inOut(Easing.sin),
      }),
      -1,
      true
    );

    return () => {
      cancelAnimation(flashOpacitySv);
      cancelAnimation(beamProgressSv);
      cancelAnimation(sheenProgressSv);
      cancelAnimation(shimmerProgressSv);
    };
  }, [
    compact,
    reducedMotion,
    flashOpacitySv,
    beamProgressSv,
    sheenProgressSv,
    shimmerProgressSv,
  ]);

  const handleLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    if (width > 0) {
      boxWidthSv.value = width;
    }
    if (height > 0) {
      boxHeightSv.value = height;
    }
  };

  const flashStyle = useAnimatedStyle(() => ({
    opacity: flashOpacitySv.value,
  }));

  const beamStyle = useAnimatedStyle(() => {
    const minY = 12;
    const maxY = Math.max(24, boxHeightSv.value - 16);
    const translateY = interpolate(beamProgressSv.value, [0, 1], [minY, maxY]);
    return {
      transform: [{ translateY }],
    };
  });

  const sheenStyle = useAnimatedStyle(() => {
    const translateX = interpolate(
      sheenProgressSv.value,
      [0, 1],
      [-96, boxWidthSv.value + 96]
    );
    return {
      transform: [{ translateX }, { skewX: '-18deg' }],
    };
  });

  const skeletonPulseStyle = useAnimatedStyle(() => ({
    opacity: reducedMotion
      ? 0.65
      : interpolate(shimmerProgressSv.value, [0, 1], [0.45, 0.9]),
  }));

  const activeStageText = stageLabel ?? stages[stageIndex] ?? stages[0];

  if (compact) {
    return (
      <GlassCard
        radius={RADII.xl}
        style={{ borderColor: colors.brandPrimary }}
        contentStyle={styles.compactCard}
      >
        <View
          onLayout={handleLayout}
          style={[
            StyleSheet.absoluteFill,
            styles.compactBgTint,
            { backgroundColor: colors.brandPrimarySoft, opacity: 0.45 },
          ]}
        />
        {!reducedMotion && (
          <Animated.View
            pointerEvents="none"
            style={[styles.sheenStripCompact, sheenStyle]}
          >
            <LinearGradient
              colors={[
                'rgba(255,255,255,0)',
                'rgba(255,255,255,0.38)',
                'rgba(255,255,255,0)',
              ]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={StyleSheet.absoluteFill}
            />
          </Animated.View>
        )}
        <View style={styles.compactInner}>
          <View
            style={[
              styles.compactIconCircle,
              { backgroundColor: colors.brandPrimary },
            ]}
          >
            <Sparkles size={14} color={colors.textInverse} />
          </View>
          <Text
            numberOfLines={1}
            style={[styles.compactText, { color: colors.textPrimary }]}
          >
            {activeStageText}
          </Text>
          <ActivityIndicator size="small" color={colors.brandPrimary} />
        </View>
      </GlassCard>
    );
  }

  const shimmerFillColor = isDark
    ? 'rgba(148, 163, 184, 0.24)'
    : 'rgba(148, 163, 184, 0.28)';

  return (
    <View style={styles.root}>
      {/* Scan Viewfinder Frame */}
      <View
        onLayout={handleLayout}
        style={[
          styles.scanFrame,
          {
            backgroundColor: colors.glassSurface,
            borderColor: colors.glassBorder,
          },
        ]}
      >
        {mode !== 'text' && photoUri ? (
          <>
            <Image
              source={{ uri: photoUri }}
              style={StyleSheet.absoluteFill}
              resizeMode="cover"
            />
            <View
              pointerEvents="none"
              style={[
                StyleSheet.absoluteFill,
                {
                  backgroundColor: isDark
                    ? 'rgba(11, 18, 21, 0.36)'
                    : 'rgba(15, 23, 42, 0.22)',
                },
              ]}
            />
          </>
        ) : (
          <View style={styles.textScanBody}>
            <LinearGradient
              colors={
                isDark
                  ? ['rgba(16, 185, 129, 0.20)', 'rgba(14, 165, 233, 0.16)']
                  : [colors.brandPrimarySoft, colors.bgSubtle]
              }
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={StyleSheet.absoluteFill}
            />
            <View
              style={[
                styles.textOrb,
                {
                  backgroundColor: colors.glassSurfaceStrong,
                  borderColor: colors.glassBorder,
                },
              ]}
            >
              <Sparkles size={24} color={colors.brandPrimary} />
            </View>
            {textPreview ? (
              <Text
                numberOfLines={3}
                style={[styles.textPreviewSnippet, { color: colors.textPrimary }]}
              >
                “{textPreview}”
              </Text>
            ) : null}
          </View>
        )}

        {/* Diagonal Glass Sheen */}
        {!reducedMotion && (
          <Animated.View
            pointerEvents="none"
            style={[styles.sheenStrip, sheenStyle]}
          >
            <LinearGradient
              colors={[
                'rgba(255,255,255,0)',
                'rgba(255,255,255,0.34)',
                'rgba(255,255,255,0)',
              ]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={StyleSheet.absoluteFill}
            />
          </Animated.View>
        )}

        {/* Laser Scan Beam */}
        {!reducedMotion && (
          <Animated.View
            pointerEvents="none"
            style={[styles.laserBeamWrap, beamStyle]}
          >
            <LinearGradient
              colors={[
                'rgba(16, 185, 129, 0)',
                colors.brandPrimary,
                colors.brandSecondary,
                'rgba(14, 165, 233, 0)',
              ]}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={styles.laserHairline}
            />
            <LinearGradient
              colors={[
                'rgba(16, 185, 129, 0.28)',
                'rgba(14, 165, 233, 0)',
              ]}
              start={{ x: 0.5, y: 0 }}
              end={{ x: 0.5, y: 1 }}
              style={styles.laserGlow}
            />
          </Animated.View>
        )}

        {/* Shutter Flash Overlay */}
        {!reducedMotion && (
          <Animated.View
            pointerEvents="none"
            style={[StyleSheet.absoluteFill, styles.shutterFlash, flashStyle]}
          />
        )}

        {/* 4 Glowing Viewfinder Brackets */}
        <View
          pointerEvents="none"
          style={[
            styles.bracket,
            styles.bracketTL,
            { borderColor: colors.brandPrimary },
          ]}
        />
        <View
          pointerEvents="none"
          style={[
            styles.bracket,
            styles.bracketTR,
            { borderColor: colors.brandPrimary },
          ]}
        />
        <View
          pointerEvents="none"
          style={[
            styles.bracket,
            styles.bracketBL,
            { borderColor: colors.brandPrimary },
          ]}
        />
        <View
          pointerEvents="none"
          style={[
            styles.bracket,
            styles.bracketBR,
            { borderColor: colors.brandPrimary },
          ]}
        />

        {/* Cycling Stage Badge */}
        <View pointerEvents="none" style={styles.stageBadgeWrap}>
          <GlassCard
            strong
            blurOnAndroid
            radius={RADII.pill}
            contentStyle={styles.stageBadgePill}
          >
            {reducedMotion ? (
              <ActivityIndicator size="small" color={colors.brandPrimary} />
            ) : (
              <Sparkles size={14} color={colors.brandPrimary} />
            )}
            <Text
              numberOfLines={1}
              style={[styles.stageBadgeText, { color: colors.textPrimary }]}
            >
              {activeStageText}
            </Text>
          </GlassCard>
        </View>
      </View>

      {/* Skeleton Shimmer Card Preview */}
      <GlassCard radius={RADII.xxl} contentStyle={styles.skeletonCard}>
        <Animated.View style={[styles.skeletonInner, skeletonPulseStyle]}>
          <View
            style={[
              styles.skeletonLineLg,
              { backgroundColor: shimmerFillColor },
            ]}
          />
          <View
            style={[
              styles.skeletonLineSm,
              { backgroundColor: shimmerFillColor },
            ]}
          />
          <View style={styles.skeletonMacroGrid}>
            <View
              style={[
                styles.skeletonTile,
                { backgroundColor: shimmerFillColor },
              ]}
            />
            <View
              style={[
                styles.skeletonTile,
                { backgroundColor: shimmerFillColor },
              ]}
            />
            <View
              style={[
                styles.skeletonTile,
                { backgroundColor: shimmerFillColor },
              ]}
            />
          </View>
        </Animated.View>
        {!reducedMotion && (
          <Animated.View
            pointerEvents="none"
            style={[styles.sheenStripSkeleton, sheenStyle]}
          >
            <LinearGradient
              colors={[
                'rgba(255,255,255,0)',
                'rgba(255,255,255,0.28)',
                'rgba(255,255,255,0)',
              ]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={StyleSheet.absoluteFill}
            />
          </Animated.View>
        )}
      </GlassCard>

      <Text style={[styles.engineHint, { color: colors.textSecondary }]}>
        {t('capture.scanEngineHint')}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: SPACING.md,
  },
  scanFrame: {
    height: 240,
    borderRadius: RADII.xxl,
    borderWidth: 1,
    overflow: 'hidden',
    position: 'relative',
    justifyContent: 'center',
  },
  textScanBody: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACING.xxl,
    gap: SPACING.md,
  },
  textOrb: {
    width: 56,
    height: 56,
    borderRadius: RADII.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textPreviewSnippet: {
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'center',
    lineHeight: 20,
  },
  sheenStrip: {
    position: 'absolute',
    top: -40,
    bottom: -40,
    width: 84,
  },
  sheenStripCompact: {
    position: 'absolute',
    top: -16,
    bottom: -16,
    width: 68,
  },
  sheenStripSkeleton: {
    position: 'absolute',
    top: -30,
    bottom: -30,
    width: 80,
  },
  laserBeamWrap: {
    position: 'absolute',
    left: SPACING.md,
    right: SPACING.md,
    top: 0,
  },
  laserHairline: {
    height: 3,
    borderRadius: RADII.pill,
  },
  laserGlow: {
    height: 18,
  },
  shutterFlash: {
    backgroundColor: '#FFFFFF',
  },
  bracket: {
    position: 'absolute',
    width: 20,
    height: 20,
  },
  bracketTL: {
    top: 14,
    left: 14,
    borderTopWidth: 2.5,
    borderLeftWidth: 2.5,
    borderTopLeftRadius: 6,
  },
  bracketTR: {
    top: 14,
    right: 14,
    borderTopWidth: 2.5,
    borderRightWidth: 2.5,
    borderTopRightRadius: 6,
  },
  bracketBL: {
    bottom: 14,
    left: 14,
    borderBottomWidth: 2.5,
    borderLeftWidth: 2.5,
    borderBottomLeftRadius: 6,
  },
  bracketBR: {
    bottom: 14,
    right: 14,
    borderBottomWidth: 2.5,
    borderRightWidth: 2.5,
    borderBottomRightRadius: 6,
  },
  stageBadgeWrap: {
    position: 'absolute',
    bottom: SPACING.md,
    left: SPACING.md,
    right: SPACING.md,
    alignItems: 'center',
  },
  stageBadgePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs + 2,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs + 3,
  },
  stageBadgeText: {
    fontSize: 12,
    fontWeight: '700',
  },
  skeletonCard: {
    padding: SPACING.lg,
    overflow: 'hidden',
  },
  skeletonInner: {
    gap: SPACING.sm + 2,
  },
  skeletonLineLg: {
    height: 16,
    width: '72%',
    borderRadius: RADII.pill,
  },
  skeletonLineSm: {
    height: 12,
    width: '46%',
    borderRadius: RADII.pill,
  },
  skeletonMacroGrid: {
    flexDirection: 'row',
    gap: SPACING.sm,
    paddingTop: SPACING.xs,
  },
  skeletonTile: {
    flex: 1,
    height: 44,
    borderRadius: RADII.md,
  },
  engineHint: {
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
  compactCard: {
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm + 2,
    overflow: 'hidden',
  },
  compactBgTint: {
    borderRadius: RADII.xl,
  },
  compactInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  compactIconCircle: {
    width: 26,
    height: 26,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  compactText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
  },
});
