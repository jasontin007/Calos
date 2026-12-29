import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useTranslation } from 'react-i18next';
import {
  ChevronDown,
  ChevronUp,
  ExternalLink,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react-native';
import {
  PRIVACY_CONTACT_EMAIL,
  isAppDisclosedAiProviderRouteId,
  type VerifiedAiProviderRouteId,
} from '@calos/shared';
import { hapticLight, hapticMedium, hapticSelection } from '../services/haptics';
import { openPublicPrivacyPolicy } from '../services/privacy-links';
import { useTheme } from '../theme/ThemeProvider';
import { RADII, SPACING } from '../theme/tokens';
import { GlassCard } from './GlassCard';

export interface AiConsentModalProps {
  visible: boolean;
  /** Localized verified provider label, or null when not verified/configured. */
  providerName: string | null;
  /** Optional provider route ID; when supplied, must have verified app-side disclosure. */
  providerRouteId?: VerifiedAiProviderRouteId | null;
  /** Must be true (verified backend + app-disclosed route + verified account terms) to enable Agree. */
  isVerifiedConfig: boolean;
  /** Optional external submitting lock (e.g. while awaiting SQLite write). */
  isSubmitting?: boolean;
  onAgree: () => void | Promise<void>;
  onManual: () => void;
  onDismiss?: () => void;
}

export function AiConsentModal({
  visible,
  providerName,
  providerRouteId,
  isVerifiedConfig,
  isSubmitting = false,
  onAgree,
  onManual,
  onDismiss,
}: AiConsentModalProps) {
  const { colors } = useTheme();
  const { t } = useTranslation();
  const [showDetails, setShowDetails] = useState(false);
  const [internalBusy, setInternalBusy] = useState(false);
  const agreeLockRef = useRef(false);

  useEffect(() => {
    if (!visible) {
      setShowDetails(false);
      setInternalBusy(false);
      agreeLockRef.current = false;
    }
  }, [visible]);

  const routeHasVerifiedDisclosure =
    providerRouteId === undefined
      ? true
      : isAppDisclosedAiProviderRouteId(providerRouteId);
  const canConsent = Boolean(
    isVerifiedConfig &&
      routeHasVerifiedDisclosure &&
      providerName &&
      providerName.trim().length > 0
  );
  const busy = isSubmitting || internalBusy;
  const agreeDisabled = !canConsent || busy;

  const handleAgreePress = () => {
    if (agreeDisabled || agreeLockRef.current) {
      return;
    }
    agreeLockRef.current = true;
    setInternalBusy(true);
    hapticMedium();
    Promise.resolve(onAgree())
      .catch(() => {
        // Prevent unhandled rejections if a caller throws unexpectedly.
      })
      .finally(() => {
        agreeLockRef.current = false;
        setInternalBusy(false);
      });
  };

  const handleManualPress = () => {
    agreeLockRef.current = false;
    setInternalBusy(false);
    hapticSelection();
    onManual();
  };

  const handleDismissPress = () => {
    agreeLockRef.current = false;
    setInternalBusy(false);
    hapticLight();
    if (onDismiss) {
      onDismiss();
    } else {
      onManual();
    }
  };

  const handleOpenPrivacyPolicy = async () => {
    hapticLight();
    const opened = await openPublicPrivacyPolicy();
    if (!opened) {
      Alert.alert(
        t('consent.privacyPolicyLink'),
        t('consent.privacyPolicyOpenFailed')
      );
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      presentationStyle="overFullScreen"
      statusBarTranslucent
      onRequestClose={handleDismissPress}
    >
      <View style={styles.backdrop}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={handleDismissPress}
        />
        <View style={styles.cardWrap}>
          <GlassCard strong blurOnAndroid radius={RADII.xxl} contentStyle={styles.card}>
            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.scrollBody}
            >
              <View style={styles.headerRow}>
                <View
                  style={[
                    styles.iconBadge,
                    {
                      backgroundColor: canConsent
                        ? colors.brandPrimarySoft
                        : colors.glassInner,
                    },
                  ]}
                >
                  {canConsent ? (
                    <ShieldCheck size={22} color={colors.brandPrimary} />
                  ) : (
                    <ShieldAlert size={22} color={colors.statusWarning} />
                  )}
                </View>
                <Text style={[styles.title, { color: colors.textPrimary }]}>
                  {t('consent.title')}
                </Text>
              </View>

              <Text style={[styles.bodyText, { color: colors.textSecondary }]}>
                {canConsent
                  ? t('consent.bodyWithProvider', { provider: providerName!.trim() })
                  : t('consent.bodyUnknownProvider')}
              </Text>

              {showDetails && (
                <View
                  style={[
                    styles.detailsBox,
                    {
                      backgroundColor: colors.glassInner,
                      borderColor: colors.glassBorder,
                    },
                  ]}
                >
                  <Text style={[styles.detailsTitle, { color: colors.textPrimary }]}>
                    {t('consent.detailsTitle')}
                  </Text>
                  <Text style={[styles.detailItem, { color: colors.textSecondary }]}>
                    • {t('consent.detailPurpose')}
                  </Text>
                  <Text style={[styles.detailItem, { color: colors.textSecondary }]}>
                    • {t('consent.detailData')}
                  </Text>
                  <Text style={[styles.detailItem, { color: colors.textSecondary }]}>
                    • {t('consent.detailRefineData')}
                  </Text>
                  <Text style={[styles.detailItem, { color: colors.textSecondary }]}>
                    •{' '}
                    {canConsent
                      ? t('consent.detailProviderKnown', {
                          provider: providerName!.trim(),
                        })
                      : t('consent.detailProviderUnknown')}
                  </Text>
                  <Text
                    style={[
                      styles.detailItem,
                      {
                        color: canConsent
                          ? colors.textSecondary
                          : colors.statusWarning,
                      },
                    ]}
                  >
                    •{' '}
                    {canConsent
                      ? t('consent.detailRetentionVerified')
                      : t('consent.detailUnverifiedTerms')}
                  </Text>
                  <Text style={[styles.detailItem, { color: colors.textSecondary }]}>
                    • {t('consent.detailLocalManual')}
                  </Text>
                  <Text style={[styles.detailItem, { color: colors.textSecondary }]}>
                    • {t('consent.contactEmailLabel', { email: PRIVACY_CONTACT_EMAIL })}
                  </Text>
                </View>
              )}

              <View style={styles.actionsCol}>
                <Pressable
                  disabled={agreeDisabled}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: agreeDisabled, busy }}
                  accessibilityLabel={t('consent.agreeAndAnalyze')}
                  onPress={handleAgreePress}
                  style={({ pressed }) => [
                    styles.primaryBtnWrap,
                    {
                      opacity: agreeDisabled ? 0.45 : pressed ? 0.9 : 1,
                    },
                  ]}
                >
                  {canConsent ? (
                    <LinearGradient
                      colors={[colors.brandPrimary, colors.brandSecondary]}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 1 }}
                      style={styles.primaryBtn}
                    >
                      {busy ? (
                        <ActivityIndicator size="small" color={colors.textInverse} />
                      ) : (
                        <Text
                          style={[styles.primaryBtnText, { color: colors.textInverse }]}
                        >
                          {t('consent.agreeAndAnalyze')}
                        </Text>
                      )}
                    </LinearGradient>
                  ) : (
                    <View
                      style={[
                        styles.primaryBtn,
                        styles.disabledBtn,
                        {
                          backgroundColor: colors.glassInner,
                          borderColor: colors.glassBorder,
                        },
                      ]}
                    >
                      <Text
                        style={[styles.primaryBtnText, { color: colors.textSecondary }]}
                      >
                        {t('consent.agreeAndAnalyze')}
                      </Text>
                    </View>
                  )}
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('consent.manualEntry')}
                  onPress={handleManualPress}
                  style={({ pressed }) => [
                    styles.secondaryBtn,
                    {
                      backgroundColor: colors.glassInner,
                      borderColor: canConsent
                        ? colors.glassBorder
                        : colors.brandPrimary,
                      opacity: pressed ? 0.85 : 1,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.secondaryBtnText,
                      {
                        color: canConsent
                          ? colors.textPrimary
                          : colors.brandPrimary,
                      },
                    ]}
                  >
                    {t('consent.manualEntry')}
                  </Text>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    showDetails ? t('consent.hideDetails') : t('consent.viewDetails')
                  }
                  onPress={() => {
                    hapticLight();
                    setShowDetails((prev) => !prev);
                  }}
                  style={({ pressed }) => [
                    styles.tertiaryBtn,
                    { opacity: pressed ? 0.72 : 1 },
                  ]}
                >
                  <Text
                    style={[styles.tertiaryBtnText, { color: colors.brandPrimary }]}
                  >
                    {showDetails ? t('consent.hideDetails') : t('consent.viewDetails')}
                  </Text>
                  {showDetails ? (
                    <ChevronUp size={15} color={colors.brandPrimary} />
                  ) : (
                    <ChevronDown size={15} color={colors.brandPrimary} />
                  )}
                </Pressable>

                <Pressable
                  accessibilityRole="link"
                  accessibilityLabel={t('consent.privacyPolicyLink')}
                  onPress={() => {
                    void handleOpenPrivacyPolicy();
                  }}
                  style={({ pressed }) => [
                    styles.tertiaryBtn,
                    { opacity: pressed ? 0.72 : 1 },
                  ]}
                >
                  <Text
                    style={[styles.tertiaryBtnText, { color: colors.brandPrimary }]}
                  >
                    {t('consent.privacyPolicyLink')}
                  </Text>
                  <ExternalLink size={14} color={colors.brandPrimary} />
                </Pressable>
              </View>
            </ScrollView>
          </GlassCard>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.56)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.xl,
  },
  cardWrap: {
    width: '100%',
    maxWidth: 400,
    maxHeight: '86%',
  },
  card: {
    padding: SPACING.lg,
  },
  scrollBody: {
    gap: SPACING.md,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  iconBadge: {
    width: 40,
    height: 40,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    flex: 1,
    fontSize: 18,
    fontWeight: '800',
  },
  bodyText: {
    fontSize: 14,
    lineHeight: 21,
  },
  detailsBox: {
    borderRadius: RADII.lg,
    borderWidth: 1,
    padding: SPACING.md,
    gap: SPACING.xs + 2,
  },
  detailsTitle: {
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 2,
  },
  detailItem: {
    fontSize: 12,
    lineHeight: 18,
  },
  actionsCol: {
    gap: SPACING.sm,
    marginTop: SPACING.xs,
  },
  primaryBtnWrap: {
    borderRadius: RADII.pill,
    overflow: 'hidden',
  },
  primaryBtn: {
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADII.pill,
  },
  disabledBtn: {
    borderWidth: 1,
  },
  primaryBtnText: {
    fontSize: 15,
    fontWeight: '700',
  },
  secondaryBtn: {
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  secondaryBtnText: {
    fontSize: 14,
    fontWeight: '700',
  },
  tertiaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: SPACING.xs + 2,
  },
  tertiaryBtnText: {
    fontSize: 13,
    fontWeight: '600',
  },
});
