// Payment records and legacy demo quotes. Amounts are integer paise, INR only.

export interface CoursePrice {
  id: string;
  title: string;
  slug: string;
  marked_price_paise: number;
  discount_percentage: number;
  discount_paise: number;
  subtotal_paise?: number;
  tax_bps?: number;
  tax_percentage?: number;
  tax_paise?: number;
  total_paise: number;
  currency: string;
}

export type OrderStatus = 'pending' | 'demo_completed' | 'cancelled' | 'paid' | 'partially_refunded' | 'refunded';

export interface DemoOrder {
  id: string;
  user_id: string;
  course_id: string;
  product_type?: 'course' | 'programme_plus';
  course_title: string;
  buyer_name: string;
  buyer_email: string;
  marked_price_paise: number;
  discount_bps: number;
  discount_paise: number;
  subtotal_paise?: number;
  tax_bps?: number;
  tax_percentage?: number;
  tax_paise?: number;
  total_paise: number;
  status: OrderStatus;
  created_at: string;
  expires_at: string;
  checkout_url: string;
  invoice_url?: string;
  notice?: string;
  demo: boolean;
  mode?: 'test' | 'live';
  provider?: 'razorpay' | 'payintelli';
  payment_provider?: string;
  available_providers?: ('razorpay' | 'payintelli')[];
  provider_order_id?: string;
  provider_payment_id?: string;
  refunded_paise?: number;
  checkout?: Record<string, unknown>;
  payintelli?: import('@/utils/payintelli').PayIntelliSessionConfig;
}

export type DemoCheckoutAction = 'complete_demo' | 'cancel';
