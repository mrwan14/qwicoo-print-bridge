import os from "node:os";

import { HttpBridgeApi, pairDevice } from "../core/api";
import { PrintBridge } from "../core/bridge";
import type { PrinterStatus } from "../core/escpos";
import type { BridgeState } from "../core/loop";
import { isOfficePrinter } from "../core/printer-kind";
import { slipLocale, type SlipJob } from "../core/slip";
import { SlipLedger } from "../core/slip-ledger";
import type { SlipState } from "../core/slip-loop";
import type { KitchenTicket } from "../core/ticket";
import { serialized, type PrinterTransport } from "../core/transport";
import type { ConfigStore, PrinterConfig, ReceiptLocale, ReceiptSetting } from "./config";
import type { Log } from "./log";
import { slipToBytes, ticketToBytes } from "./render";
import { NetworkTransport } from "./transports/network";
import { CupsTransport } from "./transports/cups";
import { WindowsSpoolerTransport } from "./transports/windows-spooler";

const POLL_MS = 3000;
const STATUS_MS = 10_000;

export type AppState = {
  paired: boolean;
  /** The server said this PC was unpaired: stop and ask for a new code. */
  unpaired: boolean;
  branchName: string | null;
  /** The kitchen printer. */
  printer: PrinterConfig | null;
  printerLabel: string | null;
  printsKitchen: boolean;
  receipt: ReceiptSetting;
  receiptLabel: string | null;
  receiptLocale: ReceiptLocale;
  receiptStatus: PrinterStatus | null;
  /** The saved printer looks like a laser/inkjet: it would print ESC/POS as pages of junk. */
  printerOffice: boolean;
  receiptOffice: boolean;
  locale: "en" | "ar";
  version: string;
  /** The kitchen loop; null on a receipt-only PC. */
  loop: BridgeState | null;
  /** The receipt / bill / test slip loop. */
  slips: SlipState | null;
};

export type PrintSlot = "kitchen" | "receipt";

/** The receipt printer this setting points at (the kitchen printer for "Same as kitchen printer"). */
export function receiptPrinterOf(receipt: ReceiptSetting, kitchen: PrinterConfig | undefined): PrinterConfig | null {
  if (receipt.mode === "same") return kitchen ?? null;
  if (receipt.mode === "other") return receipt.printer;
  return null;
}

function printerKey(printer: PrinterConfig): string {
  return printer.type === "network" ? `net:${printer.host.toLowerCase()}:${printer.port}` : `usb:${printer.name}`;
}

/**
 * One connection per physical printer, one job at a time: "Same as kitchen" (or the same address
 * twice) shares it, and a test print from the window waits behind a ticket or receipt being printed.
 */
export class PrinterPool {
  private readonly open_ = new Map<string, PrinterTransport>();

  open(printer: PrinterConfig): PrinterTransport {
    const key = printerKey(printer);
    let transport = this.open_.get(key);
    if (!transport) {
      transport = serialized(transportFor(printer));
      this.open_.set(key, transport);
    }
    return transport;
  }
}

/** A receipt printer test, drawn with the real slip layout (no job on the server). */
function testSlip(locale: "en" | "ar", branchName: string, width: 58 | 80): SlipJob {
  return {
    job_id: "local-test",
    kind: "TEST",
    late: false,
    document: {
      kind: "TEST",
      flags: [],
      width_mm: width,
      locale,
      receipt: null,
      table_bill: null,
      refund: null,
      test: { branch_name: branchName, device_name: os.hostname(), requested_at: new Date().toISOString() },
    },
  };
}

/** USB printers go through the OS print system: the Windows spooler, or CUPS on macOS. */
export function transportFor(printer: PrinterConfig, platform: NodeJS.Platform = process.platform): PrinterTransport {
  if (printer.type === "network") return new NetworkTransport(printer.host, printer.port);
  return platform === "win32" ? new WindowsSpoolerTransport(printer.name) : new CupsTransport(printer.name);
}

/** USB queues are judged by name; a network address says nothing about the model. */
function officeConfig(printer: PrinterConfig | undefined): boolean {
  return printer?.type === "usb" && isOfficePrinter(printer.name);
}

export type UsbChoice = { name: string; office: boolean };

/** The USB picker's entries; `office` makes the window warn before a laser/inkjet prints pages of junk. */
export function usbChoices(printers: readonly { name: string; driver?: string | null }[]): UsbChoice[] {
  return printers.map((p) => ({ name: p.name, office: isOfficePrinter(p.name, p.driver) }));
}

/** Printers the OS knows about, for the USB picker. */
export async function listUsbPrinters(platform: NodeJS.Platform = process.platform): Promise<UsbChoice[]> {
  if (platform === "win32") return usbChoices(await WindowsSpoolerTransport.list());
  if (platform === "darwin") return usbChoices((await CupsTransport.list()).map((name) => ({ name })));
  return [];
}

function testTicket(locale: "en" | "ar"): KitchenTicket {
  return {
    order_id: "00000000-test-print",
    order_type: "DINE_IN",
    table_number: locale === "ar" ? "تجربة" : "TEST",
    placed_at: new Date().toISOString(),
    lines: [
      {
        quantity: 1,
        name: locale === "ar" ? "تذكرة تجريبية · برجر بالجبنة" : "Test ticket · Cheese burger",
        modifiers: [locale === "ar" ? "بدون بصل" : "No onion"],
        note: null,
        station: locale === "ar" ? "فحص الطابعة" : "Printer check",
      },
    ],
    flags: [],
  };
}

/** Owns the print bridge, its timers and the printer connections. Rebuilt when pairing or a printer changes. */
export class PrintService {
  private bridge: PrintBridge | null = null;
  private timers: NodeJS.Timeout[] = [];
  private lastPhase: string | null = null;
  private lastSlipPhase: string | null = null;
  private readonly printers = new PrinterPool();

  constructor(
    private readonly config: ConfigStore,
    private readonly log: Log,
    private readonly version: string,
    private readonly onChange: (state: AppState) => void,
    /** Outlives each rebuilt bridge, so a settings change or restart never reprints a slip. */
    private readonly slipLedger: SlipLedger = new SlipLedger(),
  ) {}

  state(): AppState {
    const c = this.config.value;
    const receiptPrinter = receiptPrinterOf(c.receipt, c.printer);
    const b = this.bridge?.current;
    return {
      paired: Boolean(c.device && this.config.token()),
      unpaired: b?.unpaired ?? false,
      branchName: c.device?.branchName ?? null,
      printer: c.printer ?? null,
      printerLabel: c.printer ? transportFor(c.printer).describe() : null,
      printsKitchen: c.printsKitchen,
      receipt: c.receipt,
      receiptLabel: receiptPrinter ? transportFor(receiptPrinter).describe() : null,
      receiptLocale: c.receiptLocale,
      receiptStatus: b?.receiptStatus ?? null,
      printerOffice: officeConfig(c.printer),
      receiptOffice: officeConfig(receiptPrinter ?? undefined),
      locale: c.locale,
      version: this.version,
      loop: b?.kitchen ?? null,
      slips: b?.slips ?? null,
    };
  }

  get idle(): boolean {
    return !this.bridge || this.bridge.idle;
  }

  private emit(): void {
    this.onChange(this.state());
  }

  async start(takeOver = false): Promise<void> {
    this.stop();
    const c = this.config.value;
    const token = this.config.token();
    if (!c.device || !token) {
      this.emit();
      return;
    }
    const open = (printer: PrinterConfig) => this.printers.open(printer);
    const kitchen = c.printsKitchen && c.printer ? open(c.printer) : null;
    const receiptConfig = receiptPrinterOf(c.receipt, c.printer);
    const receipt = receiptConfig ? open(receiptConfig) : null;
    if (!kitchen && !receipt) {
      this.emit();
      return;
    }
    this.log.info(
      `starting: device ${c.device.deviceId}, kitchen ${kitchen ? kitchen.describe() : c.printsKitchen ? "(no printer)" : "off"}, receipts ${receipt ? receipt.describe() : "none"}`,
    );
    const bridge = new PrintBridge({
      api: new HttpBridgeApi(c.apiBase, token),
      deviceId: c.device.deviceId,
      appVersion: this.version,
      printsKitchen: c.printsKitchen,
      kitchenPrinter: kitchen,
      receiptPrinter: receipt,
      renderTicket: (job, width) => ticketToBytes(job.ticket, this.config.value.locale, width),
      slipLedger: this.slipLedger,
      renderSlip: async (job) => slipToBytes(job, slipLocale(job.document, this.config.value.receiptLocale)),
      log: (line) => this.log.info(line),
      onState: (s) => {
        const phase = s.kitchen?.phase ?? null;
        if (phase && phase !== this.lastPhase) {
          this.log.info(`kitchen ${this.lastPhase ?? "-"} -> ${phase}${s.kitchen?.lastError ? ` (${s.kitchen.lastError})` : ""}`);
          this.lastPhase = phase;
        }
        const slipPhase = s.slips?.phase ?? null;
        if (slipPhase && slipPhase !== this.lastSlipPhase) {
          this.log.info(`slips ${this.lastSlipPhase ?? "-"} -> ${slipPhase}${s.slips?.lastError ? ` (${s.slips.lastError})` : ""}`);
          this.lastSlipPhase = slipPhase;
        }
        if (s.kitchen && s.kitchen.width !== this.config.value.device?.width) this.config.setWidth(s.kitchen.width);
        this.emit();
      },
    });
    this.bridge = bridge;
    await bridge.start(takeOver);
    if (this.bridge !== bridge) return; // restarted meanwhile
    void bridge.tick();
    this.timers.push(setInterval(() => void bridge.tick(), POLL_MS));
    this.timers.push(setInterval(() => void bridge.reportStatus(), STATUS_MS));
    this.emit();
  }

  stop(): void {
    for (const t of this.timers) clearInterval(t);
    this.timers = [];
    this.bridge?.stop();
    this.bridge = null;
  }

  async pair(code: string, name: string): Promise<void> {
    const session = await pairDevice(this.config.value.apiBase, code.trim(), name.trim() || "Kitchen PC", process.platform === "darwin" ? "MACOS" : "WINDOWS");
    this.config.setDevice(session);
    this.log.info(`paired as device ${session.deviceId} for ${session.branchName}`);
    await this.start();
  }

  forgetPairing(): void {
    this.stop();
    this.config.clearDevice();
    this.log.info("pairing removed on this PC");
    this.emit();
  }

  async checkPrinter(printer: PrinterConfig): Promise<PrinterStatus> {
    return transportFor(printer).status();
  }

  async setPrinter(printer: PrinterConfig): Promise<void> {
    this.config.setPrinter(printer);
    this.log.info(`kitchen printer set to ${transportFor(printer).describe()}`);
    await this.start();
  }

  /** "This PC prints kitchen tickets". Turning it off keeps a "Same as kitchen" receipt printer working. */
  async setKitchen(on: boolean): Promise<void> {
    const c = this.config.value;
    if (!on && c.receipt.mode === "same" && c.printer) this.config.setReceipt({ mode: "other", printer: c.printer });
    this.config.setKitchen(on);
    this.log.info(`kitchen tickets ${on ? "on" : "off"} on this PC`);
    await this.start();
  }

  async setReceipt(receipt: ReceiptSetting): Promise<void> {
    this.config.setReceipt(receipt);
    const printer = receiptPrinterOf(receipt, this.config.value.printer);
    this.log.info(`receipt printer: ${receipt.mode}${printer ? ` (${transportFor(printer).describe()})` : ""}`);
    await this.start();
  }

  setReceiptLocale(locale: ReceiptLocale): void {
    this.config.setReceiptLocale(locale);
    this.emit();
  }

  /**
   * A test on the given printer, or on the saved one for that slot: a kitchen ticket, or a receipt test slip.
   * When it went through and that slot has no printer yet, the tested printer is saved and printing starts:
   * a test print alone used to leave the PC paired but silent. A saved printer is never replaced by a test.
   */
  async testPrint(printer: PrinterConfig | undefined, slot: PrintSlot = "kitchen"): Promise<{ saved: boolean }> {
    const c = this.config.value;
    const target = printer ?? (slot === "kitchen" ? c.printer : receiptPrinterOf(c.receipt, c.printer) ?? undefined);
    if (!target) throw new Error("NO_PRINTER");
    const width = c.device?.width ?? 80;
    const bytes =
      slot === "kitchen"
        ? await ticketToBytes(testTicket(c.locale), c.locale, width)
        : await slipToBytes(testSlip(c.receiptLocale === "auto" ? c.locale : c.receiptLocale, c.device?.branchName ?? "Qwicoo", width), c.receiptLocale === "auto" ? c.locale : c.receiptLocale);
    const transport = this.printers.open(target);
    await transport.print(bytes);
    this.log.info(`${slot} test print sent to ${transport.describe()}`);
    return { saved: await this.saveTested(target, slot) };
  }

  private async saveTested(printer: PrinterConfig, slot: PrintSlot): Promise<boolean> {
    const c = this.config.value;
    if (slot === "kitchen") {
      if (!c.printsKitchen || c.printer) return false;
      await this.setPrinter(printer);
      return true;
    }
    if (c.receipt.mode !== "none") return false;
    const same = c.printsKitchen && c.printer !== undefined && printerKey(c.printer) === printerKey(printer);
    await this.setReceipt(same ? { mode: "same" } : { mode: "other", printer });
    return true;
  }

  async takeOver(): Promise<void> {
    await this.start(true);
  }

  setLocale(locale: "en" | "ar"): void {
    this.config.setLocale(locale);
    this.emit();
  }

  diagnostics(): string {
    const s = this.state();
    return [
      `Qwicoo Print ${this.version}`,
      `Paired: ${s.paired ? `yes (${s.branchName})` : "no"}${s.unpaired ? " - unpaired by Qwicoo" : ""}`,
      `Device: ${this.config.value.device?.deviceId ?? "-"}`,
      `Kitchen tickets: ${s.printsKitchen ? "on" : "off"}  Printer: ${s.printerLabel ?? "-"}`,
      `Kitchen phase: ${s.loop?.phase ?? "-"}  Printer status: ${s.loop?.printerStatus ?? "-"}  Printed: ${s.loop?.printedCount ?? 0}`,
      `Kitchen last error: ${s.loop?.lastError ?? "-"}`,
      `Receipt printer: ${s.receipt.mode}${s.receiptLabel ? ` (${s.receiptLabel})` : ""}  Status: ${s.receiptStatus ?? "-"}  Language: ${s.receiptLocale}`,
      `Slips phase: ${s.slips?.phase ?? "-"}  Printed: ${s.slips?.printedCount ?? 0}  Waiting: ${s.slips?.waiting ?? 0}`,
      `Slips last error: ${s.slips?.lastError ?? "-"}`,
      `API: ${this.config.value.apiBase}`,
      `OS: ${process.platform} ${process.getSystemVersion?.() ?? ""}`,
      "",
      "Recent log:",
      this.log.tail(80),
    ].join("\n");
  }
}
