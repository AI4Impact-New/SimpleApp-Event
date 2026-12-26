"use client";
import { useCallback, useEffect, useState } from "react";
import { X } from "lucide-react";
import {
  billing,
  PaymentGatewayConfig,
  GatewayProviderInfo,
} from "@/services/billing";
import { errorMessage } from "@/services/learning";

export default function CheckoutAdministration() {
  const [gateway, setGateway] = useState<PaymentGatewayConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [pendingProvider, setPendingProvider] =
    useState<GatewayProviderInfo | null>(null);
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState("");
  const [modalError, setModalError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const g = await billing.gateway();
      setGateway(
        g &&
          typeof g === "object" &&
          !Array.isArray(g) &&
          Array.isArray(g.providers)
          ? g
          : null,
      );
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const activeGatewayInfo = gateway?.providers.find(
    (p) => p.id === gateway.active_provider,
  );

  function requestSwitch(provider: GatewayProviderInfo) {
    if (switching || !provider.enabled || !provider.configured) return;
    if (gateway?.active_provider === provider.id) return;
    setError("");
    setNotice("");
    setModalError("");
    setPendingProvider(provider);
  }

  async function confirmSwitch() {
    if (!pendingProvider || switching) return;
    setSwitching(true);
    setModalError("");
    setError("");
    setNotice("");
    try {
      const updated = await billing.setGateway(pendingProvider.id);
      setGateway(updated);
      const label = pendingProvider.label;
      setPendingProvider(null);
      setNotice(
        `Active payment gateway switched to ${label}. New student checkouts will use ${label}.`,
      );
    } catch (e) {
      setModalError(errorMessage(e));
    } finally {
      setSwitching(false);
    }
  }

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold">Checkout administration</h1>
        <p className="mt-2 text-sm text-gray-600">
          Manage which payment gateway handles new AI4Impact student,
          Programme+, and payment-link checkouts. Existing initiated checkout
          links keep their original gateway.
        </p>
      </header>

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-red-50 p-4 text-sm text-red-700"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void load()}
            className="font-medium underline"
          >
            Retry
          </button>
        </div>
      )}

      {notice && (
        <p
          role="status"
          className="rounded-lg bg-green-50 p-4 text-sm text-green-800"
        >
          {notice}
        </p>
      )}

      {loading ? (
        <section className="rounded-xl border bg-white p-6 text-sm text-gray-500">
          Loading checkout configuration…
        </section>
      ) : gateway ? (
        <section className="rounded-xl border bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold">Payment gateway</h2>
              <p className="text-sm text-gray-600">
                Select between NTT (PayIntelli) and Razorpay. You will be asked
                to confirm before the active gateway changes.
              </p>
            </div>
            {activeGatewayInfo ? (
              <span className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800">
                Active: {activeGatewayInfo.label}
              </span>
            ) : (
              <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800">
                No gateway active
              </span>
            )}
          </div>

          <div
            className="grid gap-3 sm:grid-cols-2"
            role="radiogroup"
            aria-label="Active payment gateway"
          >
            {gateway.providers.map((p) => {
              const selected = gateway.active_provider === p.id;
              const disabled = switching || !p.enabled || !p.configured;
              return (
                <button
                  key={p.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={disabled}
                  onClick={() => requestSwitch(p)}
                  className={`flex items-start justify-between gap-3 rounded-xl border p-4 text-left transition ${
                    selected
                      ? "border-primary-600 bg-primary-50/40 ring-2 ring-primary-600/20"
                      : "border-gray-200 bg-white hover:border-gray-300"
                  } disabled:cursor-not-allowed disabled:opacity-60`}
                >
                  <div>
                    <span className="font-semibold text-gray-900">
                      {p.label}
                    </span>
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

          {gateway.updated_at && (
            <p className="text-xs text-gray-500">
              Last switched:{" "}
              {new Date(gateway.updated_at).toLocaleString("en-IN", {
                timeZone: "Asia/Kolkata",
              })}{" "}
              IST
            </p>
          )}
        </section>
      ) : (
        !error && (
          <section className="rounded-xl border bg-white p-6 text-sm text-gray-500">
            Payment gateway configuration is unavailable.
          </section>
        )
      )}

      {pendingProvider && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-gateway-title"
          onKeyDown={(e) => {
            if (e.key === "Escape" && !switching) {
              setPendingProvider(null);
              setModalError("");
            }
          }}
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <h3
                id="confirm-gateway-title"
                className="text-lg font-semibold text-slate-900"
              >
                Switch payment gateway?
              </h3>
              <button
                type="button"
                disabled={switching}
                onClick={() => {
                  setPendingProvider(null);
                  setModalError("");
                }}
                aria-label="Close confirmation dialog"
                className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-4 p-5">
              <p className="text-sm text-slate-700">
                You are about to switch new checkouts from{" "}
                <strong>{activeGatewayInfo?.label || "no active gateway"}</strong>{" "}
                to <strong>{pendingProvider.label}</strong>.
              </p>
              <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                New course, Programme+, and payment-link checkouts will route to{" "}
                <strong>{pendingProvider.label}</strong> within a few seconds.
                Already-initiated checkout links will stay on their original
                gateway.
              </p>
              {modalError && (
                <p
                  role="alert"
                  className="rounded-lg bg-red-50 p-3 text-xs text-red-700"
                >
                  {modalError}
                </p>
              )}
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={switching}
                  onClick={() => {
                    setPendingProvider(null);
                    setModalError("");
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={switching}
                  onClick={() => void confirmSwitch()}
                  className="rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700 disabled:opacity-50"
                >
                  {switching
                    ? "Switching..."
                    : `Switch to ${pendingProvider.label}`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
