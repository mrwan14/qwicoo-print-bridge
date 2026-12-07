import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";

// Drawing a ticket needs a real Electron window; these tests only need some bytes to send.
vi.mock("../src/main/render", () => ({
  ticketToBytes: async () => Uint8Array.of(0x1b, 0x40, 0x0a),
  slipToBytes: async () => Uint8Array.of(0x1b, 0x40, 0x0a),
}));

import { ConfigStore, type Sealer } from "../src/main/config";
import { Log } from "../src/main/log";
import { PrintService, receiptPrinterOf, usbChoices, type AppState } from "../src/main/service";

const plain: Sealer = { available: () => false, seal: (t) => t, open: (t) => t };
const kitchen = { type: "network", host: "192.168.1.50", port: 9100 } as const;
const till = { type: "usb", name: "XP-58" } as const;

function service() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "qwicoo-svc-"));
  const config = new ConfigStore(d, plain);
  const states: AppState[] = [];
  const svc = new PrintService(config, new Log(path.join(d, "logs")), "0.2.0", (s) => states.push(s));
  return { svc, config, states };
}

describe("receipt printer resolution", () => {
  it("Same as kitchen = the kitchen printer; Another = its own; None = none", () => {
    expect(receiptPrinterOf({ mode: "same" }, kitchen)).toEqual(kitchen);
    expect(receiptPrinterOf({ mode: "same" }, undefined)).toBeNull();
    expect(receiptPrinterOf({ mode: "other", printer: till }, kitchen)).toEqual(till);
    expect(receiptPrinterOf({ mode: "none" }, kitchen)).toBeNull();
  });
});

describe("print service settings", () => {
  it("turning kitchen tickets off keeps a Same-as-kitchen receipt printer as its own printer", async () => {
    const t = service();
    t.config.setPrinter(kitchen);
    await t.svc.setReceipt({ mode: "same" });
    await t.svc.setKitchen(false);
    expect(t.config.value.printsKitchen).toBe(false);
    expect(t.config.value.receipt).toEqual({ mode: "other", printer: kitchen });
    expect(t.states.at(-1)).toMatchObject({ printsKitchen: false, receiptLabel: "192.168.1.50:9100" });
  });

  it("shows the receipt printer and language in the window state", async () => {
    const t = service();
    await t.svc.setReceipt({ mode: "other", printer: { type: "network", host: "10.0.0.9", port: 9100 } });
    t.svc.setReceiptLocale("en");
    expect(t.states.at(-1)).toMatchObject({ receipt: { mode: "other" }, receiptLabel: "10.0.0.9:9100", receiptLocale: "en", paired: false, slips: null, loop: null });
  });
});

describe("printer pool", () => {
  it("one shared connection per physical printer, so test prints queue behind real jobs", async () => {
    const { PrinterPool } = await import("../src/main/service");
    const pool = new PrinterPool();
    const a = pool.open({ type: "network", host: "192.168.1.50", port: 9100 });
    expect(pool.open({ type: "network", host: "192.168.1.50", port: 9100 })).toBe(a);
    expect(pool.open({ type: "network", host: "192.168.1.50", port: 9101 })).not.toBe(a);
    expect(pool.open({ type: "usb", name: "XP-58" })).toBe(pool.open({ type: "usb", name: "XP-58" }));
    expect(a.describe()).toBe("192.168.1.50:9100");
  });
});

describe("USB printer picker", () => {
  it("marks office printers so the window can warn before printing pages of junk", () => {
    expect(usbChoices([{ name: "HP_LaserJet_400_M401d" }, { name: "Office", driver: "HP LaserJet 400 M401 PCL 6" }, { name: "XP-80C", driver: "Generic / Text Only" }])).toEqual([
      { name: "HP_LaserJet_400_M401d", office: true },
      { name: "Office", office: true },
      { name: "XP-80C", office: false },
    ]);
  });
});

describe("a test print that went through saves an empty slot", () => {
  async function withPrinter() {
    const { FakePrinter } = await import("./fake-printer");
    const printer = new FakePrinter();
    await printer.start();
    return { printer, config: { type: "network", host: "127.0.0.1", port: printer.port } as const };
  }

  it("kitchen: saves the tested printer when none is saved, so printing starts without another click", async () => {
    const t = service();
    const p = await withPrinter();
    try {
      expect(await t.svc.testPrint(p.config, "kitchen")).toEqual({ saved: true });
      expect(t.config.value.printer).toEqual(p.config);
      await vi.waitFor(() => expect(p.printer.printed().length).toBeGreaterThan(0));
    } finally {
      await p.printer.stop();
    }
  });

  it("kitchen: never replaces a printer that is already saved", async () => {
    const t = service();
    t.config.setPrinter(kitchen);
    const p = await withPrinter();
    try {
      expect(await t.svc.testPrint(p.config, "kitchen")).toEqual({ saved: false });
      expect(t.config.value.printer).toEqual(kitchen);
    } finally {
      await p.printer.stop();
    }
  });

  it("kitchen: saves nothing when kitchen tickets are off on this PC", async () => {
    const t = service();
    await t.svc.setKitchen(false);
    const p = await withPrinter();
    try {
      expect(await t.svc.testPrint(p.config, "kitchen")).toEqual({ saved: false });
      expect(t.config.value.printer).toBeUndefined();
    } finally {
      await p.printer.stop();
    }
  });

  it("saves nothing when the print failed", async () => {
    const t = service();
    const p = await withPrinter();
    await p.printer.stop();
    await expect(t.svc.testPrint(p.config, "kitchen")).rejects.toThrow();
    expect(t.config.value.printer).toBeUndefined();
  });

  it("receipt: the kitchen printer becomes Same as kitchen, another printer becomes Another printer", async () => {
    const p = await withPrinter();
    try {
      const same = service();
      same.config.setPrinter(p.config);
      expect(await same.svc.testPrint(p.config, "receipt")).toEqual({ saved: true });
      expect(same.config.value.receipt).toEqual({ mode: "same" });

      const other = service();
      other.config.setPrinter(kitchen);
      expect(await other.svc.testPrint(p.config, "receipt")).toEqual({ saved: true });
      expect(other.config.value.receipt).toEqual({ mode: "other", printer: p.config });
    } finally {
      await p.printer.stop();
    }
  });

  it("receipt: never replaces a receipt printer that is already chosen", async () => {
    const t = service();
    await t.svc.setReceipt({ mode: "other", printer: till });
    const p = await withPrinter();
    try {
      expect(await t.svc.testPrint(p.config, "receipt")).toEqual({ saved: false });
      expect(t.config.value.receipt).toEqual({ mode: "other", printer: till });
    } finally {
      await p.printer.stop();
    }
  });
});

describe("office printer warning in the window state", () => {
  it("flags a saved USB office printer, for kitchen and receipts", async () => {
    const t = service();
    t.config.setPrinter({ type: "usb", name: "HP_LaserJet_400_M401d" });
    await t.svc.setReceipt({ mode: "same" });
    expect(t.svc.state()).toMatchObject({ printerOffice: true, receiptOffice: true });
    await t.svc.setReceipt({ mode: "other", printer: till });
    expect(t.svc.state()).toMatchObject({ printerOffice: true, receiptOffice: false });
  });
});
