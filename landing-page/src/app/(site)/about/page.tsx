import { Phone } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { CellGrid } from "@/components/cards/CellGrid";
import { Eyebrow } from "@/components/core/Eyebrow";
import { PageHero } from "@/components/layout/PageHero";
import { Section } from "@/components/layout/Section";
import { CtaBanner } from "@/components/sections/CtaBanner";
import { COMPANY_NAME } from "@/content/legal";
import { ABOUT, TRACKS } from "@/content/site";

export const metadata: Metadata = {
  title: "About us · AI4Impact",
  description:
    "AI4Impact helps working professionals and graduates move into AI and data roles through project-based career tracks, live mentoring and practical career support.",
};

export default function AboutPage() {
  return (
    <>
      <PageHero
        background="grid"
        eyebrow="About us"
        title={
          <>
            Learn AI. Build
            <br />
            real systems.
            <br />
            Create impact.
          </>
        }
        lead="AI4Impact helps working professionals and graduates move into AI and data roles through project-based career tracks, live mentoring and practical career support."
      />

      <Section id="who-we-are" pad="sm">
        <div className="grid items-start gap-(--space-8) lg:grid-cols-2 lg:gap-(--space-12)">
          <div>
            <Eyebrow line={false}>Who we are</Eyebrow>
            <h2 className="mt-(--space-4) font-(family-name:--font-display) text-(length:--fs-h3) font-bold leading-(--lh-heading) tracking-(--ls-heading) text-(--text-strong)">
              A learning platform by
              <br />
              Samagyaan Data Solutions
            </h2>
          </div>
          <div className="flex flex-col gap-(--space-5) text-(length:--fs-body) leading-(--lh-lead) text-(--text-body)">
            <p>
              AI4Impact is a brand owned and managed by {COMPANY_NAME}, a data and AI company based in Hyderabad,
              Telangana. We built AI4Impact because we saw too many capable people finish courses without the projects,
              feedback or confidence to land the job.
            </p>
            <p>
              Today we offer {TRACKS.length} career tracks, from foundations to advanced engineering. Each one is
              designed around a capstone you can show in an interview.{" "}
              <Link href="/courses" className="font-medium text-(--text-strong) underline underline-offset-2">
                Explore the tracks
              </Link>
              .
            </p>
          </div>
        </div>
      </Section>

      <Section id="how-we-teach" tone="alt" pad="sm">
        <h2 className="font-(family-name:--font-display) text-(length:--fs-h3) font-bold leading-(--lh-heading) tracking-(--ls-heading) text-(--text-strong)">
          How we teach
        </h2>
        <CellGrid columns="sm:grid-cols-2" className="mt-(--space-10)">
          {ABOUT.principles.map((p) => (
            <div key={p.title} className="flex flex-col gap-(--space-3) bg-(--surface-card) p-(--space-8)">
              <h3 className="font-(family-name:--font-display) text-(length:--fs-h5) font-semibold leading-(--lh-snug) text-(--text-strong)">
                {p.title}
              </h3>
              <p className="text-(length:--fs-sm) leading-(--lh-body) text-pretty text-(--text-body)">{p.body}</p>
            </div>
          ))}
        </CellGrid>
      </Section>

      <Section id="contact-cta" pad="sm">
        <CtaBanner
          title="Got more questions?"
          body="Talk to our team. A programme advisor will reach out to you."
          ctaLabel="Contact us"
          ctaHref="/contact"
          icon={Phone}
        />
      </Section>
    </>
  );
}
