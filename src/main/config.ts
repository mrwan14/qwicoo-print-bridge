import fs from "node:fs";
import path from "node:path";

export type PrinterConfig = { type: "network"; host: string; port: number } | { type: "usb"; name: string };

/** Where receipts, bills and refund slips print. "same" = the kitchen printer. */
export type ReceiptSetting = { mode: "none" } | { mode: "same" } | { mode: "other"; printer: PrinterConfig };

/** Language on receipts: "auto" follows the branch (the slip's own locale). */
export type ReceiptLocale = "auto" | "en" | "ar";

export type BridgeConfig = {
  apiBase: string;
  locale: "en" | "ar";
  device?: { deviceId: string; branchName: string; width: 58 | 80; tokenSealed: string; sealed: boolean };
  /** The kitchen printer. */
  printer?: PrinterConfig;
  /** "This PC prints kitchen tickets". Off = a receipt-only PC that never takes the kitchen lease. */
  printsKitchen: boolean;
  receipt: ReceiptSetting;
  receiptLocale: ReceiptLocale;
};

/** A saved printer, or undefined when the file holds something else (hand-edited or damaged). */
export function parsePrinter(value: unknown): PrinterConfig | undefined {
  const p = value as { type?: unknown; host?: unknown; port?: unknown; name?: unknown } | null;
  if (p?.type === "network" && typeof p.host === "string" && p.host.trim()) {
    const port = Number(p.port ?? 9100);
    if (Number.isInteger(port) && port > 0 && port < 65536) return { type: "network", host: p.host.trim(), port };
  }
  if (p?.type === "usb" && typeof p.name === "string" && p.name.trim()) return { type: "usb", name: p.name };
  return undefined;
}

function parseReceipt(value: unknown): ReceiptSetting {
  const r = value as { mode?: unknown; printer?: unknown } | null;
  if (r?.mode === "same") return { mode: "same" };
  if (r?.mode === "other") {
    const printer = parsePrinter(r.printer);
    if (printer) return { mode: "other", printer };
  }
  return { mode: "none" };
}

const fresh = (): BridgeConfig => ({ apiBase: DEFAULT_API, locale: "ar", printsKitchen: true, receipt: { mode: "none" }, receiptLocale: "auto" });

export const DEFAULT_API = process.env.QWICOO_API_URL ?? "https://api.qwicoo.com/api/v1";

/** Encrypts the device token with the OS (DPAPI on Windows). Injected so tests don't need Electron. */
export type Sealer = { available(): boolean; seal(text: string): string; open(sealed: string): string };

export class ConfigStore {
  private readonly file: string;
  private data: BridgeConfig;

  constructor(
    dir: string,
    private readonly sealer: Sealer,
  ) {
    fs.mkdirSync(dir, { recursive: true });
    this.file = path.join(dir, "config.json");
    this.data = this.read();
  }

  private read(): BridgeConfig {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.file, "utf8")) as Partial<Record<keyof BridgeConfig, unknown>>;
      // 0.1 configs have no kitchen/receipt fields: they keep printing kitchen tickets, with no receipt printer.
      return {
        apiBase: typeof parsed.apiBase === "string" && parsed.apiBase ? parsed.apiBase : DEFAULT_API,
        locale: parsed.locale === "en" ? "en" : "ar",
        device: parsed.device as BridgeConfig["device"],
        printer: parsed.printer === undefined ? undefined : parsePrinter(parsed.printer),
        printsKitchen: parsed.printsKitchen === false ? false : true,
        receipt: parseReceipt(parsed.receipt),
        receiptLocale: parsed.receiptLocale === "en" || parsed.receiptLocale === "ar" ? parsed.receiptLocale : "auto",
      };
    } catch {
      return fresh();
    }
  }

  private write(): void {
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, this.file);
  }

  get value(): BridgeConfig {
    return this.data;
  }

  token(): string | null {
    const device = this.data.device;
    if (!device) return null;
    try {
      return device.sealed ? this.sealer.open(device.tokenSealed) : Buffer.from(device.tokenSealed, "base64").toString("utf8");
    } catch {
      return null;
    }
  }

  setDevice(session: { deviceId: string; token: string; branchName: string; width: 58 | 80 }): void {
    const sealed = this.sealer.available();
    this.data.device = {
      deviceId: session.deviceId,
      branchName: session.branchName,
      width: session.width,
      sealed,
      tokenSealed: sealed ? this.sealer.seal(session.token) : Buffer.from(session.token, "utf8").toString("base64"),
    };
    this.write();
  }

  clearDevice(): void {
    delete this.data.device;
    this.write();
  }

  setPrinter(printer: PrinterConfig): void {
    this.data.printer = printer;
    this.write();
  }

  setKitchen(on: boolean): void {
    this.data.printsKitchen = on;
    this.write();
  }

  setReceipt(receipt: ReceiptSetting): void {
    this.data.receipt = receipt;
    this.write();
  }

  setReceiptLocale(locale: ReceiptLocale): void {
    this.data.receiptLocale = locale;
    this.write();
  }

  setLocale(locale: "en" | "ar"): void {
    this.data.locale = locale;
    this.write();
  }

  setWidth(width: 58 | 80): void {
    if (this.data.device) {
      this.data.device.width = width;
      this.write();
    }
  }
}
