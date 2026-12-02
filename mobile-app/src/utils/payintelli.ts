import { openPaymentWebView } from '@/components/PaymentWebViewHost';

export type PayIntelliSessionConfig = {
  clientId: string;
  environment?: 'development' | 'staging' | 'production' | 'devserver';
  checkoutId: string;
  transactionId?: string;
  payload: Record<string, unknown>;
};

export type PayIntelliCheckoutResult = {
  completed: boolean;
  cancelled?: boolean;
  error?: string;
  data?: unknown;
};

const DEFAULT_SDK_URL =
  process.env.EXPO_PUBLIC_PAYINTELLI_SDK_URL ||
  'https://unpkg.com/payintelli-sdk@1.0.1-beta.20261125101314/dist/payintelli-sdk.min.js';

function buildPayIntelliHtml(session: PayIntelliSessionConfig): string {
  const safeInit = JSON.stringify({
    clientId: session.clientId,
    environment: session.environment || 'development',
    locale: 'en',
    debug: false,
  }).replace(/</g, '\\u003c');
  const safePayload = JSON.stringify(session.payload || {}).replace(/</g, '\\u003c');
  const safeSdkUrl = JSON.stringify(DEFAULT_SDK_URL).replace(/</g, '\\u003c');

  return `<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <style>
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, sans-serif; display: flex; align-items: center; justify-content: center; height: 100vh; background: #f8fafc; color: #334155; }
  </style>
</head>
<body>
  <p id="status">Opening PayIntelli checkout...</p>
  <script>
    (function () {
      function post(msg) {
        if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
          window.ReactNativeWebView.postMessage(JSON.stringify(msg));
        }
      }
      var s = document.createElement('script');
      s.src = ${safeSdkUrl};
      s.onload = function () {
        try {
          var GlobalSdk = window.PayIntelliClientSDK;
          if (!GlobalSdk) {
            post({ type: 'error', message: 'PayIntelli Web SDK is unavailable.' });
            return;
          }
          var sdk = (GlobalSdk.isInitialized && GlobalSdk.isInitialized() && GlobalSdk.getInstance)
            ? GlobalSdk.getInstance()
            : GlobalSdk.init(${safeInit});
          sdk.checkout.openPopup(${safePayload}, {
            onSuccess: function (data) { post({ type: 'success', data: data }); },
            onClose: function () { post({ type: 'dismiss' }); },
            onError: function (err) {
              var message = typeof err === 'string' ? err : (err && err.message) || 'PayIntelli checkout failed.';
              post({ type: 'error', message: message });
            }
          }).catch(function (err) {
            post({ type: 'error', message: (err && err.message) || 'Could not open PayIntelli checkout.' });
          });
        } catch (e) {
          post({ type: 'error', message: (e && e.message) || 'Could not initialize PayIntelli checkout.' });
        }
      };
      s.onerror = function () {
        post({ type: 'error', message: 'Could not load PayIntelli Web SDK. Please retry.' });
      };
      document.head.appendChild(s);
    })();
  </script>
</body>
</html>`;
}

export async function openPayIntelli(
  session: PayIntelliSessionConfig,
  _fallbackCheckoutUrl?: string
): Promise<PayIntelliCheckoutResult> {
  const payloadUrl = typeof session.payload?.checkout_url === 'string' ? session.payload.checkout_url : '';
  const hasUrlOnly = Boolean(payloadUrl && /^https?:\/\//i.test(payloadUrl) && !session.payload?.nttData);

  const res = await openPaymentWebView(
    hasUrlOnly
      ? { title: 'PayIntelli Checkout', url: payloadUrl }
      : {
          title: 'PayIntelli Checkout',
          html: buildPayIntelliHtml(session),
          baseUrl: 'https://checkout.payintelli.com',
        }
  );

  if (res.type === 'success') {
    return { completed: true, data: res.data };
  }
  if (res.type === 'error') {
    return { completed: false, error: res.message || 'PayIntelli checkout failed.' };
  }
  return { completed: false, cancelled: true };
}
