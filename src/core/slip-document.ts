/**
 * Receipt, bill, refund and test slip layouts. The order receipt follows the frontend's
 * receipt-document.ts (frontend-qwicoo src/features/staff/orders/receipt-document.ts): same rows, same
 * order, same wording; the sheet, marks and font sizes follow the kitchen ticket so both print alike.
 * Drawn to an image like tickets, so Arabic always prints. Money is printed exactly as the API gave it.
 */
import type { OrderReceipt, RefundSlip, SlipJob, TableBill, TestSlip } from "./slip";
import { formatCairoDateTime, type LocaleCode } from "./ticket-document";

export type SlipLabels = {
  receipt: string;
  bill: string;
  date: string;
  table: string;
  cashier: string;
  subtotal: string;
  discount: string;
  serviceFee: string;
  tax: string;
  total: string;
  paid: string;
  unpaid: string;
  thanks: string;
  notPaid: string;
  copy: string;
  late: string;
  thisPayment: string;
  paidSoFar: string;
  remaining: string;
  refund: string;
  refunded: string;
  method: string;
  reason: string;
  testTitle: string;
  testBody: string;
  branch: string;
  device: string;
  methods: Record<string, string>;
  paymentStatus: Record<string, string>;
};

/** Wording from the frontend's staff orders and status copy, so paper matches the screen. */
export const SLIP_LABELS: Record<LocaleCode, SlipLabels> = {
  en: {
    receipt: "Receipt",
    bill: "Bill",
    date: "Date",
    table: "Table",
    cashier: "Cashier",
    subtotal: "Subtotal",
    discount: "Discount",
    serviceFee: "Service fee",
    tax: "Tax",
    total: "Total",
    paid: "Paid",
    unpaid: "Unpaid",
    thanks: "Thank you",
    notPaid: "NOT PAID",
    copy: "COPY",
    late: "LATE",
    thisPayment: "This payment",
    paidSoFar: "Paid so far",
    remaining: "Remaining",
    refund: "REFUND",
    refunded: "Refunded",
    method: "Method",
    reason: "Reason",
    testTitle: "TEST PRINT",
    testBody: "If you can read this, Qwicoo prints here.",
    branch: "Branch",
    device: "Device",
    methods: {
      CASH: "Cash",
      CARD_TERMINAL: "Card terminal",
      POS_TERMINAL: "Card terminal",
      STRIPE: "Card",
      ONLINE_CARD: "Card",
      APPLE_PAY: "Apple Pay",
      LOCAL_WALLET: "Wallet",
      ONLINE_PREPAID: "Prepaid",
      PAYMOB: "Paymob",
    },
    paymentStatus: {
      PENDING: "Pending",
      PENDING_CASHIER_VERIFICATION: "Waiting for cash",
      COMPLETED: "Paid",
      FAILED: "Payment failed",
      REFUNDED: "Refunded",
      EXPIRED: "Expired",
    },
  },
  ar: {
    receipt: "إيصال",
    bill: "الحساب",
    date: "التاريخ",
    table: "الطاولة",
    cashier: "الكاشير",
    subtotal: "المجموع الفرعي",
    discount: "الخصم",
    serviceFee: "رسوم الخدمة",
    tax: "الضريبة",
    total: "المجموع",
    paid: "مدفوع",
    unpaid: "غير مدفوع",
    thanks: "شكراً لكم",
    notPaid: "غير مدفوع",
    copy: "نسخة",
    late: "متأخر",
    thisPayment: "هذه الدفعة",
    paidSoFar: "المدفوع حتى الآن",
    remaining: "المتبقي",
    refund: "استرداد",
    refunded: "المبلغ المسترد",
    method: "طريقة الدفع",
    reason: "السبب",
    testTitle: "طباعة تجريبية",
    testBody: "إذا كنت تقرأ هذا، فكويكو يطبع هنا.",
    branch: "الفرع",
    device: "الجهاز",
    methods: {
      CASH: "كاش",
      CARD_TERMINAL: "جهاز البطاقة",
      POS_TERMINAL: "جهاز البطاقة",
      STRIPE: "بطاقة",
      ONLINE_CARD: "بطاقة",
      APPLE_PAY: "Apple Pay",
      LOCAL_WALLET: "محفظة",
      ONLINE_PREPAID: "مدفوع مسبقاً",
      PAYMOB: "Paymob",
    },
    paymentStatus: {
      PENDING: "قيد الانتظار",
      PENDING_CASHIER_VERIFICATION: "بانتظار الكاش",
      COMPLETED: "مدفوع",
      FAILED: "فشل الدفع",
      REFUNDED: "مُسترد",
      EXPIRED: "منتهٍ",
    },
  },
};

const SHEET_WIDTH: Record<58 | 80, string> = { 80: "72mm", 58: "50mm" };

function css(width: 58 | 80): string {
  return `
@page { margin: 0; }
html, body { margin: 0; padding: 0; background: #fff; }
.slip {
  box-sizing: border-box;
  width: ${SHEET_WIDTH[width]};
  max-width: ${SHEET_WIDTH[width]};
  margin: 0 auto;
  padding: 3mm 2mm 6mm;
  color: #000;
  font-family: ui-sans-serif, system-ui, sans-serif;
  font-size: ${width === 58 ? 12 : 14}px;
  line-height: 1.35;
}
.slip[dir="rtl"] { font-family: "IBM Plex Sans Arabic", "Noto Naskh Arabic", "Segoe UI", Tahoma, sans-serif; }
.slip h1 { font-size: 1.35em; margin: 0 0 1mm; font-weight: 800; text-align: center; }
.slip .center { text-align: center; }
.slip .ltr { unicode-bidi: isolate; direction: ltr; }
.slip .row { display: flex; justify-content: space-between; gap: 8px; }
.slip .row > :first-child { min-width: 0; overflow-wrap: anywhere; }
.slip .amt { white-space: nowrap; }
.slip .rule { border-top: 1px dashed #000; margin: 2mm 0; }
.slip .mark { border: 2px solid #000; text-align: center; font-weight: 800; padding: 1mm; margin: 2mm 0; }
.slip .mark.unpaid { background: #000; color: #fff; font-size: 1.9em; padding: 2mm 1mm; }
.slip .mark.title { font-size: 1.5em; }
.slip table { width: 100%; border-collapse: collapse; }
.slip td { padding: 0.5mm 0; vertical-align: top; }
.slip td.qty { width: 2.4em; font-weight: 700; padding-inline-end: 1mm; white-space: nowrap; }
.slip td.amt { text-align: end; }
.slip .mods { font-size: 0.9em; }
.slip .total { font-weight: 800; font-size: 1.2em; }
.slip .big { font-weight: 800; font-size: 1.6em; }
.slip .muted { font-size: 0.9em; }
`;
}

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/** "EGP 250.00" / "250.00 EGP": the amount string as given, with its currency. Never parsed. */
function money(amount: unknown, currency: string | null | undefined, locale: LocaleCode, cls = "amt ltr"): string {
  const code = (typeof currency === "string" && currency.trim()) || "EGP";
  const value = typeof amount === "string" && amount.trim() ? amount.trim() : "—";
  return `<span class="${cls}">${escapeHtml(locale === "ar" ? `${value} ${code}` : `${code} ${value}`)}</span>`;
}

/** Zero amounts (discount) are left off, like the web receipt. Only compares against zero. */
function hasAmount(value: string | null | undefined): boolean {
  const n = Number(value || 0);
  return Number.isFinite(n) && n !== 0;
}

function label(map: Record<string, string>, value: string | null | undefined): string {
  if (!value) return "—";
  return map[value] ?? value.replaceAll("_", " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
}

function paymentCaption(payment: OrderReceipt["payments"][number], l: SlipLabels): string {
  const method = label(l.methods, payment.method);
  const status = label(l.paymentStatus, payment.status);
  if (payment.method !== "PAYMOB") return `${method} · ${status}`;
  return `${method} · ${status} · ${(payment.provider_txn_id ?? "").trim() || "—"}`;
}

const row = (left: string, right: string, cls = "row") => `<div class="${cls}"><span>${left}</span>${right}</div>`;
const textRow = (left: string, right: string, rightLtr = true) =>
  row(escapeHtml(left), `<span${rightLtr ? ' class="ltr"' : ""}>${escapeHtml(right)}</span>`);
const RULE = `<div class="rule"></div>`;
/** Dates keep the paper's direction: forcing left to right scrambles the Arabic date. */
const dateRow = (left: string, value: string, locale: LocaleCode) => row(escapeHtml(left), `<span class="date">${escapeHtml(formatCairoDateTime(value, locale))}</span>`);

type Header = { brand_name?: string | null; branch_name?: string | null; branch_address?: string | null; branch_phone?: string | null };

function header(h: Header): string {
  return `<h1>${escapeHtml(h.brand_name || h.branch_name || "Qwicoo")}</h1>
    ${h.branch_name ? `<div class="center">${escapeHtml(h.branch_name)}</div>` : ""}
    ${h.branch_address ? `<div class="center muted">${escapeHtml(h.branch_address)}</div>` : ""}
    ${h.branch_phone ? `<div class="center muted"><span class="ltr">${escapeHtml(h.branch_phone)}</span></div>` : ""}`;
}

function totals(
  t: { subtotal: string; discount_total?: string | null; service_fee_total: string; tax_total: string; total_amount: string },
  currency: string,
  locale: LocaleCode,
  l: SlipLabels,
): string {
  return `${row(escapeHtml(l.subtotal), money(t.subtotal, currency, locale))}
    ${hasAmount(t.discount_total) ? row(escapeHtml(l.discount), money(t.discount_total, currency, locale)) : ""}
    ${row(escapeHtml(l.serviceFee), money(t.service_fee_total, currency, locale))}
    ${row(escapeHtml(l.tax), money(t.tax_total, currency, locale))}
    ${row(`<strong>${escapeHtml(l.total)}</strong>`, money(t.total_amount, currency, locale, "amt ltr total"), "row total")}`;
}

function orderReceipt(r: OrderReceipt, preBill: boolean, locale: LocaleCode, l: SlipLabels): string {
  const currency = r.currency || "EGP";
  const items = (r.items ?? [])
    .map((item) => `<tr><td class="qty"><span class="ltr">${escapeHtml(item.quantity)}×</span></td><td>${escapeHtml(item.name)}</td><td class="amt">${money(item.line_total, currency, locale)}</td></tr>`)
    .join("");
  const payments = (r.payments ?? []).map((p) => row(escapeHtml(paymentCaption(p, l)), money(p.amount, currency, locale))).join("");
  return `${header(r)}
    ${RULE}
    ${textRow(preBill ? l.bill : l.receipt, r.receipt_number)}
    ${dateRow(l.date, r.created_at, locale)}
    ${r.table_label ? textRow(l.table, r.table_label) : ""}
    ${r.cashier_name ? textRow(l.cashier, r.cashier_name, false) : ""}
    ${RULE}
    <table><tbody>${items}</tbody></table>
    ${RULE}
    ${totals(r, currency, locale, l)}
    ${RULE}
    ${payments || `<div>${escapeHtml(preBill || !r.is_paid ? l.unpaid : l.paid)}</div>`}
    ${RULE}
    <div class="center">${escapeHtml(l.thanks)}</div>`;
}

function tableBillBody(b: TableBill, preBill: boolean, locale: LocaleCode, l: SlipLabels): string {
  const currency = b.currency || "EGP";
  const lines = (b.lines ?? [])
    .map((line) => {
      const mods = (line.modifiers ?? []).filter((m) => typeof m === "string" && m.trim());
      return `<tr><td class="qty"><span class="ltr">${escapeHtml(line.quantity)}×</span></td><td>${escapeHtml(line.name)}${mods.length ? `<div class="mods">${mods.map(escapeHtml).join(" · ")}</div>` : ""}</td><td class="amt">${money(line.total, currency, locale)}</td></tr>`;
    })
    .join("");
  const pay = b.this_payment;
  return `${header(b)}
    ${RULE}
    ${row(escapeHtml(l.table), `<span class="ltr big">${escapeHtml(b.table_label)}</span>`)}
    ${dateRow(l.date, b.created_at, locale)}
    ${RULE}
    <table><tbody>${lines}</tbody></table>
    ${RULE}
    ${totals(b, currency, locale, l)}
    ${RULE}
    ${pay ? row(`${escapeHtml(l.thisPayment)} · ${escapeHtml(label(l.methods, pay.method))}`, money(pay.amount, currency, locale)) : ""}
    ${row(escapeHtml(l.paidSoFar), money(b.paid_total, currency, locale))}
    ${row(`<strong>${escapeHtml(l.remaining)}</strong>`, money(b.remaining, currency, locale, "amt ltr total"), "row total")}
    ${preBill ? "" : `${RULE}<div class="center">${escapeHtml(l.thanks)}</div>`}`;
}

function refundBody(r: RefundSlip, locale: LocaleCode, l: SlipLabels): string {
  return `${header(r)}
    <div class="mark title">${escapeHtml(l.refund)}</div>
    ${textRow(l.receipt, r.receipt_number)}
    ${dateRow(l.date, r.refunded_at, locale)}
    ${textRow(l.method, label(l.methods, r.method), false)}
    ${r.cashier_name ? textRow(l.cashier, r.cashier_name, false) : ""}
    ${r.reason?.trim() ? `<div>${escapeHtml(l.reason)}: ${escapeHtml(r.reason.trim())}</div>` : ""}
    ${RULE}
    ${row(`<strong>${escapeHtml(l.refunded)}</strong>`, money(r.amount, r.currency, locale, "amt ltr big"), "row total")}`;
}

function testBody(t: TestSlip, locale: LocaleCode, l: SlipLabels): string {
  const other = SLIP_LABELS[locale === "ar" ? "en" : "ar"];
  return `<h1>Qwicoo</h1>
    <div class="mark title">${escapeHtml(l.testTitle)}</div>
    ${textRow(l.branch, t.branch_name, false)}
    ${textRow(l.device, t.device_name, false)}
    ${dateRow(l.date, t.requested_at, locale)}
    ${RULE}
    <div>${escapeHtml(l.testBody)}</div>
    <div dir="${locale === "ar" ? "ltr" : "rtl"}">${escapeHtml(other.testTitle)} · ${escapeHtml(other.testBody)}</div>`;
}

/** One slip as a full HTML document, drawn at the paper width and printed as an image. */
export function slipHtml(job: SlipJob, locale: LocaleCode, width: 58 | 80, labels: SlipLabels = SLIP_LABELS[locale]): string {
  const doc = job.document;
  const kind = job.kind ?? doc.kind;
  const preBill = kind === "PRE_BILL";
  let body: string;
  if (kind === "TEST" && doc.test) body = testBody(doc.test, locale, labels);
  else if (kind === "REFUND" && doc.refund) body = refundBody(doc.refund, locale, labels);
  else if (doc.table_bill) body = tableBillBody(doc.table_bill, preBill, locale, labels);
  else if (doc.receipt) body = orderReceipt(doc.receipt, preBill, locale, labels);
  else if (doc.refund) body = refundBody(doc.refund, locale, labels);
  else if (doc.test) body = testBody(doc.test, locale, labels);
  else throw new Error("EMPTY_SLIP");

  const flags = Array.isArray(doc.flags) ? doc.flags : [];
  const marks = [flags.includes("COPY") ? labels.copy : null, job.late ? labels.late : null].filter(Boolean) as string[];
  const marksHtml = marks.length ? `<div class="mark">${escapeHtml(marks.join(" · "))}</div>` : "";
  const unpaid = preBill ? `<div class="mark unpaid">${escapeHtml(labels.notPaid)}</div>` : "";
  const dir = locale === "ar" ? "rtl" : "ltr";
  const title = kind === "REFUND" ? labels.refund : preBill ? labels.bill : kind === "TEST" ? labels.testTitle : labels.receipt;

  return `<!DOCTYPE html><html lang="${locale}" dir="${dir}"><head><meta charset="utf-8"/><title>${escapeHtml(title)}</title><style>${css(width)}</style></head><body>
  <div class="slip" dir="${dir}">
    ${unpaid}
    ${marksHtml}
    ${body}
    ${unpaid}
  </div>
  </body></html>`;
}
