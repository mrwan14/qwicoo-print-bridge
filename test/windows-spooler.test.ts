import { describe, expect, it } from "vitest";

import { ticketBytes } from "../src/core/escpos";
import { WindowsSpoolerTransport, mapWin32Printer, psQuote, type Runner } from "../src/main/transports/windows-spooler";

function fakeRunner(output: string, seen: string[] = []): Runner {
  return async (script: string) => {
    seen.push(script);
    return output;
  };
}

describe("Windows spooler (USB printers)", () => {
  it("quotes printer names for PowerShell safely", () => {
    expect(psQuote("XP-80C")).toBe("'XP-80C'");
    expect(psQuote("Kitchen's printer")).toBe("'Kitchen''s printer'");
    expect(psQuote("a`$(calc)")).toBe("'a`$(calc)'");
  });

  it("sends raw bytes through a temp file with RAW datatype", async () => {
    const seen: string[] = [];
    const writes: { path: string; bytes: Uint8Array }[] = [];
    const transport = new WindowsSpoolerTransport("XP-80C", {
      run: fakeRunner("OK", seen),
      writeTemp: async (bytes) => {
        writes.push({ path: "C:\\Temp\\qwicoo-1.bin", bytes });
        return "C:\\Temp\\qwicoo-1.bin";
      },
      removeTemp: async () => undefined,
    });
    await transport.print(Uint8Array.of(1, 2, 3));
    expect(writes[0].bytes).toEqual(Uint8Array.of(1, 2, 3));
    const raw = seen.filter((script) => script.includes("WritePrinter"));
    expect(raw).toHaveLength(1);
    expect(raw[0]).toContain('"RAW"');
    expect(raw[0]).toContain("'XP-80C'");
    expect(raw[0]).toContain("'C:\\Temp\\qwicoo-1.bin'");
    expect(seen.some((script) => script.includes("PrintDocument"))).toBe(false);
  });

  describe("office (sheet) printers", () => {
    const image = { widthBytes: 72, height: 406, bits: new Uint8Array(72 * 406).fill(0x81) };

    function windows(paper: string, driver: string, seen: string[], writes: Uint8Array[]) {
      return {
        run: async (script: string) => {
          seen.push(script);
          return script.includes("DefaultPageSettings.PaperSize") ? JSON.stringify({ Paper: paper, Driver: driver, Port: "USB001" }) : "OK";
        },
        writeTemp: async (bytes: Uint8Array) => {
          writes.push(bytes);
          return "C:\\Temp\\qwicoo-1.bin";
        },
        removeTemp: async () => undefined,
      };
    }

    it("prints a slip as one page through the driver, never RAW", async () => {
      const seen: string[] = [];
      const writes: Uint8Array[] = [];
      const transport = new WindowsSpoolerTransport("HP LaserJet 400 M401d", windows("A4", "HP LaserJet 400 M401 PCL 6", seen, writes));
      await transport.print(ticketBytes(image));
      await transport.print(ticketBytes(image));
      expect(seen.some((script) => script.includes("WritePrinter"))).toBe(false);
      const jobs = seen.filter((script) => script.includes("PrintDocument"));
      expect(jobs).toHaveLength(2);
      expect(jobs[0]).toContain("'HP LaserJet 400 M401d'");
      expect(jobs[0]).toContain("$e.HasMorePages = $false");
      expect(jobs[0]).toContain("PrinterSettings.Copies = 1");
      expect(jobs[0]).toContain("$w = 284.0");
      expect(jobs[0]).toContain("$h = 200.0");
      expect(Buffer.from(writes[0].subarray(0, 2)).toString("latin1")).toBe("BM");
      expect(seen.filter((script) => script.includes("DefaultPageSettings.PaperSize"))).toHaveLength(1); // asked once
    });

    it("refuses to send anything that is not a slip image to an office printer", async () => {
      const seen: string[] = [];
      const transport = new WindowsSpoolerTransport("HP LaserJet 400 M401d", windows("Letter", "HP LaserJet 400 M401 PCL 6", seen, []));
      await expect(transport.print(Uint8Array.of(1, 2, 3))).rejects.toThrow(/office printer/);
      expect(seen.some((script) => script.includes("WritePrinter") || script.includes("PrintDocument"))).toBe(false);
    });

    it("thermal printers keep RAW: roll paper, or a generic driver", async () => {
      for (const [name, paper, driver] of [
        ["XP-80C", "Custom", "XP-80C"],
        ["POS-80C", "Letter", "Generic / Text Only"],
        ["Kitchen", "A4", "Generic / Text Only"],
      ]) {
        const seen: string[] = [];
        const writes: Uint8Array[] = [];
        const bytes = ticketBytes(image);
        await new WindowsSpoolerTransport(name, windows(paper, driver, seen, writes)).print(bytes);
        expect(seen.filter((script) => script.includes("WritePrinter"))).toHaveLength(1);
        expect(seen.some((script) => script.includes("PrintDocument"))).toBe(false);
        expect(writes[0]).toEqual(bytes);
      }
    });
  });

  it("a spooler failure is an error with the printer name", async () => {
    const transport = new WindowsSpoolerTransport("XP-80C", {
      run: fakeRunner("ERR:1801"),
      writeTemp: async () => "x",
      removeTemp: async () => undefined,
    });
    await expect(transport.print(Uint8Array.of(1))).rejects.toThrow(/XP-80C/);
  });

  it("maps Win32_Printer to a status", () => {
    expect(mapWin32Printer({ WorkOffline: true })).toBe("OFFLINE");
    expect(mapWin32Printer({ DetectedErrorState: 4 })).toBe("PAPER_OUT");
    expect(mapWin32Printer({ DetectedErrorState: 7 })).toBe("COVER_OPEN");
    expect(mapWin32Printer({ DetectedErrorState: 9 })).toBe("OFFLINE");
    expect(mapWin32Printer({ DetectedErrorState: 3 })).toBe("PAPER_LOW");
    expect(mapWin32Printer({ PrinterStatus: 3, DetectedErrorState: 2 })).toBe("READY");
    expect(mapWin32Printer({ PrinterStatus: 4 })).toBe("READY");
    expect(mapWin32Printer({ PrinterStatus: 7 })).toBe("OFFLINE");
    expect(mapWin32Printer({})).toBe("UNKNOWN");
    expect(mapWin32Printer(null)).toBe("OFFLINE");
  });

  it("reads status through WMI and lists printers", async () => {
    const status = new WindowsSpoolerTransport("XP-80C", { run: fakeRunner('{"WorkOffline":false,"PrinterStatus":3,"DetectedErrorState":0}') });
    expect(await status.status()).toBe("READY");
    const missing = new WindowsSpoolerTransport("Gone", { run: fakeRunner("") });
    expect(await missing.status()).toBe("OFFLINE");
    const list = await WindowsSpoolerTransport.list(fakeRunner('[{"Name":"XP-80C"},{"Name":"Microsoft Print to PDF"}]'));
    expect(list).toEqual(["XP-80C", "Microsoft Print to PDF"]);
    expect(await WindowsSpoolerTransport.list(fakeRunner('{"Name":"Only one"}'))).toEqual(["Only one"]);
  });
});

describe("printer names with quotes", () => {
  it("escapes the WMI filter for names with an apostrophe", async () => {
    const seen: string[] = [];
    const transport = new WindowsSpoolerTransport("Kitchen's XP-80", { run: fakeRunner('{"PrinterStatus":3}', seen) });
    expect(await transport.status()).toBe("READY");
    expect(seen[0]).toContain("-Filter 'Name=''Kitchen\\''s XP-80'''");
  });
});
