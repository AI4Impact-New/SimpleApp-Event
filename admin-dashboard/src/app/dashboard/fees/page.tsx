"use client";
import { useEffect, useState, useRef } from "react";
import Link from "next/link";
import { Select } from '@/components/ui/Select';
import {
  billing,
  money,
  Price,
  Order,
  PaymentGatewayConfig,
} from "@/services/billing";
import { errorMessage } from "@/services/learning";
import {
  canRefundOrder,
  RefundOrderModal,
  RefundableOrder,
} from "@/components/RefundOrderModal";
const input = "rounded-lg border border-gray-300 px-3 py-2 w-full";
export default function Fees() {
  const [prices, setPrices] = useState<Price[]>([]),
    [orders, setOrders] = useState<Order[]>([]),
    [gateway, setGateway] = useState<PaymentGatewayConfig | null>(null),
    [switchingGateway, setSwitchingGateway] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [email, setEmail] = useState(""),
    [course, setCourse] = useState(""),
    [link, setLink] = useState(""),
    [refundOrder, setRefundOrder] = useState<RefundableOrder | null>(null);
  const retry = useRef<{ signature: string; id: string } | null>(null);
  async function load() {
    const [p, o, g] = await Promise.all([
      billing.adminCatalog(),
      billing.orders(true),
      billing.gateway().catch(() => null),
    ]);
    setPrices(p);
    setOrders(o);
    setGateway(
      g && typeof g === "object" && !Array.isArray(g) && Array.isArray(g.providers)
        ? g
        : null,
    );
    // Payment links need a published course; drafts are listed only for pricing.
    setCourse((v) => v || p.find((x) => x.status !== "draft")?.id || "");
  }
  useEffect(() => {
    void load().catch((e) => setError(errorMessage(e)));
  }, []);
  async function act(fn: () => Promise<void>) {
    setError("");
    setNotice("");
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  const activeGatewayInfo = gateway?.providers.find(
    (p) => p.id === gateway.active_provider,
  );
  async function switchGateway(provider: "payintelli" | "razorpay") {
    if (switchingGateway || gateway?.active_provider === provider) return;
    setError("");
    setNotice("");
    setSwitchingGateway(true);
    try {
      const updated = await billing.setGateway(provider);
      setGateway(updated);
      const label = provider === "payintelli" ? "NTT (PayIntelli)" : "Razorpay";
      setNotice(
        `Active payment gateway switched to ${label}. New student checkouts will use ${label}.`,
      );
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSwitchingGateway(false);
    }
  }
  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold">Fees & payment links</h1>
        <p className="mt-2 text-sm text-gray-600">
          Edit marked prices and discounts, including for draft courses before
          they go live. You can also set the price on each course&apos;s edit
          form. Existing orders keep their original quoted amounts.
        </p>
      </header>
      {gateway && (
        <section className="rounded-xl border bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold">Payment gateway</h2>
              <p className="text-sm text-gray-600">
                Choose which payment gateway handles new AI4Impact student and
                Programme+ checkouts. Existing initiated links keep their original
                gateway.
              </p>
            </div>
            {activeGatewayInfo ? (
              <span className="inline-flex items-center gap-2 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800 border border-emerald-200">
                Active: {activeGatewayInfo.label}
                {activeGatewayInfo.mode ? ` · ${activeGatewayInfo.mode} mode` : ""}
              </span>
            ) : (
              <span className="inline-flex items-center rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800 border border-amber-200">
                No gateway active
              </span>
            )}
          </div>
          <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Active payment gateway">
            {gateway.providers.map((p) => {
              const selected = gateway.active_provider === p.id;
              const disabled = switchingGateway || !p.enabled || !p.configured;
              return (
                <button
                  key={p.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={disabled}
                  onClick={() => void switchGateway(p.id)}
                  className={`flex items-start justify-between gap-3 rounded-xl border p-4 text-left transition ${
                    selected
                      ? "border-primary-600 bg-primary-50/40 ring-2 ring-primary-600/20"
                      : "border-gray-200 bg-white hover:border-gray-300"
                  } disabled:cursor-not-allowed disabled:opacity-60`}
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-gray-900">
                        {p.label}
                      </span>
                      {p.mode && (
                        <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-700">
                          {p.mode}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-gray-600">
                      {!p.enabled
                        ? "Not enabled in server configuration"
                        : !p.configured
                          ? p.error || "Missing server credentials"
                          : selected
                            ? "Currently handling new student checkouts"
                            : `Click to switch new checkouts to ${p.label}`}
                    </p>
                  </div>
                  <span
                    className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                      selected
                        ? "border-primary-600 bg-primary-600 text-white"
                        : "border-gray-300 bg-white"
                    }`}
                  >
                    {selected && (
                      <span className="h-2 w-2 rounded-full bg-white" />
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}
      <p className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm">
        {activeGatewayInfo?.mode === "test"
          ? `${activeGatewayInfo.label} test checkout is restricted to authorized QA accounts. `
          : ""}
        Verified capture grants course access. Historical demo orders do not enrol students.
      </p>
      {error && (
        <p role="alert" className="rounded-lg bg-red-50 p-4 text-red-700">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="rounded-lg bg-green-50 p-4 text-green-800">
          {notice}
        </p>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        {prices.map((p) => (
          <form
            key={p.id}
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget),
                v = Number(f.get("price"));
              void act(async () => {
                if (
                  !Number.isFinite(v) ||
                  v < 0 ||
                  Math.abs(v * 100 - Math.round(v * 100)) > 0.00001
                )
                  throw new Error(
                    "Enter a non-negative price with at most two decimals.",
                  );
                await billing.price(
                  p.id,
                  Math.round(v * 100),
                  String(f.get("discount")),
                );
                await load();
                setNotice(
                  "Pricing saved. New orders will use the updated amount.",
                );
              });
            }}
            className="rounded-xl border bg-white p-5 space-y-3"
          >
            <div className="flex items-start justify-between gap-3">
              <h2 className="font-semibold">
                {p.title}
                {p.status === "draft" && (
                  <span className="ml-2 rounded-full bg-gray-100 px-2 py-0.5 align-middle text-xs font-medium text-gray-700">
                    Draft
                  </span>
                )}
              </h2>
              <Link href={`/dashboard/courses/${p.id}/edit`} className="shrink-0 text-sm text-primary-700 underline">
                Edit course
              </Link>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <label className="text-sm">
                Marked price (INR)
                <input
                  aria-label={`Marked price for ${p.title}`}
                  name="price"
                  type="number"
                  min="0"
                  max="10000000"
                  step="0.01"
                  required
                  defaultValue={p.marked_price_paise / 100}
                  className={input}
                />
              </label>
              <label className="text-sm">
                Discount (%)
                <input
                  aria-label={`Discount for ${p.title}`}
                  name="discount"
                  type="number"
                  min="0"
                  max="100"
                  step="0.01"
                  required
                  defaultValue={p.discount_percentage}
                  className={input}
                />
              </label>
            </div>
            <p className="text-sm">
              Current discount: {money(p.discount_paise)} · Total:{" "}
              <strong>{money(p.total_paise)}</strong>
            </p>
            <button
              disabled={busy}
              className="rounded-lg bg-primary-600 text-white px-4 py-2 disabled:opacity-50"
            >
              Save pricing
            </button>
          </form>
        ))}
      </div>
      <section className="rounded-xl border bg-white p-5">
        <h2 className="text-lg font-semibold">Create a payment link</h2>
        <p className="text-sm text-gray-600 my-2">
          Use an existing student account email. Only that student can complete
          secure checkout.
        </p>
        <form
          className="grid gap-4 md:grid-cols-3"
          onSubmit={(e) => {
            e.preventDefault();
            void act(async () => {
              const signature = course + email.trim().toLowerCase();
              if (!retry.current || retry.current.signature !== signature)
                retry.current = { signature, id: crypto.randomUUID() };
              const o = await billing.create(
                course,
                retry.current.id,
                email.trim(),
              );
              setLink(o.checkout_url);
              retry.current = null;
              await load();
              setNotice(
                "Payment link created. Copy and share it manually; no message was sent.",
              );
            });
          }}
        >
          <label className="text-sm">
            Course
            <Select
              aria-label="Payment link course"
              className={input}
              value={course}
              onChange={(e) => setCourse(e.target.value)}
            >
              {prices.filter((p) => p.status !== "draft").map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </Select>
          </label>
          <label className="text-sm">
            Student email
            <input
              aria-label="Payment link student email"
              type="email"
              required
              className={input}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <button
            disabled={busy || !course}
            className="self-end rounded-lg bg-primary-600 text-white px-4 py-2 disabled:opacity-50"
          >
            Create payment link
          </button>
        </form>
        {link && (
          <div className="mt-4">
            <label className="text-sm">
              Checkout link
              <input
                aria-label="Generated payment link"
                readOnly
                value={link}
                className={input}
              />
            </label>
            <button
              className="mt-2 underline text-sm"
              onClick={() =>
                void act(async () => {
                  await navigator.clipboard.writeText(link);
                  setNotice("Link copied.");
                })
              }
            >
              Copy link
            </button>
          </div>
        )}
      </section>
      <section className="rounded-xl border bg-white p-5">
        <h2 className="text-lg font-semibold mb-4">Orders & receipts</h2>
        <p className="text-sm text-gray-500 mb-3">
          Latest 200 orders. Test payments are labelled separately from live payments.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left border-b">
                <th className="p-3">Student / course</th>
                <th className="p-3">Total</th>
                <th className="p-3">Status</th>
                <th className="p-3">Actions</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((o) => (
                <tr key={o.id} className="border-b">
                  <td className="p-3">
                    {o.buyer_email}
                    <br />
                    {o.course_title}
                  </td>
                  <td className="p-3">
                    {money(o.total_paise)}
                    {Boolean(o.refunded_paise) && (
                      <div className="text-xs text-amber-700">
                        Refunded: {money(o.refunded_paise ?? 0)}
                      </div>
                    )}
                  </td>
                  <td className="p-3">{o.status} · {o.demo ? "legacy demo" : o.mode} {o.provider_payment_id ? `· ${o.provider_payment_id}` : ""}</td>
                  <td className="p-3">
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        disabled={busy}
                        onClick={() => void act(() => billing.invoice(o.id))}
                        className="text-primary-700 underline"
                      >
                        Download PDF
                      </button>
                      {canRefundOrder(o) && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setRefundOrder(o)}
                          className="rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                        >
                          Refund
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!orders.length && (
            <p className="p-4 text-gray-500">No orders yet.</p>
          )}
        </div>
      </section>
      <RefundOrderModal
        order={refundOrder}
        onClose={() => setRefundOrder(null)}
        onRefunded={async (updated, amountPaise) => {
          setOrders((prev) =>
            prev.map((row) => (row.id === updated.id ? updated : row)),
          );
          setRefundOrder(null);
          await load();
          setNotice(
            `Refund of ${money(amountPaise)} issued for ${updated.buyer_email}.`,
          );
        }}
      />
    </div>
  );
}
