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

type PayIntelliCheckoutHandle = {
  submit: () => void;
  close: () => void;
};

type PayIntelliCheckoutOptions = {
  container?: HTMLElement | string;
  showPayButton?: boolean;
  onValidationChanged?: (state: { isValid: boolean; errors: Record<string, string | undefined> }) => void;
  onSuccess: (payment: unknown) => void;
  onError: (err: { error?: string; message?: string } | Error | string) => void;
  onClose?: () => void;
};

type PayIntelliSdkInstance = {
  checkout: {
    open: (response: Record<string, unknown>, options: PayIntelliCheckoutOptions) => PayIntelliCheckoutHandle;
  };
};

declare global {
  interface Window {
    PayIntelliClientSDK?: {
      init: (config: Record<string, unknown>) => PayIntelliSdkInstance;
      isInitialized?: () => boolean;
      getInstance?: () => PayIntelliSdkInstance;
    };
  }
}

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

function createIframeOverlay(onCloseRequest: () => void): {
  overlay: HTMLDivElement;
  container: HTMLDivElement;
  remove: () => void;
} {
  const overlay = document.createElement('div');
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', 'Secure Checkout');
  Object.assign(overlay.style, {
    position: 'fixed',
    inset: '0',
    zIndex: '99999',
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '16px',
    boxSizing: 'border-box',
  });

  const panel = document.createElement('div');
  Object.assign(panel.style, {
    width: '100%',
    maxWidth: '480px',
    maxHeight: '90vh',
    backgroundColor: '#ffffff',
    borderRadius: '14px',
    overflow: 'hidden',
    display: 'flex',
    flexDirection: 'column',
    boxShadow: '0 20px 50px rgba(15, 23, 42, 0.25)',
  });

  const header = document.createElement('div');
  Object.assign(header.style, {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '12px 16px',
    borderBottom: '1px solid #e2e8f0',
    fontFamily: '-apple-system, BlinkMacSystemFont, sans-serif',
  });

  const title = document.createElement('span');
  title.textContent = 'Secure Checkout';
  Object.assign(title.style, { fontSize: '15px', fontWeight: '600', color: '#0f172a' });

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.textContent = '×';
  closeBtn.setAttribute('aria-label', 'Close checkout');
  Object.assign(closeBtn.style, {
    border: 'none',
    background: 'transparent',
    fontSize: '22px',
    lineHeight: '1',
    color: '#475569',
    cursor: 'pointer',
    padding: '2px 6px',
  });
  closeBtn.onclick = onCloseRequest;

  const container = document.createElement('div');
  Object.assign(container.style, {
    width: '100%',
    overflowY: 'auto',
    flex: '1',
  });

  header.appendChild(title);
  header.appendChild(closeBtn);
  panel.appendChild(header);
  panel.appendChild(container);
  overlay.appendChild(panel);
  document.body.appendChild(overlay);

  return {
    overlay,
    container,
    remove: () => {
      overlay.remove();
    },
  };
}

let sdkScriptPromise: Promise<void> | undefined;

async function loadPayIntelliSdk(): Promise<NonNullable<Window['PayIntelliClientSDK']>> {
  if (!window.PayIntelliClientSDK) {
    sdkScriptPromise ??= new Promise<void>((resolve, reject) => {
      const tag = document.createElement('script');
      tag.src = DEFAULT_SDK_URL;
      const timer = window.setTimeout(() => {
        tag.remove();
        sdkScriptPromise = undefined;
        reject(new Error('PayIntelli Web SDK timed out. Please retry.'));
      }, 15000);
      tag.onload = () => {
        window.clearTimeout(timer);
        resolve();
      };
      tag.onerror = () => {
        window.clearTimeout(timer);
        tag.remove();
        sdkScriptPromise = undefined;
        reject(new Error('Could not load PayIntelli Web SDK. Please retry.'));
      };
      document.head.appendChild(tag);
    });
    await sdkScriptPromise;
  }
  if (!window.PayIntelliClientSDK) {
    throw new Error('PayIntelli Web SDK is unavailable.');
  }
  return window.PayIntelliClientSDK;
}

export async function openPayIntelli(
  session: PayIntelliSessionConfig,
  _fallbackCheckoutUrl?: string
): Promise<PayIntelliCheckoutResult> {
  const GlobalSdk = await loadPayIntelliSdk();
  const sdk = GlobalSdk.isInitialized?.() && GlobalSdk.getInstance
    ? GlobalSdk.getInstance()
    : GlobalSdk.init({
        clientId: session.clientId,
        environment: session.environment || 'development',
        locale: 'en',
        debug: false,
      });

  const useIframeContainer = !hasAtomPayload(session.payload) && hasSdkCheckoutUrl(session.payload);

  return new Promise((resolve) => {
    let settled = false;
    let handle: PayIntelliCheckoutHandle | undefined;
    let overlayRef: ReturnType<typeof createIframeOverlay> | undefined;

    const finish = (res: PayIntelliCheckoutResult) => {
      if (settled) return;
      settled = true;
      overlayRef?.remove();
      overlayRef = undefined;
      resolve(res);
    };

    if (useIframeContainer) {
      overlayRef = createIframeOverlay(() => {
        if (!handle) {
          finish({ completed: false, cancelled: true });
          return;
        }
        handle.close();
        // IframeCheckout.close() is a no-op while a payment is actively running;
        // only dismiss the overlay once the SDK has removed the iframe.
        if (!overlayRef?.container.querySelector('iframe')) {
          finish({ completed: false, cancelled: true });
        }
      });
    }

    try {
      handle = sdk.checkout.open(session.payload, {
        container: overlayRef?.container,
        onSuccess: (data) => finish({ completed: true, data }),
        onClose: () => finish({ completed: false, cancelled: true }),
        onError: (err) => {
          const message = typeof err === 'string' ? err : err?.message || 'PayIntelli checkout failed.';
          // For iframe card payments, the SDK keeps the form open after a decline
          // so the shopper can retry; only tear down if no iframe is mounted.
          if (overlayRef?.container.querySelector('iframe')) {
            return;
          }
          finish({ completed: false, error: message });
        },
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Could not open PayIntelli checkout.';
      finish({ completed: false, error: message });
    }
  });
}
