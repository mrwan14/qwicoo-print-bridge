// Qwicoo Print window. Plain script (no bundler): talks to the app only through window.qwicoo.

type PrinterConfig = { type: "network"; host: string; port: number } | { type: "usb"; name: string };
type ReceiptSetting = { mode: "none" } | { mode: "same" } | { mode: "other"; printer: PrinterConfig };
type ReceiptLocale = "auto" | "en" | "ar";
type LoopState = { phase: string; printerStatus: string; printedCount: number; waiting: number; lastPrinted: { orderId: string; at: number } | null; lastError: string | null };
type SlipState = { phase: string; printedCount: number; waiting: number; lastPrinted: { jobId: string; kind: string; at: number } | null; lastError: string | null };
type AppState = {
  paired: boolean;
  unpaired: boolean;
  branchName: string | null;
  printer: PrinterConfig | null;
  printerLabel: string | null;
  printsKitchen: boolean;
  receipt: ReceiptSetting;
  receiptLabel: string | null;
  receiptLocale: ReceiptLocale;
  receiptStatus: string | null;
  printerOffice: boolean;
  receiptOffice: boolean;
  locale: "en" | "ar";
  version: string;
  loop: LoopState | null;
  slips: SlipState | null;
};
type Slot = "kitchen" | "receipt";
type UsbChoice = { name: string; office: boolean };

interface QwicooBridge {
  state(): Promise<AppState>;
  pair(code: string, name: string): Promise<void>;
  usbPrinters(): Promise<UsbChoice[]>;
  checkPrinter(printer: PrinterConfig): Promise<string>;
  setPrinter(printer: PrinterConfig): Promise<void>;
  /** saved: the slot had no printer, so the tested one was saved and printing started. */
  testPrint(printer?: PrinterConfig, slot?: Slot): Promise<{ saved: boolean } | undefined>;
  setKitchen(on: boolean): Promise<void>;
  setReceipt(receipt: ReceiptSetting): Promise<void>;
  setReceiptLocale(locale: ReceiptLocale): Promise<void>;
  takeOver(): Promise<void>;
  forgetPairing(): Promise<void>;
  copyDiagnostics(): Promise<void>;
  setLocale(locale: string): Promise<void>;
  onState(listener: (state: AppState) => void): void;
}

const bridge = (window as unknown as { qwicoo: QwicooBridge }).qwicoo;

const TEXT = {
  en: {
    lang: "العربية",
    step: "Step {n} of 3",
    pairTitle: "Connect to your restaurant",
    pairBody: "In Qwicoo, a branch admin opens Settings → Branch → Service → Kitchen & printing → Paired printers → Pair a device, and reads you the code.",
    code: "Pairing code",
    name: "Name for this PC",
    nameDefault: "Kitchen PC",
    pair: "Connect",
    pairing: "Connecting…",
    pairFailed: "That code didn't work. Codes work once and expire after 10 minutes. Ask for a new one.",
    netFailed: "Can't reach Qwicoo. Check this PC's internet and try again.",
    printerTitle: "Kitchen printer",
    printsKitchen: "This PC prints kitchen tickets",
    printsKitchenHint: "Turn this off on a till that only prints guest receipts. Only one PC per branch prints kitchen tickets.",
    kitchenOffBody: "This PC won't print kitchen tickets. Next, choose its receipt printer.",
    next: "Next",
    cancel: "Cancel",
    back: "Back",
    network: "Network printer",
    usb: "USB printer",
    ip: "Printer IP address",
    ipHint: "Print the printer's self-test page (hold FEED while switching it on) to see its IP address.",
    port: "Port",
    usbPick: "Printer",
    usbNone: "No printers found. Add the printer in your computer's printer settings first.",
    check: "Check printer",
    checking: "Checking…",
    found: "Printer found: {status}",
    notFound: "Printer not found at {where}.",
    testPrint: "Test print",
    printing: "Printing…",
    printed: "Test ticket sent. Did it come out?",
    printedSaved: "Test ticket sent, and this printer is saved: kitchen tickets print from now on. Did it come out?",
    receiptPrintedSaved: "Test receipt sent, and this printer is saved for receipts. Did it come out?",
    office: "This looks like an office printer (laser or inkjet). Qwicoo Print works with receipt printers (thermal, 58 or 80 mm). An office printer prints pages of symbols instead of tickets.",
    officeConfirm: "{name} looks like an office printer. It will print pages of symbols instead of a ticket. Print anyway?",
    officeSaved: "This printer looks like an office printer (laser or inkjet), so tickets come out as pages of symbols. Choose your receipt (thermal) printer.",
    printFailed: "The printer didn't take the test ticket: {error}",
    save: "Use this printer",
    connected: "Connected to {branch}",
    connectedNotPrinting: "Connected to {branch}, but not printing yet. Choose the printer and press Use this printer.",
    statusTitle: "Kitchen printer",
    receiptTitle: "Receipt printer",
    receiptBody: "Guest receipts, bills before payment and refund slips print here, with no click.",
    receiptNone: "None",
    receiptSame: "Same as kitchen printer",
    receiptOther: "Another printer",
    receiptNoneHint: "Receipts for this branch print on another PC, or from the browser.",
    receiptSameHint: "Kitchen tickets and receipts come out of the same printer.",
    receiptNeeded: "This PC doesn't print anything yet. Choose a receipt printer, or go back and turn kitchen tickets on.",
    receiptLanguage: "Receipt language",
    receiptLanguageAuto: "Same as the branch",
    receiptSave: "Save",
    receiptPrinted: "Test receipt sent. Did it come out?",
    kitchenOff: "This PC doesn't print kitchen tickets.",
    noReceipt: "No receipt printer on this PC.",
    addReceipt: "Add a receipt printer",
    change: "Change",
    receiptPhase: {
      running: "Printing receipts",
      offline: "Can't reach Qwicoo",
      "printer-error": "Can't reach the receipt printer",
      unpaired: "This PC was unpaired",
    } as Record<string, string>,
    receiptHint: {
      running: "Receipts print by themselves after payment. Cashiers can also press Print receipt or Print bill.",
      offline: "Check the internet. Receipts wait up to 10 minutes and print, marked LATE, when it's back.",
      "printer-error": "Check the receipt printer is on, connected and has paper. Waiting receipts print when it's back.",
    } as Record<string, string>,
    phase: {
      running: "Printing new orders",
      starting: "Starting…",
      blocked: "Another device is printing for this branch",
      lost: "Another device took over printing",
      off: "This branch uses the kitchen screen",
      offline: "Can't reach Qwicoo",
      "printer-error": "Can't reach the printer",
      unpaired: "This PC was unpaired",
    } as Record<string, string>,
    hint: {
      running: "Leave this PC on. Tickets print as soon as orders reach the kitchen. You can close this window: printing continues in the tray.",
      blocked: "Only one device prints per branch, so tickets never print twice.",
      lost: "Tickets now print on the other device.",
      off: "A branch admin can switch to a printer in Kitchen & printing.",
      offline: "Check the internet. Missed tickets print, marked LATE, when it's back.",
      "printer-error": "Check the printer is on, connected and has paper. Tickets wait and print when it's back.",
      unpaired: "A branch admin removed this PC. Connect again with a new code to keep printing here.",
    } as Record<string, string>,
    statusHint: {
      PAPER_OUT: "Put a new paper roll in the printer. Waiting tickets print as soon as it's back.",
      COVER_OPEN: "Close the printer cover. Waiting tickets print as soon as it's closed.",
      OFFLINE: "Check the printer is switched on and its cable is connected. Waiting tickets print when it's back.",
    } as Record<string, string>,
    printerStatus: { READY: "Ready", PAPER_LOW: "Paper low", PAPER_OUT: "Out of paper", COVER_OPEN: "Cover open", OFFLINE: "Offline", UNKNOWN: "Can't report status" } as Record<string, string>,
    printer: "Printer",
    printerState: "Printer status",
    printedCount: "Printed since start",
    waiting: "Waiting",
    last: "Last ticket",
    lastReceipt: "Last receipt",
    takeOver: "Print from this PC",
    reconnect: "Connect again",
    changePrinter: "Change printer",
    diagnostics: "Copy diagnostics",
    copied: "Copied. Paste it in a message to Qwicoo support.",
    forget: "Disconnect this PC",
    forgetConfirm: "Disconnect this PC? It will stop printing until it's connected again with a new code.",
    version: "Version {v}",
  },
  ar: {
    lang: "English",
    step: "الخطوة {n} من 3",
    pairTitle: "اربط البرنامج بمطعمك",
    pairBody: "في كويكو، يفتح مدير الفرع الإعدادات ← الفرع ← الخدمة ← المطبخ والطباعة ← الطابعات المرتبطة ← اربط جهازًا، ويعطيك الرمز.",
    code: "رمز الربط",
    name: "اسم هذا الكمبيوتر",
    nameDefault: "كمبيوتر المطبخ",
    pair: "اربط",
    pairing: "جارٍ الربط…",
    pairFailed: "هذا الرمز لم ينجح. الرمز يعمل مرة واحدة وينتهي بعد 10 دقائق. اطلب رمزًا جديدًا.",
    netFailed: "تعذّر الاتصال بكويكو. تحقق من الإنترنت وحاول مجددًا.",
    printerTitle: "طابعة المطبخ",
    printsKitchen: "هذا الكمبيوتر يطبع تذاكر المطبخ",
    printsKitchenHint: "أوقف هذا الخيار على كاشير يطبع إيصالات الضيوف فقط. كمبيوتر واحد فقط في الفرع يطبع تذاكر المطبخ.",
    kitchenOffBody: "لن يطبع هذا الكمبيوتر تذاكر المطبخ. بعد ذلك، اختر طابعة الإيصالات.",
    next: "التالي",
    cancel: "إلغاء",
    back: "رجوع",
    network: "طابعة شبكة",
    usb: "طابعة USB",
    ip: "عنوان IP للطابعة",
    ipHint: "اطبع صفحة الاختبار الذاتي للطابعة (اضغط FEED أثناء تشغيلها) لمعرفة عنوان IP.",
    port: "المنفذ",
    usbPick: "الطابعة",
    usbNone: "لم يتم العثور على طابعات. أضف الطابعة من إعدادات الطابعات في الكمبيوتر أولًا.",
    check: "افحص الطابعة",
    checking: "جارٍ الفحص…",
    found: "تم العثور على الطابعة: {status}",
    notFound: "لم يتم العثور على طابعة على {where}.",
    testPrint: "طباعة تجريبية",
    printing: "جارٍ الطباعة…",
    printed: "أُرسلت التذكرة التجريبية. هل خرجت؟",
    printedSaved: "أُرسلت التذكرة التجريبية وحُفظت هذه الطابعة: ستُطبع تذاكر المطبخ عليها من الآن. هل خرجت؟",
    receiptPrintedSaved: "أُرسل الإيصال التجريبي وحُفظت هذه الطابعة للإيصالات. هل خرج؟",
    office: "تبدو هذه طابعة مكتبية (ليزر أو حبر). يعمل كويكو للطباعة مع طابعات الإيصالات الحرارية (58 أو 80 مم). الطابعة المكتبية تطبع صفحات من الرموز بدل التذاكر.",
    officeConfirm: "تبدو {name} طابعة مكتبية، وستطبع صفحات من الرموز بدل التذكرة. هل تريد الطباعة على أي حال؟",
    officeSaved: "تبدو هذه الطابعة مكتبية (ليزر أو حبر)، فتخرج التذاكر صفحات من الرموز. اختر طابعة الإيصالات الحرارية.",
    printFailed: "لم تستقبل الطابعة التذكرة التجريبية: {error}",
    save: "استخدم هذه الطابعة",
    connected: "مرتبط بفرع {branch}",
    connectedNotPrinting: "مرتبط بفرع {branch}، لكنه لا يطبع بعد. اختر الطابعة واضغط «استخدم هذه الطابعة».",
    statusTitle: "طابعة المطبخ",
    receiptTitle: "طابعة الإيصالات",
    receiptBody: "تُطبع هنا إيصالات الضيوف والحساب قبل الدفع وإيصالات الاسترداد، دون أي ضغطة.",
    receiptNone: "لا يوجد",
    receiptSame: "نفس طابعة المطبخ",
    receiptOther: "طابعة أخرى",
    receiptNoneHint: "إيصالات هذا الفرع تُطبع على كمبيوتر آخر أو من المتصفح.",
    receiptSameHint: "تذاكر المطبخ والإيصالات تخرج من نفس الطابعة.",
    receiptNeeded: "هذا الكمبيوتر لا يطبع شيئًا بعد. اختر طابعة إيصالات، أو ارجع وفعّل تذاكر المطبخ.",
    receiptLanguage: "لغة الإيصال",
    receiptLanguageAuto: "نفس لغة الفرع",
    receiptSave: "احفظ",
    receiptPrinted: "أُرسل الإيصال التجريبي. هل خرج؟",
    kitchenOff: "هذا الكمبيوتر لا يطبع تذاكر المطبخ.",
    noReceipt: "لا توجد طابعة إيصالات على هذا الكمبيوتر.",
    addReceipt: "أضف طابعة إيصالات",
    change: "غيّر",
    receiptPhase: {
      running: "تُطبع الإيصالات",
      offline: "تعذّر الاتصال بكويكو",
      "printer-error": "تعذّر الوصول إلى طابعة الإيصالات",
      unpaired: "تم فصل هذا الكمبيوتر",
    } as Record<string, string>,
    receiptHint: {
      running: "تُطبع الإيصالات تلقائيًا بعد الدفع. ويمكن للكاشير أيضًا الضغط على «اطبع الإيصال» أو «اطبع الحساب».",
      offline: "تحقق من الإنترنت. تنتظر الإيصالات حتى 10 دقائق وتُطبع بعلامة «متأخر» عند عودته.",
      "printer-error": "تأكد أن طابعة الإيصالات تعمل ومتصلة وبها ورق. تُطبع الإيصالات المنتظرة عند عودتها.",
    } as Record<string, string>,
    phase: {
      running: "تُطبع الطلبات الجديدة",
      starting: "جارٍ التشغيل…",
      blocked: "جهاز آخر يطبع لهذا الفرع",
      lost: "تولّى جهاز آخر الطباعة",
      off: "هذا الفرع يستخدم شاشة المطبخ",
      offline: "تعذّر الاتصال بكويكو",
      "printer-error": "تعذّر الوصول إلى الطابعة",
      unpaired: "تم فصل هذا الكمبيوتر",
    } as Record<string, string>,
    hint: {
      running: "اترك الكمبيوتر يعمل. تُطبع التذاكر فور وصول الطلبات. يمكنك إغلاق هذه النافذة: الطباعة تستمر في شريط المهام.",
      blocked: "جهاز واحد فقط يطبع لكل فرع حتى لا تُطبع التذكرة مرتين.",
      lost: "التذاكر تُطبع الآن على الجهاز الآخر.",
      off: "يمكن لمدير الفرع التحويل إلى الطابعة من إعدادات المطبخ والطباعة.",
      offline: "تحقق من الإنترنت. تُطبع التذاكر الفائتة بعلامة «متأخر» عند عودته.",
      "printer-error": "تأكد أن الطابعة تعمل ومتصلة وبها ورق. التذاكر تنتظر وتُطبع عند عودتها.",
      unpaired: "أزال مدير الفرع هذا الكمبيوتر. اربطه من جديد برمز جديد لمواصلة الطباعة.",
    } as Record<string, string>,
    statusHint: {
      PAPER_OUT: "ضع رول ورق جديد في الطابعة. تُطبع التذاكر المنتظرة فور عودتها.",
      COVER_OPEN: "أغلق غطاء الطابعة. تُطبع التذاكر المنتظرة فور إغلاقه.",
      OFFLINE: "تأكد أن الطابعة تعمل وأن الكابل متصل. تُطبع التذاكر المنتظرة عند عودتها.",
    } as Record<string, string>,
    printerStatus: { READY: "جاهزة", PAPER_LOW: "الورق قارب على النفاد", PAPER_OUT: "نفد الورق", COVER_OPEN: "الغطاء مفتوح", OFFLINE: "غير متصلة", UNKNOWN: "لا تُبلغ عن حالتها" } as Record<string, string>,
    printer: "الطابعة",
    printerState: "حالة الطابعة",
    printedCount: "طُبع منذ التشغيل",
    waiting: "في الانتظار",
    last: "آخر تذكرة",
    lastReceipt: "آخر إيصال",
    takeOver: "اطبع من هذا الكمبيوتر",
    reconnect: "اربط من جديد",
    changePrinter: "غيّر الطابعة",
    diagnostics: "انسخ معلومات الدعم",
    copied: "تم النسخ. الصقها في رسالة لدعم كويكو.",
    forget: "افصل هذا الكمبيوتر",
    forgetConfirm: "فصل هذا الكمبيوتر؟ سيتوقف عن الطباعة حتى يُربط من جديد برمز جديد.",
    version: "الإصدار {v}",
  },
};

type Copy = (typeof TEXT)["en"];
type Draft = { type: "network" | "usb"; host: string; port: number; name: string };
type ReceiptMode = ReceiptSetting["mode"];

let state: AppState | null = null;
/** Which setup screen is open on purpose (from the status screen, or the next wizard step). */
let editing: Slot | null = null;
/** The receipt screen is step 3 of first-time setup (not a change from the status screen). */
let receiptWizard = false;
let kitchenDraft: Draft = { type: "network", host: "", port: 9100, name: "" };
let receiptDraft: Draft = { type: "network", host: "", port: 9100, name: "" };
let kitchenOn = true;
let receiptMode: ReceiptMode = "none";
let receiptLocale: ReceiptLocale = "auto";
let usbList: UsbChoice[] = [];
let message: { text: string; kind: "ok" | "error" } | null = null;
let busy = false;
let pairDraft = { code: "", name: "" };

const BAD = ["PAPER_OUT", "COVER_OPEN", "OFFLINE"];
const fill = (template: string, vars: Record<string, string | number>) => template.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
const t = (): Copy => TEXT[state?.locale ?? "ar"] as Copy;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...children: (Node | string | null)[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "text") node.textContent = v;
    else node.setAttribute(k, v);
  }
  for (const child of children) if (child !== null) node.append(child);
  return node;
}

function button(label: string, onClick: () => void, cls = "btn", disabled = false): HTMLButtonElement {
  const b = el("button", { type: "button", class: cls, text: label });
  b.disabled = disabled;
  b.addEventListener("click", onClick);
  return b;
}

function errorText(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  return raw.replace(/^Error invoking remote method '[^']+': (Error: )?/, "");
}

async function run(action: () => Promise<void>): Promise<void> {
  busy = true;
  render();
  try {
    await action();
  } catch (error) {
    message = { text: errorText(error), kind: "error" };
  } finally {
    busy = false;
    render();
  }
}

function printerOf(draft: Draft): PrinterConfig {
  return draft.type === "network" ? { type: "network", host: draft.host.trim(), port: draft.port || 9100 } : { type: "usb", name: draft.name };
}

function draftOf(printer: PrinterConfig | null | undefined): Draft {
  if (printer?.type === "network") return { type: "network", host: printer.host, port: printer.port, name: "" };
  if (printer?.type === "usb") return { type: "usb", host: "", port: 9100, name: printer.name };
  return { type: "network", host: "", port: 9100, name: "" };
}

/** USB queues the OS lists as office printers (laser/inkjet). Network addresses aren't judged. */
const draftOffice = (draft: Draft) => draft.type === "usb" && usbList.some((p) => p.name === draft.name && p.office);

/** Ask before sending ESC/POS to an office printer: it prints pages of symbols. */
const officeOk = (draft: Draft) => !draftOffice(draft) || window.confirm(fill(t().officeConfirm, { name: draft.name }));

const draftReady = (draft: Draft) => (draft.type === "network" ? /^[A-Za-z0-9.-]+$/.test(draft.host.trim()) : Boolean(draft.name));

function messageView(): HTMLElement | null {
  return message ? el("p", { class: message.kind === "error" ? "error" : "muted", role: "alert", text: message.text }) : null;
}

/** Segmented choice (buttons with aria-pressed), used for printer type and receipt mode. */
function seg<T extends string>(label: string, options: { value: T; text: string }[], current: T, pick: (value: T) => void): HTMLElement {
  const group = el("div", { class: "seg", role: "group", "aria-label": label });
  for (const option of options) {
    const b = button(option.text, () => pick(option.value), "");
    b.setAttribute("aria-pressed", String(option.value === current));
    group.append(b);
  }
  return group;
}

/**
 * A test print just saved the slot's printer. Stay on this step (the view would otherwise jump to
 * the status page) so "Did it come out?" is answered here; in first setup, Next still leads on.
 */
function stayOn(slot: Slot): void {
  if (slot === "kitchen" && editing !== "kitchen") {
    editing = "kitchen";
    receiptWizard = true;
  } else if (slot === "receipt") editing = "receipt";
}

function printedText(slot: Slot, saved: boolean): string {
  const c = t();
  if (slot === "kitchen") return saved ? c.printedSaved : c.printed;
  return saved ? c.receiptPrintedSaved : c.receiptPrinted;
}

/**
 * Network/USB fields with Check printer and Test print. Returns the section and a function that
 * enables the given buttons only when the printer address is filled in.
 */
function printerForm(draft: Draft, slot: Slot, gatedExtra: HTMLButtonElement[] = []): HTMLElement {
  const c = t();
  const type = seg(c.printer, [{ value: "network" as const, text: c.network }, { value: "usb" as const, text: c.usb }], draft.type, async (kind) => {
    draft.type = kind;
    message = null;
    if (kind === "usb") {
      usbList = await bridge.usbPrinters().catch(() => []);
      // Suggest a receipt printer first, never an office one.
      if (!draft.name && usbList[0]) draft.name = (usbList.find((p) => !p.office) ?? usbList[0]).name;
    }
    render();
  });
  const fields = el("div", { class: "fields" });
  if (draft.type === "network") {
    const host = el("input", { class: "ltr", inputmode: "decimal", placeholder: "192.168.1.50", value: draft.host, "aria-label": c.ip });
    host.addEventListener("input", () => (draft.host = host.value));
    const port = el("input", { class: "ltr", inputmode: "numeric", value: String(draft.port), "aria-label": c.port, style: "max-width:120px" });
    port.addEventListener("input", () => (draft.port = Number(port.value) || 9100));
    fields.append(el("label", {}, c.ip, host), el("p", { class: "muted", text: c.ipHint }), el("label", {}, c.port, port));
  } else if (usbList.length === 0) {
    fields.append(el("p", { class: "muted", text: c.usbNone }));
  } else {
    const select = el("select", { "aria-label": c.usbPick });
    for (const { name } of usbList) {
      const option = el("option", { value: name, text: name });
      if (name === draft.name) option.selected = true;
      select.append(option);
    }
    const warning = el("p", { class: "warning", role: "status", text: c.office });
    warning.hidden = !draftOffice(draft);
    select.addEventListener("change", () => {
      draft.name = select.value;
      warning.hidden = !draftOffice(draft);
    });
    fields.append(el("label", {}, c.usbPick, select), warning);
  }
  const where = () => (draft.type === "network" ? `${draft.host}:${draft.port}` : draft.name);
  const ready = draftReady(draft);
  const actions = el("div", { class: "row" },
    button(busy ? c.checking : c.check, () => void run(async () => {
      try {
        const status = await bridge.checkPrinter(printerOf(draft));
        message = status === "OFFLINE" ? { text: fill(c.notFound, { where: where() }), kind: "error" } : { text: fill(c.found, { status: c.printerStatus[status] ?? status }), kind: "ok" };
      } catch (error) {
        message = { text: errorText(error), kind: "error" };
      }
    }), "btn secondary", busy || !ready),
    button(busy ? c.printing : c.testPrint, () => void run(async () => {
      if (!officeOk(draft)) return;
      try {
        const result = await bridge.testPrint(printerOf(draft), slot);
        if (result?.saved) stayOn(slot);
        message = { text: printedText(slot, Boolean(result?.saved)), kind: "ok" };
      } catch (error) {
        message = { text: fill(c.printFailed, { error: errorText(error) }), kind: "error" };
      }
    }), "btn secondary", busy || !ready),
  );
  const gated = [...actions.querySelectorAll("button"), ...gatedExtra];
  const refresh = () => gated.forEach((b) => (b.disabled = busy || !draftReady(draft)));
  fields.addEventListener("input", refresh);
  fields.addEventListener("change", refresh);
  refresh();
  return el("div", { class: "fields" }, type, fields, actions);
}

function stepLine(n: number, wizard: boolean): HTMLElement | null {
  return wizard ? el("p", { class: "steps", text: fill(t().step, { n }) }) : null;
}

function pairView(): HTMLElement {
  const c = t();
  const code = el("input", { class: "code", maxlength: "9", placeholder: "ABCD-EFGH", autocomplete: "off", spellcheck: "false", "aria-label": c.code, value: pairDraft.code });
  const name = el("input", { maxlength: "80", value: pairDraft.name || c.nameDefault, "aria-label": c.name });
  code.addEventListener("input", () => (pairDraft.code = code.value));
  name.addEventListener("input", () => (pairDraft.name = name.value));
  const submit = button(busy ? c.pairing : c.pair, () => void run(async () => {
    message = null;
    try {
      await bridge.pair(code.value, name.value);
    } catch (error) {
      message = { text: /PAIRING_CODE_INVALID|HTTP_4/.test(errorText(error)) ? c.pairFailed : c.netFailed, kind: "error" };
    }
  }), "btn", busy);
  return el("section", { class: "card" },
    el("p", { class: "steps", text: fill(c.step, { n: 1 }) }),
    el("h1", { text: c.pairTitle }),
    el("p", { class: "muted", text: c.pairBody }),
    el("label", {}, c.code, code),
    el("label", {}, c.name, name),
    messageView(),
    el("div", { class: "row" }, submit),
  );
}

/** Step 2: the kitchen slot, on or off, and its printer. */
function kitchenView(s: AppState, wizard: boolean): HTMLElement {
  const c = t();
  const toggle = el("input", { type: "checkbox", role: "switch", "aria-describedby": "kitchen-hint" });
  toggle.checked = kitchenOn;
  toggle.addEventListener("change", () => {
    kitchenOn = toggle.checked;
    message = null;
    render();
  });
  const afterSave = () => {
    message = null;
    editing = wizard ? "receipt" : null;
    receiptWizard = wizard;
    // First setup: most restaurants have one printer, so suggest it for receipts too.
    receiptMode = wizard ? (kitchenOn ? "same" : "other") : (state?.receipt.mode ?? "none");
  };
  const save = button(kitchenOn ? c.save : c.next, () => void run(async () => {
    if (kitchenOn && !officeOk(kitchenDraft)) return;
    if (kitchenOn) {
      await bridge.setPrinter(printerOf(kitchenDraft));
      if (!s.printsKitchen) await bridge.setKitchen(true);
    } else if (s.printsKitchen) {
      await bridge.setKitchen(false);
    }
    afterSave();
  }), "btn", busy);
  const cancel = !wizard ? button(c.cancel, () => { editing = null; message = null; render(); }, "btn secondary") : null;
  return el("section", { class: "card" },
    stepLine(2, wizard),
    el("h1", { text: c.printerTitle }),
    s.branchName ? el("p", { class: "muted", text: fill(notPrinting(s) ? c.connectedNotPrinting : c.connected, { branch: s.branchName }) }) : null,
    el("label", { class: "switch" }, toggle, el("span", { text: c.printsKitchen })),
    el("p", { class: "muted", id: "kitchen-hint", text: c.printsKitchenHint }),
    kitchenOn ? printerForm(kitchenDraft, "kitchen", [save]) : el("p", { text: c.kitchenOffBody }),
    messageView(),
    el("div", { class: "row" }, save, cancel),
  );
}

/** Step 3: the receipt slot: None / Same as kitchen printer / Another printer, and the receipt language. */
function receiptView(s: AppState, wizard: boolean): HTMLElement {
  const c = t();
  const kitchenUsable = s.printsKitchen && Boolean(s.printer);
  if (receiptMode === "same" && !kitchenUsable) receiptMode = "other";
  const options: { value: ReceiptMode; text: string }[] = [
    { value: "none", text: c.receiptNone },
    ...(kitchenUsable ? [{ value: "same" as const, text: c.receiptSame }] : []),
    { value: "other", text: c.receiptOther },
  ];
  const choice = seg(c.receiptTitle, options, receiptMode, (mode) => {
    receiptMode = mode;
    message = null;
    render();
  });
  const nothing = receiptMode === "none" && !s.printsKitchen;
  const save = button(c.receiptSave, () => void run(async () => {
    if (receiptMode === "other" && !officeOk(receiptDraft)) return;
    const setting: ReceiptSetting = receiptMode === "other" ? { mode: "other", printer: printerOf(receiptDraft) } : { mode: receiptMode === "same" ? "same" : "none" };
    await bridge.setReceipt(setting);
    if (receiptLocale !== s.receiptLocale) await bridge.setReceiptLocale(receiptLocale);
    editing = null;
    receiptWizard = false;
    message = null;
  }), "btn", busy || nothing);

  const language = el("select", { "aria-label": c.receiptLanguage });
  for (const [value, text] of [["auto", c.receiptLanguageAuto], ["ar", "العربية"], ["en", "English"]] as const) {
    const option = el("option", { value, text });
    if (value === receiptLocale) option.selected = true;
    language.append(option);
  }
  language.addEventListener("change", () => (receiptLocale = language.value as ReceiptLocale));

  let detail: HTMLElement;
  if (receiptMode === "other") detail = printerForm(receiptDraft, "receipt", [save]);
  else if (receiptMode === "same") {
    detail = el("div", { class: "fields" },
      el("p", { class: "muted", text: c.receiptSameHint }),
      el("div", { class: "row" }, button(busy ? c.printing : c.testPrint, () => void run(async () => {
        try {
          const result = await bridge.testPrint(s.printer ?? undefined, "receipt");
          if (result?.saved) {
            stayOn("receipt");
            receiptMode = "same";
          }
          message = { text: printedText("receipt", Boolean(result?.saved)), kind: "ok" };
        } catch (error) {
          message = { text: fill(c.printFailed, { error: errorText(error) }), kind: "error" };
        }
      }), "btn secondary", busy)),
    );
  } else detail = el("p", { class: nothing ? "error" : "muted", text: nothing ? c.receiptNeeded : c.receiptNoneHint });

  const back = wizard || nothing
    ? button(c.back, () => { editing = "kitchen"; kitchenOn = s.printsKitchen || nothing; kitchenDraft = draftOf(s.printer); message = null; render(); }, "btn secondary")
    : button(c.cancel, () => { editing = null; message = null; render(); }, "btn secondary");
  return el("section", { class: "card" },
    stepLine(3, wizard),
    el("h1", { text: c.receiptTitle }),
    el("p", { class: "muted", text: c.receiptBody }),
    choice,
    detail,
    receiptMode !== "none" ? el("label", {}, c.receiptLanguage, language) : null,
    messageView(),
    el("div", { class: "row" }, save, back),
  );
}

function kitchenCard(s: AppState): HTMLElement {
  const c = t();
  const openKitchen = () => {
    editing = "kitchen";
    kitchenOn = s.printsKitchen;
    kitchenDraft = draftOf(s.printer);
    message = null;
    render();
  };
  if (!s.printsKitchen) {
    return el("section", { class: "card" },
      el("h2", { text: c.statusTitle }),
      el("p", { class: "muted", text: c.kitchenOff }),
      el("div", { class: "row" }, button(c.change, openKitchen, "btn secondary")),
    );
  }
  const loop = s.loop;
  const phase = loop?.phase ?? "starting";
  const printerStatus = loop?.printerStatus ?? "UNKNOWN";
  const problem = BAD.includes(printerStatus);
  const tone = phase === "running" && !problem ? (printerStatus === "PAPER_LOW" ? "warn" : "ok") : phase === "starting" ? "" : "bad";
  const title = phase === "running" && problem ? c.printerStatus[printerStatus] : (c.phase[phase] ?? phase);
  const actions = el("div", { class: "row" });
  if (phase === "blocked" || phase === "lost") actions.append(button(c.takeOver, () => void run(() => bridge.takeOver())));
  actions.append(
    button(c.testPrint, () => void run(async () => {
      try {
        await bridge.testPrint(undefined, "kitchen");
        message = { text: c.printed, kind: "ok" };
      } catch (error) {
        message = { text: fill(c.printFailed, { error: errorText(error) }), kind: "error" };
      }
    }), "btn secondary", busy),
    button(c.changePrinter, openKitchen, "btn secondary"),
  );
  return el("section", { class: "card" },
    el("h2", { text: c.statusTitle }),
    el("div", { class: "status" }, el("span", { class: `dot ${tone}`, "aria-hidden": "true" }), el("span", { text: title })),
    el("p", { class: "muted", text: phase === "running" && problem ? c.statusHint[printerStatus] : (c.hint[phase] ?? "") }),
    s.printerOffice ? el("p", { class: "warning", role: "status", text: c.officeSaved }) : null,
    el("dl", { class: "facts" },
      el("dt", { text: c.printer }), el("dd", { class: "ltr", text: s.printerLabel ?? "-" }),
      el("dt", { text: c.printerState }), el("dd", { text: c.printerStatus[printerStatus] ?? printerStatus }),
      el("dt", { text: c.printedCount }), el("dd", { text: String(loop?.printedCount ?? 0) }),
      el("dt", { text: c.waiting }), el("dd", { text: String(loop?.waiting ?? 0) }),
      el("dt", { text: c.last }), el("dd", { class: "ltr", text: loop?.lastPrinted ? new Date(loop.lastPrinted.at).toLocaleTimeString() : "-" }),
    ),
    actions,
  );
}

function receiptCard(s: AppState): HTMLElement {
  const c = t();
  const openReceipt = () => {
    editing = "receipt";
    receiptMode = s.receipt.mode === "none" ? (s.printsKitchen && s.printer ? "same" : "other") : s.receipt.mode;
    receiptDraft = draftOf(s.receipt.mode === "other" ? s.receipt.printer : null);
    receiptLocale = s.receiptLocale;
    message = null;
    render();
  };
  if (s.receipt.mode === "none") {
    return el("section", { class: "card" },
      el("h2", { text: c.receiptTitle }),
      el("p", { class: "muted", text: c.noReceipt }),
      el("div", { class: "row" }, button(c.addReceipt, openReceipt, "btn secondary")),
    );
  }
  const slips = s.slips;
  const phase = slips?.phase ?? "running";
  const status = s.receiptStatus ?? "UNKNOWN";
  const problem = BAD.includes(status);
  const tone = phase === "running" && !problem ? (status === "PAPER_LOW" ? "warn" : "ok") : "bad";
  const title = phase === "running" && problem ? c.printerStatus[status] : (c.receiptPhase[phase] ?? phase);
  const languages: Record<ReceiptLocale, string> = { auto: c.receiptLanguageAuto, ar: "العربية", en: "English" };
  return el("section", { class: "card" },
    el("h2", { text: c.receiptTitle }),
    el("div", { class: "status" }, el("span", { class: `dot ${tone}`, "aria-hidden": "true" }), el("span", { text: title })),
    el("p", { class: "muted", text: phase === "running" && problem ? c.statusHint[status] : (c.receiptHint[phase] ?? "") }),
    s.receiptOffice && s.receipt.mode === "other" ? el("p", { class: "warning", role: "status", text: c.officeSaved }) : null,
    el("dl", { class: "facts" },
      el("dt", { text: c.printer }), s.receipt.mode === "same" ? el("dd", { text: c.receiptSame }) : el("dd", { class: "ltr", text: s.receiptLabel ?? "-" }),
      el("dt", { text: c.printerState }), el("dd", { text: c.printerStatus[status] ?? status }),
      el("dt", { text: c.printedCount }), el("dd", { text: String(slips?.printedCount ?? 0) }),
      el("dt", { text: c.waiting }), el("dd", { text: String(slips?.waiting ?? 0) }),
      el("dt", { text: c.lastReceipt }), el("dd", { class: "ltr", text: slips?.lastPrinted ? new Date(slips.lastPrinted.at).toLocaleTimeString() : "-" }),
      el("dt", { text: c.receiptLanguage }), el("dd", { text: languages[s.receiptLocale] }),
    ),
    el("div", { class: "row" },
      button(c.testPrint, () => void run(async () => {
        try {
          await bridge.testPrint(undefined, "receipt");
          message = { text: c.receiptPrinted, kind: "ok" };
        } catch (error) {
          message = { text: fill(c.printFailed, { error: errorText(error) }), kind: "error" };
        }
      }), "btn secondary", busy),
      button(c.change, openReceipt, "btn secondary"),
    ),
  );
}

function statusView(s: AppState): HTMLElement {
  const c = t();
  const unpaired = s.unpaired || s.loop?.phase === "unpaired";
  const top = unpaired
    ? el("section", { class: "card" },
        el("div", { class: "status" }, el("span", { class: "dot bad", "aria-hidden": "true" }), el("span", { text: c.phase.unpaired })),
        el("p", { class: "muted", text: c.hint.unpaired }),
        el("div", { class: "row" }, button(c.reconnect, () => void run(() => bridge.forgetPairing()))),
      )
    : el("p", { class: "muted", text: s.branchName ? fill(c.connected, { branch: s.branchName }) : "" });
  return el("div", { style: "display:grid;gap:16px" },
    top,
    ...(unpaired ? [] : [kitchenCard(s), receiptCard(s)]),
    messageView() ?? "",
    el("div", { class: "row spread" },
      button(c.diagnostics, () => void bridge.copyDiagnostics().then(() => { message = { text: c.copied, kind: "ok" }; render(); }), "link"),
      button(c.forget, () => {
        if (window.confirm(c.forgetConfirm)) void run(() => bridge.forgetPairing());
      }, "link"),
    ),
  );
}

/** Paired, but nothing saved to print on: the app doesn't check in, so Qwicoo sees it as not connected. */
function notPrinting(s: AppState): boolean {
  return !s.printer && s.receipt.mode === "none";
}

/** Kitchen slot on without a printer, or nothing to print at all. */
function needsKitchen(s: AppState): boolean {
  return s.printsKitchen && !s.printer;
}

function view(s: AppState): HTMLElement {
  if (!s.paired) return pairView();
  if (editing === "kitchen") return kitchenView(s, receiptWizard || (!s.printer && s.printsKitchen));
  if (editing === "receipt") return receiptView(s, receiptWizard);
  if (needsKitchen(s)) return kitchenView(s, true);
  if (!s.printsKitchen && s.receipt.mode === "none") return receiptView(s, true);
  return statusView(s);
}

function render(): void {
  if (!state) return;
  const c = t();
  document.documentElement.lang = state.locale;
  document.documentElement.dir = state.locale === "ar" ? "rtl" : "ltr";
  (document.getElementById("lang") as HTMLButtonElement).textContent = c.lang;
  (document.getElementById("version") as HTMLElement).textContent = fill(c.version, { v: state.version });
  const main = document.getElementById("view") as HTMLElement;
  const focused = document.activeElement;
  // Don't wipe what someone is typing; the next render happens after they act.
  if (focused instanceof HTMLInputElement && focused.type !== "checkbox") return;
  main.replaceChildren(view(state));
}

document.getElementById("lang")?.addEventListener("click", () => {
  if (!state) return;
  void bridge.setLocale(state.locale === "ar" ? "en" : "ar");
});

bridge.onState((next) => {
  const wasPaired = state?.paired;
  state = next;
  if (next.paired && !wasPaired) {
    message = null;
    kitchenOn = next.printsKitchen;
    receiptMode = next.receipt.mode;
    receiptLocale = next.receiptLocale;
  }
  render();
});

void bridge.usbPrinters().then((list) => {
  usbList = list;
  render();
}).catch(() => undefined);

void bridge.state().then((s) => {
  state = s;
  kitchenOn = s.printsKitchen;
  kitchenDraft = draftOf(s.printer);
  receiptMode = s.receipt.mode;
  receiptDraft = draftOf(s.receipt.mode === "other" ? s.receipt.printer : null);
  receiptLocale = s.receiptLocale;
  render();
});
