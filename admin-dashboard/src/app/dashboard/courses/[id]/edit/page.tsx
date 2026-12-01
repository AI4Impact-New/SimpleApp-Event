'use client';

import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useCourse, useUpdateCourse } from '@/hooks/useCourses';
import { CourseForm, CoursePricing } from '@/components/CourseForm';
import { billing } from '@/services/billing';
import { errorMessage } from '@/services/learning';
import { Loader2, ArrowLeft } from 'lucide-react';

export default function CourseEditPage() {
  const params = useParams();
  const router = useRouter();
  const id = params?.id as string;
  const { data: course, isLoading, error } = useCourse(id);
  const updateCourse = useUpdateCourse();
  const priceError = useSearchParams()?.get('price_error');
  // undefined = loading, null = could not load (the form then leaves the price untouched).
  const [pricing, setPricing] = useState<CoursePricing | null | undefined>(undefined);

  useEffect(() => {
    let live = true;
    billing.adminCatalog()
      .then((rows) => {
        const row = rows.find((r) => r.id === id);
        if (live) setPricing(row ? { marked_price_paise: row.marked_price_paise, discount_percentage: row.discount_percentage } : null);
      })
      .catch(() => { if (live) setPricing(null); });
    return () => { live = false; };
  }, [id]);

  const handleSubmit = async (data: Parameters<typeof CourseForm>[0]['initial'], next: CoursePricing | null) => {
    if (!data) return;
    await updateCourse.mutateAsync({ id, data: data as any });
    const changed = next && pricing && (next.marked_price_paise !== pricing.marked_price_paise || next.discount_percentage !== pricing.discount_percentage);
    if (next && changed) {
      try {
        await billing.price(id, next.marked_price_paise, String(next.discount_percentage));
      } catch (error) {
        throw new Error(`Course details saved, but the price was not: ${errorMessage(error)}`);
      }
    }
    router.push(`/dashboard/courses/${id}`);
  };

  if (isLoading || !course || pricing === undefined) {
    return (
      <div className="flex items-center justify-center rounded-xl border border-gray-200 bg-white py-20 shadow-sm">
        <Loader2 className="animate-spin text-primary-500" size={32} aria-hidden />
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-800">
        Failed to load course. <Link href="/dashboard/courses" className="underline">Back to courses</Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Link
          href="/dashboard/courses"
          className="inline-flex items-center gap-1 text-sm font-medium text-gray-600 hover:text-gray-900"
        >
          <ArrowLeft size={18} />
          Courses
        </Link>
        <span className="text-gray-300">/</span>
        <Link href={`/dashboard/courses/${id}`} className="text-sm font-medium text-gray-600 hover:text-gray-900">
          {course.title}
        </Link>
        <span className="text-gray-300">/</span>
        <span className="text-sm font-semibold text-gray-900">Edit</span>
      </div>

      {priceError && (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          The course was created, but its price was not saved ({priceError}). Check the price below and save again.
        </p>
      )}

      <CourseForm
        initial={course as any}
        initialPricing={pricing}
        onSubmit={handleSubmit}
        isSubmitting={updateCourse.isPending}
        submitLabel="Save changes"
        cancelHref={`/dashboard/courses/${id}`}
      />
    </div>
  );
}
