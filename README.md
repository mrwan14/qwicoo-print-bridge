# Qwicoo Print (print bridge)

A small Windows app (with a macOS build for testing) that prints Qwicoo kitchen tickets and guest
receipts straight to the restaurant's thermal printers (network or USB), with no browser, no print
dialog and no one signed in. It reports each printer's status (out of paper, cover open, offline) so
cashiers get an alert. Spec and plan live in the backend repo: `docs/specs/print-bridge.md`,
`docs/plans/print-bridge.md`, and for receipts `docs/specs/simple-printer-setup.md`,
`docs/plans/simple-printer-setup.md`.

## Install (Windows)
Download **Qwicoo-Print-Setup.exe** from
<https://github.com/mrwan14/qwicoo-print-bridge/releases/latest/download/Qwicoo-Print-Setup.exe>
(every version is also on the releases page as `Qwicoo-Print-Setup-<version>.exe`).

The installer is not code-signed, so the first time Windows shows **"Windows protected your PC"**.
Click **More info**, then **Run anyway**. This happens once; updates install by themselves.

## How it works
1. A branch admin creates a pairing code in Qwicoo (Branch settings → Kitchen & printing → Paired printers).
2. The app exchanges the code for a device token (stored encrypted with Windows DPAPI).
3. **Kitchen printer**: "This PC prints kitchen tickets" (on by default) and its printer.
4. **Receipt printer**: None, Same as kitchen printer, or Another printer (network or USB), each with
   its own Check printer and Test print, and the receipt language (the branch's, Arabic or English).
5. Kitchen tickets: every 3 s it pulls waiting tickets (only the PC holding the branch's kitchen lease),
   draws each one exactly like the web ticket (so Arabic always works), turns it into a black-and-white
   image and sends ESC/POS bytes to the printer.
6. Receipts: every 3 s, separately, it pulls this PC's slips (`GET /kitchen-printer/slips`): guest
   receipts after payment, table-bill receipts, bills before payment (big "NOT PAID"), refund slips and
   test prints from the dashboard. They are drawn the same way, at the branch's paper width (58/80 mm).
   Test prints go to the kitchen printer when this PC prints kitchen tickets, otherwise to the receipt printer.
7. A ticket or slip is acknowledged only when the printer took it and reports no problem. A slip is
   never printed twice in a session; if only the acknowledgement failed, just that is retried. Every
   10 s the app reports both printers' status; Qwicoo alerts staff after 30 s of a problem.

The two loops are independent: a kitchen printer out of paper never holds up receipts, and the other
way round. When both use the same printer, jobs go to it one at a time.

### Receipt-only PC
A second till can print receipts only: turn **This PC prints kitchen tickets** off and choose its
receipt printer. It never asks for the kitchen lease or reads the kitchen queue, so it can run next to
the kitchen PC. In Qwicoo, cashiers pick "Receipt printer for this till" on the POS.

### Upgrading from 0.1
Saved settings carry over: kitchen tickets stay on with the same printer, and the receipt printer
starts as None. Open the app and choose a receipt printer to start printing receipts.

## Layout
- `src/core/`: no Electron: ESC/POS encoding, status parsing, image → raster, API client, kitchen loop
  (`loop.ts`), slip loop (`slip-loop.ts`), the bridge that runs both and reports status (`bridge.ts`),
  ticket layout (copied from the frontend) and receipt/bill/refund/test layouts (`slip-document.ts`,
  matching the frontend's receipt). Reusable by an Android app later.
- `src/main/`: Electron main process: ticket rendering, network (TCP 9100) and USB transports
  (Windows spooler RAW; CUPS `lp -o raw` on macOS), config, logs, tray, auto-update (Windows only).
  A USB printer that is really an office printer (A4 / Letter laser or inkjet: `src/core/sheet.ts`
  decides) never gets raw ESC/POS: the slip goes through its driver as exactly one page of the
  printer's default paper, shrunk to fit.
- `src/renderer/`: the setup/status window (plain HTML/TS, Arabic + English).
- `test/`: Vitest, including a fake network printer that can run out of paper.

## Develop
```bash
npm install
npm test                 # unit + fake-printer tests
npm start                # run the app (unset ELECTRON_RUN_AS_NODE if your terminal sets it)
npx electron scripts/render-sample.cjs   # writes sample tickets and every slip kind (AR/EN, 58/80 mm) to ./samples
python3 scripts/decode-bin.py samples/ticket-ar-80.bin out.png   # what the printer would print
npm run dist:win         # Windows installer in ./release (unsigned), plus the stable-named copy Qwicoo-Print-Setup.exe
npm run dist:mac         # macOS .dmg (Apple Silicon) in ./release, ad-hoc signed, for testing
npm run virtual-printer  # pretend network printer on 127.0.0.1:9100; each ticket opens as a PNG
```
API base defaults to `https://api.qwicoo.com/api/v1`; override with `QWICOO_API_URL`.

## Test on a Mac without a printer
1. `npm run virtual-printer` and leave it running (keys: `p` paper out, `c` cover open, `o` offline, `r` ready).
2. `npm run dist:mac`, open `release/Qwicoo-Print-<version>-arm64.dmg`, drag the app to Applications.
3. To use a local backend, start the app from Terminal the first time; the server is saved when you pair:
   `QWICOO_API_URL=http://localhost:8010/api/v1 "/Applications/Qwicoo Print.app/Contents/MacOS/Qwicoo Print"`
   (To go back to production later, delete `~/Library/Application Support/Qwicoo Print/config.json`.)
4. In that window, pair with a code from Branch settings → Kitchen & printing, choose **Network printer**, IP `127.0.0.1`, port `9100`.
5. Place an order: the ticket opens as an image. Press `p` in the virtual printer and Qwicoo alerts staff after ~30 s.
6. Receipts on a second pretend printer: `node scripts/virtual-printer.mjs --port 9101`, then in the app
   Receipt printer → Another printer → Network, IP `127.0.0.1`, port `9101`. Take a POS payment: the
   receipt opens as an image.

A real USB printer on a Mac: add it in System Settings → Printers & Scanners (any driver, e.g. "Generic"),
then pick it under **USB printer**. The Mac build is unsigned by Apple and doesn't auto-update; it's for
testing until we buy an Apple Developer ID.

## Release
Tag `vX.Y.Z` on main: CI builds the installer and publishes it to GitHub Releases as
`Qwicoo-Print-Setup-<version>.exe` (with `latest.yml`, used by auto-update), then uploads the same file
as `Qwicoo-Print-Setup.exe`, which the dashboard links to via `releases/latest/download/`. Installed apps
check daily and install at a quiet moment (no tickets or receipts waiting). The installer is unsigned
(decision 2026-12-06): Windows shows "Windows protected your PC" once → "More info" → "Run anyway".

Real-hardware checks are in [docs/b0-hardware-test.md](docs/b0-hardware-test.md).
