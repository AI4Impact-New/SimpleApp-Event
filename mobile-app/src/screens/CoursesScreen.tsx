// Courses Screen – list of courses, tap to open detail
import React from 'react';
import {
  View,
  Text,
  FlatList,
  StyleSheet,
  Pressable,
  ActivityIndicator,
  RefreshControl,
  Platform,
} from 'react-native';
import { SafeAreaView } from '@/components/SafeAreaView';
import { Ionicons } from '@expo/vector-icons';
import { useCourses } from '@/hooks/useCourses';
import { useBillingCatalog } from '@/hooks/useBilling';
import { apiErrorMessage } from '@/services/apiErrors';
import { formatPaise } from '@/utils/money';
import { Course } from '@/types/course';
import { colors, spacing, borderRadius, fonts, palette } from '@/theme/colors';
import { useWebLayout } from '@/hooks/useWebLayout';
import { WebHero } from '@/components/web/WebHero';
import { WebCatalogue } from '@/components/web/WebCatalogue';
import { isWeb as IS_WEB } from '@/hooks/useWebLayout';

interface CoursesScreenProps {
  onCoursePress: (course: Course) => void;
}

const cardShadow = Platform.select({
  ios: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
  },
  android: {
    elevation: 3,
  },
});

export function CoursesScreen(props: CoursesScreenProps) {
  // Browser portal: design's catalogue (filter chips + course cards).
  if (IS_WEB) return <WebCatalogue onCoursePress={props.onCoursePress} />;
  return <NativeCourses {...props} />;
}

function NativeCourses({ onCoursePress }: CoursesScreenProps) {
  const { data: courses, isLoading, error, refetch, isRefetching } = useCourses();
  const list = Array.isArray(courses) ? courses : [];
  // Prices are optional decoration on the list; the detail page shows a retry if the catalog fails.
  const { data: prices } = useBillingCatalog();
  const { isWeb, wide } = useWebLayout();
  const columns = wide ? 3 : 1;

  const renderCourse = ({ item }: { item: Course }) => (wide ? renderGridCourse(item) : (
    <Pressable
      style={({ pressed }) => [styles.card, pressed && { opacity: 0.65 }]}
      onPress={() => onCoursePress(item)}
    >
      <View style={styles.cardIcon}>
        <Ionicons name="book-outline" size={26} color={colors.primary} />
      </View>
      <View style={styles.cardContent}>
        <Text style={styles.title} numberOfLines={2}>{item.title}</Text>
        {item.short_description ? (
          <Text style={styles.description} numberOfLines={2}>{item.short_description}</Text>
        ) : null}
        {(() => {
          const price = prices?.find((p) => p.id === item.id);
          if (!price || price.marked_price_paise <= 0) return null;
          return (
            <View style={styles.priceRow}>
              <Text style={styles.priceTotal}>{formatPaise(price.total_paise)}</Text>
              {price.discount_paise > 0 ? (
                <>
                  <Text style={styles.priceMarked}>{formatPaise(price.marked_price_paise)}</Text>
                  <Text style={styles.priceDiscount}>{Number(price.discount_percentage)}% off</Text>
                </>
              ) : null}
              {(price.tax_paise ?? 0) > 0 ? (
                <Text style={{ fontSize: 12, color: colors.textMuted }}>
                  incl. {Number(price.tax_percentage ?? (price.tax_bps ?? 1800) / 100)}% GST
                </Text>
              ) : null}
            </View>
          );
        })()}
        {item.learning_access ? (
          <View style={styles.enrolledBadge}>
            <Ionicons name="checkmark-circle" size={14} color={colors.success} />
            <Text style={styles.enrolledText}>Enrolled</Text>
          </View>
        ) : null}
      </View>
      <View style={styles.chevronWrap}>
        <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
      </View>
    </Pressable>
  ));

  // Desktop browsers: catalog cards in a three-column grid.
  const renderGridCourse = (item: Course) => {
    const price = prices?.find((p) => p.id === item.id);
    return (
      <Pressable style={({ pressed }) => [styles.gridCard, pressed && { opacity: 0.8 }]} onPress={() => onCoursePress(item)}>
        <View style={styles.gridTop}>
          <View style={styles.cardIconSmall}>
            <Ionicons name="book-outline" size={20} color={colors.primary} />
          </View>
          {item.learning_access ? (
            <View style={[styles.enrolledBadge, { marginTop: 0 }]}>
              <Ionicons name="checkmark-circle" size={14} color={colors.success} />
              <Text style={styles.enrolledText}>Enrolled</Text>
            </View>
          ) : null}
        </View>
        <Text style={styles.gridTitle} numberOfLines={2}>{item.title}</Text>
        {item.short_description ? (
          <Text style={styles.description} numberOfLines={3}>{item.short_description}</Text>
        ) : null}
        <View style={{ flex: 1 }} />
        <View style={styles.gridFooter}>
          {price && price.marked_price_paise > 0 ? (
            <View style={[styles.priceRow, { marginTop: 0, flex: 1 }]}>
              <Text style={styles.priceTotal}>{formatPaise(price.total_paise)}</Text>
              {price.discount_paise > 0 ? (
                <Text style={styles.priceMarked}>{formatPaise(price.marked_price_paise)}</Text>
              ) : null}
              {(price.tax_paise ?? 0) > 0 ? (
                <Text style={{ fontSize: 11, color: colors.textMuted }}>
                  incl. {Number(price.tax_percentage ?? (price.tax_bps ?? 1800) / 100)}% GST
                </Text>
              ) : null}
            </View>
          ) : (
            <View style={{ flex: 1 }} />
          )}
          <View style={styles.gridCta}>
            <Text style={styles.gridCtaText}>View course</Text>
            <Ionicons name="arrow-forward" size={14} color={colors.text} />
          </View>
        </View>
      </Pressable>
    );
  };

  const webHero = (inList: boolean) => (
    <View style={[styles.webHeroWrap, inList && styles.webHeroInList]}>
      <WebHero
        eyebrow="Course catalog"
        title="Career tracks built for industry"
        lead="Browse AI4Impact programs, compare fees and enrol in the track that fits your goals."
      />
    </View>
  );

  return (
    <SafeAreaView style={styles.container}>
      {isWeb ? (
        // The hero scrolls with the list once courses load.
        isLoading || error || list.length === 0 ? webHero(false) : null
      ) : (
        <View style={styles.header}>
          <Text style={styles.greeting}>Courses</Text>
          <Text style={styles.subtitle}>Browse AI4Impact programs</Text>
        </View>
      )}

      {isLoading ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={styles.loadingText}>Loading courses...</Text>
        </View>
      ) : error ? (
        <View style={styles.errorContainer}>
          <Ionicons name="cloud-offline-outline" size={40} color={colors.textMuted} />
          <Text style={styles.errorText}>{apiErrorMessage(error, 'Failed to load courses.')}</Text>
          <Pressable style={({ pressed }) => [styles.retryBtn, pressed && { opacity: 0.75 }]} onPress={() => refetch()}>
            <Text style={styles.retryText}>Retry</Text>
          </Pressable>
        </View>
      ) : list.length === 0 ? (
        <View style={styles.emptyContainer}>
          <View style={styles.emptyIconWrap}>
            <Ionicons name="book-outline" size={48} color={colors.textMuted} />
          </View>
          <Text style={styles.emptyTitle}>No courses yet</Text>
          <Text style={styles.emptyMessage}>Published courses will appear here.</Text>
        </View>
      ) : (
        <FlatList
          // numColumns cannot change on a mounted list; remount when the window crosses the breakpoint.
          key={`cols-${columns}`}
          data={list}
          renderItem={renderCourse}
          keyExtractor={(item) => item.id}
          numColumns={columns}
          columnWrapperStyle={columns > 1 ? styles.gridRow : undefined}
          ListHeaderComponent={isWeb ? webHero(true) : null}
          contentContainerStyle={styles.list}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={isRefetching}
              onRefresh={() => refetch()}
              tintColor={colors.primary}
              colors={[colors.primary]}
            />
          }
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.xl,
    paddingBottom: spacing.lg,
  },
  greeting: {
    fontSize: 26,
    fontWeight: '700',
    color: colors.text,
    letterSpacing: -0.5,
  },
  subtitle: {
    fontSize: 15,
    color: colors.textSecondary,
    marginTop: spacing.xs,
    lineHeight: 22,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: spacing.lg,
  },
  loadingText: {
    fontSize: 15,
    color: colors.textSecondary,
  },
  errorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.xxl,
  },
  errorText: {
    fontSize: 15,
    color: colors.error,
    textAlign: 'center',
    marginTop: spacing.md,
  },
  retryBtn: {
    marginTop: spacing.lg,
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
    borderRadius: borderRadius.lg,
  },
  retryText: {
    color: colors.white,
    fontSize: 15,
    fontWeight: '600',
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
    flexWrap: 'wrap',
    marginTop: spacing.xs,
  },
  priceTotal: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.text,
  },
  priceMarked: {
    fontSize: 13,
    color: colors.textMuted,
    textDecorationLine: 'line-through',
  },
  priceDiscount: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.success,
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.xxl,
  },
  emptyIconWrap: {
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: colors.border + '80',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.lg,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: colors.text,
  },
  emptyMessage: {
    fontSize: 14,
    color: colors.textSecondary,
    marginTop: spacing.sm,
    textAlign: 'center',
    lineHeight: 20,
    paddingHorizontal: spacing.xl,
  },
  list: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xxl * 2,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.backgroundCard,
    borderRadius: borderRadius.xl + 2,
    padding: spacing.lg,
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    ...cardShadow,
  },
  cardIcon: {
    width: 52,
    height: 52,
    borderRadius: borderRadius.lg,
    backgroundColor: colors.primary + '14',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.lg,
  },
  cardContent: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.text,
    lineHeight: 22,
  },
  description: {
    fontSize: 14,
    color: colors.textSecondary,
    marginTop: spacing.xs,
    lineHeight: 20,
  },
  enrolledBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    marginTop: spacing.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: borderRadius.sm,
    backgroundColor: colors.successBg,
  },
  enrolledText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.success,
  },
  webHeroWrap: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: 32,
  },
  // The list content already carries the side padding.
  webHeroInList: {
    paddingHorizontal: 0,
    paddingTop: spacing.sm,
  },
  gridRow: {
    gap: spacing.xl,
    marginBottom: spacing.xl,
  },
  gridCard: {
    flex: 1,
    // Keep a lone last-row card at one-third width.
    maxWidth: 'calc((100% - 40px) / 3)' as any,
    minHeight: 240,
    backgroundColor: colors.backgroundCard,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.xxl,
  },
  gridTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.lg,
  },
  cardIconSmall: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: palette.teal50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gridTitle: {
    fontFamily: fonts.display,
    fontSize: 19,
    lineHeight: 24,
    fontWeight: '700',
    letterSpacing: -0.3,
    color: colors.text,
  },
  gridFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: spacing.xl,
    paddingTop: spacing.lg,
    borderTopWidth: 1,
    borderTopColor: palette.slate150,
  },
  gridCta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  gridCtaText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
  },
  chevronWrap: {
    padding: spacing.sm,
    marginLeft: spacing.xs,
  },
});
