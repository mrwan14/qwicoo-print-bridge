import { describe, expect, it } from "vitest";

import type { ApiResult, BridgeApi, QueueJob, StatusReport } from "../src/core/api";
import { PrintBridge, type PrintBridgeState } from "../src/core/bridge";
import type { PrinterStatus } from "../src/core/escpos";
import type { SlipJob, SlipKind } from "../src/core/slip";
import { serialized, type PrinterTransport } from "../src/core/transport";

function slip(id: string, kind: SlipKind = "RECEIPT"): SlipJob {
  return {
    job_id: id,
    kind,
    late: false,
    document: { kind, flags: [], width_mm: 80, locale: "en", receipt: null, table_bill: null, refund: null, test: { branch_name: "Zamalek", device_name: "Till", requested_at: "2026-12-07T10:00:00Z" } },
  };
}

function ticket(id: string): QueueJob {
  return { job_id: id, kind: "ORDER", late: false, ticket: { order_id: `o-${id}`, order_type: "DINE_IN", table_number: "4", placed_at: "2026-12-07T10:00:00Z", lines: [], flags: [] } };
}

class FakeTransport implements PrinterTransport {
  printed: string[] = [];
  statusCalls = 0;
  constructor(
    private readonly name: string,
    public current: PrinterStatus = "READY",
  ) {}
  describe() {
    return this.name;
  }
  async print(bytes: Uint8Array) {
    this.printed.push(new TextDecoder().decode(bytes));
  }
  async status() {
    this.statusCalls++;
    return this.current;
  }
}

function fakeApi() {
  let queue: QueueJob[] = [];
  let slips: SlipJob[] = [];
  const calls: string[] = [];
  const reports: StatusReport[] = [];
  let claimResult: ApiResult<{ width: 58 | 80 }> = { ok: true, width: 80 };
  let slipsOverride: ApiResult<{ jobs: SlipJob[] }> | null = null;
  const api: BridgeApi = {
    claim: async (_d, takeOver) => (calls.push(`claim:${takeOver}`), claimResult),
    queue: async () => (calls.push("queue"), { ok: true, jobs: queue }),
    ack: async (_d, id) => {
      calls.push(`ack:${id}`);
      queue = queue.filter((j) => j.job_id !== id);
      slips = slips.filter((j) => j.job_id !== id);
      return { ok: true };
    },
    status: async (_d, report) => (calls.push("status"), reports.push(report), { ok: true }),
    slips: async () => (calls.push("slips"), slipsOverride ?? { ok: true, jobs: slips }),
  };
  return {
    api,
    calls,
    reports,
    setQueue: (j: QueueJob[]) => (queue = j),
    setSlips: (j: SlipJob[]) => (slips = j),
    setClaim: (r: ApiResult<{ width: 58 | 80 }>) => (claimResult = r),
    overrideSlips: (r: ApiResult<{ jobs: SlipJob[] }> | null) => (slipsOverride = r),
  };
}

function bridge(opts: { printsKitchen: boolean; kitchen: FakeTransport | null; receipt: PrinterTransport | null }) {
  const f = fakeApi();
  const states: PrintBridgeState[] = [];
  const b = new PrintBridge({
    api: f.api,
    deviceId: "d1",
    appVersion: "0.2.0",
    printsKitchen: opts.printsKitchen,
    kitchenPrinter: opts.kitchen,
    receiptPrinter: opts.receipt,
    renderTicket: async (job) => new TextEncoder().encode(`ticket:${job.job_id}`),
    renderSlip: async (job) => new TextEncoder().encode(`slip:${job.job_id}`),
    onState: (s) => states.push(s),
  });
  return { b, ...f, last: () => states.at(-1) };
}

describe("print bridge: which loops run", () => {
  it("a receipt-only PC never claims the kitchen or reads the kitchen queue, and prints receipts", async () => {
    const receipt = new FakeTransport("till");
    const t = bridge({ printsKitchen: false, kitchen: null, receipt });
    t.setSlips([slip("r1")]);
    await t.b.start();
    await t.b.tick();
    await t.b.tick();
    await t.b.reportStatus();
    expect(t.calls.some((c) => c.startsWith("claim") || c === "queue")).toBe(false);
    expect(receipt.printed).toEqual(["slip:r1"]);
    expect(t.calls).toContain("ack:r1");
    expect(t.last()?.kitchen).toBeNull();
  });

  it("a receipt-only PC with a kitchen printer still saved never claims", async () => {
    const t = bridge({ printsKitchen: false, kitchen: new FakeTransport("old kitchen"), receipt: new FakeTransport("till") });
    await t.b.start();
    await t.b.tick();
    expect(t.calls.some((c) => c.startsWith("claim") || c === "queue")).toBe(false);
  });

  it("Same as kitchen printer: tickets and receipts come out of the one printer", async () => {
    const printer = new FakeTransport("xp80");
    const t = bridge({ printsKitchen: true, kitchen: printer, receipt: printer });
    t.setQueue([ticket("k1")]);
    t.setSlips([slip("r1")]);
    await t.b.start();
    await t.b.tick();
    expect(printer.printed.sort()).toEqual(["slip:r1", "ticket:k1"]);
  });

  it("a kitchen PC with no receipt printer still polls slips for test prints", async () => {
    const kitchen = new FakeTransport("xp80");
    const t = bridge({ printsKitchen: true, kitchen, receipt: null });
    t.setSlips([slip("t1", "TEST"), slip("r1")]);
    await t.b.start();
    await t.b.tick();
    expect(kitchen.printed).toEqual(["slip:t1"]);
    expect(t.calls).toContain("ack:t1");
    expect(t.calls).not.toContain("ack:r1");
  });

  it("a kitchen printer that is out of paper doesn't stop receipts on the other printer", async () => {
    const kitchen = new FakeTransport("xp80", "PAPER_OUT");
    const receipt = new FakeTransport("till");
    const t = bridge({ printsKitchen: true, kitchen, receipt });
    t.setQueue([ticket("k1")]);
    t.setSlips([slip("r1")]);
    await t.b.start();
    await t.b.tick();
    expect(kitchen.printed).toEqual([]);
    expect(receipt.printed).toEqual(["slip:r1"]);
  });
});

describe("print bridge: routing test prints", () => {
  it("TEST goes to the kitchen printer when this PC prints kitchen tickets", async () => {
    const kitchen = new FakeTransport("xp80");
    const receipt = new FakeTransport("till");
    const t = bridge({ printsKitchen: true, kitchen, receipt });
    t.setSlips([slip("t1", "TEST"), slip("r1", "RECEIPT"), slip("p1", "PRE_BILL"), slip("f1", "REFUND")]);
    await t.b.start();
    await t.b.tick();
    expect(kitchen.printed).toEqual(["slip:t1"]);
    expect(receipt.printed).toEqual(["slip:r1", "slip:p1", "slip:f1"]);
  });

  it("TEST goes to the receipt printer on a receipt-only PC", async () => {
    const receipt = new FakeTransport("till");
    const t = bridge({ printsKitchen: false, kitchen: null, receipt });
    t.setSlips([slip("t1", "TEST")]);
    await t.b.start();
    await t.b.tick();
    expect(receipt.printed).toEqual(["slip:t1"]);
  });
});

describe("print bridge: status report", () => {
  it("kitchen and a separate receipt printer each report their own status", async () => {
    const t = bridge({ printsKitchen: true, kitchen: new FakeTransport("xp80", "COVER_OPEN"), receipt: new FakeTransport("till", "PAPER_LOW") });
    await t.b.start();
    await t.b.reportStatus();
    expect(t.reports.at(-1)).toEqual({ printerStatus: "COVER_OPEN", appVersion: "0.2.0", printsKitchen: true, hasReceiptPrinter: true, receiptPrinterStatus: "PAPER_LOW" });
    expect(t.last()).toMatchObject({ kitchenStatus: "COVER_OPEN", receiptStatus: "PAPER_LOW" });
  });

  it("Same as kitchen printer asks the printer once and reports it for both", async () => {
    const kitchen = new FakeTransport("xp80", "PAPER_OUT");
    const t = bridge({ printsKitchen: true, kitchen, receipt: kitchen });
    await t.b.start();
    const before = kitchen.statusCalls;
    await t.b.reportStatus();
    expect(kitchen.statusCalls - before).toBe(1);
    expect(t.reports.at(-1)).toMatchObject({ printerStatus: "PAPER_OUT", hasReceiptPrinter: true, receiptPrinterStatus: "PAPER_OUT" });
  });

  it("no receipt printer: has_receipt_printer false", async () => {
    const t = bridge({ printsKitchen: true, kitchen: new FakeTransport("xp80"), receipt: null });
    await t.b.start();
    await t.b.reportStatus();
    expect(t.reports.at(-1)).toEqual({ printerStatus: "READY", appVersion: "0.2.0", printsKitchen: true, hasReceiptPrinter: false, receiptPrinterStatus: null });
  });

  it("a receipt-only PC reports prints_kitchen false and the receipt printer's status", async () => {
    const t = bridge({ printsKitchen: false, kitchen: null, receipt: new FakeTransport("till", "OFFLINE") });
    await t.b.start();
    await t.b.reportStatus();
    expect(t.reports.at(-1)).toEqual({ printerStatus: "OFFLINE", appVersion: "0.2.0", printsKitchen: false, hasReceiptPrinter: true, receiptPrinterStatus: "OFFLINE" });
  });

  it("tells Qwicoo what this PC does before claiming the kitchen", async () => {
    const t = bridge({ printsKitchen: true, kitchen: new FakeTransport("xp80"), receipt: null });
    await t.b.start();
    expect(t.calls.indexOf("status")).toBeGreaterThanOrEqual(0);
    expect(t.calls.indexOf("status")).toBeLessThan(t.calls.indexOf("claim:false"));
  });

  it("a claim refused because Qwicoo still thinks this PC is receipt-only is tried again", async () => {
    const t = bridge({ printsKitchen: true, kitchen: new FakeTransport("xp80"), receipt: null });
    t.setClaim({ ok: false, code: "DEVICE_NOT_KITCHEN" });
    await t.b.start();
    t.setClaim({ ok: true, width: 80 });
    t.setQueue([ticket("k1")]);
    await t.b.tick();
    await t.b.tick();
    expect(t.calls.filter((c) => c.startsWith("claim"))).toHaveLength(2);
    expect(t.calls).toContain("ack:k1");
  });
});

describe("print bridge: unpaired", () => {
  it("unpaired from the slips endpoint stops the kitchen loop too", async () => {
    const t = bridge({ printsKitchen: true, kitchen: new FakeTransport("xp80"), receipt: new FakeTransport("till") });
    await t.b.start();
    t.overrideSlips({ ok: false, code: "PRINTER_DEVICE_UNPAIRED" });
    await t.b.tick();
    expect(t.last()?.unpaired).toBe(true);
    const queueCalls = t.calls.filter((c) => c === "queue").length;
    t.setQueue([ticket("k1")]);
    await t.b.tick();
    await t.b.reportStatus();
    expect(t.calls.filter((c) => c === "queue").length).toBe(queueCalls);
    expect(t.calls).not.toContain("ack:k1");
  });
});

describe("shared printer", () => {
  it("one printer used for tickets and receipts never gets two jobs at once", async () => {
    let active = 0;
    let overlap = false;
    const slow: PrinterTransport = {
      describe: () => "xp80",
      print: async () => {
        active++;
        if (active > 1) overlap = true;
        await new Promise((r) => setTimeout(r, 10));
        active--;
      },
      status: async () => "READY",
    };
    const shared = serialized(slow);
    await Promise.all([shared.print(new Uint8Array(1)), shared.print(new Uint8Array(1)), shared.status()]);
    expect(overlap).toBe(false);
    expect(shared.describe()).toBe("xp80");
  });

  it("a failed print doesn't jam the printer for the next job", async () => {
    let n = 0;
    const flaky: PrinterTransport = {
      describe: () => "xp80",
      print: async () => {
        if (n++ === 0) throw new Error("boom");
      },
      status: async () => "READY",
    };
    const shared = serialized(flaky);
    await expect(shared.print(new Uint8Array(1))).rejects.toThrow("boom");
    await expect(shared.print(new Uint8Array(1))).resolves.toBeUndefined();
  });
});
