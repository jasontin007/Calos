import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { Tabs, useRouter } from 'expo-router';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import {
  BarChart2,
  Flame,
  Heart,
  Plus,
  Settings,
} from 'lucide-react-native';
import {
  LiquidGlassContainer,
  LiquidGlassSurface,
} from '../../components/LiquidGlassSurface';
import { hapticMedium, hapticSelection } from '../../services/haptics';
import { useTabBarStore } from '../../store/useTabBarStore';
import { useTheme } from '../../theme/ThemeProvider';
import { MOTION_SPRING_SNAP, RADII } from '../../theme/tokens';

type TabBarProps = Parameters<
  NonNullable<React.ComponentProps<typeof Tabs>['tabBar']>
>[0];

interface TabSlotLayout {
  x: number;
  width: number;
}

const TAB_ORDER = ['index', 'trends', 'favorites', 'settings'] as const;

function renderTabIcon(
  routeName: string,
  color: string,
  strokeWidth: number,
  size = 20
): React.ReactNode {
  switch (routeName) {
    case 'index':
      return <Flame size={size} color={color} strokeWidth={strokeWidth} />;
    case 'trends':
      return <BarChart2 size={size} color={color} strokeWidth={strokeWidth} />;
    case 'favorites':
      return <Heart size={size} color={color} strokeWidth={strokeWidth} />;
    case 'settings':
      return <Settings size={size} color={color} strokeWidth={strokeWidth} />;
    default:
      return <Flame size={size} color={color} strokeWidth={strokeWidth} />;
  }
}

function CalosTabBar({
  state,
  descriptors,
  emitter,
  navigateToTab,
}: TabBarProps) {
  const { colors } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const reducedMotion = useReducedMotion();

  const isMinimized = useTabBarStore((s) => s.isMinimized);
  const expandTabBar = useTabBarStore((s) => s.expand);

  const [slotLayouts, setSlotLayouts] = useState<Record<string, TabSlotLayout>>(
    {}
  );
  const hasPositionedRef = useRef(false);
  const prevStateIndexRef = useRef(state.index);

  const indicatorX = useSharedValue(0);
  const indicatorWidth = useSharedValue(0);
  const indicatorOpacity = useSharedValue(0);
  const lensScaleX = useSharedValue(1);
  const lensScaleY = useSharedValue(1);
  const dragStartX = useSharedValue(0);
  const isDragging = useSharedValue(0);
  const rowWidthSv = useSharedValue(0);
  const morphScale = useSharedValue(1);
  const plusScale = useSharedValue(1);

  const activeRoute = state.routes[state.index];
  const activeRouteName = activeRoute?.name ?? 'index';
  const activeSlot = slotLayouts[activeRouteName];
  const activeOptions = activeRoute ? descriptors[activeRoute.key]?.options : undefined;
  const activeLabel =
    typeof activeOptions?.title === 'string'
      ? activeOptions.title
      : activeRouteName;

  useEffect(() => {
    if (prevStateIndexRef.current !== state.index) {
      prevStateIndexRef.current = state.index;
      expandTabBar();
    }
  }, [state.index, expandTabBar]);

  useEffect(() => {
    if (reducedMotion) {
      morphScale.value = 1;
      return;
    }
    cancelAnimation(morphScale);
    morphScale.value = 0.94;
    morphScale.value = withSpring(1, MOTION_SPRING_SNAP);
  }, [isMinimized, reducedMotion, morphScale]);

  useEffect(() => {
    if (isMinimized) {
      hasPositionedRef.current = false;
      return;
    }
    if (!activeSlot || activeSlot.width <= 0 || isDragging.value === 1) {
      return;
    }
    if (!hasPositionedRef.current || reducedMotion) {
      hasPositionedRef.current = true;
      indicatorX.value = activeSlot.x;
      indicatorWidth.value = activeSlot.width;
      indicatorOpacity.value = 1;
      return;
    }
    indicatorX.value = withSpring(activeSlot.x, MOTION_SPRING_SNAP);
    indicatorWidth.value = withSpring(activeSlot.width, MOTION_SPRING_SNAP);
    indicatorOpacity.value = withTiming(1, { duration: 150 });
  }, [
    isMinimized,
    activeSlot,
    reducedMotion,
    indicatorX,
    indicatorWidth,
    indicatorOpacity,
    isDragging,
  ]);

  const snapToActiveSlot = useCallback(() => {
    if (!activeSlot || activeSlot.width <= 0) {
      return;
    }
    if (reducedMotion) {
      indicatorX.value = activeSlot.x;
      indicatorWidth.value = activeSlot.width;
    } else {
      indicatorX.value = withSpring(activeSlot.x, MOTION_SPRING_SNAP);
      indicatorWidth.value = withSpring(activeSlot.width, MOTION_SPRING_SNAP);
    }
  }, [activeSlot, reducedMotion, indicatorX, indicatorWidth]);

  const navigateToRouteName = useCallback(
    (routeName: string) => {
      isDragging.value = 0;
      const routeIndex = state.routes.findIndex((r) => r.name === routeName);
      if (routeIndex === -1) {
        return;
      }
      const route = state.routes[routeIndex];
      const isFocused = state.index === routeIndex;
      const event = emitter.emit({
        type: 'tabPress',
        target: route.key,
        canPreventDefault: true,
      });
      if (!isFocused && !event.defaultPrevented) {
        hapticSelection();
        navigateToTab(route.key);
      }
    },
    [state.routes, state.index, emitter, navigateToTab, isDragging]
  );

  const selectTabByIndex = useCallback(
    (tabIndex: number) => {
      const clamped = Math.max(0, Math.min(TAB_ORDER.length - 1, tabIndex));
      const targetName = TAB_ORDER[clamped];
      const targetSlot = slotLayouts[targetName];
      if (targetSlot && targetSlot.width > 0) {
        if (reducedMotion) {
          indicatorX.value = targetSlot.x;
          indicatorWidth.value = targetSlot.width;
        } else {
          indicatorX.value = withSpring(targetSlot.x, MOTION_SPRING_SNAP);
          indicatorWidth.value = withSpring(targetSlot.width, MOTION_SPRING_SNAP);
        }
      }
      navigateToRouteName(targetName);
    },
    [slotLayouts, reducedMotion, indicatorX, indicatorWidth, navigateToRouteName]
  );

  const lensPanGesture = usePanGesture({
    activeOffsetX: [-12, 12],
    failOffsetY: [-14, 14],
    onActivate: () => {
      'worklet';
      dragStartX.value = indicatorX.value;
      isDragging.value = 1;
      cancelAnimation(indicatorX);
      if (!reducedMotion) {
        lensScaleX.value = withSpring(1.05, MOTION_SPRING_SNAP);
        lensScaleY.value = withSpring(0.96, MOTION_SPRING_SNAP);
      }
    },
    onUpdate: (event) => {
      'worklet';
      const maxLeft = Math.max(4, rowWidthSv.value - indicatorWidth.value - 4);
      const nextX = Math.max(
        4,
        Math.min(maxLeft, dragStartX.value + event.translationX)
      );
      indicatorX.value = nextX;
    },
    onDeactivate: (event) => {
      'worklet';
      isDragging.value = 0;
      if (!reducedMotion) {
        lensScaleX.value = withSpring(1, MOTION_SPRING_SNAP);
        lensScaleY.value = withSpring(1, MOTION_SPRING_SNAP);
      }
      if (event.canceled) {
        scheduleOnRN(snapToActiveSlot);
        return;
      }
      const slotW = Math.max(1, rowWidthSv.value / TAB_ORDER.length);
      const projectedCenter =
        indicatorX.value + indicatorWidth.value / 2 + event.velocityX * 0.08;
      const targetIndex = Math.max(
        0,
        Math.min(TAB_ORDER.length - 1, Math.floor(projectedCenter / slotW))
      );
      scheduleOnRN(selectTabByIndex, targetIndex);
    },
    onFinalize: () => {
      'worklet';
      if (isDragging.value === 1) {
        isDragging.value = 0;
        if (!reducedMotion) {
          lensScaleX.value = withSpring(1, MOTION_SPRING_SNAP);
          lensScaleY.value = withSpring(1, MOTION_SPRING_SNAP);
        }
      }
    },
  });

  const slidingPillStyle = useAnimatedStyle(() => ({
    opacity: indicatorOpacity.value,
    width: indicatorWidth.value,
    transform: [
      { translateX: indicatorX.value },
      { scaleX: lensScaleX.value },
      { scaleY: lensScaleY.value },
    ],
  }));

  const morphAnimStyle = useAnimatedStyle(() => ({
    transform: [{ scale: morphScale.value }],
  }));

  const plusAnimStyle = useAnimatedStyle(() => ({
    transform: [{ scale: plusScale.value }],
  }));

  const handleRowLayout = (event: LayoutChangeEvent) => {
    const { width } = event.nativeEvent.layout;
    if (width > 0) {
      rowWidthSv.value = width;
    }
  };

  const handleTabLayout = (routeName: string, event: LayoutChangeEvent) => {
    const { x, width } = event.nativeEvent.layout;
    setSlotLayouts((prev) => {
      const existing = prev[routeName];
      if (
        existing &&
        Math.abs(existing.x - x) < 1 &&
        Math.abs(existing.width - width) < 1
      ) {
        return prev;
      }
      return { ...prev, [routeName]: { x, width } };
    });
  };

  const handlePlusPressIn = () => {
    if (!reducedMotion) {
      plusScale.value = withSpring(0.94, MOTION_SPRING_SNAP);
    }
  };

  const handlePlusPressOut = () => {
    if (!reducedMotion) {
      plusScale.value = withSpring(1, MOTION_SPRING_SNAP);
    }
  };

  const renderTabButton = (routeName: string) => {
    const routeIndex = state.routes.findIndex((r) => r.name === routeName);
    if (routeIndex === -1) {
      return null;
    }
    const route = state.routes[routeIndex];
    const isFocused = state.index === routeIndex;
    const { options } = descriptors[route.key];

    const tintColor = isFocused ? colors.lgTabActiveInk : colors.lgTabInk;
    const strokeWidth = isFocused ? 2.25 : 1.8;
    const label =
      typeof options.title === 'string' ? options.title : route.name;

    return (
      <Pressable
        key={route.key}
        onLayout={(e) => handleTabLayout(routeName, e)}
        accessibilityRole="button"
        accessibilityState={isFocused ? { selected: true } : {}}
        accessibilityLabel={options.tabBarAccessibilityLabel ?? label}
        onPress={() => navigateToRouteName(routeName)}
        style={({ pressed }) => [
          styles.tabItem,
          isFocused &&
            !activeSlot && {
              backgroundColor: colors.glassActivePill,
            },
          { opacity: pressed ? 0.78 : 1 },
        ]}
      >
        {renderTabIcon(routeName, tintColor, strokeWidth, 20)}
        <Text
          style={[
            styles.tabLabel,
            { color: tintColor, fontWeight: isFocused ? '700' : '500' },
          ]}
          numberOfLines={1}
        >
          {label}
        </Text>
      </Pressable>
    );
  };

  const bottomOffset = Math.max(insets.bottom, 10) + 6;

  return (
    <View
      pointerEvents="box-none"
      style={[styles.floatingWrapper, { bottom: bottomOffset }]}
    >
      <LiquidGlassContainer
        spacing={12}
        pointerEvents="box-none"
        style={styles.optionARow}
      >
        {isMinimized ? (
          <Animated.View style={morphAnimStyle}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={activeLabel}
              onPress={() => {
                hapticSelection();
                expandTabBar();
              }}
              style={({ pressed }) => ({
                opacity: pressed ? 0.85 : 1,
                transform: [{ scale: pressed && !reducedMotion ? 0.94 : 1 }],
              })}
            >
              <LiquidGlassSurface
                interactive
                radius={RADII.pill}
                blurIntensity={58}
                fallbackBg={colors.lgOrbBg}
                fallbackBorder={colors.glassBorder}
                style={styles.orbSurface}
                contentStyle={styles.orbContent}
              >
                {renderTabIcon(activeRouteName, colors.lgTabActiveInk, 2.25, 22)}
              </LiquidGlassSurface>
            </Pressable>
          </Animated.View>
        ) : (
          <Animated.View style={[styles.capsuleSlot, morphAnimStyle]}>
            <LiquidGlassSurface
              interactive
              radius={RADII.pill}
              blurIntensity={58}
              fallbackBg={colors.tabBarGlass}
              fallbackBorder={colors.glassBorder}
            >
              <GestureDetector gesture={lensPanGesture}>
                <View onLayout={handleRowLayout} style={styles.tabsRow}>
                  <Animated.View
                    pointerEvents="none"
                    style={[
                      styles.slidingPill,
                      {
                        backgroundColor: colors.glassActivePill,
                        borderColor: colors.lgLensBorder,
                      },
                      slidingPillStyle,
                    ]}
                  />
                  {TAB_ORDER.map((routeName) => renderTabButton(routeName))}
                </View>
              </GestureDetector>
            </LiquidGlassSurface>
          </Animated.View>
        )}

        <Animated.View style={[styles.orbSlot, plusAnimStyle]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('tabs.capture')}
            onPressIn={handlePlusPressIn}
            onPressOut={handlePlusPressOut}
            onPress={() => {
              hapticMedium();
              router.push('/capture' as never);
            }}
          >
            <LiquidGlassSurface
              interactive
              radius={RADII.pill}
              blurIntensity={58}
              fallbackBg={colors.lgOrbBg}
              fallbackBorder={colors.glassBorder}
              style={styles.orbSurface}
              contentStyle={styles.orbContent}
            >
              <Plus size={25} color={colors.lgOrbInk} strokeWidth={2.4} />
            </LiquidGlassSurface>
          </Pressable>
        </Animated.View>
      </LiquidGlassContainer>
    </View>
  );
}

export default function TabsLayout() {
  const { t } = useTranslation();

  return (
    <Tabs
      screenOptions={{ headerShown: false }}
      tabBar={(props) => <CalosTabBar {...props} />}
    >
      <Tabs.Screen name="index" options={{ title: t('tabs.today') }} />
      <Tabs.Screen name="trends" options={{ title: t('tabs.trends') }} />
      <Tabs.Screen name="favorites" options={{ title: t('tabs.favorites') }} />
      <Tabs.Screen name="settings" options={{ title: t('tabs.settings') }} />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  floatingWrapper: {
    position: 'absolute',
    left: 16,
    right: 16,
    zIndex: 50,
  },
  optionARow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  capsuleSlot: {
    flex: 1,
    minWidth: 0,
  },
  tabsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 5,
    paddingHorizontal: 5,
    gap: 2,
    position: 'relative',
  },
  slidingPill: {
    position: 'absolute',
    top: 5,
    bottom: 5,
    left: 0,
    borderRadius: RADII.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 7,
    borderRadius: RADII.pill,
    gap: 2,
    zIndex: 2,
  },
  tabLabel: {
    fontSize: 11,
    letterSpacing: -0.1,
  },
  orbSlot: {
    flexShrink: 0,
  },
  orbSurface: {
    width: 56,
    height: 56,
  },
  orbContent: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
