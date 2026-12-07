import { describe, expect, it } from "vitest";

import type { OrderReceipt, RefundSlip, SlipDocument, SlipJob, SlipKind, TableBill } from "../src/core/slip";
import { slipLocale, slipWidth } from "../src/core/slip";
import { slipHtml } from "../src/core/slip-document";

function receipt(overrides: Partial<OrderReceipt> = {}): OrderReceipt {
  return {
    order_id: "11111111-2222-3333-4444-555555555555",
    receipt_number: "R-000123",
    created_at: "2026-12-07T10:05:00+00:00",
    currency: "EGP",
    branch_name: "Zamalek",
    branch_address: "12 Brazil St",
    branch_phone: "+20 100 000 0000",
    brand_name: "Koshary Corner",
    cashier_name: "Mona",
    table_label: "5",
    status: "DELIVERED",
    items: [
      { name: "Burger", quantity: 2, unit_price: "100.00", line_total: "200.00" },
      { name: "Lemonade", quantity: 1, unit_price: "30.00", line_total: "30.00" },
    ],
    subtotal: "230.00",
    discount_total: "0.00",
    service_fee_total: "12.00",
    tax_total: "8.00",
    total_amount: "250.00",
    payments: [{ method: "CASH", status: "COMPLETED", amount: "250.00" }],
    is_paid: true,
    ...overrides,
  };
}

function tableBill(overrides: Partial<TableBill> = {}): TableBill {
  return {
    table_label: "5",
    branch_name: "Zamalek",
    branch_address: "12 Brazil St",
    branch_phone: "+20 100 000 0000",
    brand_name: "Koshary Corner",
    currency: "EGP",
    created_at: "2026-12-07T10:05:00+00:00",
    lines: [
      { name: "Mixed grill", quantity: 2, unit_price: "250.00", total: "500.00", modifiers: ["Extra rice"] },
      { name: "Tea", quantity: 4, unit_price: "25.00", total: "100.00", modifiers: [] },
    ],
    subtotal: "600.00",
    discount_total: "0.00",
    service_fee_total: "0.00",
    tax_total: "0.00",
    total_amount: "600.00",
    paid_total: "200.00",
    remaining: "400.00",
    this_payment: { method: "CASH", amount: "200.00" },
    ...overrides,
  };
}

function refund(overrides: Partial<RefundSlip> = {}): RefundSlip {
  return {
    order_id: "11111111-2222-3333-4444-555555555555",
    receipt_number: "R-000123",
    amount: "50.00",
    method: "CASH",
    reason: "Cold food",
    refunded_at: "2026-12-07T11:00:00+00:00",
    currency: "EGP",
    branch_name: "Zamalek",
    brand_name: "Koshary Corner",
    cashier_name: "Mona",
    ...overrides,
  };
}

function job(kind: SlipKind, doc: Partial<SlipDocument>, late = false): SlipJob {
  return {
    job_id: "j1",
    kind,
    late,
    document: { kind, flags: [], width_mm: 80, locale: "en", receipt: null, table_bill: null, refund: null, test: null, ...doc },
  };
}

const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("order receipt", () => {
  it("shows what the POS receipt shows", () => {
    const html = slipHtml(job("RECEIPT", { receipt: receipt() }), "en", 80);
    const t = text(html);
    for (const part of ["Koshary Corner", "Zamalek", "12 Brazil St", "+20 100 000 0000", "Receipt", "R-000123", "Table", "Cashier", "Mona", "2×", "Burger", "Lemonade", "Subtotal", "Service fee", "Tax", "Total", "Cash · Paid", "Thank you"]) {
      expect(t).toContain(part);
    }
    expect(t).toContain("EGP 250.00");
    expect(t).toContain("EGP 200.00");
    expect(t).not.toContain("Discount"); // zero discount is hidden, like the web receipt
    expect(html).toContain('dir="ltr"');
  });

  it("prints money exactly as given, never recomputed or reformatted", () => {
    const t = text(slipHtml(job("RECEIPT", { receipt: receipt({ total_amount: "1234.50", subtotal: "9999.99", discount_total: "15.00" }) }), "en", 80));
    expect(t).toContain("EGP 1234.50");
    expect(t).not.toContain("1,234.50");
    expect(t).toContain("EGP 9999.99");
    expect(t).toContain("Discount");
    expect(t).toContain("EGP 15.00");
  });

  it("Arabic: right to left, Arabic words, amounts kept left to right", () => {
    const html = slipHtml(job("RECEIPT", { receipt: receipt(), locale: "ar" }), "ar", 80);
    expect(html).toContain('lang="ar"');
    expect(html).toContain('dir="rtl"');
    const t = text(html);
    for (const part of ["إيصال", "الطاولة", "الكاشير", "المجموع الفرعي", "رسوم الخدمة", "الضريبة", "المجموع", "كاش · مدفوع", "شكراً لكم"]) {
      expect(t).toContain(part);
    }
    expect(html).toMatch(/<span class="amt ltr">250\.00 EGP<\/span>/);
  });

  it("Arabic: quantities stay '2×' and the date keeps Arabic order (not forced left to right)", () => {
    const html = slipHtml(job("RECEIPT", { receipt: receipt(), locale: "ar" }), "ar", 58);
    expect(html).toContain('<td class="qty"><span class="ltr">2×</span></td>');
    expect(html).toMatch(/<span class="date">[^<]*2026[^<]*<\/span>/);
    const table = slipHtml(job("RECEIPT", { table_bill: tableBill(), locale: "ar" }), "ar", 80);
    expect(table).toContain('<td class="qty"><span class="ltr">2×</span></td>');
    expect(table).toMatch(/<span class="date">[^<]*2026[^<]*<\/span>/);
  });

  it("shows Paid or Unpaid when there are no payment lines", () => {
    expect(text(slipHtml(job("RECEIPT", { receipt: receipt({ payments: [] }) }), "en", 80))).toContain("Paid");
    expect(text(slipHtml(job("RECEIPT", { receipt: receipt({ payments: [], is_paid: false }) }), "en", 80))).toContain("Unpaid");
  });

  it("COPY mark for reprints, LATE mark from the job", () => {
    const copy = text(slipHtml(job("RECEIPT", { receipt: receipt(), flags: ["COPY"] }, true), "en", 80));
    expect(copy).toContain("COPY");
    expect(copy).toContain("LATE");
    const plain = text(slipHtml(job("RECEIPT", { receipt: receipt() }), "en", 80));
    expect(plain).not.toContain("COPY");
    expect(plain).not.toContain("LATE");
    const ar = text(slipHtml(job("RECEIPT", { receipt: receipt(), flags: ["COPY"] }, true), "ar", 80));
    expect(ar).toContain("نسخة");
    expect(ar).toContain("متأخر");
  });

  it("escapes text typed by people", () => {
    const html = slipHtml(job("RECEIPT", { receipt: receipt({ items: [{ name: '<img src=x onerror="1">', quantity: 1, unit_price: "1.00", line_total: "1.00" }], cashier_name: "<b>x</b>" }) }), "en", 80);
    expect(html).not.toContain("<img");
    expect(html).not.toContain("<b>x</b>");
    expect(html).toContain("&lt;img");
  });
});

describe("bill before payment (PRE_BILL)", () => {
  it("an order bill is marked NOT PAID in big letters, top and bottom", () => {
    const html = slipHtml(job("PRE_BILL", { receipt: receipt({ payments: [], is_paid: false }), flags: ["UNPAID"] }), "en", 80);
    expect(html.match(/class="mark unpaid"/g)).toHaveLength(2);
    const t = text(html);
    expect(t).toContain("NOT PAID");
    expect(t).toContain("Bill");
    expect(t).toContain("EGP 250.00");
  });

  it("Arabic: غير مدفوع", () => {
    const t = text(slipHtml(job("PRE_BILL", { receipt: receipt({ payments: [], is_paid: false }), locale: "ar" }), "ar", 80));
    expect(t).toContain("غير مدفوع");
    expect(t).toContain("الحساب");
  });

  it("a table bill before payment shows the lines, total and what remains", () => {
    const t = text(slipHtml(job("PRE_BILL", { table_bill: tableBill({ this_payment: null, paid_total: "0.00", remaining: "600.00" }), flags: ["UNPAID", "TABLE"] }), "en", 80));
    expect(t).toContain("NOT PAID");
    expect(t).toContain("Mixed grill");
    expect(t).toContain("Extra rice");
    expect(t).toContain("Remaining");
    expect(t).toContain("EGP 600.00");
    expect(t).not.toContain("This payment");
  });
});

describe("table bill receipt", () => {
  it("lists the table's lines, totals, this payment, paid so far and what remains", () => {
    const t = text(slipHtml(job("RECEIPT", { table_bill: tableBill(), flags: ["TABLE"] }), "en", 80));
    for (const part of ["Koshary Corner", "Table", "5", "2×", "Mixed grill", "Extra rice", "4×", "Tea", "Total", "EGP 600.00", "This payment", "Cash", "EGP 200.00", "Paid so far", "Remaining", "EGP 400.00", "Thank you"]) {
      expect(t).toContain(part);
    }
    expect(t).not.toContain("NOT PAID");
  });

  it("Arabic wording", () => {
    const t = text(slipHtml(job("RECEIPT", { table_bill: tableBill(), locale: "ar" }), "ar", 58));
    for (const part of ["الطاولة", "هذه الدفعة", "كاش", "المدفوع حتى الآن", "المتبقي"]) expect(t).toContain(part);
  });
});

describe("refund slip", () => {
  it("shows the amount, method, order and reason", () => {
    const t = text(slipHtml(job("REFUND", { refund: refund() }), "en", 80));
    for (const part of ["Koshary Corner", "Zamalek", "REFUND", "R-000123", "Cash", "Cold food", "Mona", "EGP 50.00"]) expect(t).toContain(part);
  });

  it("no reason: no reason line; Arabic wording", () => {
    const en = text(slipHtml(job("REFUND", { refund: refund({ reason: null }) }), "en", 80));
    expect(en).not.toContain("Reason");
    const ar = text(slipHtml(job("REFUND", { refund: refund() }), "ar", 80));
    for (const part of ["استرداد", "السبب", "كاش", "50.00 EGP"]) expect(ar).toContain(part);
  });
});

describe("test slip", () => {
  it("names the branch and device and shows both languages so Arabic can be checked", () => {
    const t = text(slipHtml(job("TEST", { test: { branch_name: "Zamalek", device_name: "Front till", requested_at: "2026-12-07T10:00:00Z" } }), "en", 80));
    for (const part of ["TEST PRINT", "Zamalek", "Front till", "طباعة تجريبية"]) expect(t).toContain(part);
  });
});

describe("paper width", () => {
  it("58 mm paper uses the narrow sheet and a smaller font; 80 mm the wide one", () => {
    const narrow = slipHtml(job("RECEIPT", { receipt: receipt(), width_mm: 58 }), "en", 58);
    expect(narrow).toContain("width: 50mm");
    expect(narrow).toContain("font-size: 12px");
    const wide = slipHtml(job("RECEIPT", { receipt: receipt() }), "en", 80);
    expect(wide).toContain("width: 72mm");
    expect(wide).toContain("font-size: 14px");
  });

  it("width comes from the slip, 80 unless it says 58", () => {
    expect(slipWidth(job("TEST", { width_mm: 58 }).document)).toBe(58);
    expect(slipWidth(job("TEST", { width_mm: 80 }).document)).toBe(80);
    expect(slipWidth(job("TEST", { width_mm: 76 }).document)).toBe(80);
  });
});

describe("language", () => {
  it("follows the branch unless this PC chose one", () => {
    expect(slipLocale(job("TEST", { locale: "en" }).document, "auto")).toBe("en");
    expect(slipLocale(job("TEST", { locale: "ar" }).document, "auto")).toBe("ar");
    expect(slipLocale(job("TEST", { locale: "fr" }).document, "auto")).toBe("ar");
    expect(slipLocale(job("TEST", { locale: "ar" }).document, "en")).toBe("en");
  });
});

describe("broken slips", () => {
  it("a slip with nothing to print is refused instead of printing an empty receipt", () => {
    expect(() => slipHtml(job("RECEIPT", {}), "en", 80)).toThrow("EMPTY_SLIP");
  });
});
