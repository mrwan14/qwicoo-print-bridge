import { describe, expect, it } from "vitest";

import { ticketBytes, type MonoImage } from "../src/core/escpos";
import { CupsTransport, cupsOption, defaultPageSize, deviceUri, mapCupsStatus, validCupsName, type CupsRunner } from "../src/main/transports/cups";

type Call = { cmd: string; args: string[]; input?: Uint8Array };

function fakeRunner(reply: string | Error, calls: Call[] = []): CupsRunner {
  return async (cmd, args, input) => {
    calls.push({ cmd, args, input });
    if (reply instanceof Error) throw reply;
    return reply;
  };
}

const IDLE = `printer Xprinter_XP_80C is idle.  enabled since Mon Nov 23 10:00:00 2026
\tForm mounts:
\tAlerts: none
\tDescription: Xprinter XP-80C`;

describe("macOS USB printers (CUPS)", () => {
  it("lists printers from lpstat -e", async () => {
    const calls: Call[] = [];
    const list = await CupsTransport.list(fakeRunner("Xprinter_XP_80C\nOffice_Laser\n\n", calls));
    expect(list).toEqual(["Xprinter_XP_80C", "Office_Laser"]);
    expect(calls[0]).toMatchObject({ cmd: "lpstat", args: ["-e"] });
  });

  it("no printers is an empty list, not an error", async () => {
    expect(await CupsTransport.list(fakeRunner(new Error("lpstat: No destinations added.")))).toEqual([]);
  });

  it("prints raw bytes on stdin, untouched by any driver", async () => {
    const calls: Call[] = [];
    const transport = new CupsTransport("Xprinter_XP_80C", { run: fakeRunner("request id is Xprinter_XP_80C-7 (0 file(s))", calls) });
    await transport.print(Uint8Array.of(0x1b, 0x40, 0x0a));
    const lp = calls.filter((c) => c.cmd === "lp");
    expect(lp).toHaveLength(1);
    expect(lp[0].args).toEqual(["-d", "Xprinter_XP_80C", "-o", "raw", "-t", "Qwicoo kitchen ticket"]);
    expect(lp[0].input).toEqual(Uint8Array.of(0x1b, 0x40, 0x0a));
  });

  it("a print failure is an error naming the printer", async () => {
    const transport = new CupsTransport("Xprinter_XP_80C", { run: fakeRunner(new Error("lp: The printer or class does not exist.")) });
    await expect(transport.print(Uint8Array.of(1))).rejects.toThrow(/Xprinter_XP_80C/);
  });

  it("refuses names that could be read as options or paths", () => {
    expect(validCupsName("Xprinter_XP_80C")).toBe(true);
    expect(validCupsName("XP-58IIH")).toBe(true);
    expect(validCupsName("-o")).toBe(false);
    expect(validCupsName("a b")).toBe(false);
    expect(validCupsName("a/b")).toBe(false);
    expect(validCupsName("a#b")).toBe(false);
    expect(validCupsName("")).toBe(false);
    expect(() => new CupsTransport("-d evil")).toThrow(/INVALID_PRINTER/);
  });

  it("maps lpstat output to a status", () => {
    expect(mapCupsStatus(IDLE)).toBe("READY");
    expect(mapCupsStatus("printer X now printing X-3.  enabled since Mon\n\tAlerts: none")).toBe("READY");
    expect(mapCupsStatus("printer X disabled since Mon Nov 23 2026 -\n\tPaused")).toBe("OFFLINE");
    expect(mapCupsStatus("printer X is idle.  enabled since Mon\n\tAlerts: media-empty-error")).toBe("PAPER_OUT");
    expect(mapCupsStatus("printer X is idle.  enabled since Mon\n\tAlerts: media-low-report")).toBe("PAPER_LOW");
    expect(mapCupsStatus("printer X is idle.  enabled since Mon\n\tAlerts: cover-open-error")).toBe("COVER_OPEN");
    expect(mapCupsStatus("printer X is idle.  enabled since Mon\n\tAlerts: door-open-report")).toBe("COVER_OPEN");
    expect(mapCupsStatus("printer X is idle.  enabled since Mon\n\tAlerts: offline-report")).toBe("OFFLINE");
    expect(mapCupsStatus("something else")).toBe("UNKNOWN");
  });

  it("reads status with lpstat -l -p in English; a missing printer is offline", async () => {
    const calls: Call[] = [];
    expect(await new CupsTransport("Xprinter_XP_80C", { run: fakeRunner(IDLE, calls) }).status()).toBe("READY");
    expect(calls[0]).toMatchObject({ cmd: "lpstat", args: ["-l", "-p", "Xprinter_XP_80C"] });
    const gone = new CupsTransport("Gone", { run: fakeRunner(new Error("lpstat: Invalid destination name in list")) });
    expect(await gone.status()).toBe("OFFLINE");
  });

  it("describes itself as a USB printer", () => {
    expect(new CupsTransport("Xprinter_XP_80C").describe()).toBe("Xprinter_XP_80C (USB)");
  });

  describe("office (sheet) printers", () => {
    // What macOS reports for the HP LaserJet 400 that printed one slip over a whole tray of paper.
    const HP = "HP_LaserJet_400_M401d";
    const HP_PPD = `APOptionalDuplexer/Duplex Printing Unit: *True False
Duplex/Duplex: *None DuplexNoTumble DuplexTumble
PageSize/Media Size: *Letter Legal A4 ISOB5 B5 LetterSmall LegalSmall A4Small
InputSlot/Media Source: *Upper`;
    const HP_OPTIONS = "copies=1 printer-info='HP LaserJet 400 M401d' printer-is-shared=false printer-make-and-model='Generic PostScript Printer' printer-state=3";
    const HP_DEVICE = `device for ${HP}: usb://Hewlett-Packard/HP%20LaserJet%20400%20M401d?serial=XP80POS123`;

    function cups(ppd: string | Error, options: string, device: string, calls: Call[] = []): CupsRunner {
      return async (cmd, args, input) => {
        calls.push({ cmd, args, input });
        if (cmd === "lpoptions" && args.includes("-l")) {
          if (ppd instanceof Error) throw ppd;
          return ppd;
        }
        if (cmd === "lpoptions") return options;
        if (cmd === "lpstat" && args[0] === "-v") return device;
        return "request id is X-1 (0 file(s))";
      };
    }

    function slip(height: number): MonoImage {
      const bits = new Uint8Array(72 * height);
      bits.fill(0x81);
      return { widthBytes: 72, height, bits };
    }

    it("reads the default page size, options and device from CUPS output", () => {
      expect(defaultPageSize(HP_PPD)).toBe("Letter");
      expect(defaultPageSize("PageSize/Media Size: Letter Legal *A4")).toBe("A4");
      expect(defaultPageSize("Duplex/Duplex: *None")).toBeNull();
      expect(defaultPageSize("")).toBeNull();
      expect(cupsOption(HP_OPTIONS, "printer-make-and-model")).toBe("Generic PostScript Printer");
      expect(cupsOption(HP_OPTIONS, "printer-state")).toBe("3");
      expect(cupsOption(HP_OPTIONS, "device-uri")).toBeNull();
      expect(deviceUri(HP_DEVICE)).toBe("usb://Hewlett-Packard/HP%20LaserJet%20400%20M401d");
      expect(deviceUri("lpstat: Invalid destination")).toBeNull();
    });

    it("sends a slip as ONE page of the printer's default size through the driver, never raw", async () => {
      for (const height of [600, 12000]) {
        const calls: Call[] = [];
        const transport = new CupsTransport(HP, { run: cups(HP_PPD, HP_OPTIONS, HP_DEVICE, calls) });
        await transport.print(ticketBytes(slip(height)));
        const lp = calls.filter((c) => c.cmd === "lp");
        expect(lp).toHaveLength(1);
        expect(lp[0].args).not.toContain("raw");
        expect(lp[0].args).toEqual(["-d", HP, "-n", "1", "-o", "page-ranges=1", "-o", "number-up=1", "-o", "sides=one-sided", "-o", "fit-to-page", "-t", "Qwicoo slip"]);
        const pdf = Buffer.from(lp[0].input!).toString("latin1");
        expect(pdf.startsWith("%PDF-")).toBe(true);
        expect(pdf.match(/\/Type \/Page(?!s)/g)).toHaveLength(1);
        expect(pdf).toContain("/MediaBox [0 0 612 792]"); // Letter, the driver's default
      }
    });

    it("refuses to send anything that is not a slip image to an office printer", async () => {
      const calls: Call[] = [];
      const transport = new CupsTransport(HP, { run: cups(HP_PPD, HP_OPTIONS, HP_DEVICE, calls) });
      await expect(transport.print(Uint8Array.of(0x1b, 0x40, 0x0a))).rejects.toThrow(/office printer/);
      expect(calls.some((c) => c.cmd === "lp")).toBe(false);
    });

    it("asks CUPS once, then remembers", async () => {
      const calls: Call[] = [];
      const transport = new CupsTransport(HP, { run: cups(HP_PPD, HP_OPTIONS, HP_DEVICE, calls) });
      await transport.print(ticketBytes(slip(100)));
      await transport.print(ticketBytes(slip(100)));
      expect(calls.filter((c) => c.cmd === "lpoptions" && c.args.includes("-l"))).toHaveLength(1);
      expect(calls.filter((c) => c.cmd === "lp")).toHaveLength(2);
    });

    it("a thermal printer keeps raw ESC/POS: roll paper size, raw queue, or a generic driver", async () => {
      const bytes = ticketBytes(slip(100));
      const cases: [string, CupsRunner][] = [
        ["Xprinter_XP_80C", cups("PageSize/Media Size: *X80MMY297MM X58MMY297MM", "printer-make-and-model='XP-80C'", "device for X: usb://Xprinter/XP-80C")],
        ["Kitchen", cups(new Error("lpoptions: Unable to get PPD file for Kitchen: Not Found"), "", "")],
        ["POS_80", cups("PageSize/Media Size: Letter *A4", "printer-make-and-model='Generic PostScript Printer'", "device for POS_80: usb://Printer/POS-80")],
        ["Kitchen", cups("PageSize/Media Size: Letter *A4", "printer-make-and-model='Generic PostScript Printer'", "device for Kitchen: usb://Unknown/Printer")],
      ];
      for (const [name, run] of cases) {
        const calls: Call[] = [];
        const transport = new CupsTransport(name, { run: (c, a, i) => (calls.push({ cmd: c, args: a, input: i }), run(c, a, i)) });
        await transport.print(bytes);
        const lp = calls.filter((c) => c.cmd === "lp");
        expect(lp).toHaveLength(1);
        expect(lp[0].args).toEqual(["-d", name, "-o", "raw", "-t", "Qwicoo kitchen ticket"]);
        expect(lp[0].input).toEqual(bytes);
      }
    });
  });
});
