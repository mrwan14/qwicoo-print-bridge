// Dev check: `npx electron scripts/render-sample.cjs` writes sample ticket PNGs and the ESC/POS
// bytes' monochrome preview to ./samples, to eyeball Arabic and layout without a printer.
const { app } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const { ticketPreviewPng, ticketToBytes, slipPreviewPng, slipToBytes } = require("../dist/main/render.js");
  const out = path.join(__dirname, "..", "samples");
  fs.mkdirSync(out, { recursive: true });
  const ticket = (locale) => ({
    order_id: "4b1c2d3e-0000-4000-8000-000000000001",
    order_type: "DINE_IN",
    table_number: "12",
    placed_at: new Date().toISOString(),
    notes: locale === "ar" ? "حساسية من المكسرات" : "Allergy: nuts",
    flags: ["ADDITION"],
    lines:
      locale === "ar"
        ? [
            { quantity: 2, name: "برجر لحم", modifiers: ["بدون بصل", "جبنة إضافية"], note: "مستوي جيدًا", station: "الشواية" },
            { quantity: 1, name: "ليمون بالنعناع", modifiers: [], note: null, station: "المشروبات" },
          ]
        : [
            { quantity: 2, name: "Beef burger", modifiers: ["No onion", "Extra cheese"], note: "well done", station: "Grill" },
            { quantity: 1, name: "Mint lemonade", modifiers: [], note: null, station: "Bar" },
          ],
  });
  for (const locale of ["en", "ar"]) {
    for (const width of [80, 58]) {
      fs.writeFileSync(path.join(out, `ticket-${locale}-${width}.png`), await ticketPreviewPng(ticket(locale), locale, width));
      const bytes = await ticketToBytes(ticket(locale), locale, width);
      fs.writeFileSync(path.join(out, `ticket-${locale}-${width}.bin`), Buffer.from(bytes));
    }
  }
  // Receipts, bills, refunds and test slips, as GET /kitchen-printer/slips sends them.
  const brand = (ar) => ({
    brand_name: ar ? "كشري الركن" : "Koshary Corner",
    branch_name: ar ? "الزمالك" : "Zamalek",
    branch_address: ar ? "١٢ شارع البرازيل" : "12 Brazil St",
    branch_phone: "+20 100 000 0000",
  });
  const receipt = (ar) => ({
    ...brand(ar),
    order_id: "4b1c2d3e-0000-4000-8000-000000000001",
    receipt_number: "R-000123",
    created_at: new Date().toISOString(),
    currency: "EGP",
    cashier_name: ar ? "منى" : "Mona",
    table_label: "5",
    items: [
      { name: ar ? "برجر لحم" : "Beef burger", quantity: 2, unit_price: "100.00", line_total: "200.00" },
      { name: ar ? "ليمون بالنعناع" : "Mint lemonade", quantity: 1, unit_price: "30.00", line_total: "30.00" },
    ],
    subtotal: "230.00",
    discount_total: "0.00",
    service_fee_total: "12.00",
    tax_total: "8.00",
    total_amount: "250.00",
    payments: [{ method: "CASH", status: "COMPLETED", amount: "250.00" }],
    is_paid: true,
  });
  const tableBill = (ar, prebill) => ({
    ...brand(ar),
    table_label: "5",
    currency: "EGP",
    created_at: new Date().toISOString(),
    lines: [
      { name: ar ? "مشويات مشكلة" : "Mixed grill", quantity: 2, unit_price: "250.00", total: "500.00", modifiers: [ar ? "أرز إضافي" : "Extra rice"] },
      { name: ar ? "شاي" : "Tea", quantity: 4, unit_price: "25.00", total: "100.00", modifiers: [] },
    ],
    subtotal: "600.00",
    discount_total: "0.00",
    service_fee_total: "0.00",
    tax_total: "0.00",
    total_amount: "600.00",
    paid_total: prebill ? "0.00" : "200.00",
    remaining: prebill ? "600.00" : "400.00",
    this_payment: prebill ? null : { method: "CASH", amount: "200.00" },
  });
  const slip = (kind, locale, width, doc, flags = [], late = false) => ({
    job_id: `sample-${kind}`,
    kind,
    late,
    document: { kind, flags, width_mm: width, locale, receipt: null, table_bill: null, refund: null, test: null, ...doc },
  });
  for (const locale of ["en", "ar"]) {
    const ar = locale === "ar";
    for (const width of [80, 58]) {
      const samples = {
        receipt: slip("RECEIPT", locale, width, { receipt: receipt(ar) }),
        "receipt-copy-late": slip("RECEIPT", locale, width, { receipt: receipt(ar) }, ["COPY"], true),
        prebill: slip("PRE_BILL", locale, width, { receipt: { ...receipt(ar), payments: [], is_paid: false } }, ["UNPAID"]),
        "table-receipt": slip("RECEIPT", locale, width, { table_bill: tableBill(ar, false) }, ["TABLE"]),
        "table-prebill": slip("PRE_BILL", locale, width, { table_bill: tableBill(ar, true) }, ["UNPAID", "TABLE"]),
        refund: slip("REFUND", locale, width, {
          refund: { order_id: "x", receipt_number: "R-000123", amount: "50.00", method: "CASH", reason: ar ? "الأكل بارد" : "Cold food", refunded_at: new Date().toISOString(), currency: "EGP", branch_name: brand(ar).branch_name, brand_name: brand(ar).brand_name, cashier_name: ar ? "منى" : "Mona" },
        }),
        test: slip("TEST", locale, width, { test: { branch_name: brand(ar).branch_name, device_name: "Front till", requested_at: new Date().toISOString() } }),
      };
      for (const [name, job] of Object.entries(samples)) {
        fs.writeFileSync(path.join(out, `slip-${name}-${locale}-${width}.png`), await slipPreviewPng(job, locale));
        fs.writeFileSync(path.join(out, `slip-${name}-${locale}-${width}.bin`), Buffer.from(await slipToBytes(job, locale)));
      }
    }
  }
  console.log("samples written to", out);
  app.quit();
});
