/**
 * Ask for the PDF's report details (a11y-audit/report-info.json) instead of making
 * testers write the JSON by hand. Only blank or invalid fields are asked, each with
 * a suggested answer from what the toolkit already knows: the audit session (dates,
 * site, tools that ran), this Mac (macOS and Chrome versions) and git (your name).
 * Saved after every section, so Ctrl+C keeps what was answered.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { EXCLUSION_TYPES, reportInfoPath, reportInfoProblems, reportInfoTemplate, type Exclusion, type ExclusionType, type Setup } from "../pdf/report-info.js";
import type { Prompter } from "./prompts.js";
import type { AuditSession } from "./session.js";

/** Facts about the tester's machine, used as suggested answers. Tests pass their own. */
export interface MachineGuesses {
  /** "macOS 26.6.2" */
  platform?: string;
  /** "Google Chrome 131.0.6778.86" */
  browser?: string;
  /** git config user.name */
  name?: string;
  /** YYYY-MM-DD */
  today: string;
}

const run = (cmd: string, args: string[]): string | undefined => {
  try {
    return execFileSync(cmd, args, { encoding: "utf8", timeout: 3000, stdio: ["ignore", "pipe", "ignore"] }).trim() || undefined;
  } catch {
    return undefined;
  }
};

export function guessMachine(): MachineGuesses {
  const mac = process.platform === "darwin";
  const macos = mac ? run("sw_vers", ["-productVersion"]) : undefined;
  const chrome = mac ? run("defaults", ["read", "/Applications/Google Chrome.app/Contents/Info", "CFBundleShortVersionString"]) : undefined;
  const name = run("git", ["config", "user.name"]);
  return {
    ...(macos ? { platform: `macOS ${macos}` } : {}),
    ...(chrome ? { browser: `Google Chrome ${chrome}` } : {}),
    ...(name ? { name } : {}),
    today: localDate(new Date()),
  };
}

const localDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (v: string) => DATE.test(v.trim()) && !Number.isNaN(Date.parse(`${v.trim()}T00:00:00Z`));
const dateCheck = (v: string) => (isDate(v) ? true : "Use a date like 2026-12-15");
const filled = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
const filledList = (v: unknown): v is string[] => Array.isArray(v) && v.length > 0 && v.every(filled);
const OS_AT = /voiceover|talkback|narrator|orca/i;
const NO_AT = /^(keyboard only|none\b)/i;

type Raw = Record<string, any>;

/**
 * Ask for the report details that are missing (or, with `all`, every one, current values
 * as the defaults) and save them to report-info.json. Returns the problems still left
 * (empty when the PDF can be built).
 */
export async function askReportInfo(
  deps: { prompter: Prompter; out: (text: string) => void },
  auditDir: string,
  session: AuditSession,
  opts: { all?: boolean; machine?: MachineGuesses } = {},
): Promise<string[]> {
  const { prompter: p, out } = deps;
  const path = reportInfoPath(auditDir);
  let raw: Raw;
  try {
    raw = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : reportInfoTemplate();
  } catch (err) {
    return [`${path} isn't valid JSON (${err instanceof Error ? err.message : String(err)}). Fix or delete it, then try again.`];
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) raw = reportInfoTemplate();
  const m = opts.machine ?? guessMachine();
  const save = () => writeFileSync(path, JSON.stringify(raw, null, 2) + "\n", "utf8");
  const problems = reportInfoProblems(raw);
  const need = (...fields: string[]) => opts.all || problems.some((x) => fields.some((f) => x.startsWith(f)));
  const ask = async (message: string, current: unknown, fallback?: string, validate?: (v: string) => true | string) => {
    const def = filled(current) ? current : fallback;
    return (await p.input(message, { ...(def ? { default: def } : {}), required: true, ...(validate ? { validate } : {}) })).trim();
  };
  const askList = async (message: string, current: unknown, fallback: string[] = []) => {
    const def = (filledList(current) ? current : fallback).join("; ");
    const answer = await p.input(`${message} (separate with ;):`, { ...(def ? { default: def } : {}), required: true });
    return answer.split(/\s*;\s*/).map((s) => s.trim()).filter(Boolean);
  };

  const web = session.project.targets.includes("web");
  const tools = new Set(session.automated.map((r) => r.tool));
  const firstUrl = session.project.urls?.[0];
  const origin = firstUrl ? (() => { try { return new URL(firstUrl).origin; } catch { return undefined; } })() : undefined;
  const ranDates = session.automated.map((r) => localDate(new Date(r.ranAt))).sort();
  const product = (raw.internal && typeof raw.internal === "object" && filled(raw.internal.product) ? raw.internal.product : undefined) ?? session.project.name;

  if (!problems.length && !opts.all) return [];
  out("The PDF's cover statement and Tables 1 and 2 need these details. Answers are saved to report-info.json as you go.");

  // ── Who and what ──
  if (need("organization")) raw.organization = await ask("Organization doing the assessment:", raw.organization, "AllScreens Accessibility");
  if (need("internal")) {
    const internal = await p.confirm(
      `Is ${product} built by a company that also operates ${raw.organization}? (The PDF then says "internal validation", not "audit".)`,
      { default: !!(raw.internal && typeof raw.internal === "object") },
    );
    raw.internal = internal
      ? {
          product: await ask("Product name, as the PDF should name it:", raw.internal?.product, session.project.name),
          developer: await ask("Legal name of the company that builds it:", raw.internal?.developer),
        }
      : false;
  }
  save();

  // ── When, which build, where ──
  if (need("dates")) {
    const start = await ask("First day of testing (YYYY-MM-DD):", raw.dates?.start, ranDates[0] ?? localDate(new Date(session.createdAt)), dateCheck);
    const end = await ask("Last day of testing (YYYY-MM-DD):", raw.dates?.end, m.today, (v) => (dateCheck(v) === true ? (v.trim() < start ? "That's before the first day" : true) : dateCheck(v)));
    raw.dates = { start, end };
  }
  if (need("build")) raw.build = await ask("Exact version and build tested:", raw.build, web ? `Live site as tested on ${raw.dates?.end ?? m.today}` : undefined);
  if (need("environment")) raw.environment = await ask("Environment tested:", raw.environment, origin ? `production, ${origin}` : undefined);
  save();

  // ── Table 1: scope ──
  if (need("roles")) raw.roles = await askList("User roles tested", raw.roles, web && !session.project.signIn ? ["Visitor (no sign-in)"] : []);
  if (need("languages")) raw.languages = await askList("Languages tested", raw.languages, ["English (US)"]);
  if (need("workflows")) raw.workflows = await askList("Workflows tested end to end", raw.workflows);
  save();

  // ── Table 2: conditions ──
  if (need("setups")) {
    out("Each browser + assistive technology combination used for manual testing, with versions.");
    const before: Setup[] = Array.isArray(raw.setups) ? raw.setups : [];
    const at = tools.has("voiceover") ? (tools.has("keyboard") ? "Keyboard, VoiceOver" : "VoiceOver") : tools.has("keyboard") ? "Keyboard only" : "";
    const setups: Setup[] = [];
    for (let i = 0; ; i++) {
      const prev = before[i] ?? ({} as Partial<Setup>);
      const platform = await ask(`Setup ${i + 1}: platform and version (ex: macOS 15.2, iOS 18.1 (iPhone 15)):`, prev.platform, web ? m.platform : undefined);
      const browser = await ask(`Setup ${i + 1}: browser and version (ex: Chrome 131):`, prev.browser, web ? m.browser : undefined, (v) => (/\d/.test(v) ? true : 'Add the version, like "Chrome 131"'));
      const assistiveTech = await ask(`Setup ${i + 1}: assistive technology (ex: VoiceOver, NVDA 2024.4, Keyboard only):`, prev.assistiveTech, at || undefined, (v) => {
        if (NO_AT.test(v.trim()) || /\d/.test(v)) return true;
        if (OS_AT.test(v)) return /\d/.test(platform) ? true : `${v.trim()} is versioned by the OS: add the version to the platform`;
        return 'Add the version, like "NVDA 2024.4" ("Keyboard only" needs none; VoiceOver, TalkBack and Narrator go by the OS version)';
      });
      setups.push({ platform, browser, assistiveTech });
      if (!(await p.confirm("Add another browser + assistive technology combination?", { default: i + 1 < before.length }))) break;
    }
    raw.setups = setups;
  }
  if (need("testData")) {
    const generated = await p.confirm("Was testing done with generated test records only (no real patient or customer data)?", { default: true });
    if (!generated) {
      save();
      out("The report can't be built with real personal data. Stop and talk to legal before going further.");
      return reportInfoProblems(raw);
    }
    const allow = Array.isArray(raw.testData?.allow) ? raw.testData.allow.filter(filled) : [];
    raw.testData = { generatedOnly: true, accounts: await askList("Test accounts used", raw.testData?.accounts, [session.project.signIn ? session.project.signIn : "None (no sign-in)"]), allow };
  }
  save();

  if (need("exclusions")) {
    const complete = (x: Partial<Exclusion>) => filled(x?.item) && filled(x?.reason) && filled(x?.effect) && Object.hasOwn(EXCLUSION_TYPES, x?.type ?? "");
    const before: Partial<Exclusion>[] = Array.isArray(raw.exclusions) ? raw.exclusions : [];
    const kept = before.filter(complete) as Exclusion[];
    if (kept.length) out(`Left out of scope so far: ${kept.map((x) => x.item).join("; ")}.`);
    const exclusions: Exclusion[] = [...kept];
    // Half-filled entries are asked again; untouched template entries are dropped.
    const partial = before.filter((x) => !complete(x) && (filled(x?.item) || filled(x?.reason) || filled(x?.effect)));
    let next = partial.shift();
    const question = kept.length ? "Anything else left out of scope?" : "Was anything left out of scope (PDFs, videos, third-party widgets, other sites, legacy pages)?";
    while (next || (await p.confirm(exclusions.length > kept.length ? "Anything else left out of scope?" : question, { default: false }))) {
      const x = next ?? {};
      const item = await ask("What was left out:", x.item);
      const type = await p.select<ExclusionType>(
        "What kind of content is it?",
        Object.entries(EXCLUSION_TYPES).map(([value, name]) => ({ name, value: value as ExclusionType })),
        { default: Object.hasOwn(EXCLUSION_TYPES, x.type ?? "") ? (x.type as ExclusionType) : "other" },
      );
      const reason = await ask("Why it was left out:", x.reason);
      const effect = await ask("Effect on the tested workflows:", x.effect, "None: not part of any tested workflow");
      exclusions.push({ item, type, reason, effect, ...(x.screens?.length ? { screens: x.screens } : {}) });
      raw.exclusions = exclusions;
      save();
      next = partial.shift();
    }
    raw.exclusions = exclusions;
  }
  save();

  // ── Sign-off ──
  if (need("preparedBy")) {
    raw.preparedBy = {
      name: await ask("Prepared by (your name):", raw.preparedBy?.name, m.name),
      role: await ask("Your role:", raw.preparedBy?.role),
      date: await ask("Date prepared (YYYY-MM-DD):", raw.preparedBy?.date, m.today, dateCheck),
    };
    save();
  }
  if (need("reviewedBy")) {
    out("A second reviewer, a different person, has to review and approve the report.");
    const preparer = String(raw.preparedBy?.name ?? "").trim().toLowerCase();
    const end = raw.dates?.end;
    raw.reviewedBy = {
      name: await ask("Second reviewer's name:", raw.reviewedBy?.name, undefined, (v) => (v.trim().toLowerCase() === preparer ? "The reviewer must be a different person from the preparer" : true)),
      role: await ask("Second reviewer's role:", raw.reviewedBy?.role),
      date: await ask("Date reviewed (YYYY-MM-DD):", raw.reviewedBy?.date, m.today, (v) =>
        dateCheck(v) === true ? (isDate(end ?? "") && v.trim() < end ? "That's before the last day of testing" : true) : dateCheck(v),
      ),
    };
    save();
  }

  const left = reportInfoProblems(raw);
  out(left.length ? `report-info.json still needs:\n${left.map((x) => `  • ${x}`).join("\n")}` : `✓ Report details saved: ${path}`);
  return left;
}
