import type { PaymentWebViewMessage, PaymentWebViewRequest } from './PaymentWebViewHost';

export async function openPaymentWebView(_request: PaymentWebViewRequest): Promise<PaymentWebViewMessage> {
  return { type: 'error', message: 'WebView checkout is only used on native platforms.' };
}

export function PaymentWebViewHost() {
  return null;
}
