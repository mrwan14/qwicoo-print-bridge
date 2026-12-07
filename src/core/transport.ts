import type { PrinterStatus } from "./escpos";

/** A way to reach one printer. Platform code (Windows, Android) implements it; the core only uses it. */
export interface PrinterTransport {
  /** For logs and the settings screen, e.g. "192.168.1.50:9100" or "XP-80C (USB)". */
  describe(): string;
  /** Resolves once the printer (or the Windows spooler) accepted every byte. */
  print(bytes: Uint8Array): Promise<void>;
  /** Best effort; UNKNOWN when the printer can't say. */
  status(): Promise<PrinterStatus>;
}

/**
 * One job at a time on a printer. When the receipt printer is the kitchen printer, the kitchen loop and
 * the slip loop share it: most network printers take a single connection, and bytes must never interleave.
 */
export function serialized(transport: PrinterTransport): PrinterTransport {
  let chain: Promise<unknown> = Promise.resolve();
  const run = <T>(task: () => Promise<T>): Promise<T> => {
    const next = chain.then(task, task);
    chain = next.catch(() => undefined);
    return next;
  };
  return {
    describe: () => transport.describe(),
    print: (bytes) => run(() => transport.print(bytes)),
    status: () => run(() => transport.status()),
  };
}
