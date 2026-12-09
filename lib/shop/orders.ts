// Order statuses, labels and shared types. Pure; safe on server and client.

export type OrderStatus = "pending_payment" | "paid" | "processing" | "shipped" | "delivered" | "cancelled" | "expired";

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  pending_payment: "در انتظار پرداخت",
  paid: "پرداخت‌شده",
  processing: "در حال آماده‌سازی",
  shipped: "ارسال‌شده",
  delivered: "تحویل‌شده",
  cancelled: "لغوشده",
  expired: "منقضی‌شده",
};

export function orderStatusLabel(status: string): string {
  return ORDER_STATUS_LABELS[status as OrderStatus] ?? status;
}

/** Same transitions as admin_shop_set_order_status in the database (which enforces them). */
export function nextOrderStatuses(from: string): OrderStatus[] {
  switch (from) {
    case "pending_payment":
      return ["paid", "cancelled"];
    case "paid":
      return ["processing", "cancelled"];
    case "processing":
      return ["shipped", "cancelled"];
    case "shipped":
      return ["delivered"];
    default:
      return [];
  }
}

export const ORDER_STATUS_ACTION_LABELS: Record<string, string> = {
  paid: "پرداخت تأیید شد",
  processing: "شروع آماده‌سازی",
  shipped: "ارسال شد",
  delivered: "تحویل داده شد",
  cancelled: "لغو سفارش",
};

export type OrderItem = {
  product_id: string;
  name: string;
  sku: string | null;
  cover_path: string | null;
  list_price_toman: number;
  unit_price_toman: number;
  quantity: number;
  line_total_toman: number;
};

export type OrderEvent = { from_status: string | null; to_status: string; actor: "customer" | "staff" | "system"; note: string | null; created_at: string };

type OrderBase = {
  id: string;
  order_number: number;
  status: OrderStatus;
  payment_method: "manual" | "zarinpal";
  subtotal_toman: number;
  coupon_code: string | null;
  coupon_discount_toman: number;
  shipping_toman: number;
  total_toman: number;
  recipient_name: string;
  recipient_phone: string;
  province: string;
  city: string;
  address_line: string;
  postal_code: string;
  tracking_code: string | null;
  reserved_until: string | null;
  created_at: string;
  paid_at: string | null;
  shipped_at: string | null;
  delivered_at: string | null;
  cancelled_at: string | null;
  items: OrderItem[];
};

export type CustomerOrder = OrderBase & { payment_instructions: string | null };
export type AdminOrder = OrderBase & { customer_phone: string | null; admin_note: string | null; cancel_reason: string | null; events: OrderEvent[] };

export type OrderListRow = {
  id: string;
  order_number: number;
  status: OrderStatus;
  total_toman: number;
  created_at: string;
  item_count: number;
};
export type CustomerOrderRow = OrderListRow & { first_item: string | null };
export type AdminOrderRow = OrderListRow & { recipient_name: string; recipient_phone: string };

/** Numbers arrive from jsonb/bigint as numbers or strings; normalise the money fields. */
export function normaliseOrder<T extends OrderBase>(order: T): T {
  const n = (value: unknown) => Number(value);
  return {
    ...order,
    order_number: n(order.order_number),
    subtotal_toman: n(order.subtotal_toman),
    coupon_discount_toman: n(order.coupon_discount_toman),
    shipping_toman: n(order.shipping_toman),
    total_toman: n(order.total_toman),
    items: (order.items ?? []).map((item) => ({
      ...item,
      list_price_toman: n(item.list_price_toman),
      unit_price_toman: n(item.unit_price_toman),
      quantity: n(item.quantity),
      line_total_toman: n(item.line_total_toman),
    })),
  };
}

/** Messages for the coupon problem codes returned by the database. */
export const COUPON_PROBLEMS: Record<string, string> = {
  coupon_invalid: "این کد تخفیف معتبر نیست.",
  coupon_not_started: "این کد تخفیف هنوز فعال نشده است.",
  coupon_expired: "مهلت این کد تخفیف تمام شده است.",
  coupon_min_cart: "مبلغ سبد برای استفاده از این کد کافی نیست.",
  coupon_used_up: "ظرفیت استفاده از این کد تمام شده است.",
  coupon_used_by_you: "شما قبلاً از این کد استفاده کرده‌اید.",
};
