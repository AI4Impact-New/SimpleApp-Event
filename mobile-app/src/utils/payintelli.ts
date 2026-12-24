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
  'https://unpkg.com/payintelli-sdk@1.3.0/dist/payintelli-sdk.min.js';

function unwrapPayload(payload: Record<string, unknown> | undefined): Record<string, unknown> {
  if (!payload || typeof payload !== 'object') return {};
  const dataObj =
    payload.data && typeof payload.data === 'object' ? (payload.data as Record<string, unknown>) : {};
  return { ...payload, ...dataObj };
}

function hasAtomPayload(payload: Record<string, unknown> | undefined): boolean {
  const merged = unwrapPayload(payload);
  const atom = merged.atom as Record<string, unknown> | undefined;
  const atomDetails = merged.atomDetails as Record<string, unknown> | undefined;
  const action = merged.action as Record<string, unknown> | undefined;
  return Boolean(
    merged.nttData ||
      merged.ntt_data ||
      merged.atomTokenId ||
      merged.atom_token_id ||
      atom?.atomTokenId ||
      atomDetails?.atomTokenId ||
      String(merged.gateway || '').toLowerCase() === 'atom' ||
      String(merged.provider || '').toLowerCase() === 'atom' ||
      String(action?.type || '').toLowerCase() === 'atom'
  );
}

function hasSdkCheckoutUrl(payload: Record<string, unknown> | undefined): boolean {
  const merged = unwrapPayload(payload);
  const url = merged.sdkCheckoutUrl ?? merged.sdk_checkout_url;
  return typeof url === 'string' && url.trim().length > 0;
}

function getRedirectUrl(payload: Record<string, unknown> | undefined): string {
  const merged = unwrapPayload(payload);
  const action = merged.action as Record<string, unknown> | undefined;
  const raw =
    merged.checkout_url ??
    merged.checkoutUrl ??
    merged.redirect_url ??
    merged.redirectUrl ??
    merged.url ??
    (String(action?.type || '').toLowerCase() === 'redirect' ? action?.url : '');
  return typeof raw === 'string' ? raw.trim() : '';
}

function resolveBaseUrl(environment?: PayIntelliSessionConfig['environment']): string {
  switch (environment) {
    case 'production':
      return 'https://checkout.payintelli.com';
    case 'staging':
      return 'https://checkout-staging.payintelli.com';
    case 'devserver':
      return 'http://localhost:8080';
    case 'development':
    default:
      return 'https://checkout-dev.payintelli.com';
  }
}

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
    html, body { margin: 0; padding: 0; min-height: 100vh; font-family: -apple-system, BlinkMacSystemFont, sans-serif; background: #f8fafc; color: #334155; }
    #status { display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 16px; text-align: center; box-sizing: border-box; }
    #pi-checkout-container { width: 100%; }
  </style>
</head>
<body>
  <p id="status">Opening PayIntelli checkout...</p>
  <div id="pi-checkout-container"></div>
  <script>
    (function () {
      function post(msg) {
        if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
          window.ReactNativeWebView.postMessage(JSON.stringify(msg));
        }
      }
      function hideStatus() {
        var el = document.getElementById('status');
        if (el) el.style.display = 'none';
      }
      // AtomCheckoutService.openModal never invokes onSuccess; instead atomcheckout.js
      // submits a POST form to returnUrl 100ms after submitForm, navigating away and
      // cancelling any in-page setTimeout. Notify React Native synchronously so the host
      // can wait for the POST to finish and close the WebView.
      window.addEventListener('message', function (event) {
        if (event && event.data && event.data.action === 'submitForm') {
          post({ type: 'submitting' });
        }
      });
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
          var container = document.getElementById('pi-checkout-container');
          sdk.checkout.open(${safePayload}, {
            container: container,
            onSuccess: function (data) { post({ type: 'success', data: data }); },
            onClose: function () { post({ type: 'dismiss' }); },
            onError: function (err) {
              var message = typeof err === 'string' ? err : (err && err.message) || 'PayIntelli checkout failed.';
              post({ type: 'error', message: message });
            }
          });
          if (container && container.firstChild) {
            hideStatus();
          }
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

function extractAtomReturnUrl(payload: Record<string, unknown> | undefined): string {
  if (!payload || typeof payload !== 'object') return '';
  const dataObj =
    payload.data && typeof payload.data === 'object' ? (payload.data as Record<string, unknown>) : {};
  const merged = { ...payload, ...dataObj } as Record<string, unknown>;
  const ntt = (merged.nttData || merged.ntt_data || merged.atom || merged.atomDetails || merged) as Record<
    string,
    unknown
  >;
  const raw = ntt?.returnUrl ?? ntt?.return_url ?? merged.returnUrl ?? merged.return_url ?? '';
  return typeof raw === 'string' ? raw.trim() : '';
}

function buildAtomSubmitBridgeScript(returnUrl: string): string {
  const safeReturnUrl = JSON.stringify(returnUrl).replace(/</g, '\\u003c');
  return `(function () {
    if (window.__piAtomSubmitBridge) return;
    window.__piAtomSubmitBridge = true;
    var submitted = false;
    var ru = ${safeReturnUrl};

    function notifyAndSubmit(merchId, encData) {
      if (submitted) return;
      submitted = true;
      if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
        window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'submitting' }));
      }
      var targetRu = ru;
      if (!targetRu) {
        var ruEl = document.getElementById('ru');
        if (ruEl && ruEl.value) targetRu = ruEl.value.trim();
      }
      if (window.parent === window && targetRu && merchId && encData && !document.getElementById('resform')) {
        var submitNow = function () {
          if (!document.body || document.getElementById('resform')) return;
          var form = document.createElement('form');
          form.method = 'POST';
          form.action = targetRu;
          form.id = 'resform';
          var m = document.createElement('input');
          m.type = 'hidden';
          m.name = 'merchId';
          m.value = String(merchId);
          var e = document.createElement('input');
          e.type = 'hidden';
          e.name = 'encData';
          e.value = String(encData);
          form.appendChild(m);
          form.appendChild(e);
          document.body.appendChild(form);
          form.submit();
        };
        if (document.body) {
          setTimeout(submitNow, 50);
        } else {
          document.addEventListener('DOMContentLoaded', submitNow);
        }
      }
    }

    // Case 1: Atom checkout-frame.jsp posts { action: 'submitForm', merchId, encData } to parent
    window.addEventListener('message', function (event) {
      if (!event || !event.data || event.data.action !== 'submitForm') return;
      notifyAndSubmit(event.data.merchId, event.data.encData);
    });

    // Case 2: On mobile WebView (setSupportMultipleWindows=false), proceedNB.jsp navigates
    // the top-level WebView instead of opening a popup, so processResponse.jsp has
    // window.parent.opener === null and throws TypeError on opener.postMessage(...).
    // Shim window.opener so processResponse.jsp hands us merchId + encData cleanly.
    if (!window.opener && window.parent === window) {
      try {
        Object.defineProperty(window, 'opener', {
          configurable: true,
          get: function () {
            return {
              postMessage: function (raw) {
                try {
                  var parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
                  if (parsed && (parsed.encData || parsed.statusCode)) {
                    notifyAndSubmit(parsed.merchId, parsed.encData);
                  }
                } catch (err) {}
              }
            };
          }
        });
      } catch (err) {}
    }
  })(); true;`;
}

export async function openPayIntelli(
  session: PayIntelliSessionConfig,
  _fallbackCheckoutUrl?: string
): Promise<PayIntelliCheckoutResult> {
  const payloadUrl = getRedirectUrl(session.payload);
  const hasUrlOnly = Boolean(
    payloadUrl &&
      /^https?:\/\//i.test(payloadUrl) &&
      !hasAtomPayload(session.payload) &&
      !hasSdkCheckoutUrl(session.payload)
  );

  const urlCompletionScript = `(function () {
    if (window.__piCompletionObserver) return;
    window.__piCompletionObserver = true;
    var sent = false;
    function check() {
      if (sent || !document.body) return;
      var text = document.body.innerText || '';
      if (/payment\\s+successful/i.test(text)) {
        sent = true;
        setTimeout(function () {
          window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'success' }));
        }, 1200);
      } else if (/payment\\s+(declined|failed)/i.test(text)) {
        sent = true;
        setTimeout(function () {
          window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'failed', error: { description: 'Payment was declined or failed.' } }));
        }, 1200);
      }
    }
    var obs = new MutationObserver(check);
    obs.observe(document.documentElement || document.body, { childList: true, subtree: true, characterData: true });
    check();
  })(); true;`;

  const atomReturnUrl = extractAtomReturnUrl(session.payload);
  const res = await openPaymentWebView(
    hasUrlOnly
      ? { title: 'PayIntelli Checkout', url: payloadUrl, injectedJavaScript: urlCompletionScript }
      : {
          title: 'PayIntelli Checkout',
          html: buildPayIntelliHtml(session),
          baseUrl: resolveBaseUrl(session.environment),
          injectedJavaScriptBeforeContentLoaded: buildAtomSubmitBridgeScript(atomReturnUrl),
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
