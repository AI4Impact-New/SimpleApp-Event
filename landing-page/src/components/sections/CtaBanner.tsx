import type { LucideIcon } from "lucide-react";
import { Button } from "@/components/core/Button";

type CtaBannerProps = {
  title: string;
  body: string;
  ctaLabel: string;
  ctaHref: string;
  icon?: LucideIcon;
};

/** Amber promo panel with a heading, one line of copy and a single navy CTA. */
export function CtaBanner({ title, body, ctaLabel, ctaHref, icon }: CtaBannerProps) {
  return (
    <div className="flex flex-col items-start gap-(--space-6) rounded-(--radius-3xl) bg-(--action-promo) p-(--space-8) md:flex-row md:items-center md:justify-between lg:px-(--space-10)">
      <div>
        <h2 className="font-(family-name:--font-display) text-(length:--fs-h3) font-bold leading-(--lh-heading) tracking-(--ls-heading) text-(--action-on-promo)">
          {title}
        </h2>
        <p className="mt-(--space-2) text-(length:--fs-body) leading-(--lh-body) text-(--action-on-promo)">{body}</p>
      </div>
      <Button variant="primary" size="lg" href={ctaHref} icon={icon}>
        {ctaLabel}
      </Button>
    </div>
  );
}
