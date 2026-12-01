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

type PayIntelliSdkInstance = {
  checkout: {
    openPopup: (
      payload: Record<string, unknown>,
      callbacks?: {
        onOpen?: () => void;
        onClose?: () => void;
        onSuccess?: (payload: unknown) => void;
        onError?: (err: { message?: string } | Error | string) => void;
      }
    ) => Promise<void>;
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
  'https://unpkg.com/payintelli-sdk@1.0.1-beta.20261125101314/dist/payintelli-sdk.min.js';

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

  return new Promise((resolve) => {
    let settled = false;
    const finish = (res: PayIntelliCheckoutResult) => {
      if (settled) return;
      settled = true;
      resolve(res);
    };

    sdk.checkout
      .openPopup(session.payload, {
        onSuccess: (data) => finish({ completed: true, data }),
        onClose: () => finish({ completed: false, cancelled: true }),
        onError: (err) => {
          const message = typeof err === 'string' ? err : err?.message || 'PayIntelli checkout failed.';
          finish({ completed: false, error: message });
        },
      })
      .catch((err: unknown) => {
        const message = err instanceof Error ? err.message : 'Could not open PayIntelli checkout.';
        finish({ completed: false, error: message });
      });
  });
}
