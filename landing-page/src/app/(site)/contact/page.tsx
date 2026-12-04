import { Mail, MapPin, Phone, type LucideIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { CallbackForm } from "@/components/contact/CallbackForm";
import { Card } from "@/components/core/Card";
import { PageHero } from "@/components/layout/PageHero";
import { Section } from "@/components/layout/Section";
import { COMPANY_NAME, SUPPORT_EMAIL } from "@/content/legal";
import { CONTACT } from "@/content/site";

export const metadata: Metadata = {
  title: "Contact us · AI4Impact",
  description:
    "Talk to an AI4Impact programme advisor about career tracks, fees, Programme+ or hiring from us. Request a callback, call or email.",
};

const LINK = "font-medium text-(--text-strong) underline underline-offset-2";

function ContactCard({ icon: Icon, label, value, note }: { icon: LucideIcon; label: string; value: ReactNode; note: string }) {
  return (
    <Card className="flex gap-(--space-4) p-(--space-6)">
      <span
        aria-hidden
        className="flex size-(--space-12) shrink-0 items-center justify-center rounded-(--radius-xl) bg-(--action-promo) text-(--action-on-promo)"
      >
        <Icon size={20} />
      </span>
      <div className="min-w-0">
        <p className="text-(length:--fs-xs) leading-(--lh-snug) text-(--text-body)">{label}</p>
        <p className="mt-(--space-1) font-(family-name:--font-display) text-(length:--fs-h4) font-semibold leading-(--lh-snug) break-words text-(--text-strong)">
          {value}
        </p>
        <p className="mt-(--space-2) text-(length:--fs-sm) leading-(--lh-body) text-(--text-body)">{note}</p>
      </div>
    </Card>
  );
}

export default function ContactPage() {
  return (
    <>
      <PageHero
        background="grid"
        eyebrow="Contact us"
        title={
          <>
            Got more questions?
            <br />
            Talk to our team.
          </>
        }
        lead="Whether you are choosing a career track, asking about Programme+ or hiring from us, a programme advisor will help you."
      />

      <Section id="contact" pad="sm">
        <div className="grid items-start gap-(--space-8) lg:grid-cols-[1.5fr_1fr] lg:gap-(--space-10)">
          <CallbackForm />

          <div className="flex flex-col gap-(--space-5)">
            <ContactCard
              icon={Phone}
              label="Call a programme advisor"
              value={
                <a href={`tel:${CONTACT.phone.replace(/\s/g, "")}`} className="text-(--text-strong) hover:text-(--text-strong) hover:no-underline">
                  {CONTACT.phone}
                </a>
              }
              note="Ask about career tracks, fees or Programme+"
            />
            <ContactCard
              icon={Mail}
              label="Email us"
              value={
                <a href={`mailto:${SUPPORT_EMAIL}`} className="text-(--text-strong) underline underline-offset-2 hover:text-(--text-strong)">
                  {SUPPORT_EMAIL}
                </a>
              }
              note="We usually reply within one working day"
            />
            <ContactCard icon={MapPin} label="Where we are" value={CONTACT.location} note={COMPANY_NAME} />

            <p className="text-(length:--fs-sm) leading-(--lh-body) text-(--text-body)">
              Hiring or partnering with us?{" "}
              <Link href="/hire-from-us" className={LINK}>
                Visit Hire from us
              </Link>
              . For complaints about data or content, see the grievance details in our{" "}
              <Link href="/terms" className={LINK}>
                Terms of Use
              </Link>
              .
            </p>
          </div>
        </div>
      </Section>
    </>
  );
}
