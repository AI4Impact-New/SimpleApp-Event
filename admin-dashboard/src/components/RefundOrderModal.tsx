"use client";
import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { billing, money, Order } from "@/services/billing";
import { errorMessage } from "@/services/learning";

export type RefundableOrder = {
  id: string;
  status: string;
  total_paise: number;
  refunded_paise?: number;
  provider?: "razorpay" | "payintelli";
  payment_provider?: string;
  provider_order_id?: string;
  provider_payment_id?: string;
  buyer_email?: string;
  course_title?: string;
  demo?: boolean;
};

export function isPayIntelliOrder(order: RefundableOrder): boolean {
  if (
    order.provider_payment_id?.startsWith("pay_") ||
    order.provider_order_id?.startsWith("order_")
  ) {
    return false;
  }
  return (
    order.provider === "payintelli" ||
    Boolean(order.provider_order_id || order.provider_payment_id)
  );
}

export function canRefundOrder(order: RefundableOrder): boolean {
  if (order.demo) return false;
  if (isPayIntelliOrder(order)) {
    return (
      order.status === "paid" &&
      (order.refunded_paise ?? 0) === 0 &&
      Boolean(order.provider_order_id || order.provider_payment_id)
    );
  }
  return (
    (order.status === "paid" || order.status === "partially_refunded") &&
    Boolean(order.provider_payment_id?.startsWith("pay_")) &&
    (order.refunded_paise ?? 0) < order.total_paise
  );
}

type Props = {
  order: RefundableOrder | null;
  onClose: () => void;
  onRefunded: (updated: Order, refundedAmountPaise: number) => Promise<void> | void;
};

export function RefundOrderModal({ order, onClose, onRefunded }: Props) {
  const [amountInput, setAmountInput] = useState("");
  const [showComments, setShowComments] = useState(false);
  const [comments, setComments] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const retryRef = useRef<{ signature: string; id: string } | null>(null);

  const refundedSoFar = order?.refunded_paise ?? 0;
  const remainingPaise = order
    ? Math.max(0, order.total_paise - refundedSoFar)
    : 0;

  useEffect(() => {
    if (!order) return;
    setAmountInput(((Math.max(0, order.total_paise - (order.refunded_paise ?? 0))) / 100).toFixed(2));
    setShowComments(false);
    setComments("");
    setError("");
    setSubmitting(false);
    retryRef.current = null;
  }, [order?.id, order?.total_paise, order?.refunded_paise]);

  if (!order) return null;

  const payintelliFullOnly = isPayIntelliOrder(order);
  const parsedRupees = Number(amountInput);
  const validDecimals =
    amountInput.trim() !== "" &&
    Number.isFinite(parsedRupees) &&
    parsedRupees > 0 &&
    Math.abs(parsedRupees * 100 - Math.round(parsedRupees * 100)) < 0.0001;
  const amountPaise = validDecimals ? Math.round(parsedRupees * 100) : 0;
  const isValidAmount =
    validDecimals && amountPaise >= 1 && amountPaise <= remainingPaise;
  const isFullRefund = isValidAmount && amountPaise === remainingPaise;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!order || submitting) return;
    setError("");
    if (!validDecimals || amountPaise < 1) {
      setError("Enter a positive refund amount with at most two decimal places.");
      return;
    }
    if (amountPaise > remainingPaise) {
      setError(
        `Refund amount cannot exceed remaining balance (${money(remainingPaise)}).`,
      );
      return;
    }
    const trimmedReason = comments.trim();
    const signature = `${order.id}:${amountPaise}:${trimmedReason}`;
    if (!retryRef.current || retryRef.current.signature !== signature) {
      retryRef.current = { signature, id: crypto.randomUUID() };
    }
    setSubmitting(true);
    try {
      const updated = await billing.refund(
        order.id,
        retryRef.current.id,
        amountPaise,
        trimmedReason || undefined,
      );
      retryRef.current = null;
      await onRefunded(updated, amountPaise);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="refund-modal-title"
    >
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <h3 id="refund-modal-title" className="text-lg font-semibold text-slate-900">
            Refund Payment
          </h3>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Close refund dialog"
            className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 p-5">
          <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600 space-y-1">
            {(order.buyer_email || order.course_title) && (
              <p className="font-medium text-slate-800">
                {[order.buyer_email, order.course_title].filter(Boolean).join(" · ")}
              </p>
            )}
            <p className="break-all">
              Payment ID: <span className="font-mono">{order.provider_payment_id}</span>
            </p>
            <p>
              Paid: <strong>{money(order.total_paise)}</strong>
              {refundedSoFar > 0 && (
                <>
                  {" · "}Refunded so far: <strong>{money(refundedSoFar)}</strong>
                </>
              )}
              {" · "}Refundable: <strong>{money(remainingPaise)}</strong>
            </p>
          </div>
          <div>
            <label
              htmlFor="refund-amount-input"
              className="block text-sm font-medium text-slate-800"
            >
              Refund Amount <span className="text-rose-600">*</span>
            </label>
            <div className="mt-1.5 flex items-center rounded-lg border border-slate-300 bg-white focus-within:border-primary-600 focus-within:ring-1 focus-within:ring-primary-600">
              <span className="pl-3 pr-2 text-sm text-slate-500 select-none">₹</span>
              <input
                id="refund-amount-input"
                aria-label="Refund Amount"
                type="number"
                step="0.01"
                min="0.01"
                max={(remainingPaise / 100).toFixed(2)}
                required
                readOnly={payintelliFullOnly}
                disabled={submitting}
                value={amountInput}
                onChange={(e) => {
                  if (payintelliFullOnly) return;
                  setError("");
                  setAmountInput(e.target.value);
                }}
                className="w-full rounded-r-lg py-2 pr-3 text-sm outline-none disabled:bg-slate-50 read-only:bg-slate-50"
              />
            </div>
            <p className="mt-1.5 text-xs text-slate-500">
              {payintelliFullOnly
                ? "NTT (PayIntelli) supports full refunds only."
                : isFullRefund
                  ? "This will be a full refund. Change amount for a partial refund."
                  : isValidAmount
                    ? `This will be a partial refund (${money(remainingPaise - amountPaise)} will remain paid).`
                    : `Enter up to ${money(remainingPaise)}.`}
            </p>
            {isFullRefund && (
              <p className="mt-1 text-xs text-amber-700">
                Full refund revokes course/Programme+ access tied to this order and emails an updated receipt.
              </p>
            )}
          </div>
          <div>
            {!showComments ? (
              <button
                type="button"
                disabled={submitting}
                onClick={() => setShowComments(true)}
                className="text-sm font-medium text-primary-700 hover:underline disabled:opacity-50"
              >
                + Add Comments (Optional)
              </button>
            ) : (
              <label className="block text-sm font-medium text-slate-800">
                Comments (Optional)
                <input
                  aria-label="Refund comments"
                  type="text"
                  maxLength={200}
                  disabled={submitting}
                  placeholder="Reason or note stored on refund"
                  value={comments}
                  onChange={(e) => setComments(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-primary-600 focus:ring-1 focus:ring-primary-600"
                />
              </label>
            )}
          </div>
          {error && (
            <p role="alert" className="rounded-lg bg-red-50 p-3 text-xs text-red-700">
              {error}
            </p>
          )}
          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || remainingPaise <= 0}
              className="rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700 disabled:opacity-50"
            >
              {submitting
                ? "Issuing refund..."
                : isFullRefund
                  ? "Issue Full refund"
                  : "Issue Partial refund"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
