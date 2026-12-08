import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { describe, expect, it } from "vitest";

// Plain ESM build script (scripts/ is not type-checked).
import { makeStableInstaller, STABLE_NAME } from "../scripts/stable-installer.mjs";

const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "package.json"), "utf8"));

describe("stable installer name", () => {
  it("copies the versioned installer to Qwicoo-Print-Setup.exe for releases/latest/download links", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "qwicoo-rel-"));
    fs.writeFileSync(path.join(dir, "Qwicoo-Print-Setup-0.2.0.exe"), "installer bytes");
    const out = makeStableInstaller(dir, "0.2.0");
    expect(path.basename(out)).toBe("Qwicoo-Print-Setup.exe");
    expect(STABLE_NAME).toBe("Qwicoo-Print-Setup.exe");
    expect(fs.readFileSync(out, "utf8")).toBe("installer bytes");
    expect(fs.existsSync(path.join(dir, "Qwicoo-Print-Setup-0.2.0.exe"))).toBe(true); // the updater still needs it
  });

  it("fails loudly when the versioned installer is missing", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "qwicoo-rel-"));
    expect(() => makeStableInstaller(dir, "0.2.0")).toThrow(/Qwicoo-Print-Setup-0.2.0.exe/);
  });

  it("matches the electron-builder installer name and is uploaded by the release job", () => {
    expect(pkg.build.nsis.artifactName).toBe("Qwicoo-Print-Setup-${version}.exe");
    expect(pkg.scripts["dist:win"]).toContain("stable-installer.mjs");
    expect(pkg.scripts["release:win"]).toContain("stable-installer.mjs");
    const ci = fs.readFileSync(path.join(__dirname, "..", ".github", "workflows", "ci.yml"), "utf8");
    expect(ci).toMatch(/gh release upload[^\n]*release\/Qwicoo-Print-Setup\.exe/);
  });

  it("is version 0.2.1", () => {
    expect(pkg.version).toBe("0.2.1");
  });
});
