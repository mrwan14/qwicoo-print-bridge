import { describe, expect, it } from "vitest";

import { ticketBytes, ticketImage, type MonoImage } from "../src/core/escpos";
import { monoBmp, paperKind, placeOnSheet, sheetPdf, sheetSize, slipHundredths } from "../src/core/sheet";

const A4 = sheetSize("A4")!;
const LETTER = sheetSize("Letter")!;

/** An 80 mm slip (576 dots) of the given height with some ink. */
function slip(height: number, widthBytes = 72): MonoImage {
  const bits = new Uint8Array(widthBytes * height);
  for (let i = 0; i < bits.length; i += 7) bits[i] = 0xa5;
  return { widthBytes, height, bits };
}

const text = (bytes: Uint8Array) => Buffer.from(bytes).toString("latin1");

describe("office page sizes", () => {
  it("knows office sheets by PPD, IPP and Windows names", () => {
    expect(sheetSize("A4")).toMatchObject({ name: "A4", width: 595, height: 842 });
    expect(sheetSize("Letter")).toMatchObject({ name: "Letter", width: 612, height: 792 });
    expect(sheetSize("LetterSmall")?.name).toBe("Letter");
    expect(sheetSize("A4.Fullbleed")?.name).toBe("A4");
    expect(sheetSize("iso_a4_210x297mm")?.name).toBe("A4");
    expect(sheetSize("na_letter_8.5x11in")?.name).toBe("Letter");
    expect(sheetSize("Legal")?.name).toBe("Legal");
  });

  it("roll and custom sizes are not sheets", () => {
    for (const media of ["80mm x 297mm", "X80MMY297MM", "w204h841", "Custom", "Custom.72x200mm", "58mm", "", null, undefined]) {
      expect(sheetSize(media)).toBeNull();
    }
  });
});

describe("roll or sheet", () => {
  it("the HP LaserJet that ate a tray of paper (generic driver, Letter default) is a sheet printer", () => {
    expect(
      paperKind({
        media: "Letter",
        driver: "Generic PostScript Printer",
        names: ["HP_LaserJet_400_M401d", "HP LaserJet 400 M401d", "usb://Hewlett-Packard/HP%20LaserJet%20400%20M401d"],
      }),
    ).toBe("sheet");
  });

  it("a real office driver with an A4 or Letter default is a sheet printer", () => {
    expect(paperKind({ media: "A4", driver: "Canon iR-ADV C3530", names: ["Front_Office"] })).toBe("sheet");
    expect(paperKind({ media: "na_letter_8.5x11in", driver: "Brother HL-L2350DW series-AirPrint", names: ["Brother_HL"] })).toBe("sheet");
  });

  it("thermal printers stay on raw ESC/POS, whatever driver they were given", () => {
    expect(paperKind({ media: "80mm x 297mm", driver: "XP-80C", names: ["XP-80C"] })).toBe("roll");
    expect(paperKind({ media: "A4", driver: "Generic PostScript Printer", names: ["Xprinter_XP_80C"] })).toBe("roll");
    expect(paperKind({ media: "Letter", driver: "Generic / Text Only", names: ["POS-80C"] })).toBe("roll");
    expect(paperKind({ media: "Letter", driver: "Generic PostScript Printer", names: ["Printer_POS_80"] })).toBe("roll");
    expect(paperKind({ media: "A4", driver: "EPSON TM-T20III Receipt", names: ["EPSON_TM_T20III"] })).toBe("roll");
    expect(paperKind({ media: "A4", driver: "Star TSP143", names: ["Star_TSP143"] })).toBe("roll");
    expect(paperKind({ media: "Letter", driver: "Generic PostScript Printer", names: ["Kitchen_80mm"] })).toBe("roll");
  });

  it("anything it cannot tell stays on raw, as before", () => {
    expect(paperKind({})).toBe("roll");
    expect(paperKind({ media: null, driver: "HP LaserJet 400", names: ["HP_LaserJet"] })).toBe("roll");
    expect(paperKind({ media: "Custom", driver: "HP LaserJet 400", names: ["HP_LaserJet"] })).toBe("roll");
    expect(paperKind({ media: "A4", driver: "Generic PostScript Printer", names: ["Kitchen"] })).toBe("roll");
    expect(paperKind({ media: "A4", driver: "", names: ["Kitchen"] })).toBe("roll");
  });

  it("PostScript in a driver name is not mistaken for POS", () => {
    expect(paperKind({ media: "A4", driver: "HP LaserJet 400 PostScript", names: ["Office"] })).toBe("sheet");
  });
});

describe("one slip on one sheet", () => {
  it("a short slip keeps its real size, centred at the top", () => {
    const at = placeOnSheet(576, 800, A4);
    expect(at.scale).toBe(1);
    expect(at.width).toBeCloseTo((576 / 203) * 72, 3); // 72 mm
    expect(at.x).toBeCloseTo((A4.width - at.width) / 2, 3);
    expect(at.y + at.height).toBeCloseTo(A4.height - 18, 3);
  });

  it("a slip longer than the page is shrunk to fit, never spilled onto a second page", () => {
    for (const page of [A4, LETTER]) {
      for (const height of [2400, 6000, 12000]) {
        const at = placeOnSheet(576, height, page);
        expect(at.scale).toBeLessThan(1);
        expect(at.y).toBeGreaterThanOrEqual(18 - 1e-6);
        expect(at.y + at.height).toBeLessThanOrEqual(page.height - 18 + 1e-6);
        expect(at.x).toBeGreaterThanOrEqual(18 - 1e-6);
        expect(at.width / at.height).toBeCloseTo(576 / height, 6);
      }
    }
  });

  it("is never enlarged to fill the page", () => {
    expect(placeOnSheet(384, 200, A4).scale).toBe(1);
  });

  it("builds a PDF with exactly one page of the printer's page size, however long the slip", () => {
    for (const height of [300, 12000]) {
      const image = slip(height);
      const pdf = text(sheetPdf(image, LETTER));
      expect(pdf.startsWith("%PDF-1.4")).toBe(true);
      expect(pdf.trimEnd().endsWith("%%EOF")).toBe(true);
      expect(pdf.match(/\/Type \/Page(?!s)/g)).toHaveLength(1);
      expect(pdf).toContain("/Count 1");
      expect(pdf).toContain("/MediaBox [0 0 612 792]");
      expect(pdf).toContain(`/Width 576 /Height ${height}`);
      expect(pdf).toContain(`/Length ${image.bits.length}`);
    }
  });

  it("the PDF's cross-reference table points at its objects", () => {
    const bytes = sheetPdf(slip(40), A4);
    const pdf = text(bytes);
    const xrefAt = Number(/startxref\n(\d+)/.exec(pdf)![1]);
    expect(pdf.slice(xrefAt, xrefAt + 4)).toBe("xref");
    const offsets = [...pdf.slice(xrefAt).matchAll(/(\d{10}) 00000 n /g)].map((m) => Number(m[1]));
    expect(offsets).toHaveLength(5);
    offsets.forEach((offset, i) => expect(pdf.slice(offset, offset + 7)).toBe(`${i + 1} 0 obj`));
  });

  it("refuses an empty image", () => {
    expect(() => sheetPdf({ widthBytes: 0, height: 0, bits: new Uint8Array() }, A4)).toThrow(/BLANK_TICKET/);
    expect(() => monoBmp({ widthBytes: 0, height: 0, bits: new Uint8Array() })).toThrow(/BLANK_TICKET/);
  });

  it("writes a 1-bit bottom-up BMP with ink as black", () => {
    const image: MonoImage = { widthBytes: 2, height: 2, bits: Uint8Array.of(0xff, 0x00, 0x0f, 0xf0) };
    const bmp = monoBmp(image);
    const view = new DataView(bmp.buffer);
    expect(text(bmp.subarray(0, 2))).toBe("BM");
    expect(view.getUint32(2, true)).toBe(bmp.length);
    expect(view.getInt32(18, true)).toBe(16);
    expect(view.getInt32(22, true)).toBe(2);
    expect(view.getUint16(28, true)).toBe(1);
    expect([...bmp.subarray(54, 62)]).toEqual([255, 255, 255, 0, 0, 0, 0, 0]);
    expect([...bmp.subarray(62)]).toEqual([0x0f, 0xf0, 0, 0, 0xff, 0x00, 0, 0]); // last row first, padded to 4 bytes
  });

  it("measures the slip in hundredths of an inch", () => {
    expect(slipHundredths(slip(406))).toEqual({ width: 284, height: 200 });
  });
});

describe("the image inside ESC/POS ticket bytes", () => {
  it("comes back exactly, across raster bands", () => {
    const image = slip(700);
    expect(ticketImage(ticketBytes(image))).toEqual(image);
  });

  it("is null for anything that is not a ticket", () => {
    expect(ticketImage(Uint8Array.of(0x1b, 0x40, 0x0a))).toBeNull();
    expect(ticketImage(new Uint8Array())).toBeNull();
    expect(ticketImage(ticketBytes(slip(10)).subarray(0, 40))).toBeNull(); // cut short
  });
});
