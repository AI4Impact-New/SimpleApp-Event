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

export async function openPayIntelli(_session: PayIntelliSessionConfig): Promise<PayIntelliCheckoutResult> {
  throw new Error('Open this order in the student web portal to pay via PayIntelli.');
}
