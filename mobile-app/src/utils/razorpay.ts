import { openPaymentWebView } from '@/components/PaymentWebViewHost';

export type CheckoutResult = { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string };
export type CheckoutFailure = {
  description: string;
  code?: string;
  reason?: string;
  step?: string;
  source?: string;
};
export type PaymentFailureDiagnosis = {
  title: string;
  message: string;
  reasonCode: string;
  suggestion: string;
};

export function formatPaymentFailure(failure?: CheckoutFailure | null): PaymentFailureDiagnosis {
  return {
    title: 'Payment Declined by Bank',
    message: failure?.description || 'Payment was declined by your bank or provider. No money was deducted.',
    reasonCode: failure?.reason || failure?.code || 'bank_declined',
    suggestion: 'Try paying with UPI, another card, or Netbanking.',
  };
}

export type OpenRazorpayOptions = Record<string, unknown> & {
  onFailure?: (failure: CheckoutFailure) => void;
};

function buildRazorpayHtml(options: Record<string, unknown>): string {
  const safeJson = JSON.stringify(options).replace(/</g, '\\u003c');
  return `<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <style>
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, sans-serif; display: flex; align-items: center; justify-content: center; height: 100vh; background: #f8fafc; color: #334155; }
  </style>
  <script src="https://checkout.razorpay.com/v1/checkout.js"></script>
</head>
<body>
  <p id="status">Opening Razorpay checkout...</p>
  <script>
    (function () {
      function post(msg) {
        if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
          window.ReactNativeWebView.postMessage(JSON.stringify(msg));
        }
      }
      if (!window.Razorpay) {
        post({ type: 'error', message: 'Could not load Razorpay checkout. Please retry.' });
        return;
      }
      var lastFailure = null;
      var opts = ${safeJson};
      opts.handler = function (res) {
        post({ type: 'success', data: res });
      };
      opts.modal = Object.assign({}, opts.modal || {}, {
        ondismiss: function () {
          if (lastFailure) {
            post({ type: 'failed', error: lastFailure });
          } else {
            post({ type: 'dismiss' });
          }
        }
      });
      try {
        var rzp = new window.Razorpay(opts);
        if (typeof rzp.on === 'function') {
          rzp.on('payment.failed', function (resp) {
            var err = (resp && resp.error) || {};
            lastFailure = {
              description: err.description || 'Payment was declined by your bank or provider.',
              code: err.code,
              reason: err.reason,
              step: err.step,
              source: err.source
            };
          });
        }
        rzp.open();
      } catch (e) {
        post({ type: 'error', message: (e && e.message) || 'Could not open Razorpay checkout.' });
      }
    })();
  </script>
</body>
</html>`;
}

export async function openRazorpay(options: OpenRazorpayOptions): Promise<CheckoutResult | null> {
  const { onFailure, ...checkoutOptions } = options;
  const res = await openPaymentWebView({
    title: 'Razorpay Checkout',
    html: buildRazorpayHtml(checkoutOptions),
    baseUrl: 'https://checkout.razorpay.com',
  });

  if (res.type === 'success' && res.data) {
    return res.data as CheckoutResult;
  }
  if (res.type === 'failed') {
    onFailure?.(
      (res.error as CheckoutFailure) || {
        description: 'Payment was declined by your bank or provider.',
      }
    );
    return null;
  }
  if (res.type === 'error') {
    throw new Error(res.message || 'Could not open Razorpay checkout.');
  }
  return null;
}
