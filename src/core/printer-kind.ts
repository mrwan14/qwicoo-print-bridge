/**
 * Is this an office (laser/inkjet) printer rather than a thermal receipt printer?
 *
 * Qwicoo Print sends ESC/POS bytes raw, past the driver. An office printer reads them as text and
 * feeds a fresh page for every stray line-feed or form-feed in the ticket image: pages of junk.
 * We only know the queue name (and on Windows the driver name), so this is a best guess: thermal
 * words win, then known office models; anything else is not flagged.
 */
const THERMAL = [
  /\breceipt\b/,
  /\bthermal\b/,
  /\b(58|76|80)\s?mm\b/,
  /\bpos\s?\d*\b/,
  /\btm\s?[a-z]?\d/, // Epson TM-T20, TM-m30
  /\bxp\s?(58|76|80)/, // Xprinter
  /\btsp\s?\d/, // Star
  /\bsrp\s?\d/, // Bixolon
  /\brp\s?\d/, // Rongta
  /\b(bixolon|rongta|sunmi|xprinter|gprinter|zjiang|sewoo|hprt)\b/,
  /\btext only\b/, // the "Generic / Text Only" driver thermal printers are usually added with
];

const OFFICE = [
  /\b(laserjet|officejet|deskjet|pagewide|smart tank|envy)\b/, // HP
  /\b(pixma|i sensys|imageclass|maxify|imagerunner)\b/, // Canon
  /\bbrother\b.*\b(hl|mfc|dcp)\b/,
  /\bepson\b.*\b(l\d{3,4}|et\s?\d{3,4}|ecotank|workforce|wf\s?\d|expression)\b/,
  /\b(xerox|phaser|workcentre|versalink|kyocera|ecosys|ricoh|lexmark|konica|bizhub|sharp mx|oki)\b/,
  /\bsamsung\b.*\b(xpress|ml\s?\d|scx)\b/,
  /\b(pcl\s?\d?|postscript|ps class driver)\b/,
  /\b(print to pdf|xps document writer|onenote|fax)\b/,
];

const normal = (text: string) => text.toLowerCase().replace(/[_\-/]+/g, " ").replace(/\s+/g, " ");

export function isOfficePrinter(name: string, driver?: string | null): boolean {
  const text = normal(`${name} ${driver ?? ""}`);
  if (THERMAL.some((re) => re.test(text))) return false;
  return OFFICE.some((re) => re.test(text));
}
