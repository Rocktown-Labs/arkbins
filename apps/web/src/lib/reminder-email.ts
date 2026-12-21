/**
 * Return-reminder types. Delivery now goes through the server transactional
 * email adapter (Resend or Cloudflare Email Sending). The browser never holds
 * provider credentials, so this client helper stays a no-op unless a future
 * authenticated admin route is added.
 */
export interface ReturnReminderInput {
  to: string;
  customerName: string;
  orderReference: string;
  pickupDate: string;
  overdue: boolean;
  daysOverdue: number;
}

export type ReminderSendResult =
  | { sent: true; providerId: string }
  | { sent: false; reason: "not-configured" };

export const sendReturnReminder = (
  input: ReturnReminderInput
): Promise<ReminderSendResult> => {
  void input;
  return Promise.resolve({ sent: false, reason: "not-configured" });
};
