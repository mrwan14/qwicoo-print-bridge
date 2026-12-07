import fs from "node:fs";

/**
 * What this PC has done with each slip, kept outside any one slip loop: the app rebuilds its loop
 * whenever a printer setting changes, and restarts after an update. A slip already sent to the
 * printer must never be printed again by the next loop, even if its ack never reached Qwicoo.
 *
 * "printing" = sent to the printer, not finished; "ack" = printed, ack still owed;
 * "held" = printed but the printer then reported a problem (left for the server to expire);
 * "done" = acked or given up.
 */
export type SlipEntry = { state: "printing" | "ack" | "held" | "done"; at: number };

export type LedgerStore = {
  load(): Record<string, SlipEntry>;
  save(entries: Record<string, SlipEntry>): void;
};

/** Slips expire on the server after 10 minutes; after this a job can't come back, so forget it. */
export const FORGET_AFTER_MS = 30 * 60_000;

const STATES: ReadonlySet<string> = new Set(["printing", "ack", "held", "done"]);

export class SlipLedger {
  private readonly entries_ = new Map<string, SlipEntry>();

  constructor(
    private readonly store: LedgerStore | null = null,
    private readonly now: () => number = Date.now,
  ) {
    const loaded = store?.load() ?? {};
    for (const [id, entry] of Object.entries(loaded)) {
      if (!entry || !STATES.has(entry.state) || typeof entry.at !== "number") continue;
      // "printing" from a run that ended mid-print: it may have come out, so never resend it.
      this.entries_.set(id, entry.state === "printing" ? { state: "held", at: entry.at } : entry);
    }
    this.forgetOld();
  }

  get(id: string): SlipEntry | undefined {
    return this.entries_.get(id);
  }

  has(id: string): boolean {
    return this.entries_.has(id);
  }

  entries(): IterableIterator<[string, SlipEntry]> {
    return this.entries_.entries();
  }

  set(id: string, state: SlipEntry["state"]): void {
    this.entries_.set(id, { state, at: this.now() });
    this.persist();
  }

  delete(id: string): void {
    if (this.entries_.delete(id)) this.persist();
  }

  forgetOld(): void {
    const cutoff = this.now() - FORGET_AFTER_MS;
    let changed = false;
    for (const [id, entry] of this.entries_) {
      if (entry.at < cutoff) {
        this.entries_.delete(id);
        changed = true;
      }
    }
    if (changed) this.persist();
  }

  private persist(): void {
    try {
      this.store?.save(Object.fromEntries(this.entries_));
    } catch {
      // A full disk mustn't stop printing; this session still remembers in memory.
    }
  }
}

/** The ledger saved as a small JSON file (written to a temp file, then renamed). */
export function fileLedgerStore(file: string): LedgerStore {
  return {
    load() {
      try {
        const parsed: unknown = JSON.parse(fs.readFileSync(file, "utf8"));
        return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, SlipEntry>) : {};
      } catch {
        return {};
      }
    },
    save(entries) {
      const tmp = `${file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(entries));
      fs.renameSync(tmp, file);
    },
  };
}
