/**
 * The facts the PDF's cover statement and its Tables 1 and 2 state: when and
 * what was assessed, for whom, how, what was left out, and who signed off.
 *
 * They live in `a11y-audit/report-info.json`, which testers fill in by hand.
 * The PDF isn't built until every field is filled in, so a blank never prints
 * in a statement the client or a lawyer will rely on.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export interface Person {
  name: string;
  role: string;
  /** YYYY-MM-DD */
  date: string;
}

export interface Setup {
  /** "macOS 15.2", "Windows 11", "iOS 18.1 (iPhone 15)" */
  platform: string;
  /** "Chrome 131", "Safari 18" */
  browser: string;
  /**
   * With its version: "NVDA 2024.4", "JAWS 2025". VoiceOver, TalkBack and Narrator are
   * versioned by the OS, so give the OS version in `platform`. "Keyboard only" and
   * "None (automated)" need no version.
   */
  assistiveTech: string;
}

/** The kinds of content usually left out of a web assessment. */
export const EXCLUSION_TYPES = {
  pdf: "PDF",
  video: "Video",
  "third-party": "Third-party widget",
  "native-app": "Native mobile app",
  legacy: "Legacy page",
  "feature-flag": "Feature flag off",
  other: "Other",
} as const;
export type ExclusionType = keyof typeof EXCLUSION_TYPES;

export interface Exclusion {
  /** "Visit-summary PDFs", "Stripe payment widget", "iOS and Android apps", "Legacy admin pages" */
  item: string;
  type: ExclusionType;
  reason: string;
  /**
   * What it means for the workflows that were tested: "None: not part of any
   * tested workflow", or "Book an appointment: the confirmation PDF (step 5)
   * wasn't tested".
   */
  effect: string;
  /**
   * Checklist screens this exclusion covers, as their headings in checklist.md
   * ("/app/grid"). They're left out of the scope, their checks and scan findings
   * aren't counted, and they're listed here as untested, not as Blocked.
   */
  screens?: string[];
}

export interface ReportInfo {
  /** Who did the assessment, as the cover statement names them. */
  organization: string;
  /**
   * Set when the product assessed is built by a company that also operates the
   * organization: `{ product: "BScheduler", developer: "BLUE TREAD L.L.C." }`. The PDF
   * then says "internal validation" (never "audit") and carries the approved
   * disclosure. `false` for a client's product. Must be set explicitly either way.
   */
  internal: { product: string; developer: string } | false;
  /** YYYY-MM-DD, inclusive. */
  dates: { start: string; end: string };
  /** The exact version and build tested: "BScheduler 4.12.0 (build 2291)". */
  build: string;
  /** Where it was tested: "staging, https://staging.example.com". */
  environment: string;
  /** User roles tested: "Patient", "Front-desk staff". */
  roles: string[];
  /** Languages tested: "English (US)". */
  languages: string[];
  /** Workflows tested end to end: "Book an appointment". */
  workflows: string[];
  /** Each browser + assistive technology combination used. */
  setups: Setup[];
  /** Manual methods beyond the ones the toolkit records (checklist review, scripted VoiceOver runs). */
  manualMethods?: string[];
  /**
   * Generated test records only, never real patient or customer data. `accounts`
   * are the test accounts used; `allow` lists other generated values (emails,
   * "@domain", phone numbers) the personal-data check should accept.
   */
  testData: { generatedOnly: true; accounts: string[]; allow?: string[] };
  /** What was left out. Use [] only when nothing was excluded. */
  exclusions: Exclusion[];
  preparedBy: Person;
  /** The second reviewer: a different person who reviewed and approved the report. */
  reviewedBy: Person;
}

export const REPORT_INFO_FILE = "report-info.json";

export function reportInfoPath(auditDir: string): string {
  return join(auditDir, REPORT_INFO_FILE);
}

/** A blank file to fill in. Every placeholder is empty, so an untouched template never passes validation. */
export function reportInfoTemplate(): Omit<ReportInfo, "internal" | "testData" | "exclusions"> & {
  internal: null;
  testData: { generatedOnly: null; accounts: string[]; allow: string[] };
  exclusions: Array<Omit<Exclusion, "type"> & { type: string }>;
} {
  const person = { name: "", role: "", date: "" };
  return {
    organization: "AllScreens Accessibility",
    internal: null,
    dates: { start: "", end: "" },
    build: "",
    environment: "",
    roles: [""],
    languages: [""],
    workflows: [""],
    setups: [{ platform: "", browser: "", assistiveTech: "" }],
    manualMethods: [],
    testData: { generatedOnly: null, accounts: [""], allow: [] },
    exclusions: [{ item: "", type: "", reason: "", effect: "" }],
    preparedBy: person,
    reviewedBy: { ...person },
  };
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const VERSIONED = /\d/;
/** Screen readers built into the OS: their version is the OS version. */
const OS_AT = /voiceover|talkback|narrator|orca/i;
const NO_AT = /^(keyboard only|none\b)/i;
const validDate = (d: unknown): d is string => typeof d === "string" && DATE.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`));
const filled = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";

/** Every problem that keeps the report from being built, in plain words. Empty when the file is complete. */
export function reportInfoProblems(raw: unknown): string[] {
  const p: string[] = [];
  if (!raw || typeof raw !== "object") return ["The file isn't a JSON object."];
  const info = raw as Partial<ReportInfo>;
  const text = (v: unknown, name: string) => {
    if (!filled(v)) p.push(`${name} is blank.`);
  };
  const list = (v: unknown, name: string) => {
    if (!Array.isArray(v) || v.length === 0) p.push(`${name} needs at least one entry.`);
    else if (!v.every(filled)) p.push(`${name} has a blank entry.`);
  };
  const person = (v: unknown, name: string) => {
    const x = (v ?? {}) as Partial<Person>;
    text(x.name, `${name}.name`);
    text(x.role, `${name}.role`);
    if (!validDate(x.date)) p.push(`${name}.date must be a date like 2026-12-11.`);
  };

  text(info.organization, "organization");
  const internal = info.internal as unknown;
  if (internal !== false && !(internal && typeof internal === "object"))
    p.push('internal must be set: { "product": "<name>", "developer": "<legal name of the company that builds it>" } if that company also operates the organization, or false if not.');
  else if (internal) {
    text((internal as { product?: unknown }).product, "internal.product");
    text((internal as { developer?: unknown }).developer, "internal.developer");
  }
  const start = info.dates?.start;
  const end = info.dates?.end;
  if (!validDate(start)) p.push("dates.start must be a date like 2026-12-01.");
  if (!validDate(end)) p.push("dates.end must be a date like 2026-12-11.");
  if (validDate(start) && validDate(end) && start > end) p.push("dates.start is after dates.end.");
  text(info.build, "build");
  text(info.environment, "environment");
  list(info.roles, "roles");
  list(info.languages, "languages");
  list(info.workflows, "workflows");
  if (!Array.isArray(info.setups) || info.setups.length === 0) p.push("setups needs at least one browser + assistive technology combination.");
  else if (!info.setups.every((s) => filled(s?.platform) && filled(s?.browser) && filled(s?.assistiveTech)))
    p.push("setups has an entry with a blank platform, browser or assistiveTech.");
  else
    info.setups.forEach((s, i) => {
      const name = `setups[${i}] (${s.browser.trim()} + ${s.assistiveTech.trim()})`;
      if (!VERSIONED.test(s.browser)) p.push(`${name}: browser needs its version, like "Chrome 131".`);
      if (NO_AT.test(s.assistiveTech.trim())) return;
      if (OS_AT.test(s.assistiveTech)) {
        if (!VERSIONED.test(s.platform)) p.push(`${name}: ${s.assistiveTech.trim()} is versioned by the OS, so platform needs its version, like "macOS 15.2".`);
      } else if (!VERSIONED.test(s.assistiveTech)) p.push(`${name}: assistiveTech needs its version, like "NVDA 2024.4".`);
    });
  if (info.manualMethods !== undefined && (!Array.isArray(info.manualMethods) || !info.manualMethods.every(filled))) p.push("manualMethods has a blank entry.");
  const td = info.testData as Partial<ReportInfo["testData"]> | undefined;
  if (td?.generatedOnly !== true)
    p.push("testData.generatedOnly must be true: audits use generated test records only. If real patient or customer data was used, stop and talk to legal before building the report.");
  list(td?.accounts, "testData.accounts");
  if (td?.allow !== undefined && (!Array.isArray(td.allow) || !td.allow.every(filled))) p.push("testData.allow has a blank entry.");
  if (!Array.isArray(info.exclusions)) p.push("exclusions must be a list (use [] if nothing was excluded).");
  else
    info.exclusions.forEach((x, i) => {
      const name = `exclusions[${i}]${filled(x?.item) ? ` (${x.item.trim()})` : ""}`;
      const blank = (["item", "reason", "effect"] as const).filter((k) => !filled(x?.[k]));
      if (blank.length) p.push(`${name} needs ${blank.join(", ")}${blank.includes("effect") ? ': say how it affects the tested workflows, or "None: not part of any tested workflow"' : ""}.`);
      if (!Object.hasOwn(EXCLUSION_TYPES, x?.type ?? "")) p.push(`${name} type must be one of: ${Object.keys(EXCLUSION_TYPES).join(", ")}.`);
      if (x?.screens !== undefined && (!Array.isArray(x.screens) || !x.screens.every(filled))) p.push(`${name} screens must be a list of checklist screen headings, like "/app/grid".`);
    });
  person(info.preparedBy, "preparedBy");
  {
    if (info.reviewedBy === undefined) p.push("reviewedBy is required: a second reviewer, different from preparedBy, must review and approve the report.");
    else {
      person(info.reviewedBy, "reviewedBy");
      if (filled(info.reviewedBy.name) && filled(info.preparedBy?.name) && info.reviewedBy.name.trim().toLowerCase() === info.preparedBy.name.trim().toLowerCase())
        p.push("reviewedBy must be a different person from preparedBy.");
      if (validDate(info.reviewedBy.date) && validDate(end) && info.reviewedBy.date < end) p.push("reviewedBy.date is before the assessment ended (dates.end).");
    }
  }
  return p;
}

export type LoadedReportInfo = { info: ReportInfo; problems: [] } | { info?: undefined; problems: string[]; created?: string };

/**
 * Read and check `report-info.json`. When it doesn't exist, write the blank
 * template (so testers have something to fill in) and report it as incomplete.
 */
export function loadReportInfo(auditDir: string): LoadedReportInfo {
  const path = reportInfoPath(auditDir);
  if (!existsSync(path)) {
    writeFileSync(path, JSON.stringify(reportInfoTemplate(), null, 2) + "\n", "utf8");
    return { problems: ["The file was just created. Fill in every field."], created: path };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, "utf8"));
  } catch (err) {
    return { problems: [`It isn't valid JSON: ${err instanceof Error ? err.message : String(err)}`] };
  }
  const problems = reportInfoProblems(raw);
  return problems.length ? { problems } : { info: raw as ReportInfo, problems: [] };
}
