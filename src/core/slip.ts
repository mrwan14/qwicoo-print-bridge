/**
 * Slips: receipts, bills before payment, refund slips and test prints, as sent by
 * GET /kitchen-printer/slips (frozen contract in the backend plan docs/plans/simple-printer-setup.md).
 * Money is a string with 2 decimals, printed exactly as given: the bridge never does arithmetic on it.
 */

export type SlipKind = "RECEIPT" | "PRE_BILL" | "REFUND" | "TEST";
export type SlipFlag = "COPY" | "UNPAID" | "TABLE";

/** The frontend's StaffOrderReceiptResponse (only the fields the paper shows). */
export type OrderReceipt = {
  order_id: string;
  receipt_number: string;
  created_at: string;
  currency: string;
  branch_name?: string | null;
  branch_address?: string | null;
  branch_phone?: string | null;
  brand_name?: string | null;
  cashier_name?: string | null;
  table_label?: string | null;
  status?: string;
  items: { name: string; quantity: number; unit_price: string; line_total: string }[];
  subtotal: string;
  discount_total?: string | null;
  service_fee_total: string;
  tax_total: string;
  total_amount: string;
  payments: { method: string; status: string; amount: string; provider_txn_id?: string | null }[];
  is_paid: boolean;
};

export type TableBill = {
  table_label: string;
  branch_name?: string | null;
  branch_address?: string | null;
  branch_phone?: string | null;
  brand_name?: string | null;
  currency: string;
  created_at: string;
  lines: { name: string; quantity: number; unit_price: string; total: string; modifiers?: string[] }[];
  subtotal: string;
  discount_total?: string | null;
  service_fee_total: string;
  tax_total: string;
  total_amount: string;
  paid_total: string;
  remaining: string;
  this_payment: { method: string; amount: string } | null;
};

export type RefundSlip = {
  order_id: string;
  receipt_number: string;
  amount: string;
  method: string;
  reason: string | null;
  refunded_at: string;
  currency: string;
  branch_name?: string | null;
  brand_name?: string | null;
  cashier_name: string | null;
};

export type TestSlip = { branch_name: string; device_name: string; requested_at: string };

export type SlipDocument = {
  kind: SlipKind;
  flags: string[];
  width_mm: number;
  locale: string;
  receipt: OrderReceipt | null;
  table_bill: TableBill | null;
  refund: RefundSlip | null;
  test: TestSlip | null;
};

export type SlipJob = { job_id: string; kind: SlipKind; late: boolean; document: SlipDocument };

/** Paper width for a slip: what the branch asked for, 80 mm unless it says 58. */
export function slipWidth(doc: SlipDocument): 58 | 80 {
  return Number(doc.width_mm) === 58 ? 58 : 80;
}

/** Language on paper: this PC's choice, else the branch's (Arabic unless the slip says English). */
export function slipLocale(doc: SlipDocument, override: "auto" | "en" | "ar"): "en" | "ar" {
  if (override !== "auto") return override;
  return doc.locale === "en" ? "en" : "ar";
}
