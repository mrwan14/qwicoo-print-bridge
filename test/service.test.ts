import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { ConfigStore, type Sealer } from "../src/main/config";
import { Log } from "../src/main/log";
import { PrintService, receiptPrinterOf, type AppState } from "../src/main/service";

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
