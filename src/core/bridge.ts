import type { BridgeApi, QueueJob } from "./api";
import type { PrinterStatus } from "./escpos";
import { BridgeLoop, type BridgeState } from "./loop";
import type { SlipJob } from "./slip";
import type { SlipLedger } from "./slip-ledger";
import { SlipLoop, type SlipState } from "./slip-loop";
import type { PrinterTransport } from "./transport";

/**
 * Everything one paired PC does, without Electron:
 * - the kitchen loop (claim → queue → print → ack), only when "This PC prints kitchen tickets" is on;
 * - the slip loop (receipts, bills, refund slips, test prints), whenever there is a printer for them;
 * - the status report every ~10 s, for the kitchen and the receipt printer.
 * The two loops run side by side, so a stuck printer on one never holds up the other.
 */

export type PrintBridgeState = {
  kitchen: BridgeState | null;
  slips: SlipState | null;
  unpaired: boolean;
  kitchenStatus: PrinterStatus | null;
  receiptStatus: PrinterStatus | null;
};

export type PrintBridgeOptions = {
  api: BridgeApi;
  deviceId: string;
  appVersion: string;
  printsKitchen: boolean;
  kitchenPrinter: PrinterTransport | null;
  /** The resolved receipt printer: the kitchen printer itself for "Same as kitchen printer", null for None. */
  receiptPrinter: PrinterTransport | null;
  renderTicket: (job: QueueJob, width: 58 | 80) => Promise<Uint8Array>;
  renderSlip: (job: SlipJob) => Promise<Uint8Array>;
  onState: (state: PrintBridgeState) => void;
  log?: (message: string) => void;
  /** Slips already sent to a printer, shared across rebuilt bridges and app restarts. */
  slipLedger?: SlipLedger;
};

export class PrintBridge {
  private readonly kitchenLoop: BridgeLoop | null;
  private readonly slipLoop: SlipLoop | null;
  private readonly kitchenPrinter: PrinterTransport | null;
  private readonly receiptPrinter: PrinterTransport | null;
  private state: PrintBridgeState;
  private stopped = false;

  constructor(private readonly options: PrintBridgeOptions) {
    const kitchen = options.printsKitchen ? options.kitchenPrinter : null;
    this.kitchenPrinter = kitchen;
    this.receiptPrinter = options.receiptPrinter;
    this.kitchenLoop = kitchen
      ? new BridgeLoop({
          api: options.api,
          deviceId: options.deviceId,
          printTicket: async (job, width) => {
            await kitchen.print(await options.renderTicket(job, width));
            options.log?.(`printed ticket ${job.job_id} (order ${job.ticket.order_id.slice(0, 8)})`);
          },
          printerStatus: () => kitchen.status(),
          onState: (s) => {
            if (s.phase === "unpaired") this.markUnpaired();
            this.set({ kitchen: s, kitchenStatus: s.printerStatus });
          },
        })
      : null;
    const receipt = this.receiptPrinter;
    this.slipLoop =
      kitchen || receipt
        ? new SlipLoop({
            api: options.api,
            deviceId: options.deviceId,
            // TEST checks the kitchen printer when this PC prints kitchen tickets; everything else is a receipt.
            route: (job) => (job.kind === "TEST" ? (kitchen ?? receipt) : receipt),
            render: options.renderSlip,
            ledger: options.slipLedger,
            onPrinterStatus: (printer, status) => {
              if (printer === receipt) this.set({ receiptStatus: status });
            },
            onState: (s) => {
              if (s.phase === "unpaired") this.markUnpaired();
              this.set({ slips: s });
            },
            log: options.log,
          })
        : null;
    this.state = {
      kitchen: this.kitchenLoop?.current ?? null,
      slips: this.slipLoop?.current ?? null,
      unpaired: false,
      kitchenStatus: null,
      receiptStatus: null,
    };
  }

  get current(): PrintBridgeState {
    return this.state;
  }

  /** True when nothing is waiting or printing on either loop: a safe moment to install an update. */
  get idle(): boolean {
    return (this.kitchenLoop?.idle ?? true) && (this.slipLoop?.idle ?? true);
  }

  private set(patch: Partial<PrintBridgeState>): void {
    this.state = { ...this.state, ...patch };
    this.options.onState(this.state);
  }

  private markUnpaired(): void {
    if (this.state.unpaired) return;
    this.stop();
    this.state = { ...this.state, unpaired: true };
  }

  /** Report first so Qwicoo knows this PC prints kitchen tickets before it asks for the kitchen. */
  async start(takeOver = false): Promise<void> {
    this.stopped = false;
    await this.reportStatus();
    if (this.stopped) return;
    await this.kitchenLoop?.start(takeOver);
  }

  stop(): void {
    this.stopped = true;
    this.kitchenLoop?.stop();
    this.slipLoop?.stop();
  }

  /** One poll of each loop, side by side. */
  async tick(): Promise<void> {
    if (this.stopped) return;
    await Promise.all([this.kitchenLoop?.tick(), this.slipLoop?.tick()]);
  }

  private async statusOf(printer: PrinterTransport | null): Promise<PrinterStatus | null> {
    if (!printer) return null;
    try {
      return await printer.status();
    } catch {
      return "UNKNOWN";
    }
  }

  /** Every ~10 s: how the printers are doing (drives the paper-out / offline alerts in Qwicoo). */
  async reportStatus(): Promise<void> {
    if (this.stopped) return;
    const kitchenStatus = await this.statusOf(this.kitchenPrinter);
    const receiptStatus = this.receiptPrinter === this.kitchenPrinter && kitchenStatus ? kitchenStatus : await this.statusOf(this.receiptPrinter);
    if (kitchenStatus) this.kitchenLoop?.notePrinterStatus(kitchenStatus);
    this.set({ kitchenStatus, receiptStatus });
    try {
      const result = await this.options.api.status(this.options.deviceId, {
        // On a receipt-only PC the receipt printer is this device's printer.
        printerStatus: kitchenStatus ?? receiptStatus ?? "UNKNOWN",
        appVersion: this.options.appVersion,
        printsKitchen: this.options.printsKitchen,
        hasReceiptPrinter: this.receiptPrinter !== null,
        receiptPrinterStatus: receiptStatus,
      });
      // Lease changes are picked up by the kitchen poll; only an unpaired device stops here.
      if (!result.ok && (result.code === "PRINTER_DEVICE_UNPAIRED" || result.code === "PRINTER_DEVICE_REQUIRED")) {
        this.markUnpaired();
        this.set({});
      }
    } catch {
      // The next poll reports the network problem.
    }
  }
}
