import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { describe, expect, it } from "vitest";

import type { PrinterStatus } from "../src/core/escpos";
import type { SlipJob } from "../src/core/slip";
import { SlipLedger, fileLedgerStore } from "../src/core/slip-ledger";
import { SlipLoop } from "../src/core/slip-loop";
import type { PrinterTransport } from "../src/core/transport";
import { slip } from "./slip-loop.test";

/** One receipt printer and one server, shared by two loops, as when the app rebuilds its bridge. */
function world() {
  let jobs: SlipJob[] = [];
  let ackOk = true;
  const printed: string[] = [];
  const statuses: PrinterStatus[] = [];
  let gate: Promise<void> | null = null;
  const printer: PrinterTransport = {
    describe: () => "receipt",
    print: async (bytes) => {
      if (gate) await gate;
      printed.push(Buffer.from(bytes).toString());
    },
    status: async () => statuses.shift() ?? "READY",
  };
  const loop = (ledger: SlipLedger) =>
    new SlipLoop({
      api: {
        slips: async () => ({ ok: true, jobs }),
        ack: async (_d, id) => {
          if (!ackOk) throw new Error("fetch failed");
          jobs = jobs.filter((j) => j.job_id !== id);
          return { ok: true };
        },
      },
      deviceId: "d1",
      route: () => printer,
      render: async (job) => new TextEncoder().encode(job.job_id),
      onState: () => {},
      ledger,
    });
  return {
    loop,
    printed,
    statuses,
    setJobs: (j: SlipJob[]) => (jobs = j),
    setAckOk: (ok: boolean) => (ackOk = ok),
    jobs: () => jobs,
    hold: () => {
      let release!: () => void;
      gate = new Promise((r) => (release = r));
      return () => {
        gate = null;
        release();
      };
    },
  };
}

describe("slips printed survive a rebuilt loop", () => {
  it("a slip printed but not acked is acked by the next loop, not printed again", async () => {
    const w = world();
    const ledger = new SlipLedger();
    w.setJobs([slip("a")]);
    w.setAckOk(false);
    await w.loop(ledger).tick();
    w.setAckOk(true);
    await w.loop(ledger).tick();
    expect(w.printed).toEqual(["a"]);
    expect(w.jobs()).toEqual([]);
  });

  it("a new loop started while the old one is printing doesn't print the same slip", async () => {
    const w = world();
    const ledger = new SlipLedger();
    w.setJobs([slip("a")]);
    const release = w.hold();
    const old = w.loop(ledger);
    const first = old.tick();
    await new Promise((r) => setTimeout(r, 0));
    old.stop();
    await w.loop(ledger).tick();
    release();
    await first;
    expect(w.printed).toEqual(["a"]);
  });

  it("a slip held by paper running out is not printed again after a restart", async () => {
    const w = world();
    const ledger = new SlipLedger();
    w.statuses.push("READY", "PAPER_OUT");
    w.setJobs([slip("a")]);
    await w.loop(ledger).tick();
    await w.loop(ledger).tick();
    expect(w.printed).toEqual(["a"]);
  });
});

describe("file ledger", () => {
  const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), "qp-ledger-"));

  it("remembers printed slips across app restarts", async () => {
    const file = path.join(dir(), "printed-slips.json");
    const w = world();
    w.setJobs([slip("a")]);
    w.setAckOk(false);
    await w.loop(new SlipLedger(fileLedgerStore(file))).tick();
    w.setAckOk(true);
    await w.loop(new SlipLedger(fileLedgerStore(file))).tick();
    expect(w.printed).toEqual(["a"]);
    expect(w.jobs()).toEqual([]);
  });

  it("forgets entries older than the server could still send", () => {
    const file = path.join(dir(), "printed-slips.json");
    const now = 10_000_000;
    fs.writeFileSync(file, JSON.stringify({ old: { state: "held", at: now - 31 * 60_000 }, recent: { state: "held", at: now - 60_000 } }));
    const ledger = new SlipLedger(fileLedgerStore(file), () => now);
    expect(ledger.get("old")).toBeUndefined();
    expect(ledger.get("recent")?.state).toBe("held");
  });

  it("a slip the app was printing when it closed is held, not printed again", () => {
    const file = path.join(dir(), "printed-slips.json");
    fs.writeFileSync(file, JSON.stringify({ a: { state: "printing", at: Date.now() } }));
    expect(new SlipLedger(fileLedgerStore(file)).get("a")?.state).toBe("held");
  });

  it("a damaged file starts empty instead of stopping printing", () => {
    const file = path.join(dir(), "printed-slips.json");
    fs.writeFileSync(file, "{not json");
    expect([...new SlipLedger(fileLedgerStore(file)).entries()]).toEqual([]);
  });
});
