"use client";

import { PhoneCall } from "lucide-react";
import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/core/Button";
import { Card } from "@/components/core/Card";
import { Checkbox } from "@/components/forms/Checkbox";
import { ChoiceOption } from "@/components/forms/ChoiceOption";
import { Input } from "@/components/forms/Input";
import { Select } from "@/components/forms/Select";
import { CONTACT } from "@/content/site";

/**
 * Callback request card on /contact. Posts to the public /enquiries endpoint;
 * topic and preferred call window are folded into `interest`, since the endpoint stores no other free fields.
 */
export function CallbackForm() {
  const [consent, setConsent] = useState(false);
  const [callTime, setCallTime] = useState(0);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const retry = useRef<{ signature: string; id: string } | null>(null);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!consent || busy) return;
    const f = new FormData(e.currentTarget);
    const slot = CONTACT.callTimes[callTime];
    const details = {
      name: String(f.get("name") || "").trim(),
      email: String(f.get("email") || "").trim(),
      phone: String(f.get("phone") || "").trim(),
      interest: `${String(f.get("topic") || "")} · Best time: ${slot.label} (${slot.hours})`,
      consent,
      source_page: window.location.pathname,
      website: String(f.get("website") || ""),
    };
    const signature = JSON.stringify(details);
    if (!retry.current || retry.current.signature !== signature)
      retry.current = { signature, id: crypto.randomUUID() };
    setBusy(true);
    setError("");
    try {
      const api = process.env.NEXT_PUBLIC_API_URL || "https://ke8dywmhil.execute-api.ap-south-1.amazonaws.com";
      const r = await fetch(`${api.replace(/\/$/, "")}/enquiries`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...details, request_id: retry.current.id }),
      });
      const result = await r.json().catch(() => ({}));
      if (!r.ok || !result.id)
        throw new Error(
          r.status === 429
            ? "Too many requests. Please wait a moment and try again."
            : result.error || "Your request was not saved. Please try again.",
        );
      setSent(true);
    } catch (cause) {
      setError(
        cause instanceof TypeError
          ? "Unable to connect. Check your connection and try again."
          : cause instanceof Error
            ? cause.message
            : "Please try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card aria-live="polite" className="p-(--space-6) lg:p-(--space-8)">
      <div className="flex items-start gap-(--space-4)">
        <span
          aria-hidden
          className="flex size-(--space-12) shrink-0 items-center justify-center rounded-(--radius-xl) bg-(--action-promo) text-(--action-on-promo)"
        >
          <PhoneCall size={20} />
        </span>
        <div>
          <h2 className="font-(family-name:--font-display) text-(length:--fs-h4) font-bold leading-(--lh-snug) tracking-(--ls-heading) text-(--text-strong)">
            Request a callback
          </h2>
          <p className="mt-(--space-1) text-(length:--fs-sm) leading-(--lh-body) text-(--text-body)">
            Leave your number and a programme advisor will call you at a time that suits you.
          </p>
        </div>
      </div>

      {sent ? (
        <div className="mt-(--space-8) flex flex-col gap-(--space-3) py-(--space-8)">
          <span className="font-(family-name:--font-display) text-(length:--fs-h4) font-semibold leading-(--lh-snug) text-(--text-strong)">
            Request received.
          </span>
          <span className="text-(length:--fs-sm) leading-(--lh-body) text-(--text-body)">
            A programme advisor will call you in the {CONTACT.callTimes[callTime].label.toLowerCase()} (
            {CONTACT.callTimes[callTime].hours}).
          </span>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="mt-(--space-6) flex flex-col gap-(--space-5)">
          <div className="grid gap-(--space-5) sm:grid-cols-2">
            <Input theme="light" label="Full name" name="name" autoComplete="name" required minLength={2} maxLength={120} />
            <Input
              theme="light"
              label="Mobile number"
              name="phone"
              type="tel"
              autoComplete="tel"
              placeholder="98765 43210"
              required
              minLength={10}
              maxLength={30}
              pattern="[+0-9 ]{10,30}"
            />
            <Input theme="light" label="Email" name="email" type="email" autoComplete="email" required maxLength={254} />
            <Select theme="light" label="I want to talk about" name="topic" options={CONTACT.topics} placeholder="Choose a topic" required />
          </div>

          <div role="radiogroup" aria-labelledby="call-time" className="flex flex-col gap-(--space-2)">
            <span id="call-time" className="text-(length:--fs-sm) font-medium leading-(--lh-snug) text-(--text-strong)">
              Best time to call
            </span>
            <div className="grid gap-(--space-3) sm:grid-cols-3">
              {CONTACT.callTimes.map((t, i) => (
                <ChoiceOption key={t.label} indicator description={t.hours} selected={i === callTime} onClick={() => setCallTime(i)}>
                  {t.label}
                </ChoiceOption>
              ))}
            </div>
          </div>

          <Checkbox theme="light" name="consent" checked={consent} onChange={setConsent}>
            I agree to be contacted by AI4Impact by phone, SMS, email or WhatsApp about my enquiry. Your details are
            handled in line with our{" "}
            <Link href="/privacy" className="font-medium text-(--text-strong) underline underline-offset-2">
              Privacy Policy
            </Link>{" "}
            and the DPDP Act 2023.
          </Checkbox>
          <input name="website" tabIndex={-1} aria-hidden="true" autoComplete="off" className="hidden" />
          {error && (
            <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">
              {error}
            </p>
          )}
          <div>
            <Button variant="primary" leadingIcon={PhoneCall} disabled={!consent || busy} type="submit">
              {busy ? "Sending request…" : "Request a callback"}
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}
