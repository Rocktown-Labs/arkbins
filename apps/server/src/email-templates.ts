// ArkBins transactional email templates. Keep copy plain and free of secrets.

export interface MagicLinkEmailInput {
  email: string;
  url: string;
}

export interface OrderConfirmationEmailInput {
  email: string;
  customerName: string;
  orderId: string;
  kitName: string;
  startDate: string;
  endDate: string;
  deliveryAddress: string;
}

export interface DeliveryReminderEmailInput {
  email: string;
  customerName: string;
  orderId: string;
  startDate: string;
  deliveryWindow: string;
  deliveryAddress: string;
}

export interface PickupNoticeEmailInput {
  email: string;
  customerName: string;
  orderId: string;
  pickupDate: string;
  pickupAddress: string;
  overdue: boolean;
  daysOverdue: number;
}

export interface RenderedEmail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

const escapeHtml = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

export const renderMagicLinkEmail = (
  input: MagicLinkEmailInput
): RenderedEmail => {
  const url = escapeHtml(input.url);
  return {
    to: input.email,
    subject: "Your ArkBins sign-in link",
    text: `Sign in to ArkBins with this one-time link:\n\n${input.url}\n\nIf you did not request this, you can ignore this email.`,
    html: `<p>Sign in to ArkBins with this one-time link:</p><p><a href="${url}">Open your dashboard</a></p><p>If you did not request this, you can ignore this email.</p>`,
  };
};

export const renderOrderConfirmationEmail = (
  input: OrderConfirmationEmailInput
): RenderedEmail => {
  const name = escapeHtml(input.customerName);
  const kitName = escapeHtml(input.kitName);
  const orderId = escapeHtml(input.orderId);
  const startDate = escapeHtml(input.startDate);
  const endDate = escapeHtml(input.endDate);
  const address = escapeHtml(input.deliveryAddress);
  return {
    to: input.email,
    subject: "Your ArkBins rental is confirmed",
    text: `Hi ${input.customerName},\n\nYour ${input.kitName} rental is confirmed.\nOrder: ${input.orderId}\nDelivery: ${input.startDate}\nPickup: ${input.endDate}\nAddress: ${input.deliveryAddress}\n\nWe will send a reminder before delivery.`,
    html: `<p>Hi ${name},</p><p>Your ${kitName} rental is confirmed.</p><p>Order: ${orderId}<br>Delivery: ${startDate}<br>Pickup: ${endDate}<br>Address: ${address}</p><p>We will send a reminder before delivery.</p>`,
  };
};

export const renderDeliveryReminderEmail = (
  input: DeliveryReminderEmailInput
): RenderedEmail => {
  const name = escapeHtml(input.customerName);
  const orderId = escapeHtml(input.orderId);
  const startDate = escapeHtml(input.startDate);
  const window = escapeHtml(input.deliveryWindow);
  const address = escapeHtml(input.deliveryAddress);
  return {
    to: input.email,
    subject: "ArkBins delivery reminder",
    text: `Hi ${input.customerName},\n\nYour ArkBins delivery is scheduled for ${input.startDate} (${input.deliveryWindow} Central).\nOrder: ${input.orderId}\nAddress: ${input.deliveryAddress}\n\nPlease make sure someone can receive the bins.`,
    html: `<p>Hi ${name},</p><p>Your ArkBins delivery is scheduled for ${startDate} (${window} Central).</p><p>Order: ${orderId}<br>Address: ${address}</p><p>Please make sure someone can receive the bins.</p>`,
  };
};

export const renderPickupNoticeEmail = (
  input: PickupNoticeEmailInput
): RenderedEmail => {
  const name = escapeHtml(input.customerName);
  const orderId = escapeHtml(input.orderId);
  const pickupDate = escapeHtml(input.pickupDate);
  const address = escapeHtml(input.pickupAddress);
  const overdueLine = input.overdue
    ? `This pickup is ${input.daysOverdue} day${input.daysOverdue === 1 ? "" : "s"} overdue.`
    : "Please have the bins packed and ready for pickup.";
  return {
    to: input.email,
    subject: input.overdue
      ? "ArkBins pickup is overdue"
      : "ArkBins pickup notice",
    text: `Hi ${input.customerName},\n\nPickup for order ${input.orderId} is scheduled for ${input.pickupDate}.\nAddress: ${input.pickupAddress}\n${overdueLine}`,
    html: `<p>Hi ${name},</p><p>Pickup for order ${orderId} is scheduled for ${pickupDate}.</p><p>Address: ${address}</p><p>${escapeHtml(overdueLine)}</p>`,
  };
};
