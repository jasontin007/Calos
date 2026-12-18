import React, { useEffect, useRef, useState } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { Tabs, useRouter } from 'expo-router';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import {
  BarChart2,
  Flame,
  Heart,
  Plus,
  Settings,
} from 'lucide-react-native';
import { hapticMedium, hapticSelection } from '../../services/haptics';
import { useTheme } from '../../theme/ThemeProvider';
import { BENTO_SPRING_SNAPPY, RADII, SPACING } from '../../theme/tokens';

type TabBarProps = Parameters<
  NonNullable<React.ComponentProps<typeof Tabs>['tabBar']>
>[0];

interface TabSlotLayout {
  x: number;
  width: number;
}

function CalosTabBar({
  state,
  descriptors,
  emitter,
  navigateToTab,
}: TabBarProps) {
  const { colors, isDark } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const reducedMotion = useReducedMotion();

  const [slotLayouts, setSlotLayouts] = useState<Record<string, TabSlotLayout>>(
    {}
  );
  const hasPositionedRef = useRef(false);

  const indicatorX = useSharedValue(0);
  const indicatorWidth = useSharedValue(0);
  const indicatorOpacity = useSharedValue(0);
  const plusScale = useSharedValue(1);

  const activeRouteName = state.routes[state.index]?.name ?? 'index';
  const activeSlot = slotLayouts[activeRouteName];

  useEffect(() => {
    if (!activeSlot || activeSlot.width <= 0) {
      return;
    }
    if (!hasPositionedRef.current || reducedMotion) {
      hasPositionedRef.current = true;
      indicatorX.value = activeSlot.x;
      indicatorWidth.value = activeSlot.width;
      indicatorOpacity.value = 1;
      return;
    }
    indicatorX.value = withSpring(activeSlot.x, BENTO_SPRING_SNAPPY);
    indicatorWidth.value = withSpring(activeSlot.width, BENTO_SPRING_SNAPPY);
    indicatorOpacity.value = withTiming(1, { duration: 150 });
  }, [
    activeSlot,
    reducedMotion,
    indicatorX,
    indicatorWidth,
    indicatorOpacity,
  ]);

  const slidingPillStyle = useAnimatedStyle(() => ({
    opacity: indicatorOpacity.value,
    width: indicatorWidth.value,
    transform: [{ translateX: indicatorX.value }],
  }));

  const plusAnimStyle = useAnimatedStyle(() => ({
    transform: [{ scale: plusScale.value }],
  }));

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
      plusScale.value = withSpring(0.9, BENTO_SPRING_SNAPPY);
    }
  };

  const handlePlusPressOut = () => {
    if (!reducedMotion) {
      plusScale.value = withSpring(1, BENTO_SPRING_SNAPPY);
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

    const onPress = () => {
      const event = emitter.emit({
        type: 'tabPress',
        target: route.key,
        canPreventDefault: true,
      });

      if (!isFocused && !event.defaultPrevented) {
        hapticSelection();
        navigateToTab(route.key);
      }
    };

    const tintColor = isFocused ? colors.brandPrimary : colors.textSecondary;
    const strokeWidth = isFocused ? 2.4 : 1.9;
    const label =
      typeof options.title === 'string' ? options.title : route.name;

    let icon: React.ReactNode;
    switch (routeName) {
      case 'index':
        icon = <Flame size={22} color={tintColor} strokeWidth={strokeWidth} />;
        break;
      case 'trends':
        icon = (
          <BarChart2 size={22} color={tintColor} strokeWidth={strokeWidth} />
        );
        break;
      case 'favorites':
        icon = <Heart size={22} color={tintColor} strokeWidth={strokeWidth} />;
        break;
      case 'settings':
        icon = (
          <Settings size={22} color={tintColor} strokeWidth={strokeWidth} />
        );
        break;
      default:
        icon = <Flame size={22} color={tintColor} strokeWidth={strokeWidth} />;
    }

    return (
      <Pressable
        key={route.key}
        onLayout={(e) => handleTabLayout(routeName, e)}
        accessibilityRole="button"
        accessibilityState={isFocused ? { selected: true } : {}}
        accessibilityLabel={options.tabBarAccessibilityLabel ?? label}
        onPress={onPress}
        style={({ pressed }) => [
          styles.tabItem,
          isFocused &&
            !activeSlot && {
              backgroundColor: colors.glassActivePill,
            },
          { opacity: pressed ? 0.78 : 1 },
        ]}
      >
        {icon}
        <Text
          style={[
            styles.tabLabel,
            { color: tintColor, fontWeight: isFocused ? '800' : '600' },
          ]}
          numberOfLines={1}
        >
          {label}
        </Text>
      </Pressable>
    );
  };

  const bottomOffset = Math.max(insets.bottom, 10) + 6;
  const useNativeBlur = Platform.OS === 'ios';

  return (
    <View
      pointerEvents="box-none"
      style={[styles.floatingWrapper, { bottom: bottomOffset }]}
    >
      <View
        style={[
          styles.shadowFrame,
          { shadowColor: colors.glassShadow },
        ]}
      >
        <View
          style={[
            StyleSheet.absoluteFill,
            styles.capsuleBg,
            {
              borderColor: colors.glassBorder,
              backgroundColor: useNativeBlur
                ? 'transparent'
                : colors.tabBarGlass,
            },
          ]}
        >
          {useNativeBlur && (
            <>
              <BlurView
                intensity={58}
                tint={isDark ? 'dark' : 'light'}
                style={StyleSheet.absoluteFill}
              />
              <View
                pointerEvents="none"
                style={[
                  StyleSheet.absoluteFill,
                  { backgroundColor: colors.tabBarGlass },
                ]}
              />
            </>
          )}
          <View
            pointerEvents="none"
            style={[
              styles.dockSpecularRim,
              { backgroundColor: colors.glassSpecularRim },
            ]}
          />
        </View>

        <View style={styles.tabsRow}>
          <Animated.View
            pointerEvents="none"
            style={[
              styles.slidingPill,
              {
                backgroundColor: colors.glassActivePill,
                borderColor: colors.glassBorder,
              },
              slidingPillStyle,
            ]}
          />

          {renderTabButton('index')}
          {renderTabButton('trends')}

          <View style={styles.centerSlot}>
            <Animated.View style={plusAnimStyle}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('tabs.capture')}
                onPressIn={handlePlusPressIn}
                onPressOut={handlePlusPressOut}
                onPress={() => {
                  hapticMedium();
                  router.push('/capture' as never);
                }}
                style={[
                  styles.captureButtonShadow,
                  { shadowColor: colors.brandPrimary },
                ]}
              >
                <LinearGradient
                  colors={[colors.brandPrimary, colors.brandSecondary]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.captureButton}
                >
                  <Plus
                    size={28}
                    color={colors.textInverse}
                    strokeWidth={2.8}
                  />
                </LinearGradient>
              </Pressable>
            </Animated.View>
          </View>

          {renderTabButton('favorites')}
          {renderTabButton('settings')}
        </View>
      </View>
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
    left: 12,
    right: 12,
    zIndex: 50,
  },
  shadowFrame: {
    borderRadius: RADII.pill,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 1,
    shadowRadius: 24,
    elevation: 10,
  },
  capsuleBg: {
    borderRadius: RADII.pill,
    borderWidth: 1,
    overflow: 'hidden',
  },
  dockSpecularRim: {
    position: 'absolute',
    top: 0,
    left: 20,
    right: 20,
    height: 1,
    opacity: 0.85,
  },
  tabsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 7,
    paddingHorizontal: 8,
    gap: 2,
    position: 'relative',
  },
  slidingPill: {
    position: 'absolute',
    top: 7,
    bottom: 7,
    left: 0,
    borderRadius: RADII.pill,
    borderWidth: 0.5,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 7,
    borderRadius: RADII.pill,
    gap: 3,
    zIndex: 2,
  },
  tabLabel: {
    fontSize: 11.5,
    letterSpacing: -0.1,
  },
  centerSlot: {
    width: 68,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 3,
  },
  captureButtonShadow: {
    marginTop: -14,
    borderRadius: RADII.pill,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.38,
    shadowRadius: 14,
    elevation: 8,
  },
  captureButton: {
    width: 56,
    height: 56,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
