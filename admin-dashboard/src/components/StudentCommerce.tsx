"use client";
import Link from "next/link";
import { openRazorpay, formatPaymentFailure, type PaymentFailureDiagnosis } from "@/utils/razorpay";
import { openPayIntelli } from "@/utils/payintelli";
import { useEffect, useState, useRef } from "react";
import { useSearchParams } from "next/navigation";
import { billing, money, Price, Order } from "@/services/billing";
import { errorMessage } from "@/services/learning";
import { decodeJwtPayload } from "@/utils/jwt";
import { STUDENT_PORTAL_URL } from "@/utils/studentPortal";

export function StudentCommerce({ checkout = false }: { checkout?: boolean }) {
  const params = useSearchParams(),
    selectedSlug = params?.get("course"),
    oid = checkout ? params?.get("order") : null;
  const [ready, setReady] = useState(false),
    [authenticated, setAuthenticated] = useState(false),
    [prices, setPrices] = useState<Price[]>([]),
    [orders, setOrders] = useState<Order[]>([]),
    [order, setOrder] = useState<Order | null>(null),
    [error, setError] = useState(""),
    [failureDiagnosis, setFailureDiagnosis] = useState<PaymentFailureDiagnosis | null>(null),
    [busy, setBusy] = useState(false);
  const retry = useRef<{ course: string; id: string } | null>(null);
  async function load() {
    if (checkout) {
      if (!oid) throw new Error("This payment link is missing its order ID.");
      setOrder(await billing.order(oid));
    } else {
      const [p, o] = await Promise.all([billing.catalog(), billing.orders()]);
      setPrices(
        selectedSlug
          ? [...p].sort(
              (a, b) =>
                Number(b.slug === selectedSlug) -
                Number(a.slug === selectedSlug),
            )
          : p,
      );
      setOrders(o);
    }
  }
  useEffect(() => {
    const token =
        localStorage.getItem("auth_id_token") ||
        localStorage.getItem("auth_token"),
      payload = token ? decodeJwtPayload(token) : null;
    const ok = !!payload && Number(payload.exp) * 1000 > Date.now();
    setAuthenticated(ok);
    setReady(true);
    if (ok) void load().catch((e) => setError(errorMessage(e)));
  }, [oid, checkout, selectedSlug]); // eslint-disable-line react-hooks/exhaustive-deps
  async function act(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  function signIn() {
    sessionStorage.setItem(
      "post_login_path",
      checkout && oid
        ? "/checkout?order=" + encodeURIComponent(oid)
        : selectedSlug
          ? "/student?course=" + encodeURIComponent(selectedSlug)
          : "/student",
    );
    window.location.assign("/login?portal=student");
  }
  return (
    <div className="min-h-screen bg-slate-50 text-slate-950">
      <header className="border-b bg-white">
        <div className="max-w-5xl mx-auto p-5 flex flex-wrap justify-between gap-4">
          <Link href="/student" className="font-bold text-xl">
            AI4Impact{" "}
            <span className="text-sm font-normal">Student portal</span>
          </Link>
          <nav className="flex gap-4 text-sm">
            <Link href="/student">Courses & purchase history</Link>
            <Link href="/login">Admin sign in</Link>
          </nav>
        </div>
      </header>
      <main className="max-w-5xl mx-auto p-5 sm:p-8 space-y-6">
        <div>
          <p className="text-sm text-primary-700 font-semibold">
            Razorpay checkout
          </p>
          <h1 className="text-3xl font-bold mt-2">
            {checkout ? "Checkout" : "Courses & purchase history"}
          </h1>
        </div>
        <p className="border border-amber-300 bg-amber-50 rounded-xl p-4 text-sm">
          Test checkout is restricted to authorized QA accounts and collects no real money. Course access is granted after backend verification. Historical demo orders do not grant access. Receipts are not GST tax invoices.
        </p>
        {error && (
          <p role="alert" className="bg-red-50 text-red-800 p-4 rounded-lg">
            {error}{" "}
            <button onClick={() => void act(load)} className="underline">
              Retry
            </button>
          </p>
        )}
        {!ready ? (
          <p>Loading…</p>
        ) : !authenticated ? (
          <section className="bg-white rounded-xl border p-6">
            <h2 className="font-semibold text-lg">
              Sign in to your student account
            </h2>
            <p className="text-sm text-slate-600 my-3">
              Payment links and purchase history belong to your account. A link
              cannot be used to view another student’s order.
            </p>
            <button
              onClick={signIn}
              className="bg-primary-600 text-white px-5 py-3 rounded-lg"
            >
              Sign in with Cognito
            </button>
          </section>
        ) : checkout ? (
          order && (
            <section className="bg-white rounded-xl border p-6 space-y-4">
              <h2 className="text-xl font-semibold">{order.course_title}</h2>
              <p className="text-sm text-gray-500">Order {order.id}</p>
              <dl className="space-y-3">
                <div className="flex justify-between">
                  <dt>Marked price</dt>
                  <dd>{money(order.marked_price_paise)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt>Discount ({order.discount_bps / 100}%)</dt>
                  <dd>−{money(order.discount_paise)}</dd>
                </div>
                {(order.tax_paise ?? 0) > 0 && (
                  <div className="flex justify-between">
                    <dt>GST ({order.tax_percentage ?? (order.tax_bps ?? 1800) / 100}%)</dt>
                    <dd>{money(order.tax_paise!)}</dd>
                  </div>
                )}
                <div className="flex justify-between border-t pt-3 text-lg font-semibold">
                  <dt>Total</dt>
                  <dd>{money(order.total_paise)}</dd>
                </div>
              </dl>
              <p className="text-sm">
                Status: <strong>{order.status}</strong> · Link expires{" "}
                {new Date(order.expires_at).toLocaleString()}
              </p>
              <div className="flex flex-wrap gap-4">
                {!order.demo && order.status === "pending" && (() => {
                  const locked = !order.provider_order_id && !order.provider_payment_id
                    ? undefined
                    : order.provider ?? (order.provider_order_id?.startsWith("order_") || order.provider_payment_id?.startsWith("pay_") ? "razorpay" : "payintelli");
                  return <>
                  {(!locked || locked === "razorpay") && (!order.available_providers || order.available_providers.includes("razorpay")) && (
                    <button disabled={busy} onClick={() => void act(async () => {
                      const prepared = await billing.prepare(order.id, "razorpay");
                      if (prepared.checkout) {
                        let failureInfo: PaymentFailureDiagnosis | null = null;
                        const result = await openRazorpay({
                          ...prepared.checkout,
                          onFailure: (f) => { failureInfo = formatPaymentFailure(f); },
                        });
                        const failedInfo = failureInfo as PaymentFailureDiagnosis | null;
                        if (result) {
                          await billing.verify(order.id, result);
                          setFailureDiagnosis(null);
                          setError("");
                        } else if (failedInfo) {
                          setFailureDiagnosis(failedInfo);
                          setError(failedInfo.message);
                        }
                      }
                      const updated = await billing.reconcile(order.id);
                      if (updated.status === "paid") {
                        setFailureDiagnosis(null);
                        setError("");
                      }
                      setOrder(updated);
                    })} className="bg-primary-600 text-white px-4 py-3 rounded-lg disabled:opacity-50">Pay with Razorpay {order.mode === 'test' ? '· TEST' : ''}</button>
                  )}
                  {(!locked || locked === "payintelli") && (order.available_providers?.includes("payintelli") || process.env.NEXT_PUBLIC_PAYINTELLI_ENABLED === "true") && (
                    <button disabled={busy} onClick={() => void act(async () => {
                      const prepared = await billing.prepare(order.id, "payintelli");
                      if (prepared.payintelli) {
                        const res = await openPayIntelli(prepared.payintelli);
                        if (res.completed) {
                          setFailureDiagnosis(null);
                          setError("");
                        } else if (res.error) {
                          const diag = formatPaymentFailure({ description: res.error });
                          setFailureDiagnosis(diag);
                          setError(diag.message);
                        }
                      }
                      const updated = await billing.reconcile(order.id);
                      if (updated.status === "paid") {
                        setFailureDiagnosis(null);
                        setError("");
                      }
                      setOrder(updated);
                    })} className="border border-primary-600 text-primary-700 bg-white px-4 py-3 rounded-lg disabled:opacity-50">Complete your payment {order.mode === 'test' ? '· TEST' : ''}</button>
                  )}
                  <button disabled={busy} onClick={() => void act(async () => {
                    const updated = await billing.reconcile(order.id);
                    if (updated.status === "paid") {
                      setFailureDiagnosis(null);
                      setError("");
                    }
                    setOrder(updated);
                  })} className="border px-4 py-3 rounded-lg">Check payment status</button>
                </>;
                })()}
                {order.status === "pending" && order.demo && (
                  <>
                    <button
                      disabled={
                        busy ||
                        new Date(order.expires_at).getTime() <= Date.now()
                      }
                      onClick={() =>
                        void act(async () => {
                          setOrder(
                            await billing.finish(order.id, "complete_demo"),
                          );
                        })
                      }
                      className="bg-primary-600 text-white px-4 py-3 rounded-lg disabled:opacity-50"
                    >
                      Complete demo — no charge
                    </button>
                    <button
                      disabled={busy}
                      onClick={() =>
                        void act(async () => {
                          setOrder(await billing.finish(order.id, "cancel"));
                        })
                      }
                      className="border px-4 py-3 rounded-lg"
                    >
                      Cancel demo order
                    </button>
                  </>
                )}
                <button
                  disabled={busy}
                  onClick={() => void act(() => billing.invoice(order.id))}
                  className="underline text-primary-700"
                >
                  Download order receipt PDF
                </button>
              </div>
              {order.status === "paid" && (
                <div className="bg-green-50 border border-green-200 text-green-900 p-5 rounded-xl space-y-3">
                  <div className="flex items-center gap-2">
                    <span className="text-xl font-bold text-green-700">✓</span>
                    <strong className="text-lg">Payment Verified!</strong>
                  </div>
                  <p className="text-sm">
                    You are enrolled in <strong>{order.course_title}</strong>. Your course is unlocked in My learning.
                  </p>
                  <a
                    href={`${STUDENT_PORTAL_URL}/learning/courses/${order.course_id}`}
                    className="inline-block bg-green-700 text-white font-medium px-4 py-2 rounded-lg text-sm"
                  >
                    Go to course workspace
                  </a>
                </div>
              )}
              {failureDiagnosis && order.status !== "paid" && (
                <div className="bg-red-50 border border-red-200 text-red-900 p-5 rounded-xl space-y-3">
                  <div className="flex items-center gap-2">
                    <span className="text-xl font-bold text-red-600">⚠</span>
                    <strong className="text-lg">{failureDiagnosis.title}</strong>
                  </div>
                  <p className="text-sm font-medium">{failureDiagnosis.message}</p>
                  <div className="bg-white border border-red-200 rounded-lg p-3 text-xs space-y-1">
                    <p className="font-semibold text-red-900">Recommended next steps:</p>
                    <p>• <strong>UPI:</strong> Pay with Google Pay, PhonePe, or Paytm for instant approval.</p>
                    <p>• <strong>Alternate Card:</strong> Try a different debit or credit card with sufficient balance.</p>
                    <p>• <strong>Netbanking:</strong> Select Netbanking from the Razorpay modal.</p>
                    <p>• <em>No money was debited from your account.</em></p>
                  </div>
                </div>
              )}
              {order.status === "demo_completed" && (
                <p
                  role="status"
                  className="bg-green-50 text-green-800 p-4 rounded-lg"
                >
                  Demo completed. No payment was made. Your invoice is available
                  in purchase history.
                </p>
              )}
            </section>
          )
        ) : (
          <>
            <section>
              <h2 className="text-xl font-semibold mb-4">Courses</h2>
              <div className="grid md:grid-cols-2 gap-4">
                {prices.map((p) => (
                  <article
                    key={p.id}
                    className="rounded-xl border bg-white p-5 space-y-3"
                  >
                    <h3 className="font-semibold">{p.title}</h3>
                    <p>
                      {p.discount_percentage > 0 && (
                        <>
                          <del className="text-gray-500">
                            {money(p.marked_price_paise)}
                          </del>{" "}
                          <span>{p.discount_percentage}% off</span>
                          <br />
                        </>
                      )}
                      <strong className="text-xl">
                        {money(p.total_paise)}
                      </strong>
                    </p>
                    <button
                      disabled={busy}
                      onClick={() =>
                        void act(async () => {
                          if (!retry.current || retry.current.course !== p.id)
                            retry.current = {
                              course: p.id,
                              id: crypto.randomUUID(),
                            };
                          const result = await billing.create(
                            p.id,
                            retry.current.id,
                          );
                          window.location.assign(
                            "/checkout?order=" + encodeURIComponent(result.id),
                          );
                        })
                      }
                      className="bg-primary-600 text-white rounded-lg px-4 py-2 disabled:opacity-50"
                    >
                      Open checkout
                    </button>
                  </article>
                ))}
              </div>
            </section>
            <section className="bg-white rounded-xl border p-5">
              <h2 className="text-xl font-semibold">Purchase history</h2>
              <p className="text-sm text-gray-500 my-2">
                Latest 200 orders. Pending and cancelled orders are included;
                none represent real payments.
              </p>
              {!orders.length ? (
                <p className="py-5">No orders yet.</p>
              ) : (
                <ul className="divide-y">
                  {orders.map((o) => (
                    <li
                      key={o.id}
                      className="py-4 flex flex-wrap justify-between gap-4"
                    >
                      <div>
                        <strong>{o.course_title}</strong>
                        <p className="text-sm text-gray-600">
                          {money(o.total_paise)} · {o.status} ·{" "}
                          {new Date(o.created_at).toLocaleDateString()}
                        </p>
                      </div>
                      <div className="flex gap-4 items-center text-sm">
                        <Link
                          className="underline"
                          href={"/checkout?order=" + o.id}
                        >
                          View order
                        </Link>
                        <button
                          className="underline text-primary-700"
                          disabled={busy}
                          onClick={() => void act(() => billing.invoice(o.id))}
                        >
                          Invoice PDF
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
