/**
 * Return-reminder sender. Placeholder until ArkBins is deployed and the
 * sending domain (ArkBins.com) and Cloudflare email are configured.
 * Until then it sends nothing and reports why.
 */
export interface ReturnReminderInput {
  to: string
  customerName: string
  orderReference: string
  pickupDate: string
  overdue: boolean
  daysOverdue: number
}

export type ReminderSendResult =
  | { sent: true; providerId: string }
  | { sent: false; reason: 'not-configured' }

export async function sendReturnReminder(
  input: ReturnReminderInput,
): Promise<ReminderSendResult> {
  void input
  // TODO: replace with Cloudflare Email Service once the sender domain is verified.
  return { sent: false, reason: 'not-configured' }
}
