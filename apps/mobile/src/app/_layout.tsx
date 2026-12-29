import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import '../i18n';
import { setAppLocale } from '../i18n';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { GlassToastHost } from '../components/GlassToastHost';
import { openExpoDb } from '../db/client';
import { runMigrations } from '../db/migrations';
import {
  getAppMeta,
  getOrCreateDeviceId,
  getProfile,
} from '../db/repositories/profileRepo';
import { loadAiConsent } from '../services/ai-consent';
import { useAppStore } from '../store/useAppStore';
import { ThemeProvider, useTheme } from '../theme/ThemeProvider';
import { LIGHT_COLORS, RADII, SPACING } from '../theme/tokens';

function RootNavigator() {
  const { colors, isDark } = useTheme();
  const isInitialized = useAppStore((s) => s.isInitialized);
  const profile = useAppStore((s) => s.profile);
  const segments = useSegments();
  const router = useRouter();

  useEffect(() => {
    if (!isInitialized || !profile) {
      return;
    }

    const inOnboarding = segments[0] === 'onboarding';
    if (!profile.onboardingCompleted && !inOnboarding) {
      router.replace('/onboarding');
    } else if (profile.onboardingCompleted && inOnboarding) {
      router.replace('/(tabs)');
    }
  }, [isInitialized, profile, segments, router]);

  return (
    <>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.bgCanvas },
        }}
      >
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="onboarding" />
        <Stack.Screen
          name="capture"
          options={{ animation: 'slide_from_bottom' }}
        />
        <Stack.Screen
          name="review"
          options={{ animation: 'slide_from_right' }}
        />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  const { t } = useTranslation();
  const isInitialized = useAppStore((s) => s.isInitialized);
  const profile = useAppStore((s) => s.profile);
  const initialize = useAppStore((s) => s.initialize);
  const [initError, setInitError] = useState<string | null>(null);

  const bootstrap = useCallback(async () => {
    setInitError(null);
    try {
      const db = await openExpoDb();
      await runMigrations(db);
      const [loadedProfile, deviceId, apiBaseUrlOverride, aiConsent] =
        await Promise.all([
          getProfile(db),
          getOrCreateDeviceId(db),
          getAppMeta(db, 'api_base_url'),
          loadAiConsent(db),
        ]);
      await setAppLocale(loadedProfile.locale);
      initialize({
        db,
        profile: loadedProfile,
        deviceId,
        apiBaseUrlOverride,
        aiConsent,
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Initialization failed';
      setInitError(message);
    }
  }, [initialize]);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  if (initError) {
    return (
      <GestureHandlerRootView style={styles.rootFlex}>
        <SafeAreaProvider>
          <View style={styles.centerContainer}>
            <Text style={styles.errorTitle}>{t('common.error')}</Text>
            <Text style={styles.errorText}>{initError}</Text>
            <Pressable style={styles.retryButton} onPress={() => void bootstrap()}>
              <Text style={styles.retryText}>{t('common.retry')}</Text>
            </Pressable>
          </View>
        </SafeAreaProvider>
      </GestureHandlerRootView>
    );
  }

  if (!isInitialized) {
    return (
      <GestureHandlerRootView style={styles.rootFlex}>
        <SafeAreaProvider>
          <View style={styles.centerContainer}>
            <ActivityIndicator size="large" color={LIGHT_COLORS.brandPrimary} />
            <Text style={styles.loadingText}>{t('common.loading')}</Text>
          </View>
        </SafeAreaProvider>
      </GestureHandlerRootView>
    );
  }

  return (
    <GestureHandlerRootView style={styles.rootFlex}>
      <SafeAreaProvider>
        <ThemeProvider themeMode={profile?.themeMode ?? 'system'}>
          <ErrorBoundary
            title={t('common.crashTitle')}
            body={t('common.crashBody')}
            retryLabel={t('common.retry')}
          >
            <RootNavigator />
          </ErrorBoundary>
          <GlassToastHost />
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  rootFlex: {
    flex: 1,
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.xxl,
    backgroundColor: LIGHT_COLORS.bgCanvas,
    gap: SPACING.md,
  },
  loadingText: {
    fontSize: 15,
    color: LIGHT_COLORS.textSecondary,
  },
  errorTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: LIGHT_COLORS.statusOver,
  },
  errorText: {
    fontSize: 14,
    color: LIGHT_COLORS.textSecondary,
    textAlign: 'center',
  },
  retryButton: {
    marginTop: SPACING.sm,
    paddingHorizontal: SPACING.xl,
    paddingVertical: SPACING.md,
    borderRadius: RADII.md,
    backgroundColor: LIGHT_COLORS.brandPrimary,
  },
  retryText: {
    color: LIGHT_COLORS.textInverse,
    fontWeight: '600',
    fontSize: 15,
  },
});
