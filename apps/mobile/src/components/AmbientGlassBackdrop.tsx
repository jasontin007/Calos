import React, { useId } from 'react';
import { StyleSheet, View } from 'react-native';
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
}

function StaticOrb({ id, size, color, positionStyle }: OrbConfig) {
  const half = size / 2;

  return (
    <View
      style={[styles.orbWrapper, positionStyle, { width: size, height: size }]}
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
    </View>
  );
}

/**
 * Full-bleed static ambient gradient glows behind Liquid Glass screens.
 */
export function AmbientGlassBackdrop() {
  const { colors } = useTheme();
  const idPrefix = useId().replace(/[^a-zA-Z0-9_-]/g, '');

  return (
    <View
      pointerEvents="none"
      style={[
        StyleSheet.absoluteFill,
        styles.backdropRoot,
        { backgroundColor: colors.bgCanvas },
      ]}
    >
      <StaticOrb
        id={`${idPrefix}-orbA`}
        size={295}
        color={colors.orbA}
        positionStyle={{ top: -64, left: -56 }}
      />
      <StaticOrb
        id={`${idPrefix}-orbB`}
        size={315}
        color={colors.orbB}
        positionStyle={{ top: 145, right: -80 }}
      />
      <StaticOrb
        id={`${idPrefix}-orbC`}
        size={265}
        color={colors.orbC}
        positionStyle={{ bottom: 20, left: 10 }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  backdropRoot: {
    overflow: 'hidden',
  },
  orbWrapper: {
    position: 'absolute',
  },
});
