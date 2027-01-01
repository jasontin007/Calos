import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { EyeOff, Heart, Plus } from 'lucide-react-native';
import type { FrequentMeal } from '../services/frequent-meals';
import { hapticMedium } from '../services/haptics';
import {
  checkThumbnailExists,
  resolveThumbnailUri,
} from '../services/image-service';
import { useTheme } from '../theme/ThemeProvider';
import {
  RADII,
  SPACING,
  TYPOGRAPHY,
  tabularNums,
} from '../theme/tokens';
import { LiquidGlassSurface } from './LiquidGlassSurface';
import { MealCategoryIcon } from './MealCategoryIcon';

export interface FrequentMealsRowProps {
  cards: FrequentMeal[];
  /** False until the first load finishes: render nothing, no empty flash. */
  loaded: boolean;
  todayKey: string;
  yesterdayKey: string;
  locale: string;
  /** Card keys currently logging: that card is locked against re-taps. */
  loggingKeys: ReadonlySet<string>;
  onLog: (card: FrequentMeal) => void;
  onAddFavorite: (card: FrequentMeal) => void;
  onHide: (card: FrequentMeal) => void;
}

function formatLastDateLabel(
  card: FrequentMeal,
  todayKey: string,
  yesterdayKey: string,
  locale: string,
  t: (key: string, options?: Record<string, unknown>) => string
): string {
  if (card.lastDateKey === todayKey) {
    return t('frequent.lastToday');
  }
  if (card.lastDateKey === yesterdayKey) {
    return t('frequent.lastYesterday');
  }
  const parts = card.lastDateKey.split('-').map((n) => Number.parseInt(n, 10));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return t('frequent.lastDate', { date: card.lastDateKey });
  }
  const [y, m, d] = parts;
  const date =
    locale.startsWith('zh')
      ? `${m}月${d}日`
      : `${new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', {
          month: 'short',
          timeZone: 'UTC',
        })} ${d}`;
  return t('frequent.lastDate', { date });
}

function FrequentThumbnail({ card }: { card: FrequentMeal }) {
  const { colors } = useTheme();
  const uri = resolveThumbnailUri(card.photoLocalUri);
  const [valid, setValid] = useState(Boolean(uri));

  useEffect(() => {
    let cancelled = false;
    if (!card.photoLocalUri || !uri) {
      setValid(false);
      return;
    }
    setValid(true);
    void checkThumbnailExists(card.photoLocalUri).then((exists) => {
      if (!cancelled) {
        setValid(exists);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [card.photoLocalUri, uri]);

  return (
    <View
      style={[
        styles.thumbBox,
        {
          backgroundColor: colors.bgSubtle,
        },
      ]}
    >
      {valid && uri ? (
        <Image
          source={{ uri }}
          style={styles.thumbImg}
          resizeMode="cover"
          onError={() => setValid(false)}
        />
      ) : (
        <MealCategoryIcon
          title={card.title}
          size={17}
          color={colors.textSecondary}
        />
      )}
    </View>
  );
}

/**
 * Frequent row under the calorie ring: auto-detected meals eaten
 * >= 2 times in 90 days, one tap to log again (no photo, no AI
 * quota). Long-press opens a centered fade menu — add to favorites
 * (hidden when the latest meal already is one), hide the card, or
 * cancel. Solid cards on theme tokens, like the meal list.
 */
export function FrequentMealsRow({
  cards,
  loaded,
  todayKey,
  yesterdayKey,
  locale,
  loggingKeys,
  onLog,
  onAddFavorite,
  onHide,
}: FrequentMealsRowProps) {
  const { colors } = useTheme();
  const { t } = useTranslation();
  const [menuCard, setMenuCard] = useState<FrequentMeal | null>(null);

  // Approved subtraction #1: hide Frequent section completely until >= 2 logs exist.
  if (!loaded || cards.length === 0) {
    return null;
  }

  const lastLabel = (card: FrequentMeal) =>
    formatLastDateLabel(card, todayKey, yesterdayKey, locale, t);

  return (
    <View style={styles.section}>
      <View style={styles.headerRow}>
        <Text style={[TYPOGRAPHY.sectionTitle, { color: colors.textPrimary }]}>
          {t('frequent.title')}
        </Text>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.cardsRow}
      >
          {cards.map((card) => {
            const logging = loggingKeys.has(card.key);
            return (
              <Pressable
                key={card.key}
                disabled={logging}
                onPress={() => onLog(card)}
                onLongPress={() => {
                  hapticMedium();
                  setMenuCard(card);
                }}
                accessibilityRole="button"
                accessibilityLabel={`${card.title} ${Math.round(card.totalCalories)} ${t('common.kcal')} ${t('frequent.logNow')}`}
                style={({ pressed }) => [
                  styles.card,
                  {
                    backgroundColor: colors.bgSurface,
                    borderColor: colors.borderSubtle,
                    opacity: logging ? 0.6 : pressed ? 0.9 : 1,
                    transform: [{ scale: pressed && !logging ? 0.97 : 1 }],
                  },
                ]}
              >
                <FrequentThumbnail card={card} />
                <View style={styles.cardMetaCol}>
                  <Text
                    numberOfLines={1}
                    style={[styles.cardName, { color: colors.textPrimary }]}
                  >
                    {card.title}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.cardSub,
                      tabularNums(),
                      { color: colors.textSecondary },
                    ]}
                  >
                    {Math.round(card.totalCalories).toLocaleString()}{' '}
                    {t('common.kcal')} ·{' '}
                    {t('frequent.timesCount', { count: card.count })}
                  </Text>
                </View>
                <View
                  style={[
                    styles.quickPlusBtn,
                    { backgroundColor: colors.bgSubtle },
                  ]}
                >
                  {logging ? (
                    <ActivityIndicator
                      size="small"
                      color={colors.textPrimary}
                    />
                  ) : (
                    <Plus size={16} color={colors.textPrimary} />
                  )}
                </View>
              </Pressable>
            );
          })}
        </ScrollView>

      {menuCard && (
        <Modal
          transparent
          animationType="fade"
          presentationStyle="overFullScreen"
          statusBarTranslucent
          onRequestClose={() => setMenuCard(null)}
        >
          <Pressable style={styles.backdrop} onPress={() => setMenuCard(null)}>
            <Pressable
              style={styles.menuCardWrap}
              onPress={() => {}}
            >
              <LiquidGlassSurface
                radius={RADII.xl}
                fallbackBg={colors.bgSurface}
                fallbackBorder={colors.glassBorder}
                contentStyle={styles.menuCard}
              >
              <Text
                numberOfLines={2}
                style={[styles.menuTitle, { color: colors.textPrimary }]}
              >
                {menuCard.title}
              </Text>
              <Text
                style={[
                  styles.menuMeta,
                  tabularNums(),
                  { color: colors.textSecondary },
                ]}
              >
                {Math.round(menuCard.totalCalories)} {t('common.kcal')} ·{' '}
                {t('frequent.timesCount', { count: menuCard.count })} ·{' '}
                {lastLabel(menuCard)}
              </Text>

              {!menuCard.isFavorite && (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    const card = menuCard;
                    setMenuCard(null);
                    onAddFavorite(card);
                  }}
                  style={({ pressed }) => [
                    styles.menuOption,
                    {
                      backgroundColor: colors.bgSubtle,
                      borderColor: colors.borderSubtle,
                      opacity: pressed ? 0.8 : 1,
                    },
                  ]}
                >
                  <Heart size={18} color={colors.statusOver} />
                  <View style={styles.menuOptionTextCol}>
                    <Text
                      style={[
                        styles.menuOptionTitle,
                        { color: colors.textPrimary },
                      ]}
                    >
                      {t('frequent.addFavorite')}
                    </Text>
                    <Text
                      style={[
                        styles.menuOptionHint,
                        { color: colors.textSecondary },
                      ]}
                    >
                      {t('frequent.addFavoriteHint')}
                    </Text>
                  </View>
                </Pressable>
              )}

              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  const card = menuCard;
                  setMenuCard(null);
                  onHide(card);
                }}
                style={({ pressed }) => [
                  styles.menuOption,
                  {
                    backgroundColor: colors.bgSubtle,
                    borderColor: colors.borderSubtle,
                    opacity: pressed ? 0.8 : 1,
                  },
                ]}
              >
                <EyeOff size={18} color={colors.statusOver} />
                <View style={styles.menuOptionTextCol}>
                  <Text
                    style={[
                      styles.menuOptionTitle,
                      { color: colors.statusOver },
                    ]}
                  >
                    {t('frequent.hideCard')}
                  </Text>
                  <Text
                    style={[
                      styles.menuOptionHint,
                      { color: colors.textSecondary },
                    ]}
                  >
                    {t('frequent.hideCardHint')}
                  </Text>
                </View>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                onPress={() => setMenuCard(null)}
                style={({ pressed }) => [
                  styles.menuCancel,
                  {
                    backgroundColor: colors.bgSubtle,
                    borderColor: colors.borderSubtle,
                    opacity: pressed ? 0.8 : 1,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.menuCancelText,
                    { color: colors.textSecondary },
                  ]}
                >
                  {t('common.cancel')}
                </Text>
              </Pressable>
              </LiquidGlassSurface>
            </Pressable>
          </Pressable>
        </Modal>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: 8,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 3,
  },
  cardsRow: {
    gap: 10,
    paddingBottom: 2,
  },
  card: {
    minWidth: 208,
    maxWidth: 248,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 16,
    padding: 10,
  },
  thumbBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    flexShrink: 0,
  },
  thumbImg: {
    width: '100%',
    height: '100%',
  },
  cardMetaCol: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  cardName: {
    fontSize: 13.5,
    fontWeight: '600',
    lineHeight: 18,
  },
  cardSub: {
    fontSize: 11.5,
    fontWeight: '500',
    lineHeight: 15,
  },
  quickPlusBtn: {
    width: 34,
    height: 34,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  emptyCard: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: RADII.lg,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.lg,
    alignItems: 'center',
    gap: 6,
  },
  emptyEmoji: {
    fontSize: 28,
  },
  emptyText: {
    fontSize: 12.5,
    lineHeight: 18,
    textAlign: 'center',
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.xl,
  },
  menuCardWrap: {
    width: '100%',
    maxWidth: 360,
    alignSelf: 'center',
  },
  menuCard: {
    padding: SPACING.lg,
    gap: SPACING.sm,
  },
  menuTitle: {
    fontSize: 16,
    fontWeight: '800',
  },
  menuMeta: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: SPACING.xs,
  },
  menuOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    borderWidth: 1,
    borderRadius: 13,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  menuOptionTextCol: {
    flex: 1,
    gap: 2,
  },
  menuOptionTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  menuOptionHint: {
    fontSize: 11,
    lineHeight: 15,
  },
  menuCancel: {
    borderWidth: 1,
    borderRadius: 13,
    paddingVertical: 12,
    alignItems: 'center',
  },
  menuCancelText: {
    fontSize: 14,
    fontWeight: '700',
  },
});
