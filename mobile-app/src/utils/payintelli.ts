import * as WebBrowser from 'expo-web-browser';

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

export async function openPayIntelli(
  session: PayIntelliSessionConfig,
  fallbackCheckoutUrl?: string
): Promise<PayIntelliCheckoutResult> {
  const payloadUrl = typeof session.payload?.checkout_url === 'string' ? session.payload.checkout_url : '';
  let targetUrl = payloadUrl;

  if (!targetUrl && fallbackCheckoutUrl) {
    const sep = fallbackCheckoutUrl.includes('?') ? '&' : '?';
    targetUrl = `${fallbackCheckoutUrl}${sep}provider=payintelli`;
  }

  if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) {
    throw new Error('PayIntelli checkout URL is unavailable.');
  }

  const result = await WebBrowser.openBrowserAsync(targetUrl);
  const cancelled = result.type === 'cancel' || result.type === 'dismiss';
  return {
    completed: !cancelled,
    cancelled,
    data: result,
  };
}
