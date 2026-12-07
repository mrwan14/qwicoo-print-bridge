import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { BridgeApi, QueueJob, StatusReport } from "../src/core/api";
import { PrintBridge } from "../src/core/bridge";
import { ticketBytes } from "../src/core/escpos";
import type { SlipJob } from "../src/core/slip";
import { serialized } from "../src/core/transport";
import { NetworkTransport } from "../src/main/transports/network";
import { FakePrinter } from "./fake-printer";

/** Real loops + real network transport + pretend printers; only the Qwicoo API and the images are stubbed. */
let kitchenPrinter: FakePrinter;
let receiptPrinter: FakePrinter;
beforeEach(async () => {
  kitchenPrinter = new FakePrinter();
  receiptPrinter = new FakePrinter();
  await Promise.all([kitchenPrinter.start(), receiptPrinter.start()]);
});
afterEach(async () => Promise.all([kitchenPrinter.stop(), receiptPrinter.stop()]));

function job(id: string): QueueJob {
  return { job_id: id, kind: "ORDER", late: false, ticket: { order_id: `o-${id}`, order_type: "DINE_IN", placed_at: "2026-11-24T10:00:00Z", lines: [], flags: [] } };
}

function receipt(id: string): SlipJob {
  return { job_id: id, kind: "RECEIPT", late: false, document: { kind: "RECEIPT", flags: [], width_mm: 80, locale: "en", receipt: null, table_bill: null, refund: null, test: null } };
}

/** A different image per job, so the bytes on each printer show which job it got. */
function image(rows: number) {
  return { widthBytes: 72, height: rows, bits: new Uint8Array(72 * rows).fill(0xaa) };
}

function fakeApi(queue: QueueJob[], slips: SlipJob[]) {
  const acked: string[] = [];
  const reported: StatusReport[] = [];
  const calls: string[] = [];
  const api: BridgeApi = {
    claim: async () => (calls.push("claim"), { ok: true, width: 80 }),
    queue: async () => (calls.push("queue"), { ok: true, jobs: queue }),
    ack: async (_d, id) => {
      acked.push(id);
      queue = queue.filter((j) => j.job_id !== id);
      slips = slips.filter((j) => j.job_id !== id);
      return { ok: true };
    },
    status: async (_d, s) => (reported.push(s), { ok: true }),
    slips: async () => (calls.push("slips"), { ok: true, jobs: slips }),
  };
  return { api, acked, reported, calls };
}

const settle = () => new Promise((r) => setTimeout(r, 50));

describe("ticket to paper", () => {
  it("prints queued tickets on the printer, holds them while out of paper, and acks once printed", async () => {
    const f = fakeApi([job("a")], []);
    const transport = new NetworkTransport("127.0.0.1", kitchenPrinter.port, { replyTimeoutMs: 300 });
    const bridge = new PrintBridge({
      api: f.api,
      deviceId: "d1",
      appVersion: "test",
      printsKitchen: true,
      kitchenPrinter: transport,
      receiptPrinter: null,
      renderTicket: async () => ticketBytes(image(40)),
      renderSlip: async () => ticketBytes(image(20)),
      onState: () => undefined,
    });

    kitchenPrinter.state = "PAPER_OUT";
    await bridge.start();
    await bridge.tick();
    await bridge.reportStatus();
    expect(f.acked).toEqual([]);
    expect(f.reported.at(-1)?.printerStatus).toBe("PAPER_OUT");
    expect(kitchenPrinter.printed().length).toBe(0);

    kitchenPrinter.state = "READY";
    await bridge.tick();
    await settle();
    expect(f.acked).toEqual(["a"]);
    const sent = kitchenPrinter.printed();
    expect(sent.subarray(0, 2)).toEqual(Buffer.from([0x1b, 0x40]));
    expect(sent.length).toBe(ticketBytes(image(40)).length);
  });
});

describe("receipts to paper", () => {
  it("kitchen tickets on the kitchen printer, receipts on the receipt printer, and a paper-out receipt printer reported", async () => {
    const f = fakeApi([job("k1")], [receipt("r1")]);
    const bridge = new PrintBridge({
      api: f.api,
      deviceId: "d1",
      appVersion: "test",
      printsKitchen: true,
      kitchenPrinter: new NetworkTransport("127.0.0.1", kitchenPrinter.port, { replyTimeoutMs: 300 }),
      receiptPrinter: new NetworkTransport("127.0.0.1", receiptPrinter.port, { replyTimeoutMs: 300 }),
      renderTicket: async () => ticketBytes(image(40)),
      renderSlip: async () => ticketBytes(image(20)),
      onState: () => undefined,
    });
    await bridge.start();
    await bridge.tick();
    await settle();
    expect(f.acked.sort()).toEqual(["k1", "r1"]);
    expect(kitchenPrinter.printed().length).toBe(ticketBytes(image(40)).length);
    expect(receiptPrinter.printed().length).toBe(ticketBytes(image(20)).length);

    receiptPrinter.state = "PAPER_OUT";
    await bridge.reportStatus();
    expect(f.reported.at(-1)).toMatchObject({ printerStatus: "READY", hasReceiptPrinter: true, receiptPrinterStatus: "PAPER_OUT" });
  });

  it("a receipt-only PC prints receipts and never touches the kitchen queue", async () => {
    const f = fakeApi([job("k1")], [receipt("r1")]);
    const bridge = new PrintBridge({
      api: f.api,
      deviceId: "d1",
      appVersion: "test",
      printsKitchen: false,
      kitchenPrinter: null,
      receiptPrinter: new NetworkTransport("127.0.0.1", receiptPrinter.port, { replyTimeoutMs: 300 }),
      renderTicket: async () => ticketBytes(image(40)),
      renderSlip: async () => ticketBytes(image(20)),
      onState: () => undefined,
    });
    await bridge.start();
    await bridge.tick();
    await bridge.tick();
    await settle();
    expect(f.acked).toEqual(["r1"]);
    expect(f.calls.filter((c) => c === "claim" || c === "queue")).toEqual([]);
    expect(f.reported.at(-1)).toMatchObject({ printsKitchen: false, hasReceiptPrinter: true, receiptPrinterStatus: "READY" });
  });

  it("Same as kitchen printer: both jobs come out of one printer, one after the other", async () => {
    const f = fakeApi([job("k1")], [receipt("r1")]);
    const shared = serialized(new NetworkTransport("127.0.0.1", kitchenPrinter.port, { replyTimeoutMs: 300 }));
    const bridge = new PrintBridge({
      api: f.api,
      deviceId: "d1",
      appVersion: "test",
      printsKitchen: true,
      kitchenPrinter: shared,
      receiptPrinter: shared,
      renderTicket: async () => ticketBytes(image(40)),
      renderSlip: async () => ticketBytes(image(20)),
      onState: () => undefined,
    });
    await bridge.start();
    await bridge.tick();
    await settle();
    expect(f.acked.sort()).toEqual(["k1", "r1"]);
    expect(kitchenPrinter.received.map((b) => b.length).sort()).toEqual([ticketBytes(image(20)).length, ticketBytes(image(40)).length].sort());
  });
});
