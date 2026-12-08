/**
 * Office printers (A4 / Letter lasers and inkjets) do not speak ESC/POS: raw thermal bytes come out
 * as page after page of garbage. For those, the slip image is placed on ONE sheet of the printer's
 * default page size and sent through the normal driver. No Electron or Node APIs here.
 */
import type { MonoImage } from "./escpos";

export type PaperKind = "roll" | "sheet";

/** Width and height in PDF points (1/72 inch). */
export type PageSize = { name: string; width: number; height: number };

/** Thermal heads print 203 dots per inch. */
const DPI = 203;
/** About 6 mm: inside what lasers and inkjets cannot print. */
export const SHEET_MARGIN_PT = 18;

const SHEET_SIZES: Record<string, PageSize> = {
  letter: { name: "Letter", width: 612, height: 792 },
  legal: { name: "Legal", width: 612, height: 1008 },
  executive: { name: "Executive", width: 522, height: 756 },
  statement: { name: "Statement", width: 396, height: 612 },
  tabloid: { name: "Tabloid", width: 792, height: 1224 },
  folio: { name: "Folio", width: 612, height: 936 },
  a3: { name: "A3", width: 842, height: 1191 },
  a4: { name: "A4", width: 595, height: 842 },
  a5: { name: "A5", width: 420, height: 595 },
  b5: { name: "B5", width: 516, height: 729 },
  isob5: { name: "ISOB5", width: 499, height: 709 },
};

/**
 * The office sheet a driver's default page size names, or null for anything else (roll sizes such as
 * "80mm x 297mm", custom sizes, unknown names). Accepts PPD names ("A4", "LetterSmall", "A4.Fullbleed"),
 * IPP names ("iso_a4_210x297mm", "na_letter_8.5x11in") and Windows paper kinds ("A4", "Letter").
 */
export function sheetSize(media: string | null | undefined): PageSize | null {
  if (!media) return null;
  let key = media.trim().toLowerCase();
  const ipp = /^(?:iso|na|jis|jpn|om|oe)_([a-z0-9-]+)_/.exec(key);
  if (ipp) key = ipp[1];
  key = key.replace(/\..*$/, "").replace(/small$/, "").replace(/[^a-z0-9]/g, "");
  return SHEET_SIZES[key] ?? null;
}

const not = (word: string) => `(?<![a-z])(?:${word})(?![a-z])`;
/** Names thermal receipt printers go by. Checked first: a thermal printer must never get a sheet job. */
const THERMAL = new RegExp(
  `xprinter|${not("xp")}-?\\d|${not("pos")}|receipt|thermal|${not("tm")}-?[a-z]?\\d|${not("tsp")}\\d|${not("star")}|bixolon|rongta|gprinter|zjiang|sewoo|citizen|(?:5[78]|80)\\s?mm|esc\\/?pos`,
  "i",
);
/** Makers and model lines of office lasers and inkjets. */
const OFFICE = new RegExp(
  `hewlett|${not("hp")}|laserjet|officejet|deskjet|pagewide|canon|brother|samsung|lexmark|kyocera|ricoh|xerox|${not("oki")}|konica|pantum|laser|inkjet|ecotank|workforce|pixma|imageclass|i-sensys`,
  "i",
);
/** Drivers that say nothing about the device: restaurants often give a thermal printer one of these. */
const GENERIC_DRIVER = /generic|text only|(?<![a-z])raw(?![a-z])/i;

export type PrinterFacts = {
  /** The driver's default page size (PPD PageSize, IPP media or Windows paper kind). */
  media?: string | null;
  /** The driver's make and model, e.g. "HP LaserJet 400 M401" or "Generic PostScript Printer". */
  driver?: string | null;
  /** Anything that names the device itself: the queue name, its description, the USB device URI. */
  names?: readonly (string | null | undefined)[];
};

function readable(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/**
 * Roll (thermal, raw ESC/POS) or sheet (office printer, one page through the driver).
 * Deliberately cautious: "sheet" needs an office default page size AND either a real (non-generic)
 * driver or an office maker/model name, and nothing that looks thermal. Everything else stays "roll",
 * exactly as before.
 */
export function paperKind(facts: PrinterFacts): PaperKind {
  if (!sheetSize(facts.media)) return "roll";
  const names = (facts.names ?? []).filter((n): n is string => Boolean(n)).map(readable);
  const driver = facts.driver?.trim() ?? "";
  if ([...names, driver].some((text) => THERMAL.test(text))) return "roll";
  const realDriver = driver !== "" && !GENERIC_DRIVER.test(driver);
  const officeName = names.some((text) => OFFICE.test(text));
  return realDriver || officeName ? "sheet" : "roll";
}

export type Placement = { x: number; y: number; width: number; height: number; scale: number };

/**
 * Where a slip of `dotsWide` x `dotsHigh` printer dots goes on the page: its real size (72 mm for an
 * 80 mm slip), centred at the top, shrunk (never enlarged) until all of it fits inside the margins.
 * Origin is the page's bottom-left corner, in points. A slip therefore never needs a second page.
 */
export function placeOnSheet(dotsWide: number, dotsHigh: number, page: PageSize, margin = SHEET_MARGIN_PT): Placement {
  const naturalW = (dotsWide / DPI) * 72;
  const naturalH = (dotsHigh / DPI) * 72;
  const availW = page.width - 2 * margin;
  const availH = page.height - 2 * margin;
  const scale = Math.min(1, availW / naturalW, availH / naturalH);
  const width = naturalW * scale;
  const height = naturalH * scale;
  return { x: (page.width - width) / 2, y: page.height - margin - height, width, height, scale };
}

function ascii(text: string): Uint8Array {
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i) & 0xff;
  return out;
}

function join(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

const num = (n: number) => String(Math.round(n * 100) / 100);

/** A PDF with exactly one page of the given size, carrying the slip image. */
export function sheetPdf(image: MonoImage, page: PageSize): Uint8Array {
  if (image.widthBytes <= 0 || image.height <= 0) throw new Error("BLANK_TICKET");
  const dotsWide = image.widthBytes * 8;
  const at = placeOnSheet(dotsWide, image.height, page);
  const pixels = image.bits.subarray(0, image.widthBytes * image.height);
  const draw = ascii(`q ${num(at.width)} 0 0 ${num(at.height)} ${num(at.x)} ${num(at.y)} cm /Im0 Do Q`);
  const stream = (dict: string, data: Uint8Array) => join([ascii(`<< ${dict} /Length ${data.length} >>\nstream\n`), data, ascii("\nendstream")]);
  const objects: Uint8Array[] = [
    ascii("<< /Type /Catalog /Pages 2 0 R >>"),
    ascii("<< /Type /Pages /Kids [3 0 R] /Count 1 >>"),
    ascii(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(page.width)} ${num(page.height)}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`,
    ),
    // 1 bit per dot; /Decode [1 0] makes a set bit black, as on the thermal head.
    stream(`/Type /XObject /Subtype /Image /Width ${dotsWide} /Height ${image.height} /ColorSpace /DeviceGray /BitsPerComponent 1 /Decode [1 0]`, pixels),
    stream("", draw),
  ];
  const parts: Uint8Array[] = [ascii("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")];
  const offsets: number[] = [];
  let length = parts[0].length;
  objects.forEach((body, i) => {
    offsets.push(length);
    const part = join([ascii(`${i + 1} 0 obj\n`), body, ascii("\nendobj\n")]);
    parts.push(part);
    length += part.length;
  });
  const xref = [`xref\n0 ${objects.length + 1}\n`, "0000000000 65535 f \n", ...offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`)].join("");
  parts.push(ascii(`${xref}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${length}\n%%EOF\n`));
  return join(parts);
}

/** The slip as a 1-bit BMP at 203 dpi (Windows prints it through the driver with System.Drawing). */
export function monoBmp(image: MonoImage): Uint8Array {
  if (image.widthBytes <= 0 || image.height <= 0) throw new Error("BLANK_TICKET");
  const rowBytes = Math.ceil(image.widthBytes / 4) * 4;
  const dataOffset = 14 + 40 + 8;
  const out = new Uint8Array(dataOffset + rowBytes * image.height);
  const view = new DataView(out.buffer);
  out[0] = 0x42; // "BM"
  out[1] = 0x4d;
  view.setUint32(2, out.length, true);
  view.setUint32(10, dataOffset, true);
  view.setUint32(14, 40, true);
  view.setInt32(18, image.widthBytes * 8, true);
  view.setInt32(22, image.height, true); // positive: rows are stored bottom-up
  view.setUint16(26, 1, true);
  view.setUint16(28, 1, true);
  view.setUint32(34, rowBytes * image.height, true);
  const dotsPerMetre = Math.round(DPI / 0.0254);
  view.setInt32(38, dotsPerMetre, true);
  view.setInt32(42, dotsPerMetre, true);
  view.setUint32(46, 2, true);
  out.set([0xff, 0xff, 0xff, 0x00, 0x00, 0x00, 0x00, 0x00], 54); // colour 0 paper, colour 1 ink
  for (let y = 0; y < image.height; y++) {
    const row = image.bits.subarray(y * image.widthBytes, (y + 1) * image.widthBytes);
    out.set(row, dataOffset + (image.height - 1 - y) * rowBytes);
  }
  return out;
}

/** The slip's real size in hundredths of an inch (what Windows printing measures in). */
export function slipHundredths(image: MonoImage): { width: number; height: number } {
  return { width: Math.round(((image.widthBytes * 8) / DPI) * 100), height: Math.round((image.height / DPI) * 100) };
}
