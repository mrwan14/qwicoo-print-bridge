import { describe, expect, it } from "vitest";

import type { ApiResult } from "../src/core/api";
import type { PrinterStatus } from "../src/core/escpos";
import type { SlipJob, SlipKind } from "../src/core/slip";
import { SlipLoop, type SlipState } from "../src/core/slip-loop";
import type { PrinterTransport } from "../src/core/transport";

export function slip(id: string, kind: SlipKind = "RECEIPT"): SlipJob {
  return {
    job_id: id,
    kind,
    late: false,
    document: { kind, flags: [], width_mm: 80, locale: "en", receipt: null, table_bill: null, refund: null, test: { branch_name: "Zamalek", device_name: "Till", requested_at: "2026-12-07T10:00:00Z" } },
  };
}

class FakeTransport implements PrinterTransport {
  printed: string[] = [];
  status_: PrinterStatus = "READY";
  /** Statuses to return next, before falling back to status_. */
  queue: PrinterStatus[] = [];
  failPrints = 0;
  constructor(private readonly name: string) {}
  describe() {
    return this.name;
  }
  async print(bytes: Uint8Array) {
    if (this.failPrints > 0) {
      this.failPrints--;
      throw new Error(`Printer not reachable at ${this.name}`);
    }
    this.printed.push(Buffer.from(bytes).toString());
  }
  async status() {
    return this.queue.shift() ?? this.status_;
  }
}

function setup(opts: { route?: (job: SlipJob, printers: { kitchen: FakeTransport; receipt: FakeTransport }) => PrinterTransport | null; badRender?: Set<string> } = {}) {
  let jobs: SlipJob[] = [];
  const calls: string[] = [];
  const kitchen = new FakeTransport("kitchen");
  const receipt = new FakeTransport("receipt");
  let ackResult: () => Promise<ApiResult<object>> = async () => ({ ok: true });
  let slipsResult: (() => Promise<ApiResult<{ jobs: SlipJob[] }>>) | null = null;
  const states: SlipState[] = [];
  const loop = new SlipLoop({
    api: {
      slips: async () => {
        calls.push("slips");
        return slipsResult ? slipsResult() : { ok: true, jobs };
      },
      ack: async (_d, id) => {
        calls.push(`ack:${id}`);
        const r = await ackResult();
        if (r.ok) jobs = jobs.filter((j) => j.job_id !== id);
        return r;
      },
    },
    deviceId: "d1",
    route: (job) => (opts.route ? opts.route(job, { kitchen, receipt }) : receipt),
    render: async (job) => {
      if (opts.badRender?.has(job.job_id)) throw new Error("EMPTY_SLIP");
      return new TextEncoder().encode(job.job_id);
    },
    onState: (s) => states.push(s),
  });
  return {
    loop,
    calls,
    kitchen,
    receipt,
    setJobs: (j: SlipJob[]) => (jobs = j),
    setAck: (fn: () => Promise<ApiResult<object>>) => (ackResult = fn),
    setSlips: (fn: (() => Promise<ApiResult<{ jobs: SlipJob[] }>>) | null) => (slipsResult = fn),
    last: () => states.at(-1),
    acks: () => calls.filter((c) => c.startsWith("ack:")),
  };
}

describe("slip loop", () => {
  it("prints waiting slips in order on the routed printer and acks each", async () => {
    const t = setup();
    t.setJobs([slip("a"), slip("b", "PRE_BILL")]);
    await t.loop.tick();
    expect(t.receipt.printed).toEqual(["a", "b"]);
    expect(t.acks()).toEqual(["ack:a", "ack:b"]);
    expect(t.last()).toMatchObject({ phase: "running", printedCount: 2, waiting: 0 });
  });

  it("never prints the same job twice in a session, even if the server lists it again", async () => {
    const t = setup();
    t.setAck(async () => ({ ok: true })); // ack accepted, but the server still lists it once more
    const a = slip("a");
    t.setSlips(async () => ({ ok: true, jobs: [a] }));
    await t.loop.tick();
    await t.loop.tick();
    expect(t.receipt.printed).toEqual(["a"]);
  });

  it("when the ack fails it retries only the ack, never the print", async () => {
    const t = setup();
    t.setJobs([slip("a")]);
    let down = true;
    t.setAck(async () => {
      if (down) throw new TypeError("fetch failed");
      return { ok: true };
    });
    await t.loop.tick();
    expect(t.receipt.printed).toEqual(["a"]);
    expect(t.last()?.phase).toBe("offline");
    await t.loop.tick();
    down = false;
    await t.loop.tick();
    expect(t.receipt.printed).toEqual(["a"]);
    expect(t.acks()).toEqual(["ack:a", "ack:a", "ack:a"]);
    await t.loop.tick();
    expect(t.acks()).toHaveLength(3); // done: no more acks
    expect(t.last()?.printedCount).toBe(1);
  });

  it("a server error on the ack is retried; a refusal (404) is given up", async () => {
    const t = setup();
    t.setJobs([slip("a")]);
    t.setAck(async () => ({ ok: false, code: "HTTP_503" }));
    await t.loop.tick();
    t.setAck(async () => ({ ok: false, code: "HTTP_404" }));
    await t.loop.tick();
    await t.loop.tick();
    expect(t.acks()).toEqual(["ack:a", "ack:a"]);
    expect(t.receipt.printed).toEqual(["a"]);
  });

  it("holds slips while the printer is out of paper and prints them when fixed", async () => {
    const t = setup();
    t.receipt.status_ = "PAPER_OUT";
    t.setJobs([slip("a")]);
    await t.loop.tick();
    expect(t.receipt.printed).toEqual([]);
    expect(t.acks()).toEqual([]);
    t.receipt.status_ = "READY";
    await t.loop.tick();
    expect(t.receipt.printed).toEqual(["a"]);
    expect(t.acks()).toEqual(["ack:a"]);
  });

  it("paper running out during a slip: not acked and not printed again", async () => {
    const t = setup();
    t.receipt.queue = ["READY", "PAPER_OUT"];
    t.setJobs([slip("a")]);
    await t.loop.tick();
    t.receipt.status_ = "READY";
    await t.loop.tick();
    await t.loop.tick();
    expect(t.receipt.printed).toEqual(["a"]);
    expect(t.acks()).toEqual([]);
  });

  it("paper low and printers that can't report status still print", async () => {
    const t = setup();
    t.receipt.status_ = "PAPER_LOW";
    t.setJobs([slip("a")]);
    await t.loop.tick();
    t.receipt.status_ = "UNKNOWN";
    t.setJobs([slip("b")]);
    await t.loop.tick();
    expect(t.receipt.printed).toEqual(["a", "b"]);
  });

  it("a printer that didn't take the slip gets it again later (it never printed)", async () => {
    const t = setup();
    t.receipt.failPrints = 1;
    t.setJobs([slip("a")]);
    await t.loop.tick();
    expect(t.last()?.phase).toBe("printer-error");
    expect(t.acks()).toEqual([]);
    await t.loop.tick();
    expect(t.receipt.printed).toEqual(["a"]);
    expect(t.acks()).toEqual(["ack:a"]);
  });

  it("a stuck printer doesn't hold up slips for the other printer", async () => {
    const t = setup({ route: (job, p) => (job.kind === "TEST" ? p.kitchen : p.receipt) });
    t.kitchen.status_ = "COVER_OPEN";
    t.setJobs([slip("test", "TEST"), slip("r1")]);
    await t.loop.tick();
    expect(t.kitchen.printed).toEqual([]);
    expect(t.receipt.printed).toEqual(["r1"]);
    expect(t.acks()).toEqual(["ack:r1"]);
  });

  it("keeps the order on one printer: a later slip waits behind one that failed", async () => {
    const t = setup();
    t.receipt.failPrints = 1;
    t.setJobs([slip("a"), slip("b")]);
    await t.loop.tick();
    expect(t.receipt.printed).toEqual([]);
    await t.loop.tick();
    expect(t.receipt.printed).toEqual(["a", "b"]);
  });

  it("a slip that can't be drawn doesn't hold up the next one and is never sent", async () => {
    const t = setup({ badRender: new Set(["bad"]) });
    t.setJobs([slip("bad"), slip("b")]);
    await t.loop.tick();
    expect(t.receipt.printed).toEqual(["b"]);
    expect(t.acks()).toEqual(["ack:b"]);
    expect(t.last()?.lastError).toContain("EMPTY_SLIP");
  });

  it("a slip with no printer on this PC is left for the server to expire", async () => {
    const t = setup({ route: () => null });
    t.setJobs([slip("a")]);
    await t.loop.tick();
    expect(t.acks()).toEqual([]);
    expect(t.last()?.phase).toBe("running");
  });

  it("unpaired stops polling for good", async () => {
    const t = setup();
    t.setSlips(async () => ({ ok: false, code: "PRINTER_DEVICE_UNPAIRED" }));
    await t.loop.tick();
    expect(t.last()?.phase).toBe("unpaired");
    t.setSlips(null);
    t.setJobs([slip("a")]);
    await t.loop.tick();
    expect(t.calls.filter((c) => c === "slips")).toHaveLength(1);
    expect(t.receipt.printed).toEqual([]);
  });

  it("403 PRINTER_DEVICE_REQUIRED is treated as unpaired", async () => {
    const t = setup();
    t.setSlips(async () => ({ ok: false, code: "PRINTER_DEVICE_REQUIRED" }));
    await t.loop.tick();
    expect(t.last()?.phase).toBe("unpaired");
  });

  it("an unpaired ack stops too", async () => {
    const t = setup();
    t.setJobs([slip("a"), slip("b")]);
    t.setAck(async () => ({ ok: false, code: "PRINTER_DEVICE_UNPAIRED" }));
    await t.loop.tick();
    expect(t.last()?.phase).toBe("unpaired");
    expect(t.receipt.printed).toEqual(["a"]);
  });

  it("no internet: offline, and printing resumes when it's back", async () => {
    const t = setup();
    t.setSlips(async () => {
      throw new TypeError("fetch failed");
    });
    await t.loop.tick();
    expect(t.last()?.phase).toBe("offline");
    t.setSlips(null);
    t.setJobs([slip("a")]);
    await t.loop.tick();
    expect(t.receipt.printed).toEqual(["a"]);
    expect(t.last()?.phase).toBe("running");
  });

  it("is idle only when nothing is waiting or printing", async () => {
    const t = setup();
    expect(t.loop.idle).toBe(true);
    t.receipt.status_ = "PAPER_OUT";
    t.setJobs([slip("a")]);
    await t.loop.tick();
    expect(t.loop.idle).toBe(false);
  });
});
