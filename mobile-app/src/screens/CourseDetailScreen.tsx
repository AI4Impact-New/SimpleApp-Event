// Course Detail Screen
import React, { useRef, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  Platform,
  RefreshControl,
} from 'react-native';
import { SafeAreaView } from '@/components/SafeAreaView';
import { Ionicons } from '@expo/vector-icons';
import { useCourse, useRegisterCourse, useMarkCourseInterest, useMyCourses } from '@/hooks/useCourses';
import { useCoursePrice, useCreateDemoOrder } from '@/hooks/useBilling';
import { apiErrorMessage } from '@/services/apiErrors';
import { formatPaise } from '@/utils/money';
import { uuidv4 } from '@/utils/uuid';
import { colors, spacing, borderRadius } from '@/theme/colors';
import { api } from '@/services/api';
import type { CoursePhase, CourseClass } from '@/types/course';
import { PILOT_SELF_REGISTRATION } from '@/config/features';
import { shareTextFile } from '@/utils/sharePdf';
import { formatLocalTimeRange } from '@/utils/datetime';
import { openCourseLanding } from '@/utils/courseLanding';
import { isWeb } from '@/hooks/useWebLayout';
import { WebCourseDetail } from '@/components/web/WebCourseDetail';

const cardShadow = Platform.select({
  ios: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
  },
  android: {
    elevation: 2,
  },
});

interface CourseDetailScreenProps {
  courseId: string;
  onBack: () => void;
  onOpenLearning: (courseId: string) => void;
  onOpenCheckout: (orderId: string) => void;
}

export function CourseDetailScreen({ courseId, onBack, onOpenLearning, onOpenCheckout }: CourseDetailScreenProps) {
  const { data: course, isLoading, error, refetch, isRefetching } = useCourse(courseId);
  const { data: price, isError: priceError, refetch: refetchPrice, isFetching: priceFetching } = useCoursePrice(courseId);
  const { data: myCourses } = useMyCourses();
  const createOrder = useCreateDemoOrder();
  const [checkoutError, setCheckoutError] = useState('');
  // One request UUID per intentional order; kept across network-failure retries so the server returns the same quote.
  const orderRequestIdRef = useRef<string | null>(null);
  const registerCourse = useRegisterCourse();
  const markInterest = useMarkCourseInterest();
  const [markedInterested, setMarkedInterested] = useState(false);
  // Server-side interest survives reopening the page; the local flag covers the gap until /me/courses refetches.
  const interested =
    markedInterested ||
    (myCourses as { course_id?: string; status?: string }[] | undefined)?.some(
      (r) => r.course_id === courseId && r.status === 'interested'
    ) === true;

  const handleRegister = async () => {
    try {
      await registerCourse.mutateAsync(courseId);
      Alert.alert('Registered', 'You now have access to this course.', [
        { text: 'Open course', onPress: () => onOpenLearning(courseId) },
        { text: 'Later' },
      ]);
    } catch (err: any) {
      Alert.alert('Error', apiErrorMessage(err, 'Failed to register for course.'));
    }
  };

  const handleInterest = async () => {
    try {
      await markInterest.mutateAsync(courseId);
      setMarkedInterested(true);
      Alert.alert("You're on the list", "We've noted your interest. The AI4Impact team will be in touch soon.");
    } catch (err: any) {
      Alert.alert('Error', apiErrorMessage(err, 'Failed to mark interest.'));
    }
  };

  const handleDemoCheckout = async () => {
    setCheckoutError('');
    if (!orderRequestIdRef.current) orderRequestIdRef.current = uuidv4();
    try {
      const order = await createOrder.mutateAsync({ courseId, requestId: orderRequestIdRef.current });
      orderRequestIdRef.current = null;
      onOpenCheckout(order.id);
    } catch (err: any) {
      const message = apiErrorMessage(err, 'Could not confirm checkout. Retry to recover the same order.');
      setCheckoutError(message);
      if (Platform.OS === 'web') {
        if (err?.response?.status < 500 && err.response.status !== 429) orderRequestIdRef.current = null;
        return;
      }
      if (!err?.response) {
        Alert.alert('Connection problem', 'Could not confirm your order. Retry checks the same order.', [
          { text: 'Retry', onPress: () => handleDemoCheckout() },
          { text: 'Cancel', style: 'cancel', onPress: () => (orderRequestIdRef.current = null) },
        ]);
      } else {
        if (err.response.status < 500 && err.response.status !== 429) orderRequestIdRef.current = null;
        Alert.alert('Checkout unavailable', apiErrorMessage(err, 'Could not start checkout.'));
      }
    }
  };

  const handleAddToCalendar = async () => {
    try {
      const ics = await api.getCourseCalendarIcs(courseId);
      // Share a real .ics file: calendar apps import files, not pasted text.
      await shareTextFile({
        text: ics,
        fileName: 'course-schedule.ics',
        mimeType: 'text/calendar',
        UTI: 'com.apple.ical.ics',
        dialogTitle: `${course?.title ?? 'Course'} schedule`,
      });
    } catch (e: any) {
      Alert.alert(
        'Calendar unavailable',
        e?.status === 403
          ? 'The class calendar is available once you are enrolled in this course.'
          : 'Could not load the calendar. Check your connection and try again.'
      );
    }
  };

  // Browser portal: design's course page over the same data and actions.
  if (isWeb) {
    return (
      <WebCourseDetail
        course={course}
        isLoading={isLoading}
        error={error}
        onRetry={() => refetch()}
        onBack={onBack}
        price={price}
        priceError={priceError}
        priceFetching={priceFetching}
        onRetryPrice={() => refetchPrice()}
        hasAccess={!!course?.learning_access || registerCourse.isSuccess}
        interested={interested}
        canSelfRegister={PILOT_SELF_REGISTRATION}
        onOpenLearning={() => onOpenLearning(courseId)}
        onRegister={handleRegister}
        registerPending={registerCourse.isPending}
        onInterest={handleInterest}
        interestPending={markInterest.isPending}
        onCheckout={handleDemoCheckout}
        checkoutPending={createOrder.isPending}
        checkoutError={checkoutError}
        onAddToCalendar={handleAddToCalendar}
      />
    );
  }

  // Check the error first: a failed load has no data, and would otherwise spin forever.
  if (error && !course) {
    const status = (error as any)?.response?.status;
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.header}>
          <TouchableOpacity onPress={onBack} style={styles.backBtn} accessibilityRole="button" accessibilityLabel="Go back">
            <Ionicons name="arrow-back" size={24} color={colors.text} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Course</Text>
        </View>
        <View style={styles.errorWrap}>
          <Ionicons name={status === 404 || status === 403 ? 'alert-circle-outline' : 'cloud-offline-outline'} size={40} color={colors.textMuted} />
          <Text style={styles.errorText}>
            {status === 404 || status === 403
              ? 'This course is not available.'
              : apiErrorMessage(error, 'Failed to load course.')}
          </Text>
          {status !== 404 && status !== 403 ? (
            <TouchableOpacity style={[styles.registerBtn, { marginTop: spacing.lg }]} onPress={() => refetch()} activeOpacity={0.75}>
              <Text style={styles.registerBtnText}>Retry</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </SafeAreaView>
    );
  }

  if (isLoading || !course) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.header}>
          <TouchableOpacity onPress={onBack} style={styles.backBtn} accessibilityRole="button" accessibilityLabel="Go back">
            <Ionicons name="arrow-back" size={24} color={colors.text} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Course</Text>
        </View>
        <View style={styles.loadingWrap}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={styles.loadingText}>Loading...</Text>
        </View>
      </SafeAreaView>
    );
  }

  const highlights = course.highlights ?? [];
  const phases = course.phases ?? [];
  const benefits = course.benefits ?? [];
  const audience = course.audience ?? [];
  const careerOutcomes = course.career_outcomes ?? [];
  const certificate = course.certificate;
  // isSuccess covers the gap until the invalidated course query returns learning_access=true
  const hasAccess = !!course.learning_access || registerCourse.isSuccess;

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={onBack} style={styles.backBtn} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel="Go back">
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle} numberOfLines={1}>{course.title}</Text>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isRefetching}
            onRefresh={() => refetch()}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
      >
        {(course.short_description || course.full_description) && (
          <View style={styles.introBlock}>
            {course.short_description ? (
              <Text style={styles.shortDesc}>{course.short_description}</Text>
            ) : null}
            {course.full_description ? (
              <Text style={styles.fullDesc}>{course.full_description}</Text>
            ) : null}
          </View>
        )}

        <TouchableOpacity
          style={[styles.registerBtn, { backgroundColor: colors.border, marginBottom: spacing.lg }]}
          onPress={() => openCourseLanding(course)}
          activeOpacity={0.75}
          accessibilityRole="link"
          accessibilityLabel="View all details on ai4impact.in"
        >
          <Ionicons name="open-outline" size={20} color={colors.text} />
          <Text style={[styles.registerBtnText, { color: colors.text }]}>View all details</Text>
        </TouchableOpacity>

        {highlights.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Highlights</Text>
            <View style={styles.highlightGrid}>
              {highlights.map((h: { label: string; value: string }, i: number) => (
                <View key={i} style={styles.highlightItem}>
                  <Text style={styles.highlightLabel}>{h.label}</Text>
                  <Text style={styles.highlightValue}>{h.value}</Text>
                </View>
              ))}
            </View>
          </View>
        )}

        {phases.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Phases / Modules</Text>
            {phases.map((phase: CoursePhase, i: number) => (
              <View key={phase.id ?? i} style={styles.phaseCard}>
                <Text style={styles.phaseTitle}>{phase.title}</Text>
                {phase.subtitle ? <Text style={styles.phaseSubtitle}>{phase.subtitle}</Text> : null}
                {phase.phase_items && phase.phase_items.length > 0 && (
                  <View style={styles.phaseItems}>
                    {phase.phase_items.map((item: { text: string }, j: number) => (
                      <Text key={j} style={styles.phaseItemText}>• {item.text}</Text>
                    ))}
                  </View>
                )}
              </View>
            ))}
          </View>
        )}

        {benefits.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Benefits</Text>
            <View style={styles.benefitsCard}>
              {benefits.map((b: { title: string; description?: string }, i: number) => (
                <View key={i} style={styles.bulletItem}>
                  <Text style={styles.bulletTitle}>{b.title}</Text>
                  {b.description ? <Text style={styles.bulletDesc}>{b.description}</Text> : null}
                </View>
              ))}
            </View>
          </View>
        )}

        {audience.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Who should attend</Text>
            <View style={styles.benefitsCard}>
              {audience.map((a: { title: string; description?: string }, i: number) => (
                <View key={i} style={styles.bulletItem}>
                  <Text style={styles.bulletTitle}>{a.title}</Text>
                  {a.description ? <Text style={styles.bulletDesc}>{a.description}</Text> : null}
                </View>
              ))}
            </View>
          </View>
        )}

        {careerOutcomes.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Career outcomes</Text>
            <View style={styles.outcomesCard}>
              {careerOutcomes.map((c: { text: string }, i: number) => (
                <Text key={i} style={styles.bulletText}>• {c.text}</Text>
              ))}
            </View>
          </View>
        )}

        {certificate && (certificate.title || certificate.provider) && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Certificate</Text>
            <View style={styles.certCard}>
              {certificate.title ? <Text style={styles.bulletTitle}>{certificate.title}</Text> : null}
              {certificate.provider ? <Text style={styles.bulletDesc}>Provider: {certificate.provider}</Text> : null}
            </View>
          </View>
        )}

        {(course as any).classes?.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Class schedule</Text>
            <View style={styles.benefitsCard}>
              {((course as any).classes as CourseClass[]).map((cl: CourseClass, i: number) => (
                <View key={cl.id ?? i} style={[styles.bulletItem, { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }]}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                    <View style={{
                      paddingHorizontal: 8,
                      paddingVertical: 4,
                      borderRadius: 6,
                      backgroundColor: cl.class_type === 'recorded' ? '#e9d5ff' : cl.class_type === 'online' ? '#dbeafe' : '#fef3c7',
                    }}>
                      <Text style={{ fontSize: 11, fontWeight: '600', textTransform: 'capitalize' }}>
                        {cl.class_type.replace('_', ' ')}
                      </Text>
                    </View>
                    <Text style={styles.bulletTitle}>{cl.title}</Text>
                    {cl.duration_minutes != null && (
                      <Text style={[styles.bulletDesc, { marginLeft: 4 }]}>{cl.duration_minutes} min</Text>
                    )}
                  </View>
                  {cl.class_type !== 'recorded' && cl.start_time ? (
                    <Text style={[styles.bulletDesc, { width: '100%' }]}>{formatLocalTimeRange(cl.start_time, cl.end_time)}</Text>
                  ) : null}
                </View>
              ))}
            </View>
            {hasAccess ? (
              <TouchableOpacity
                style={[styles.registerBtn, { marginTop: 12, backgroundColor: colors.border }]}
                onPress={handleAddToCalendar}
                activeOpacity={0.75}
              >
                <Ionicons name="calendar-outline" size={20} color={colors.text} />
                <Text style={[styles.registerBtnText, { color: colors.text }]}>Add to Calendar (.ics)</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        )}

        {price && price.marked_price_paise > 0 ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Course fee</Text>
            <View style={styles.benefitsCard}>
              <View style={styles.priceRow}>
                <Text style={styles.priceTotal}>{formatPaise(price.total_paise)}</Text>
                {price.discount_paise > 0 ? (
                  <>
                    <Text style={styles.priceMarked}>{formatPaise(price.marked_price_paise)}</Text>
                    <Text style={styles.priceDiscount}>{Number(price.discount_percentage)}% off</Text>
                  </>
                ) : null}
              </View>
              {(price.tax_paise ?? 0) > 0 ? (
                <Text style={[styles.bulletDesc, { marginTop: 4 }]}>
                  Includes {Number(price.tax_percentage ?? (price.tax_bps ?? 1800) / 100)}% GST ({formatPaise(price.tax_paise!)})
                </Text>
              ) : null}
              <Text style={[styles.bulletDesc, { marginTop: 6 }]}>
                Pay securely with Razorpay. Test checkout is currently restricted to authorized QA accounts.
              </Text>
              <TouchableOpacity
                style={[styles.registerBtn, { marginTop: 12, backgroundColor: colors.primary }]}
                onPress={handleDemoCheckout}
                disabled={createOrder.isPending}
                activeOpacity={0.75}
              >
                {createOrder.isPending ? (
                  <ActivityIndicator size="small" color={colors.white} />
                ) : (
                  <>
                    <Ionicons name="card-outline" size={20} color={colors.white} />
                    <Text style={[styles.registerBtnText, { color: colors.white }]}>Checkout</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </View>
        ) : priceError ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Course fee</Text>
            <View style={styles.benefitsCard}>
              <Text style={styles.bulletDesc}>Could not load the course fee.</Text>
              <TouchableOpacity
                style={[styles.registerBtn, { marginTop: 12, backgroundColor: colors.border }]}
                onPress={() => refetchPrice()}
                disabled={priceFetching}
                activeOpacity={0.75}
              >
                {priceFetching ? (
                  <ActivityIndicator size="small" color={colors.text} />
                ) : (
                  <Text style={[styles.registerBtnText, { color: colors.text }]}>Retry</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        ) : null}

        <View style={styles.registerSection}>
          {hasAccess ? (
            <TouchableOpacity
              style={styles.registerBtn}
              onPress={() => onOpenLearning(courseId)}
              activeOpacity={0.75}
            >
              <Ionicons name="play-circle-outline" size={22} color={colors.white} />
              <Text style={styles.registerBtnText}>Open course</Text>
            </TouchableOpacity>
          ) : interested ? (
            <View style={[styles.registerBtn, styles.registeredBtn, { backgroundColor: '#d9eeeb' }]}>
              <Ionicons name="heart" size={22} color="#016e5d" />
              <Text style={[styles.registeredText, { color: '#016e5d' }]}>Interested – we&apos;ll be in touch</Text>
            </View>
          ) : (
            <>
              {/* Registration grants access immediately, so it only appears in approved pilot/free builds. */}
              {PILOT_SELF_REGISTRATION ? (
                <TouchableOpacity
                  style={[styles.registerBtn, { marginBottom: 10 }]}
                  onPress={handleRegister}
                  disabled={registerCourse.isPending}
                  activeOpacity={0.75}
                >
                  {registerCourse.isPending ? (
                    <ActivityIndicator size="small" color={colors.white} />
                  ) : (
                    <>
                      <Ionicons name="book-outline" size={22} color={colors.white} />
                      <Text style={styles.registerBtnText}>Register to this course</Text>
                    </>
                  )}
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity
                style={[styles.registerBtn, { backgroundColor: colors.border }]}
                onPress={handleInterest}
                disabled={markInterest.isPending}
                activeOpacity={0.75}
              >
                {markInterest.isPending ? (
                  <ActivityIndicator size="small" color={colors.text} />
                ) : (
                  <>
                    <Ionicons name="heart-outline" size={22} color={colors.text} />
                    <Text style={[styles.registerBtnText, { color: colors.text }]}>I&apos;m Interested</Text>
                  </>
                )}
              </TouchableOpacity>
              {!PILOT_SELF_REGISTRATION ? (
                <Text style={[styles.bulletDesc, { textAlign: 'center', marginTop: spacing.md }]}>
                  The AI4Impact team enrolls learners. Choose I&apos;m Interested and we&apos;ll contact you.
                </Text>
              ) : null}
            </>
          )}
        </View>

        <View style={{ height: spacing.xxl * 2 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.md,
    paddingTop: spacing.lg,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.backgroundCard,
  },
  backBtn: {
    padding: spacing.sm,
    marginRight: spacing.xs,
  },
  headerTitle: {
    flex: 1,
    fontSize: 17,
    fontWeight: '700',
    color: colors.text,
    letterSpacing: -0.3,
  },
  loadingWrap: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: spacing.lg,
  },
  loadingText: {
    fontSize: 15,
    color: colors.textSecondary,
  },
  errorWrap: {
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
  scroll: {
    flex: 1,
  },
  scrollContent: {
    padding: spacing.lg,
    paddingBottom: spacing.xxl,
  },
  introBlock: {
    marginBottom: spacing.xl,
  },
  shortDesc: {
    fontSize: 16,
    color: colors.textSecondary,
    lineHeight: 24,
    marginBottom: spacing.md,
  },
  fullDesc: {
    fontSize: 15,
    color: colors.text,
    lineHeight: 24,
  },
  section: {
    marginBottom: spacing.xxl,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.text,
    marginBottom: spacing.lg,
    letterSpacing: -0.2,
  },
  highlightGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
  },
  highlightItem: {
    minWidth: '45%',
    flex: 1,
    padding: spacing.lg,
    backgroundColor: colors.backgroundCard,
    borderRadius: borderRadius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    ...cardShadow,
  },
  highlightLabel: {
    fontSize: 12,
    color: colors.textMuted,
    marginBottom: spacing.xs,
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  highlightValue: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.text,
    lineHeight: 20,
  },
  phaseCard: {
    padding: spacing.lg,
    paddingLeft: spacing.lg + 2,
    backgroundColor: colors.backgroundCard,
    borderRadius: borderRadius.lg,
    borderLeftWidth: 4,
    borderLeftColor: colors.primary,
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    ...cardShadow,
  },
  phaseTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.text,
    lineHeight: 22,
  },
  phaseSubtitle: {
    fontSize: 14,
    color: colors.textSecondary,
    marginTop: spacing.xs,
    lineHeight: 20,
  },
  phaseItems: {
    marginTop: spacing.md,
    paddingLeft: spacing.xs,
  },
  phaseItemText: {
    fontSize: 14,
    color: colors.textSecondary,
    marginBottom: spacing.sm,
    lineHeight: 21,
  },
  benefitsCard: {
    backgroundColor: colors.backgroundCard,
    borderRadius: borderRadius.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
    ...cardShadow,
  },
  outcomesCard: {
    backgroundColor: colors.backgroundCard,
    borderRadius: borderRadius.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
    ...cardShadow,
  },
  certCard: {
    backgroundColor: colors.backgroundCard,
    borderRadius: borderRadius.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
    ...cardShadow,
  },
  bulletItem: {
    marginBottom: spacing.md,
  },
  bulletTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.text,
    lineHeight: 22,
  },
  bulletDesc: {
    fontSize: 14,
    color: colors.textSecondary,
    marginTop: spacing.xs,
    lineHeight: 20,
  },
  bulletText: {
    fontSize: 14,
    color: colors.textSecondary,
    marginBottom: spacing.sm,
    lineHeight: 21,
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
    flexWrap: 'wrap',
  },
  priceTotal: {
    fontSize: 22,
    fontWeight: '700',
    color: colors.text,
  },
  priceMarked: {
    fontSize: 15,
    color: colors.textMuted,
    textDecorationLine: 'line-through',
  },
  priceDiscount: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.success,
  },
  registerSection: {
    marginTop: spacing.xxl,
    paddingTop: spacing.lg,
  },
  registerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: colors.primary,
    paddingVertical: spacing.lg + 2,
    paddingHorizontal: spacing.xl,
    borderRadius: borderRadius.xl + 2,
    ...cardShadow,
  },
  registerBtnText: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.white,
  },
  registeredBtn: {
    backgroundColor: colors.successBg,
    borderWidth: 1.5,
    borderColor: colors.success,
  },
  registeredText: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.success,
  },
});
