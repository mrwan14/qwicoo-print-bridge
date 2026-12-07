// Copies release/Qwicoo-Print-Setup-<version>.exe to release/Qwicoo-Print-Setup.exe, so the dashboard can link to
// https://github.com/mrwan14/qwicoo-print-bridge/releases/latest/download/Qwicoo-Print-Setup.exe.
// The versioned file stays: latest.yml (auto-update) points at it. CI uploads the stable copy to the release.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const STABLE_NAME = "Qwicoo-Print-Setup.exe";

export function makeStableInstaller(releaseDir, version) {
  const versioned = path.join(releaseDir, `Qwicoo-Print-Setup-${version}.exe`);
  if (!fs.existsSync(versioned)) throw new Error(`Installer not found: ${versioned}`);
  const stable = path.join(releaseDir, STABLE_NAME);
  fs.copyFileSync(versioned, stable);
  return stable;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
  const { version } = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  console.log(`stable installer: ${makeStableInstaller(path.join(root, "release"), version)}`);
}
