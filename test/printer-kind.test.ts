import { describe, expect, it } from "vitest";

import { isOfficePrinter } from "../src/core/printer-kind";

describe("office printer detection", () => {
  it.each([
    ["HP_LaserJet_400_M401d", undefined],
    ["HP LaserJet Pro MFP M428", undefined],
    ["Office", "HP LaserJet 400 M401 PCL 6"],
    ["Canon PIXMA G3010", undefined],
    ["Canon i-SENSYS MF3010", undefined],
    ["Brother HL-L2350DW series", undefined],
    ["Brother_MFC_L2710DW", undefined],
    ["EPSON L3150 Series", undefined],
    ["EPSON ET-2810 Series", undefined],
    ["Epson WorkForce WF-2930", undefined],
    ["Xerox Phaser 3020", undefined],
    ["Kyocera ECOSYS P2040dn", undefined],
    ["Samsung Xpress M2020", undefined],
    ["Front desk", "Microsoft PS Class Driver"],
    ["Front desk", "Generic PostScript Printer"],
    ["Microsoft Print to PDF", undefined],
  ])("%s (%s) is an office printer", (name, driver) => {
    expect(isOfficePrinter(name, driver)).toBe(true);
  });

  it.each([
    ["XP-80C", undefined],
    ["EPSON TM-T20III Receipt", undefined],
    ["EPSON_TM_T88V", undefined],
    ["POS-80", undefined],
    ["POS58 Printer", undefined],
    ["Star TSP143IIIU", undefined],
    ["BIXOLON SRP-350III", undefined],
    ["Rongta RP80", undefined],
    ["Kitchen", "Generic / Text Only"],
    ["Thermal 80mm", undefined],
    // A thermal word wins over an office brand: Epson and HP also make receipt printers.
    ["HP A799 Thermal Receipt", undefined],
    ["Kitchen printer", undefined],
  ])("%s (%s) is not flagged", (name, driver) => {
    expect(isOfficePrinter(name, driver)).toBe(false);
  });
});
