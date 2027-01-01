import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type TextStyle,
} from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { resolveEaseOut } from '../theme/motion';
import { MOTION_DURATION, tabularNums } from '../theme/tokens';

export type RollingToken =
  | { kind: 'digit'; key: string; digit: number }
  | { kind: 'static'; key: string; char: string };

export function tokenizeRollingValue(formatted: string): RollingToken[] {
  const tokens: RollingToken[] = [];
  let digitPlace = 0;
  let staticPlace = 0;

  for (let i = formatted.length - 1; i >= 0; i -= 1) {
    const ch = formatted[i];
    if (ch >= '0' && ch <= '9') {
      tokens.push({
        kind: 'digit',
        key: `d-${digitPlace}`,
        digit: ch.charCodeAt(0) - 48,
      });
      digitPlace += 1;
    } else {
      tokens.push({
        kind: 'static',
        key: `s-${staticPlace}`,
        char: ch,
      });
      staticPlace += 1;
    }
  }

  return tokens.reverse();
}

const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

interface RollingDigitColumnProps {
  digit: number;
  digitHeight: number;
  durationMs: number;
  style?: StyleProp<TextStyle>;
}

function RollingDigitColumn({
  digit,
  digitHeight,
  durationMs,
  style,
}: RollingDigitColumnProps) {
  const translateY = useSharedValue(-digit * digitHeight);
  const prevDigitRef = useRef(digit);
  const prevDigitHeightRef = useRef(digitHeight);

  useEffect(() => {
    const targetY = -digit * digitHeight;
    const digitChanged = prevDigitRef.current !== digit;
    const heightChanged = prevDigitHeightRef.current !== digitHeight;
    prevDigitRef.current = digit;
    prevDigitHeightRef.current = digitHeight;

    if (!digitChanged && !heightChanged) {
      return;
    }

    cancelAnimation(translateY);
    if (heightChanged) {
      translateY.value = targetY;
      return;
    }

    translateY.value = withTiming(targetY, {
      duration: durationMs,
      easing: resolveEaseOut(),
    });
  }, [digit, digitHeight, durationMs, translateY]);

  useEffect(() => {
    return () => {
      cancelAnimation(translateY);
    };
  }, [translateY]);

  const stripStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }],
  }));

  const digitTextStyle = useMemo(() => [style, tabularNums()], [style]);

  return (
    <View
      aria-hidden
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ height: digitHeight, overflow: 'hidden' }}
    >
      <Animated.View style={stripStyle}>
        {DIGITS.map((d) => (
          <View key={d} style={[styles.slotCell, { height: digitHeight }]}>
            <Text style={digitTextStyle} allowFontScaling>
              {d}
            </Text>
          </View>
        ))}
      </Animated.View>
    </View>
  );
}

export interface RollingNumberProps {
  value: number;
  format?: (value: number) => string;
  style?: StyleProp<TextStyle>;
  durationMs?: number;
  instantKey?: string | number;
  accessibilityLabel?: string;
}

const defaultFormat = (value: number) => String(Math.round(value));

export function RollingNumber({
  value,
  format = defaultFormat,
  style,
  durationMs = MOTION_DURATION.number,
  instantKey,
  accessibilityLabel,
}: RollingNumberProps) {
  const reducedMotion = useReducedMotion();
  const [digitHeight, setDigitHeight] = useState(0);

  const formatted = format(value);
  const tokens = useMemo(() => tokenizeRollingValue(formatted), [formatted]);
  const staticTextStyle = useMemo(() => [style, tabularNums()], [style]);
  const rowKey = instantKey !== undefined ? String(instantKey) : 'default';

  const handleMeasureLayout = (event: LayoutChangeEvent) => {
    const measured = Math.ceil(event.nativeEvent.layout.height);
    if (measured > 0 && measured !== digitHeight) {
      setDigitHeight(measured);
    }
  };

  return (
    <View style={styles.container}>
      <Text
        pointerEvents="none"
        accessible={false}
        aria-hidden
        importantForAccessibility="no-hide-descendants"
        onLayout={handleMeasureLayout}
        allowFontScaling
        style={[style, tabularNums(), styles.ghostMeasure]}
      >
        0
      </Text>

      {reducedMotion || digitHeight <= 0 ? (
        <Text
          accessibilityLabel={accessibilityLabel ?? formatted}
          allowFontScaling
          style={[style, tabularNums()]}
        >
          {formatted}
        </Text>
      ) : (
        <View
          key={rowKey}
          accessible
          accessibilityLabel={accessibilityLabel ?? formatted}
          style={styles.row}
        >
          {tokens.map((token) =>
            token.kind === 'digit' ? (
              <RollingDigitColumn
                key={token.key}
                digit={token.digit}
                digitHeight={digitHeight}
                durationMs={durationMs}
                style={style}
              />
            ) : (
              <View
                key={token.key}
                aria-hidden
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                style={[styles.slotCell, { height: digitHeight }]}
              >
                <Text style={staticTextStyle} allowFontScaling>
                  {token.char}
                </Text>
              </View>
            )
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'relative',
  },
  ghostMeasure: {
    position: 'absolute',
    opacity: 0,
    left: 0,
    top: 0,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  slotCell: {
    justifyContent: 'center',
    alignItems: 'center',
  },
});
