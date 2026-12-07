import type { BridgeApi } from "./api";
import type { PrinterStatus } from "./escpos";
import type { SlipJob, SlipKind } from "./slip";
import type { PrinterTransport } from "./transport";

/**
 * Receipts, bills, refund slips and test prints (GET /kitchen-printer/slips, every 3 s).
 *
 * Runs beside the kitchen loop, never inside it, and needs no kitchen lease: a receipt-only PC runs
 * only this loop. Same ack rule as kitchen tickets (ack only when the printer took the slip and
 * reports no problem), with one difference: a slip the printer took is never sent again in this
 * session. A failed ack is retried on its own; a slip spoiled by paper running out is left unacked
 * for the server to expire (the cashier can print it again), instead of printing a second receipt.
 */

export type SlipPhase = "running" | "offline" | "printer-error" | "unpaired";

export type SlipState = {
  phase: SlipPhase;
  printedCount: number;
  waiting: number;
  lastPrinted: { jobId: string; kind: SlipKind; at: number } | null;
  lastError: string | null;
};

type Deps = {
  api: Pick<BridgeApi, "slips" | "ack">;
  deviceId: string;
  /** The printer for this slip on this PC, or null when this PC has none for it. */
  route: (job: SlipJob) => PrinterTransport | null;
  /** The ESC/POS bytes for a slip. */
  render: (job: SlipJob) => Promise<Uint8Array>;
  onState: (state: SlipState) => void;
  /** Every printer status the loop sees, so the app can show it. */
  onPrinterStatus?: (printer: PrinterTransport, status: PrinterStatus) => void;
  log?: (message: string) => void;
  now?: () => number;
};

const HOLD: ReadonlySet<PrinterStatus> = new Set(["PAPER_OUT", "COVER_OPEN", "OFFLINE"]);
const UNPAIRED: ReadonlySet<string> = new Set(["PRINTER_DEVICE_UNPAIRED", "PRINTER_DEVICE_REQUIRED"]);
/** Slips expire on the server after 10 minutes; after this a job can't come back, so forget it. */
const FORGET_AFTER_MS = 30 * 60_000;

/** What happened to a job this session. "ack" = printed, ack still owed; "held" = printed with a problem; "done" = acked or given up. */
type Sent = { state: "ack" | "held" | "done"; at: number };

export class SlipLoop {
  private state: SlipState = { phase: "running", printedCount: 0, waiting: 0, lastPrinted: null, lastError: null };
  private readonly sent = new Map<string, Sent>();
  private busy: Promise<void> | null = null;
  private stopped = false;

  constructor(private readonly deps: Deps) {}

  get current(): SlipState {
    return this.state;
  }

  /** True when nothing is waiting, printing or owed an ack: a safe moment to install an update. */
  get idle(): boolean {
    return !this.busy && this.state.waiting === 0 && ![...this.sent.values()].some((s) => s.state === "ack");
  }

  stop(): void {
    this.stopped = true;
  }

  tick(): Promise<void> {
    if (this.busy) return this.busy;
    this.busy = this.pass().finally(() => {
      this.busy = null;
    });
    return this.busy;
  }

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }

  private set(patch: Partial<SlipState>): void {
    this.state = { ...this.state, ...patch };
    this.deps.onState(this.state);
  }

  private unpaired(code: string): void {
    this.stopped = true;
    this.set({ phase: "unpaired", lastError: code });
  }

  private async status(printer: PrinterTransport): Promise<PrinterStatus> {
    let status: PrinterStatus;
    try {
      status = await printer.status();
    } catch {
      status = "UNKNOWN";
    }
    this.deps.onPrinterStatus?.(printer, status);
    return status;
  }

  /** Ack one printed job. Returns false when the loop must stop this pass (offline or unpaired). */
  private async ack(job: { job_id: string; kind: SlipKind }): Promise<boolean> {
    let result;
    try {
      result = await this.deps.api.ack(this.deps.deviceId, job.job_id);
    } catch (error) {
      this.set({ phase: "offline", lastError: message(error) });
      return false;
    }
    if (result.ok) {
      this.sent.set(job.job_id, { state: "done", at: this.now() });
      this.set({ printedCount: this.state.printedCount + 1, lastPrinted: { jobId: job.job_id, kind: job.kind, at: this.now() }, lastError: null });
      return true;
    }
    if (UNPAIRED.has(result.code)) {
      this.unpaired(result.code);
      return false;
    }
    if (/^HTTP_5\d\d$/.test(result.code)) {
      this.set({ phase: "offline", lastError: result.code });
      return false; // keep owing the ack
    }
    // Refused (expired, not ours, already printed): asking again won't change the answer.
    this.sent.set(job.job_id, { state: "done", at: this.now() });
    this.deps.log?.(`slip ${job.job_id} ack refused (${result.code})`);
    return true;
  }

  private forgetOld(): void {
    const cutoff = this.now() - FORGET_AFTER_MS;
    for (const [id, entry] of this.sent) if (entry.at < cutoff) this.sent.delete(id);
  }

  private async pass(): Promise<void> {
    if (this.stopped) return;
    this.forgetOld();

    let jobs: SlipJob[];
    try {
      const result = await this.deps.api.slips();
      if (!result.ok) {
        if (UNPAIRED.has(result.code)) this.unpaired(result.code);
        else this.set({ phase: "offline", lastError: result.code });
        return;
      }
      jobs = result.jobs;
    } catch (error) {
      this.set({ phase: "offline", lastError: message(error) });
      return;
    }
    // Acks owed from earlier passes first: the slip already came out, only Qwicoo doesn't know yet.
    const owed = new Map<string, SlipKind>();
    for (const [id, entry] of this.sent) if (entry.state === "ack") owed.set(id, jobs.find((j) => j.job_id === id)?.kind ?? "RECEIPT");
    for (const [id, kind] of owed) {
      if (this.stopped || !(await this.ack({ job_id: id, kind }))) return;
    }

    const fresh = jobs.filter((job) => !this.sent.has(job.job_id));
    this.set({ waiting: fresh.length });
    const blocked = new Set<PrinterTransport>();
    let trouble: Partial<SlipState> | null = null;
    let left = fresh.length;

    for (const job of fresh) {
      if (this.stopped) return;
      const printer = this.deps.route(job);
      if (!printer) {
        // The server only sends slips to PCs with a printer for them; leave it to expire if not.
        this.deps.log?.(`slip ${job.job_id} (${job.kind}) has no printer on this PC`);
        this.sent.set(job.job_id, { state: "done", at: this.now() });
        this.set({ waiting: --left });
        continue;
      }
      if (blocked.has(printer)) continue; // keep this printer's slips in order

      let bytes: Uint8Array;
      try {
        bytes = await this.deps.render(job);
      } catch (error) {
        // Can't draw this one (bad data, or a blank capture): try it again next time, print the rest now.
        trouble = { lastError: `slip ${job.job_id}: ${message(error)}` };
        continue;
      }
      if (HOLD.has(await this.status(printer))) {
        blocked.add(printer); // slips wait on the server; the status report raises the alert
        continue;
      }
      try {
        await printer.print(bytes);
      } catch (error) {
        blocked.add(printer);
        trouble = { phase: "printer-error", lastError: message(error) };
        continue;
      }
      // The printer took it: never send it again this session.
      this.sent.set(job.job_id, { state: "ack", at: this.now() });
      this.deps.log?.(`printed slip ${job.job_id} (${job.kind}) on ${printer.describe()}`);
      if (HOLD.has(await this.status(printer))) {
        this.sent.set(job.job_id, { state: "held", at: this.now() });
        blocked.add(printer);
        continue;
      }
      if (!(await this.ack(job))) return;
      this.set({ waiting: --left });
    }
    this.set({ phase: "running", lastError: null, ...trouble });
  }
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
