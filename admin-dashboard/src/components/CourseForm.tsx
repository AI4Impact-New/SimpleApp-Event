'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Select } from '@/components/ui/Select';
import { Loader2, Plus, Trash2 } from 'lucide-react';
import type {
  Course,
  CourseHighlight,
  CoursePhase,
  CoursePhaseItem,
  CourseBenefit,
  CourseAudience,
  CourseCareerOutcome,
  CourseCertificate,
  CourseClass,
  ClassType,
} from '@/types/course';

const emptyHighlight: CourseHighlight = { label: '', value: '' };

/**
 * Key facts shown in the student app: the dark hero on the course page (WebCourseDetail renders the first four
 * highlights, label + value) and the catalogue card (WebCatalogue picks the first highlight whose label matches
 * duration / effort / project). The `match` regexes must stay in sync with WebCatalogue. Saved first and in this
 * order, so they are the four hero facts and win over any other highlight that also matches.
 */
const CARD_FACTS = [
  { key: 'duration', label: 'Duration', match: /duration|length|weeks/i, placeholder: '12–24 weeks', card: true },
  { key: 'level', label: 'Level', match: /level/i, placeholder: 'Intermediate–Advanced', card: false },
  { key: 'weekly', label: 'Weekly commitment', match: /effort|hours|commitment|time/i, placeholder: '8–10 hrs', card: true },
  { key: 'projects', label: 'Projects', match: /project/i, placeholder: '4 incl. capstone', card: true },
] as const;
type CardFactKey = (typeof CARD_FACTS)[number]['key'];
type CardFact = { label: string; value: string };

/** Pull the key facts out of the saved highlights (same first-match rule as the card), keeping their saved labels. */
function splitHighlights(all: CourseHighlight[]) {
  const rest = [...all];
  const facts = {} as Record<CardFactKey, CardFact>;
  for (const f of CARD_FACTS) {
    const i = rest.findIndex((h) => f.match.test(h.label));
    const found = i >= 0 ? rest.splice(i, 1)[0] : null;
    facts[f.key] = { label: found?.label.trim() || f.label, value: found?.value ?? '' };
  }
  return { facts, rest };
}
const emptyClass: CourseClass = { title: '', class_type: 'recorded', sort_order: 0 };
const emptyPhase: CoursePhase = { title: '', subtitle: '', phase_items: [] };
const emptyPhaseItem: CoursePhaseItem = { item_type: 'what_you_learn', text: '' };
const emptyBenefit: CourseBenefit = { title: '', description: '' };
const emptyAudience: CourseAudience = { title: '', description: '' };
const emptyCareerOutcome: CourseCareerOutcome = { text: '' };

type FormData = Partial<Course> & {
  highlights?: CourseHighlight[];
  phases?: CoursePhase[];
  benefits?: CourseBenefit[];
  audience?: CourseAudience[];
  career_outcomes?: CourseCareerOutcome[];
  certificate?: CourseCertificate | null;
  delivery_modes?: ClassType[];
  classes?: CourseClass[];
};

const CLASS_TYPE_LABEL: Record<ClassType, string> = { recorded: 'Recorded', online: 'Online (Zoom)', in_person: 'In person' };
const SECTIONS = [
  { id: 'basics', title: 'Basics' },
  { id: 'pricing', title: 'Pricing & visibility' },
  { id: 'facts', title: 'Key facts' },
  { id: 'curriculum', title: 'Curriculum' },
  { id: 'schedule', title: 'Schedule' },
  { id: 'audience', title: 'Audience & outcomes' },
  { id: 'certificate', title: 'Certificate' },
];

function Section({ id, title, description, children }: { id: string; title: string; description?: string; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-heading`} className="scroll-mt-6 rounded-xl border border-gray-200 bg-white shadow-sm">
      <header className="border-b border-gray-100 px-5 py-4 sm:px-6">
        <h2 id={`${id}-heading`} className="text-base font-semibold text-gray-900">{title}</h2>
        {description && <p className="mt-0.5 text-sm text-gray-500">{description}</p>}
      </header>
      <div className="space-y-4 px-5 py-5 sm:px-6">{children}</div>
    </section>
  );
}

function SubHeading({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="border-t border-gray-100 pt-4 first:border-t-0 first:pt-0">
      <h3 className="text-sm font-semibold text-gray-800">{title}</h3>
      {hint && <p className="text-xs text-gray-500">{hint}</p>}
    </div>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="rounded-lg border border-dashed border-gray-200 px-3 py-2.5 text-sm text-gray-400">{children}</p>;
}

function AddButton({ onClick, children, small }: { onClick: () => void; children: React.ReactNode; small?: boolean }) {
  return (
    <button type="button" onClick={onClick}
      className={`inline-flex items-center gap-1.5 rounded-lg border border-dashed border-gray-300 font-medium text-primary-700 hover:border-primary-400 hover:bg-primary-50 ${small ? 'px-2.5 py-1 text-xs' : 'px-3 py-1.5 text-sm'}`}>
      <Plus size={small ? 14 : 16} aria-hidden />{children}
    </button>
  );
}

function RemoveButton({ label, onClick, className = '' }: { label: string; onClick: () => void; className?: string }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick}
      className={`shrink-0 rounded-md p-2 text-gray-400 hover:bg-red-50 hover:text-red-600 ${className}`}>
      <Trash2 size={16} aria-hidden />
    </button>
  );
}

/** A list of same-shaped rows with optional column headings (desktop) and a remove button per row. */
function Rows<T>({ items, render, onRemove, removeLabel, empty, head, cols = 'sm:grid-cols-2' }: {
  items: T[]; render: (item: T, index: number) => React.ReactNode; onRemove: (index: number) => void;
  removeLabel: (item: T, index: number) => string; empty: string; head?: string[]; cols?: string;
}) {
  if (!items.length) return <Empty>{empty}</Empty>;
  return (
    <div className="space-y-2">
      {head && (
        <div className="hidden items-center gap-2 sm:flex" aria-hidden>
          <div className={`grid min-w-0 flex-1 gap-2 ${cols}`}>{head.map((h) => <span key={h} className="text-xs font-medium text-gray-500">{h}</span>)}</div>
          <span className="w-8 shrink-0" />
        </div>
      )}
      {items.map((item, i) => (
        <div key={i} className="flex items-start gap-2">
          <div className={`grid min-w-0 flex-1 grid-cols-1 gap-2 ${cols}`}>{render(item, i)}</div>
          <RemoveButton label={removeLabel(item, i)} onClick={() => onRemove(i)} />
        </div>
      ))}
    </div>
  );
}

/** Course list price. Saved through the billing API after the course itself is saved. */
export type CoursePricing = { marked_price_paise: number; discount_percentage: number };

const paiseToInput = (paise: number) => (paise / 100).toString();
/** INR text → paise, or null when it is not a non-negative amount with at most two decimals. */
function inputToPaise(value: string): number | null {
  const text = value.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return null;
  const paise = Math.round(Number(text) * 100);
  return paise <= 1_000_000_000 ? paise : null;
}
function validDiscount(value: string): number | null {
  const text = value.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return null;
  const n = Number(text);
  return n <= 100 ? n : null;
}
const inr = (paise: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(paise / 100);

interface CourseFormProps {
  initial?: FormData | null;
  /** Current price; `null` when it could not be loaded (the section then explains and saves nothing). */
  initialPricing?: CoursePricing | null;
  onSubmit: (data: FormData, pricing: CoursePricing | null) => Promise<void>;
  isSubmitting?: boolean;
  submitLabel?: string;
  /** Where Cancel goes (guarded by the unsaved-changes prompt). */
  cancelHref?: string;
}

export function CourseForm({
  initial,
  // New courses start at ₹0.10 (not free), so publishing never makes a course free by accident.
  initialPricing = { marked_price_paise: 10, discount_percentage: 0 },
  onSubmit,
  isSubmitting = false,
  submitLabel = 'Save',
  cancelHref,
}: CourseFormProps) {
  const [title, setTitle] = useState(initial?.title ?? '');
  const [slug, setSlug] = useState(initial?.slug ?? '');
  const [shortDescription, setShortDescription] = useState(initial?.short_description ?? '');
  const [fullDescription, setFullDescription] = useState(initial?.full_description ?? '');
  const [status, setStatus] = useState<'draft' | 'published'>((initial?.status as 'draft' | 'published') ?? 'draft');
  const [displayOrder, setDisplayOrder] = useState(initial?.display_order ?? 0);
  const [initialSplit] = useState(() => splitHighlights(initial?.highlights ?? []));
  const [cardFacts, setCardFacts] = useState<Record<CardFactKey, CardFact>>(initialSplit.facts);
  const [highlights, setHighlights] = useState<CourseHighlight[]>(initialSplit.rest);
  const [phases, setPhases] = useState<CoursePhase[]>(
    initial?.phases?.length
      ? initial.phases.map((p) => ({ ...p, phase_items: p.phase_items ?? [] }))
      : []
  );
  const [benefits, setBenefits] = useState<CourseBenefit[]>(initial?.benefits?.length ? [...initial.benefits] : []);
  const [audience, setAudience] = useState<CourseAudience[]>(initial?.audience?.length ? [...initial.audience] : []);
  const [careerOutcomes, setCareerOutcomes] = useState<CourseCareerOutcome[]>(
    initial?.career_outcomes?.length ? [...initial.career_outcomes] : []
  );
  const [certificate, setCertificate] = useState<CourseCertificate | null>(
    initial?.certificate && (initial.certificate.title || initial.certificate.provider || initial.certificate.description)
      ? { ...initial.certificate }
      : { title: '', provider: '', description: '', image_url: '' }
  );
  const [deliveryModes, setDeliveryModes] = useState<ClassType[]>(
    (initial?.delivery_modes as ClassType[] | undefined) ?? (initial as any)?.deliveryModes ?? []
  );
  const [classes, setClasses] = useState<CourseClass[]>(initial?.classes?.length ? [...initial.classes] : []);
  const [error, setError] = useState('');
  const [priceText, setPriceText] = useState(initialPricing ? paiseToInput(initialPricing.marked_price_paise) : '');
  const [discountText, setDiscountText] = useState(initialPricing ? String(initialPricing.discount_percentage) : '0');
  const pricePaise = inputToPaise(priceText);
  const discount = validDiscount(discountText);
  const pricing: CoursePricing | null =
    initialPricing && pricePaise !== null && discount !== null ? { marked_price_paise: pricePaise, discount_percentage: discount } : null;
  // Same half-up rounding as the server.
  const totalPaise = pricing ? pricing.marked_price_paise - Math.round((pricing.marked_price_paise * pricing.discount_percentage * 100) / 10000) : null;

  const addHighlight = () => setHighlights((h) => [...h, { ...emptyHighlight }]);
  const removeHighlight = (i: number) => setHighlights((h) => h.filter((_, idx) => idx !== i));
  const updateHighlight = (i: number, field: 'label' | 'value', value: string) => {
    setHighlights((h) => h.map((x, idx) => (idx === i ? { ...x, [field]: value } : x)));
  };

  const addPhase = () => setPhases((p) => [...p, { ...emptyPhase, phase_items: [] }]);
  const removePhase = (i: number) => setPhases((p) => p.filter((_, idx) => idx !== i));
  const updatePhase = (i: number, field: 'title' | 'subtitle', value: string) => {
    setPhases((p) => p.map((x, idx) => (idx === i ? { ...x, [field]: value } : x)));
  };
  const addPhaseItem = (phaseIdx: number) => {
    setPhases((p) =>
      p.map((ph, idx) =>
        idx === phaseIdx ? { ...ph, phase_items: [...(ph.phase_items ?? []), { ...emptyPhaseItem }] } : ph
      )
    );
  };
  const removePhaseItem = (phaseIdx: number, itemIdx: number) => {
    setPhases((p) =>
      p.map((ph, idx) =>
        idx === phaseIdx
          ? { ...ph, phase_items: (ph.phase_items ?? []).filter((_, j) => j !== itemIdx) }
          : ph
      )
    );
  };
  const updatePhaseItem = (phaseIdx: number, itemIdx: number, field: 'item_type' | 'text', value: string) => {
    setPhases((p) =>
      p.map((ph, idx) => {
        if (idx !== phaseIdx) return ph;
        const items = [...(ph.phase_items ?? [])];
        items[itemIdx] = { ...items[itemIdx], [field]: value };
        return { ...ph, phase_items: items };
      })
    );
  };

  const addBenefit = () => setBenefits((b) => [...b, { ...emptyBenefit }]);
  const removeBenefit = (i: number) => setBenefits((b) => b.filter((_, idx) => idx !== i));
  const updateBenefit = (i: number, field: 'title' | 'description', value: string) => {
    setBenefits((b) => b.map((x, idx) => (idx === i ? { ...x, [field]: value } : x)));
  };

  const addAudience = () => setAudience((a) => [...a, { ...emptyAudience }]);
  const removeAudience = (i: number) => setAudience((a) => a.filter((_, idx) => idx !== i));
  const updateAudience = (i: number, field: 'title' | 'description', value: string) => {
    setAudience((a) => a.map((x, idx) => (idx === i ? { ...x, [field]: value } : x)));
  };

  const addCareerOutcome = () => setCareerOutcomes((c) => [...c, { ...emptyCareerOutcome }]);
  const removeCareerOutcome = (i: number) => setCareerOutcomes((c) => c.filter((_, idx) => idx !== i));
  const updateCareerOutcome = (i: number, value: string) => {
    setCareerOutcomes((c) => c.map((x, idx) => (idx === i ? { ...x, text: value } : x)));
  };

  const toggleDeliveryMode = (mode: ClassType) => {
    setDeliveryModes((prev) =>
      prev.includes(mode) ? prev.filter((m) => m !== mode) : [...prev, mode]
    );
  };
  const addClass = () => setClasses((c) => [...c, { ...emptyClass, sort_order: c.length }]);
  const removeClass = (i: number) => setClasses((c) => c.filter((_, idx) => idx !== i));
  const updateClass = (i: number, field: keyof CourseClass, value: string | number | undefined) => {
    setClasses((c) => c.map((x, idx) => (idx === i ? { ...x, [field]: value } : x)));
  };

  const buildPayload = (): FormData => {
    const certPayload =
      certificate && (certificate.title || certificate.provider || certificate.description || certificate.image_url)
        ? certificate
        : null;
    return {
      title: title.trim(),
      slug: slug.trim() || undefined,
      short_description: shortDescription.trim() || undefined,
      full_description: fullDescription.trim() || undefined,
      status,
      display_order: displayOrder,
      delivery_modes: deliveryModes.length ? deliveryModes : undefined,
      highlights: [
        ...CARD_FACTS.filter((f) => cardFacts[f.key].value.trim()).map((f) => ({
          label: cardFacts[f.key].label,
          value: cardFacts[f.key].value.trim(),
        })),
        ...highlights.filter((h) => h.label.trim() || h.value.trim()),
      ],
      phases: phases.map((p) => ({
        ...p,
        phase_items: (p.phase_items ?? []).filter((i) => i.text.trim()),
      })),
      benefits: benefits.filter((b) => b.title.trim()),
      audience: audience.filter((a) => a.title.trim()),
      career_outcomes: careerOutcomes.filter((c) => c.text.trim()),
      certificate: certPayload,
      classes: classes.map((cl, i) => ({ ...cl, sort_order: i })),
    };
  };

  // Unsaved-changes tracking: compare what would be saved with what was loaded (normalised the same way).
  const snapshot = JSON.stringify([buildPayload(), initialPricing ? [priceText.trim(), discountText.trim()] : null]);
  const [baseline, setBaseline] = useState(snapshot);
  const dirty = snapshot !== baseline;
  const formRef = useRef<HTMLFormElement>(null);

  // Warn before closing/reloading the tab, and before following an in-app link, while there are unsaved edits.
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || a.target === '_blank' || a.hasAttribute('download')) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin || (url.pathname === window.location.pathname && url.hash)) return;
      if (!window.confirm('You have unsaved changes. Leave this page and discard them?')) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    document.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      document.removeEventListener('click', onClick, true);
    };
  }, [dirty]);

  // Cmd/Ctrl+S saves.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (!isSubmitting) formRef.current?.requestSubmit();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isSubmitting]);

  const discardChanges = () => {
    if (!window.confirm('Discard all unsaved changes?')) return;
    const split = splitHighlights(initial?.highlights ?? []);
    setTitle(initial?.title ?? '');
    setSlug(initial?.slug ?? '');
    setShortDescription(initial?.short_description ?? '');
    setFullDescription(initial?.full_description ?? '');
    setStatus((initial?.status as 'draft' | 'published') ?? 'draft');
    setDisplayOrder(initial?.display_order ?? 0);
    setCardFacts(split.facts);
    setHighlights(split.rest);
    setPhases(initial?.phases?.length ? initial.phases.map((p) => ({ ...p, phase_items: p.phase_items ?? [] })) : []);
    setBenefits(initial?.benefits?.length ? [...initial.benefits] : []);
    setAudience(initial?.audience?.length ? [...initial.audience] : []);
    setCareerOutcomes(initial?.career_outcomes?.length ? [...initial.career_outcomes] : []);
    setCertificate(
      initial?.certificate && (initial.certificate.title || initial.certificate.provider || initial.certificate.description)
        ? { ...initial.certificate }
        : { title: '', provider: '', description: '', image_url: '' }
    );
    setDeliveryModes((initial?.delivery_modes as ClassType[] | undefined) ?? (initial as any)?.deliveryModes ?? []);
    setClasses(initial?.classes?.length ? [...initial.classes] : []);
    setPriceText(initialPricing ? paiseToInput(initialPricing.marked_price_paise) : '');
    setDiscountText(initialPricing ? String(initialPricing.discount_percentage) : '0');
    setError('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!title.trim()) {
      setError('Title is required.');
      return;
    }
    if (initialPricing && !pricing) {
      setError(pricePaise === null ? 'Enter the price in rupees, e.g. 4999 or 4999.50 (0 for a free course).' : 'Discount must be between 0 and 100, with at most two decimals.');
      return;
    }
    // A published course priced at ₹0 can be joined for free; make that a deliberate choice.
    const wasFreeAndLive = initial?.status === 'published' && initialPricing?.marked_price_paise === 0;
    if (status === 'published' && totalPaise === 0 && !wasFreeAndLive &&
        !window.confirm('This course will be published as FREE (₹0): any student can enrol without paying. Continue?')) return;
    const payload = buildPayload();
    try {
      await onSubmit(payload, pricing);
      // Saved: clear the dirty state so the parent's redirect is not blocked by the leave warning.
      setBaseline(snapshot);
    } catch (err: any) {
      setError(err?.response?.data?.message || err?.message || 'Failed to save.');
    }
  };

  const inputCls =
    'w-full rounded-lg border border-gray-300 px-3 py-2 text-sm placeholder:text-gray-400 focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-500/30';
  const labelCls = 'block text-sm font-medium text-gray-700 mb-1';
  const subLabelCls = 'block text-xs font-medium text-gray-500 mb-1';
  const helpCls = 'mt-1 text-xs text-gray-500';

  return (
    <>
    <form ref={formRef} onSubmit={handleSubmit}>
      <div className="xl:grid xl:grid-cols-[minmax(0,1fr)_200px] xl:gap-8">
        <div className="space-y-6">
          <Section id="basics" title="Basics" description="The name and description students see in the catalogue and on the course page.">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label htmlFor="course-title" className={labelCls}>Title <span className="text-red-600">*</span></label>
                <input id="course-title" type="text" value={title} onChange={(e) => setTitle(e.target.value)} className={inputCls} placeholder="Course or program title" required />
              </div>
              <div>
                <label htmlFor="course-slug" className={labelCls}>URL slug <span className="font-normal text-gray-400">(optional)</span></label>
                <input id="course-slug" type="text" value={slug} onChange={(e) => setSlug(e.target.value)} className={inputCls} placeholder="azure-data-engineering" />
              </div>
            </div>
            <div>
              <label htmlFor="course-short" className={labelCls}>Short description</label>
              <textarea id="course-short" value={shortDescription} onChange={(e) => setShortDescription(e.target.value)} className={inputCls + ' resize-none'} rows={2} placeholder="One or two sentences" />
              <p className={helpCls}>Shown on the catalogue card (up to 3 lines).</p>
            </div>
            <div>
              <label htmlFor="course-full" className={labelCls}>Full description</label>
              <textarea id="course-full" value={fullDescription} onChange={(e) => setFullDescription(e.target.value)} className={inputCls + ' resize-y'} rows={5} placeholder="What the programme covers, how it runs, what students build" />
            </div>
          </Section>

          <Section id="pricing" title="Pricing & visibility" description="What students pay, and whether they can see the course yet.">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <span className={labelCls}>Status</span>
                <Select aria-label="Course status" value={status} onChange={(e) => setStatus(e.target.value as 'draft' | 'published')} className={inputCls}>
                  <option value="draft">Draft: hidden from students</option>
                  <option value="published">Published: visible in the catalogue</option>
                </Select>
              </div>
              <div>
                <label htmlFor="course-order" className={labelCls}>Catalogue position</label>
                <input id="course-order" type="number" value={displayOrder} onChange={(e) => setDisplayOrder(parseInt(e.target.value, 10) || 0)} className={inputCls} min={0} />
                <p className={helpCls}>Lower numbers appear first.</p>
              </div>
            </div>
            {initialPricing ? (
              <div className="rounded-lg border border-gray-200 bg-gray-50/60 p-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 sm:items-start">
                  <div>
                    <label htmlFor="course-price" className={labelCls}>Price (₹)</label>
                    <input id="course-price" inputMode="decimal" value={priceText} onChange={(e) => setPriceText(e.target.value)}
                      className={inputCls + ' bg-white'} placeholder="e.g. 4999" aria-invalid={pricePaise === null} aria-describedby="course-price-help" />
                    <p id="course-price-help" className={helpCls}>Enter 0 for a free course.</p>
                  </div>
                  <div>
                    <label htmlFor="course-discount" className={labelCls}>Discount (%)</label>
                    <input id="course-discount" inputMode="decimal" value={discountText} onChange={(e) => setDiscountText(e.target.value)}
                      className={inputCls + ' bg-white'} placeholder="0" aria-invalid={discount === null} />
                  </div>
                  <div>
                    <span className={labelCls}>Student pays</span>
                    <p aria-live="polite" className="py-1.5 text-xl font-semibold text-gray-900">
                      {totalPaise === null ? '—' : totalPaise === 0 ? 'Free' : inr(totalPaise)}
                      {totalPaise !== null && pricing && pricing.discount_percentage > 0 && pricing.marked_price_paise > 0 && (
                        <span className="ml-2 text-sm font-normal text-gray-400 line-through">{inr(pricing.marked_price_paise)}</span>
                      )}
                    </p>
                  </div>
                </div>
                {pricePaise === null && priceText.trim() !== '' && <p className="mt-2 text-sm text-red-700">Use rupees with up to two decimals, e.g. 4999.50.</p>}
                {discount === null && <p className="mt-2 text-sm text-red-700">Discount must be between 0 and 100.</p>}
                <p className="mt-3 text-xs text-gray-500">Changing the price affects new orders only; existing orders keep their price.</p>
              </div>
            ) : (
              <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
                The current price could not be loaded, so it will not be changed here. Reload the page, or use{' '}
                <Link href="/dashboard/fees" className="underline">Fees &amp; payment links</Link>.
              </p>
            )}
            {initialPricing && status === 'published' && totalPaise === 0 && (
              <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">Published at ₹0: any student can enrol for free.</p>
            )}
          </Section>

          <Section id="facts" title="Key facts" description="Short facts under the title on the course page. Duration, weekly commitment and projects also show on the catalogue card. Leave blank to hide.">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {CARD_FACTS.map((f) => (
                <div key={f.key}>
                  <label htmlFor={`card-${f.key}`} className={labelCls}>
                    {cardFacts[f.key].label}
                    {f.card ? <span className="ml-1.5 rounded bg-primary-50 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-primary-700">card</span> : null}
                  </label>
                  <input id={`card-${f.key}`} type="text" value={cardFacts[f.key].value}
                    onChange={(e) => setCardFacts((c) => ({ ...c, [f.key]: { ...c[f.key], value: e.target.value } }))}
                    className={inputCls} placeholder={f.placeholder} maxLength={60} />
                </div>
              ))}
            </div>
            <SubHeading title="More facts" hint="Optional extra label / value pairs, e.g. Mentoring: 1:1." />
            <Rows
              items={highlights}
              empty="No extra facts."
              head={['Label', 'Value']}
              render={(h, i) => (
                <>
                  <input aria-label={`Fact ${i + 1} label`} type="text" value={h.label} onChange={(e) => updateHighlight(i, 'label', e.target.value)} className={inputCls} placeholder="Label, e.g. Mentoring" />
                  <input aria-label={`Fact ${i + 1} value`} type="text" value={h.value} onChange={(e) => updateHighlight(i, 'value', e.target.value)} className={inputCls} placeholder="Value, e.g. 1:1 weekly" />
                </>
              )}
              onRemove={(i) => removeHighlight(i)}
              removeLabel={(h, i) => `Remove fact ${h.label || i + 1}`}
            />
            <AddButton onClick={addHighlight}>Add fact</AddButton>
          </Section>

          <Section id="curriculum" title="Curriculum" description="Modules or phases students move through, with what they will learn and achieve in each.">
            {phases.length === 0 && <Empty>No modules yet.</Empty>}
            <ol className="space-y-4">
              {phases.map((phase, pi) => (
                <li key={pi} className="rounded-lg border border-gray-200">
                  <div className="flex items-start gap-3 border-b border-gray-100 bg-gray-50/70 p-3">
                    <span className="mt-6 hidden h-7 w-7 shrink-0 items-center sm:flex justify-center rounded-md bg-white text-xs font-semibold text-gray-600 ring-1 ring-gray-200">{pi + 1}</span>
                    <div className="grid min-w-0 flex-1 grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label htmlFor={`phase-${pi}-title`} className={subLabelCls}>Module title</label>
                        <input id={`phase-${pi}-title`} type="text" value={phase.title} onChange={(e) => updatePhase(pi, 'title', e.target.value)} className={inputCls + ' bg-white'} placeholder="e.g. Foundations" />
                      </div>
                      <div>
                        <label htmlFor={`phase-${pi}-subtitle`} className={subLabelCls}>Subtitle</label>
                        <input id={`phase-${pi}-subtitle`} type="text" value={phase.subtitle ?? ''} onChange={(e) => updatePhase(pi, 'subtitle', e.target.value)} className={inputCls + ' bg-white'} placeholder="e.g. Weeks 1–4" />
                      </div>
                    </div>
                    <RemoveButton label={`Remove module ${phase.title || pi + 1}`} onClick={() => removePhase(pi)} className="mt-5" />
                  </div>
                  <div className="space-y-2 p-3 sm:pl-[3.25rem]">
                    <Rows
                      items={phase.phase_items ?? []}
                      empty="No points yet."
                      head={['Type', 'Point']}
                      cols="sm:grid-cols-[12rem_minmax(0,1fr)]"
                      render={(item, ii) => (
                        <>
                          <Select aria-label={`Module ${pi + 1} point ${ii + 1} type`} value={item.item_type} onChange={(e) => updatePhaseItem(pi, ii, 'item_type', e.target.value)} className={inputCls}>
                            <option value="what_you_learn">What you&apos;ll learn</option>
                            <option value="outcome">Outcome</option>
                          </Select>
                          <input aria-label={`Module ${pi + 1} point ${ii + 1}`} type="text" value={item.text} onChange={(e) => updatePhaseItem(pi, ii, 'text', e.target.value)} className={inputCls} placeholder="e.g. Write analytical SQL" />
                        </>
                      )}
                      onRemove={(ii) => removePhaseItem(pi, ii)}
                      removeLabel={(item, ii) => `Remove point ${item.text || ii + 1}`}
                    />
                    <AddButton onClick={() => addPhaseItem(pi)} small>Add point</AddButton>
                  </div>
                </li>
              ))}
            </ol>
            <AddButton onClick={addPhase}>Add module</AddButton>
          </Section>

          <Section id="schedule" title="Schedule" description="How the course is delivered and its planned sessions. Upload recordings in Learning Studio.">
            <fieldset>
              <legend className={labelCls}>Delivery modes</legend>
              <div className="flex flex-wrap gap-2">
                {(['recorded', 'online', 'in_person'] as ClassType[]).map((mode) => {
                  const on = deliveryModes.includes(mode);
                  return (
                    <label key={mode} className={`inline-flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-sm transition ${on ? 'border-primary-300 bg-primary-50 text-primary-800' : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'}`}>
                      <input type="checkbox" checked={on} onChange={() => toggleDeliveryMode(mode)} className="rounded border-gray-300 text-primary-600 focus:ring-primary-500" />
                      {CLASS_TYPE_LABEL[mode]}
                    </label>
                  );
                })}
              </div>
            </fieldset>
            <SubHeading title="Sessions" />
            {classes.length === 0 && <Empty>No sessions yet.</Empty>}
            <ol className="space-y-3">
              {classes.map((cl, i) => (
                <li key={i} className="rounded-lg border border-gray-200 p-3">
                  <div className="flex items-start gap-3">
                    <span className="mt-6 hidden h-7 w-7 shrink-0 items-center sm:flex justify-center rounded-md bg-gray-100 text-xs font-semibold text-gray-600">{i + 1}</span>
                    <div className="min-w-0 flex-1 space-y-3">
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_10rem_7rem]">
                        <div>
                          <label htmlFor={`class-${i}-title`} className={subLabelCls}>Session title</label>
                          <input id={`class-${i}-title`} type="text" value={cl.title} onChange={(e) => updateClass(i, 'title', e.target.value)} className={inputCls} placeholder="e.g. Orientation" />
                        </div>
                        <div>
                          <span className={subLabelCls}>Type</span>
                          <Select aria-label={`Session ${i + 1} type`} value={cl.class_type} onChange={(e) => updateClass(i, 'class_type', e.target.value as ClassType)} className={inputCls}>
                            <option value="recorded">Recorded</option>
                            <option value="online">Online</option>
                            <option value="in_person">In person</option>
                          </Select>
                        </div>
                        <div>
                          <label htmlFor={`class-${i}-mins`} className={subLabelCls}>Length (min)</label>
                          <input id={`class-${i}-mins`} type="number" min={0} value={cl.duration_minutes ?? ''} onChange={(e) => updateClass(i, 'duration_minutes', e.target.value ? parseInt(e.target.value, 10) : undefined)} className={inputCls} placeholder="60" />
                        </div>
                      </div>
                      {cl.class_type !== 'recorded' && (
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <div>
                            <label htmlFor={`class-${i}-start`} className={subLabelCls}>Starts</label>
                            <input id={`class-${i}-start`} type="datetime-local" value={cl.start_time?.slice(0, 16) ?? ''} onChange={(e) => updateClass(i, 'start_time', e.target.value ? new Date(e.target.value).toISOString() : undefined)} className={inputCls} />
                          </div>
                          <div>
                            <label htmlFor={`class-${i}-end`} className={subLabelCls}>Ends</label>
                            <input id={`class-${i}-end`} type="datetime-local" value={cl.end_time?.slice(0, 16) ?? ''} onChange={(e) => updateClass(i, 'end_time', e.target.value ? new Date(e.target.value).toISOString() : undefined)} className={inputCls} />
                          </div>
                          {cl.class_type === 'online' && (
                            <div className="sm:col-span-2">
                              <label htmlFor={`class-${i}-zoom`} className={subLabelCls}>Zoom link</label>
                              <input id={`class-${i}-zoom`} type="url" value={cl.zoom_link ?? ''} onChange={(e) => updateClass(i, 'zoom_link', e.target.value || undefined)} className={inputCls} placeholder="https://zoom.us/j/…" />
                            </div>
                          )}
                          {cl.class_type === 'in_person' && (
                            <div className="sm:col-span-2">
                              <label htmlFor={`class-${i}-venue`} className={subLabelCls}>Venue</label>
                              <input id={`class-${i}-venue`} type="text" value={cl.location ?? ''} onChange={(e) => updateClass(i, 'location', e.target.value || undefined)} className={inputCls} placeholder="Address or room" />
                            </div>
                          )}
                        </div>
                      )}
                      <div>
                        <label htmlFor={`class-${i}-desc`} className={subLabelCls}>Description <span className="font-normal text-gray-400">(optional)</span></label>
                        <input id={`class-${i}-desc`} type="text" value={cl.description ?? ''} onChange={(e) => updateClass(i, 'description', e.target.value || undefined)} className={inputCls} />
                      </div>
                    </div>
                    <RemoveButton label={`Remove session ${cl.title || i + 1}`} onClick={() => removeClass(i)} className="mt-5" />
                  </div>
                </li>
              ))}
            </ol>
            <AddButton onClick={addClass}>Add session</AddButton>
          </Section>

          <Section id="audience" title="Audience & outcomes" description="Who the course is for, why to join, and where it leads.">
            <SubHeading title="Who should attend" />
            <Rows
              items={audience}
              empty="No audience groups yet."
              head={['Group', 'Description']}
              render={(a, i) => (
                <>
                  <input aria-label={`Audience ${i + 1} group`} type="text" value={a.title} onChange={(e) => updateAudience(i, 'title', e.target.value)} className={inputCls} placeholder="e.g. Data analysts" />
                  <input aria-label={`Audience ${i + 1} description`} type="text" value={a.description ?? ''} onChange={(e) => updateAudience(i, 'description', e.target.value)} className={inputCls} placeholder="e.g. Moving into engineering roles" />
                </>
              )}
              onRemove={(i) => removeAudience(i)}
              removeLabel={(a, i) => `Remove audience ${a.title || i + 1}`}
            />
            <AddButton onClick={addAudience}>Add audience group</AddButton>

            <SubHeading title="Benefits" />
            <Rows
              items={benefits}
              empty="No benefits yet."
              head={['Benefit', 'Description']}
              render={(b, i) => (
                <>
                  <input aria-label={`Benefit ${i + 1} title`} type="text" value={b.title} onChange={(e) => updateBenefit(i, 'title', e.target.value)} className={inputCls} placeholder="e.g. Live mentoring" />
                  <input aria-label={`Benefit ${i + 1} description`} type="text" value={b.description ?? ''} onChange={(e) => updateBenefit(i, 'description', e.target.value)} className={inputCls} placeholder="e.g. Weekly 1:1 calls" />
                </>
              )}
              onRemove={(i) => removeBenefit(i)}
              removeLabel={(b, i) => `Remove benefit ${b.title || i + 1}`}
            />
            <AddButton onClick={addBenefit}>Add benefit</AddButton>

            <SubHeading title="Career outcomes" />
            <Rows
              items={careerOutcomes}
              empty="No career outcomes yet."
              cols="grid-cols-1"
              render={(c, i) => (
                <input aria-label={`Career outcome ${i + 1}`} type="text" value={c.text} onChange={(e) => updateCareerOutcome(i, e.target.value)} className={inputCls} placeholder="e.g. Data Engineer" />
              )}
              onRemove={(i) => removeCareerOutcome(i)}
              removeLabel={(c, i) => `Remove career outcome ${c.text || i + 1}`}
            />
            <AddButton onClick={addCareerOutcome}>Add career outcome</AddButton>
          </Section>

          <Section id="certificate" title="Certificate" description="Shown on the course page. Leave blank if the course has no certificate.">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="cert-title" className={labelCls}>Certificate title</label>
                <input id="cert-title" type="text" value={certificate?.title ?? ''} onChange={(e) => setCertificate((c) => ({ ...(c ?? {}), title: e.target.value }))} className={inputCls} placeholder="e.g. Certificate of completion" />
              </div>
              <div>
                <label htmlFor="cert-provider" className={labelCls}>Issued by</label>
                <input id="cert-provider" type="text" value={certificate?.provider ?? ''} onChange={(e) => setCertificate((c) => ({ ...(c ?? {}), provider: e.target.value }))} className={inputCls} placeholder="e.g. AI4Impact" />
              </div>
            </div>
            <div>
              <label htmlFor="cert-desc" className={labelCls}>Description</label>
              <textarea id="cert-desc" value={certificate?.description ?? ''} onChange={(e) => setCertificate((c) => ({ ...(c ?? {}), description: e.target.value }))} className={inputCls + ' resize-none'} rows={2} />
            </div>
            <div>
              <label htmlFor="cert-image" className={labelCls}>Image URL</label>
              <input id="cert-image" type="url" value={certificate?.image_url ?? ''} onChange={(e) => setCertificate((c) => ({ ...(c ?? {}), image_url: e.target.value }))} className={inputCls} placeholder="https://…" />
            </div>
          </Section>
        </div>

        <nav aria-label="Form sections" className="hidden xl:block">
          <div className="sticky top-6">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-gray-400">On this page</p>
            <ul className="space-y-0.5 border-l border-gray-200">
              {SECTIONS.map((s) => (
                <li key={s.id}>
                  <a href={`#${s.id}`} className="-ml-px block border-l-2 border-transparent py-1.5 pl-3 text-sm text-gray-600 hover:border-gray-400 hover:text-gray-900">{s.title}</a>
                </li>
              ))}
            </ul>
          </div>
        </nav>
      </div>

      {/* Sticky save bar: always reachable, shows unsaved state. */}
      <div className="sticky bottom-0 z-20 -mx-4 border-t border-gray-200 bg-white/95 px-4 py-3 shadow-[0_-4px_12px_rgba(0,0,0,0.04)] backdrop-blur sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
        <div className="flex flex-wrap items-center gap-3">
          <div className="mr-auto min-w-0 text-sm" aria-live="polite">
            {error ? (
              <span role="alert" className="text-red-600">{error}</span>
            ) : dirty ? (
              <span className="inline-flex items-center gap-2 font-medium text-amber-700">
                <span className="h-2 w-2 rounded-full bg-amber-500" aria-hidden />
                Unsaved changes
              </span>
            ) : (
              <span className="text-gray-500">No unsaved changes</span>
            )}
          </div>
          {dirty && initial ? (
            <button
              type="button"
              onClick={discardChanges}
              disabled={isSubmitting}
              className="rounded-lg px-3 py-2 text-sm font-medium text-gray-600 hover:bg-gray-100 disabled:opacity-50"
            >
              Discard
            </button>
          ) : null}
          {cancelHref ? (
            <Link href={cancelHref} className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">
              Cancel
            </Link>
          ) : null}
          <button
            type="submit"
            disabled={isSubmitting || (!!initial && !dirty)}
            title="Save (⌘S / Ctrl+S)"
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-primary-700 disabled:opacity-50"
          >
            {isSubmitting && <Loader2 size={16} className="animate-spin" />}
            {submitLabel}
          </button>
        </div>
      </div>
    </form>
    </>
  );
}
