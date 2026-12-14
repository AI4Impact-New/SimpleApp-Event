// Shared display rules for demo orders
import type { DemoOrder } from '@/types/billing';
import { colors } from '@/theme/colors';

/** Pending order whose seven-day checkout link has lapsed (server answers 410). */
export function isOrderLinkExpired(order: DemoOrder): boolean {
  return order.status === 'pending' && new Date(order.expires_at).getTime() <= Date.now();
}

/** Label and colour for an order, including the expired-link state. */
export function orderStatusDisplay(order: DemoOrder): { label: string; color: string } {
  if (isOrderLinkExpired(order)) return { label: 'Checkout link expired', color: colors.error };
  return {
    paid: { label: 'Payment verified · enrolled', color: colors.success },
    partially_refunded: { label: 'Partially refunded', color: '#b45309' },
    refunded: { label: 'Refunded', color: colors.error },
    pending: { label: order.demo ? 'Awaiting demo payment' : 'Awaiting payment', color: '#b45309' },
    demo_completed: { label: 'Demo payment completed', color: colors.success },
    cancelled: { label: 'Cancelled', color: colors.error },
  }[order.status];
}

/** Provider locked onto an initiated order, inferred from refs if `order.provider` is absent on older backends. */
export function lockedOrderProvider(
  order?: Partial<Pick<DemoOrder, 'provider' | 'provider_order_id' | 'provider_payment_id'>> | null
): 'razorpay' | 'payintelli' | undefined {
  if (!order?.provider_order_id && !order?.provider_payment_id) return undefined;
  if (order.provider === 'razorpay' || order.provider === 'payintelli') return order.provider;
  const orderRef = String(order.provider_order_id || '').trim();
  const payRef = String(order.provider_payment_id || '').trim();
  if (orderRef.startsWith('order_') || payRef.startsWith('pay_')) return 'razorpay';
  if (orderRef || payRef) return 'payintelli';
  return undefined;
}

export function canPayWithProvider(
  order: Partial<Pick<DemoOrder, 'provider' | 'provider_order_id' | 'provider_payment_id' | 'available_providers'>> | null | undefined,
  provider: 'razorpay' | 'payintelli'
): boolean {
  const locked = lockedOrderProvider(order);
  if (locked && locked !== provider) return false;
  if (order?.available_providers) return order.available_providers.includes(provider);
  if (provider === 'payintelli' && process.env.EXPO_PUBLIC_PAYINTELLI_ENABLED === 'true') return true;
  return provider === 'razorpay';
}
