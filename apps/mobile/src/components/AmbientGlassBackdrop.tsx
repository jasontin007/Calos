import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg';
import { useTheme } from '../theme/ThemeProvider';

interface OrbConfig {
  id: string;
  size: number;
  color: string;
  positionStyle: {
    top?: number;
    bottom?: number;
    left?: number;
    right?: number;
  };
  driftX: number;
  driftY: number;
  durationMs: number;
}

function DriftingOrb({
  id,
  size,
  color,
  positionStyle,
  driftX,
  driftY,
  durationMs,
}: OrbConfig) {
  const reducedMotion = useReducedMotion();
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const scale = useSharedValue(1);

  useEffect(() => {
    if (reducedMotion) {
      cancelAnimation(tx);
      cancelAnimation(ty);
      cancelAnimation(scale);
      tx.value = 0;
      ty.value = 0;
      scale.value = 1;
      return;
    }

    const easing = Easing.inOut(Easing.sin);
    tx.value = withRepeat(
      withTiming(driftX, { duration: durationMs, easing }),
      -1,
      true
    );
    ty.value = withRepeat(
      withTiming(driftY, { duration: Math.round(durationMs * 1.15), easing }),
      -1,
      true
    );
    scale.value = withRepeat(
      withTiming(1.08, { duration: Math.round(durationMs * 0.9), easing }),
      -1,
      true
    );

    return () => {
      cancelAnimation(tx);
      cancelAnimation(ty);
      cancelAnimation(scale);
    };
  }, [reducedMotion, driftX, driftY, durationMs, tx, ty, scale]);

  const animStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: tx.value },
      { translateY: ty.value },
      { scale: scale.value },
    ],
  }));

  const half = size / 2;

  return (
    <Animated.View
      style={[
        styles.orbWrapper,
        positionStyle,
        { width: size, height: size },
        animStyle,
      ]}
    >
      <Svg width={size} height={size}>
        <Defs>
          <RadialGradient id={id} cx="50%" cy="50%" r="50%">
            <Stop offset="0%" stopColor={color} stopOpacity={1} />
            <Stop offset="55%" stopColor={color} stopOpacity={0.5} />
            <Stop offset="100%" stopColor={color} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Circle cx={half} cy={half} r={half} fill={`url(#${id})`} />
      </Svg>
    </Animated.View>
  );
}

/**
 * Full-bleed drifting ambient gradient orbs behind Liquid Glass screens.
 * Respects OS Reduced Motion preference.
 */
export function AmbientGlassBackdrop() {
  const { colors } = useTheme();

  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { backgroundColor: colors.bgCanvas }]}
    >
      <DriftingOrb
        id="calosOrbA"
        size={295}
        color={colors.orbA}
        positionStyle={{ top: -64, left: -56 }}
        driftX={24}
        driftY={18}
        durationMs={9200}
      />
      <DriftingOrb
        id="calosOrbB"
        size={315}
        color={colors.orbB}
        positionStyle={{ top: 145, right: -80 }}
        driftX={-22}
        driftY={22}
        durationMs={10800}
      />
      <DriftingOrb
        id="calosOrbC"
        size={265}
        color={colors.orbC}
        positionStyle={{ bottom: 20, left: 10 }}
        driftX={16}
        driftY={-20}
        durationMs={8600}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  orbWrapper: {
    position: 'absolute',
  },
});
