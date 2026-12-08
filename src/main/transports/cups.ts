import { spawn } from "node:child_process";

import { ticketImage, type PrinterStatus } from "../../core/escpos";
import { paperKind, sheetPdf, sheetSize, type PageSize } from "../../core/sheet";
import type { PrinterTransport } from "../../core/transport";

/** Runs a CUPS command (no shell) with optional stdin and returns stdout. Injected in tests. */
export type CupsRunner = (cmd: string, args: string[], input?: Uint8Array) => Promise<string>;

/** CUPS queue names: no spaces, "/" or "#"; we also refuse a leading "-" so it can't read as an option. */
export function validCupsName(name: string): boolean {
  return /^[A-Za-z0-9_.@+][A-Za-z0-9_.@+-]{0,126}$/.test(name);
}

export const runCups: CupsRunner = (cmd, args, input) =>
  new Promise((resolve, reject) => {
    // English output so status parsing doesn't depend on the Mac's language.
    const child = spawn(cmd, args, { env: { ...process.env, LANG: "C", LC_ALL: "C" }, stdio: ["pipe", "pipe", "pipe"] });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    const timer = setTimeout(() => child.kill(), 30_000);
    child.stdout.on("data", (d: Buffer) => out.push(d));
    child.stderr.on("data", (d: Buffer) => err.push(d));
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(Buffer.concat(out).toString("utf8"));
      else reject(new Error(Buffer.concat(err).toString("utf8").trim() || `${cmd} exited with ${code}`));
    });
    child.stdin.on("error", () => undefined);
    child.stdin.end(input ? Buffer.from(input) : undefined);
  });

/** `lpstat -l -p NAME` → status. Alerts are IPP printer-state-reasons. */
export function mapCupsStatus(text: string): PrinterStatus {
  const alerts = /Alerts:\s*(.*)/.exec(text)?.[1] ?? "";
  if (/media-empty|media-needed/.test(alerts)) return "PAPER_OUT";
  if (/cover-open|door-open/.test(alerts)) return "COVER_OPEN";
  if (/offline/.test(alerts)) return "OFFLINE";
  if (/^printer \S+ disabled/m.test(text)) return "OFFLINE";
  if (/media-low/.test(alerts)) return "PAPER_LOW";
  if (/^printer \S+ (is idle|now printing)/m.test(text)) return "READY";
  return "UNKNOWN";
}

/** The default page size in `lpoptions -p NAME -l` output ("PageSize/Media Size: Letter *A4 Legal"). */
export function defaultPageSize(text: string): string | null {
  const line = /^PageSize\/[^:]*:(.*)$/m.exec(text)?.[1] ?? "";
  return /(?:^|\s)\*(\S+)/.exec(line)?.[1] ?? null;
}

/** One value from `lpoptions -p NAME` output (name=value or name='two words'). */
export function cupsOption(text: string, name: string): string | null {
  const match = new RegExp(`(?:^|\\s)${name}=(?:'([^']*)'|(\\S*))`).exec(text);
  return match ? (match[1] ?? match[2] ?? null) : null;
}

/** The device URI in `lpstat -v NAME` output, without its query (serial numbers say nothing about paper). */
export function deviceUri(text: string): string | null {
  return /^device for [^:]+:\s*(\S+)/m.exec(text)?.[1]?.split("?")[0] ?? null;
}

/**
 * What a slip costs a sheet printer: one copy of page 1, single-sided, never more. The PDF already has
 * exactly one page of the printer's default size; these options are the safety cap on top.
 */
export const ONE_PAGE_OPTIONS: readonly string[] = ["-n", "1", "-o", "page-ranges=1", "-o", "number-up=1", "-o", "sides=one-sided", "-o", "fit-to-page"];

/**
 * A printer through CUPS (macOS). Thermal printers get the raw ESC/POS bytes ("-o raw" bypasses the
 * driver). An office printer (A4 / Letter laser or inkjet) would print raw bytes as page after page
 * of garbage, so it gets the slip as a one-page PDF through its driver instead.
 * The printer must be added in System Settings → Printers & Scanners.
 */
export class CupsTransport implements PrinterTransport {
  private readonly run: CupsRunner;
  /** Remembered once CUPS answered; null = thermal roll. */
  private sheet: { page: PageSize | null } | null = null;

  constructor(
    readonly printerName: string,
    deps: { run?: CupsRunner } = {},
  ) {
    if (!validCupsName(printerName)) throw new Error("INVALID_PRINTER");
    this.run = deps.run ?? runCups;
  }

  /** The sheet this printer's driver prints on by default, or null for a thermal roll printer. */
  async sheetPage(): Promise<PageSize | null> {
    if (this.sheet) return this.sheet.page;
    let media: string | null;
    try {
      media = defaultPageSize(await this.run("lpoptions", ["-p", this.printerName, "-l"]));
    } catch {
      return null; // a raw queue has no driver options: thermal, as before
    }
    const size = sheetSize(media);
    let page: PageSize | null = null;
    if (size) {
      const ask = (cmd: string, args: string[]) => this.run(cmd, args).catch(() => "");
      const options = await ask("lpoptions", ["-p", this.printerName]);
      const uri = deviceUri(await ask("lpstat", ["-v", this.printerName]));
      const kind = paperKind({
        media,
        driver: cupsOption(options, "printer-make-and-model"),
        names: [this.printerName, cupsOption(options, "printer-info"), uri],
      });
      if (kind === "sheet") page = size;
    }
    this.sheet = { page };
    return page;
  }

  static async list(run: CupsRunner = runCups): Promise<string[]> {
    try {
      const out = await run("lpstat", ["-e"]);
      return out.split("\n").map((s) => s.trim()).filter(validCupsName);
    } catch {
      return []; // "No destinations added." exits non-zero
    }
  }

  describe(): string {
    return `${this.printerName} (USB)`;
  }

  async print(bytes: Uint8Array): Promise<void> {
    const page = await this.sheetPage();
    let args = ["-d", this.printerName, "-o", "raw", "-t", "Qwicoo kitchen ticket"];
    let data = bytes;
    if (page) {
      const image = ticketImage(bytes);
      // Never send raw bytes to an office printer: it prints them as text until the tray is empty.
      if (!image) throw new Error(`${this.printerName} is an office printer and this job is not a slip image`);
      args = ["-d", this.printerName, ...ONE_PAGE_OPTIONS, "-t", "Qwicoo slip"];
      data = sheetPdf(image, page);
    }
    try {
      await this.run("lp", args, data);
    } catch (error) {
      throw new Error(`macOS could not print to ${this.printerName} (${(error as Error).message})`);
    }
  }

  async status(): Promise<PrinterStatus> {
    try {
      return mapCupsStatus(await this.run("lpstat", ["-l", "-p", this.printerName]));
    } catch {
      return "OFFLINE";
    }
  }
}
