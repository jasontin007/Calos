import React from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Info } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../theme/ThemeProvider';
import { RADII, SPACING } from '../theme/tokens';
import { GlassCard } from './GlassCard';

export interface DisclaimerBoxProps {
  title?: string;
  body?: string;
  style?: StyleProp<ViewStyle>;
}

export function DisclaimerBox({ title, body, style }: DisclaimerBoxProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();

  const resolvedTitle = title ?? t('settings.disclaimerTitle');
  const resolvedBody = body ?? t('settings.disclaimerBody');

  return (
    <GlassCard radius={RADII.xl} style={style} contentStyle={styles.container}>
      <View style={styles.headerRow}>
        <Info size={16} color={colors.textSecondary} />
        <Text style={[styles.title, { color: colors.textPrimary }]}>
          {resolvedTitle}
        </Text>
      </View>
      <Text style={[styles.body, { color: colors.textSecondary }]}>
        {resolvedBody}
      </Text>
    </GlassCard>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: SPACING.md,
    gap: SPACING.xs,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs + 2,
  },
  title: {
    fontSize: 13,
    fontWeight: '700',
    flex: 1,
  },
  body: {
    fontSize: 12,
    lineHeight: 18,
  },
});
