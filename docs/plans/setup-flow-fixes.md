# Printer setup flow fixes

Approved by Marwan on 2026-12-07 after the local staging test. Two PRs: this one (Qwicoo Print,
stacked on #2 `feat/receipts-and-setup`) and one on the dashboard (`fix/printer-setup-flow` → `staging`).
No backend change and no migration.

## What went wrong in the test

1. **A test print came out as many pages of junk.** The chosen printer was an HP LaserJet. Qwicoo Print
   sends thermal-printer (ESC/POS) bytes raw, past the driver; an office printer reads them as text, and
   every stray line-feed or form-feed byte in the 17–59 KB ticket image moves the paper on.
2. **Receipts never printed, and Qwicoo said "not connected".** The PC was paired and a test print
   ran, but "Use this printer" was never pressed. With no saved printer, `PrintService.start()` returns
   early, so the app never checks in (`last_seen_at` stays empty, `has_receipt_printer` false). The
   server answers `NO_RECEIPT_PRINTER` (the dashboard quietly opens the browser dialog) and
   `DEVICE_OFFLINE`; the POS/Orders badge reads "Printer app closed", although the app is open
   and shows "Connected to {branch}".
3. **The badge sends you to the browser printer page.** Tapping it opens `/app/printer`, which starts
   kitchen printing from that browser tab the moment it loads, even on a branch that prints with
   Qwicoo Print.

## Changes

### Qwicoo Print (this repo)

| # | Change | Where |
|---|---|---|
| A1 | A test print that went through saves that printer when its slot has none yet (kitchen: the kitchen printer; receipt: "Same as kitchen" or "Another printer"). Printing starts immediately. A slot that already has a printer is never changed by a test. | `PrintService.testPrint` returns `{ saved }`; the window says so |
| A2 | While paired with no printer saved, the window says "Connected to {branch}, not printing yet: choose the printer and press Use this printer", not just "Connected". | `src/renderer/app.ts` |
| A3 | Office printers (laser/inkjet) are recognised by name and, on Windows, driver (HP LaserJet/OfficeJet/DeskJet, Canon PIXMA/i-SENSYS, Brother HL/MFC/DCP, Epson EcoTank/WorkForce, Xerox, Kyocera, Ricoh, Lexmark, Samsung Xpress, "PCL", "PostScript"…). Thermal words (TM-, POS, receipt, thermal, 58/80 mm, XP-, Star TSP, Bixolon, Rongta, Sunmi…) win over office words. Picking one shows a warning; Test print and Use this printer then ask "Print anyway?". A saved office printer shows the same warning on the status card. | `src/core/printer-kind.ts` (pure), USB lists return `{ name, office }`, renderer |

Network printers are not classified: an IP address says nothing about the model. Out of scope.

### Dashboard (`frontend-qwicoo`, base `staging`)

| # | Change | Where |
|---|---|---|
| F1 | A Qwicoo Print PC that paired but never checked in reads "Paired, no printer chosen in Qwicoo Print yet" (device list and setup guide), instead of "Not connected". | `paired-devices.tsx`, `printer-setup.tsx`, `devices.ts` |
| F2 | Setup-guide test print on such a PC: "Qwicoo Print is paired but has no printer yet. On that computer, choose the printer and press Use this printer." | `printer-setup.tsx` |
| F3 | Badge copy: "Printer app closed" → "Qwicoo Print isn't printing" (and the receipt variant), which is true whether the app is closed or not set up. | `printer.ts` copy |
| F4 | `/app/printer` (staff mode) on a branch with a paired Qwicoo Print PC no longer starts browser printing by itself. It explains that Qwicoo Print prints for this branch and offers "Print from this browser instead". Branches without Qwicoo Print are unchanged. | `printer-screen.tsx` |

## Tests

- Bridge (vitest): printer-kind classification; `testPrint` saves only an empty slot, never replaces one,
  never saves after a failed print; USB list shapes (CUPS + Windows); state/labels.
- Dashboard (vitest + RTL): never-seen device label; setup-guide DEVICE_OFFLINE message for a never-seen
  device; badge copy; printer page waits for "Print from this browser instead" when a Qwicoo Print PC is
  paired and still auto-starts when none is.
- Manual, on local staging: pair → test print on the virtual printer → printing starts with no extra
  click → Print receipt from Orders prints on the receipt printer; pick the HP LaserJet → warning.

## Rollout

Bridge PR stacks on #2 and ships with it (still waiting for the real thermal-printer B0 check).
Dashboard PR → `staging`; goes to main with the next approved release.
