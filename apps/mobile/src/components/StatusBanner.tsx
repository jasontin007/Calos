import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  AlertTriangle,
  Ban,
  CameraOff,
  Clock,
  PenLine,
  RefreshCw,
  WifiOff,
} from 'lucide-react-native';
import { hapticLight } from '../services/haptics';
import { useTheme } from '../theme/ThemeProvider';
import { RADII, SPACING } from '../theme/tokens';
import { BentoEntrance } from './BentoEntrance';
import { GlassCard } from './GlassCard';

export type StatusBannerKind =
  | 'not_food'
  | 'unclear'
  | 'label_unclear'
  | 'offline'
  | 'timeout'
  | 'quota_exceeded'
  | 'global_quota_exceeded'
  | 'consent_mismatch'
  | 'rate_limited'
  | 'payload_too_large'
  | 'server_error';

export interface StatusBannerProps {
  kind: StatusBannerKind;
  detail?: string | null;
  onRetry?: () => void;
  canRetry?: boolean;
  onManualFallback?: () => void;
  manualLabel?: string;
  onDismiss?: () => void;
}

export function StatusBanner({
  kind,
  detail,
  onRetry,
  canRetry = true,
  onManualFallback,
  manualLabel,
  onDismiss,
}: StatusBannerProps) {
  const { colors, isDark } = useTheme();
  const { t } = useTranslation();

  const isQuotaError =
    kind === 'quota_exceeded' ||
    kind === 'global_quota_exceeded' ||
    kind === 'consent_mismatch';
  // Never show an ineffective retry button once quota is exhausted or consent mismatched.
  const showRetry = Boolean(onRetry) && canRetry && !isQuotaError;

  const isWarning =
    kind === 'unclear' || kind === 'label_unclear' || kind === 'rate_limited';
  const glassTint = isWarning
    ? isDark
      ? 'rgba(251, 191, 36, 0.14)'
      : 'rgba(254, 243, 199, 0.78)'
    : isDark
      ? 'rgba(251, 113, 133, 0.16)'
      : 'rgba(255, 228, 230, 0.80)';
  const accentColor = isWarning ? colors.statusWarning : colors.statusOver;

  let messageKey = 'capture.errors.serverError';
  let IconComponent = AlertCircle;

  switch (kind) {
    case 'not_food':
      messageKey = 'capture.errors.notFood';
      IconComponent = CameraOff;
      break;
    case 'unclear':
      messageKey = 'capture.errors.unclear';
      IconComponent = AlertTriangle;
      break;
    case 'label_unclear':
      messageKey = 'capture.errors.labelUnclear';
      IconComponent = AlertTriangle;
      break;
    case 'offline':
      messageKey = 'capture.errors.offline';
      IconComponent = WifiOff;
      break;
    case 'timeout':
      messageKey = 'capture.errors.timeout';
      IconComponent = Clock;
      break;
    case 'quota_exceeded':
      messageKey = 'capture.errors.quotaExceeded';
      IconComponent = Ban;
      break;
    case 'global_quota_exceeded':
      messageKey = 'capture.errors.globalQuotaExceeded';
      IconComponent = Ban;
      break;
    case 'consent_mismatch':
      messageKey = 'consent.mismatchError';
      IconComponent = Ban;
      break;
    case 'rate_limited':
      messageKey = 'capture.errors.rateLimited';
      IconComponent = Clock;
      break;
    case 'payload_too_large':
      messageKey = 'capture.errors.payloadTooLarge';
      IconComponent = AlertTriangle;
      break;
    case 'server_error':
      messageKey = 'capture.errors.serverError';
      IconComponent = AlertCircle;
      break;
  }

  return (
    <BentoEntrance index={0}>
      <GlassCard
        radius={RADII.xl}
        style={{ borderColor: accentColor }}
        contentStyle={styles.banner}
      >
        <View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { backgroundColor: glassTint }]}
        />
        <View style={styles.topRow}>
          <IconComponent size={20} color={accentColor} style={styles.icon} />
          <View style={styles.textCol}>
            <Text style={[styles.messageText, { color: colors.textPrimary }]}>
              {t(messageKey)}
            </Text>
            {detail ? (
              <Text style={[styles.detailText, { color: colors.textSecondary }]}>
                {detail}
              </Text>
            ) : null}
          </View>
        </View>

        {(onManualFallback || showRetry || onDismiss) && (
          <View style={styles.actionsRow}>
            {onManualFallback && (
              <Pressable
                onPress={() => {
                  hapticLight();
                  onManualFallback();
                }}
                accessibilityRole="button"
                accessibilityLabel={manualLabel ?? t('capture.manualFallback')}
                style={({ pressed }) => [
                  styles.retryBtn,
                  {
                    backgroundColor: colors.brandPrimary,
                    opacity: pressed ? 0.85 : 1,
                    transform: [{ scale: pressed ? 0.96 : 1 }],
                  },
                ]}
              >
                <PenLine size={14} color={colors.textInverse} />
                <Text style={[styles.retryText, { color: colors.textInverse }]}>
                  {manualLabel ?? t('capture.manualFallback')}
                </Text>
              </Pressable>
            )}
            {showRetry && onRetry && (
              <Pressable
                onPress={() => {
                  hapticLight();
                  onRetry();
                }}
                style={({ pressed }) => [
                  styles.retryBtn,
                  {
                    backgroundColor: accentColor,
                    opacity: pressed ? 0.85 : 1,
                    transform: [{ scale: pressed ? 0.96 : 1 }],
                  },
                ]}
              >
                <RefreshCw size={14} color={colors.textInverse} />
                <Text style={[styles.retryText, { color: colors.textInverse }]}>
                  {t('common.retry')}
                </Text>
              </Pressable>
            )}
            {onDismiss && (
              <Pressable
                onPress={() => {
                  hapticLight();
                  onDismiss();
                }}
                style={({ pressed }) => [
                  styles.dismissBtn,
                  {
                    backgroundColor: colors.glassInner,
                    borderColor: colors.glassBorder,
                    opacity: pressed ? 0.78 : 1,
                    transform: [{ scale: pressed ? 0.96 : 1 }],
                  },
                ]}
              >
                <Text
                  style={[styles.dismissText, { color: colors.textSecondary }]}
                >
                  {t('common.cancel')}
                </Text>
              </Pressable>
            )}
          </View>
        )}
      </GlassCard>
    </BentoEntrance>
  );
}

const styles = StyleSheet.create({
  banner: {
    padding: SPACING.md,
    gap: SPACING.sm,
    overflow: 'hidden',
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.sm,
  },
  icon: {
    marginTop: 2,
  },
  textCol: {
    flex: 1,
    gap: 2,
  },
  messageText: {
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 19,
  },
  detailText: {
    fontSize: 12,
    lineHeight: 16,
  },
  actionsRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: SPACING.sm,
  },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: SPACING.md + 2,
    paddingVertical: SPACING.xs + 3,
    borderRadius: RADII.pill,
  },
  retryText: {
    fontSize: 13,
    fontWeight: '700',
  },
  dismissBtn: {
    paddingHorizontal: SPACING.md + 2,
    paddingVertical: SPACING.xs + 3,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  dismissText: {
    fontSize: 13,
    fontWeight: '600',
  },
});
