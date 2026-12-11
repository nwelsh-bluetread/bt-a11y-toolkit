/**
 * Retesting findings after fixes: an optional part of an audit, started from
 * the `npx bt-a11y` menu.
 *
 * Starting a retest saves a snapshot of the findings as they stand (with their
 * stable IDs) to `a11y-audit/retest.json`, along with the build, date and
 * conditions of the retest. Testers then record each finding as resolved,
 * persisted, untested or blocked. The PDF prints the approved retest sentence
 * and a table of results.
 *
 * It never prints a before/after score unless the scope and the scoring formula
 * are exactly the same as when the findings were snapshotted.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { SCORE_FORMULA } from "../audit.js";
import type { ReportInfo } from "../pdf/report-info.js";
import type { Severity } from "../types.js";

export type RetestResult = "resolved" | "persisted" | "untested" | "blocked";

export const RETEST_LABEL: Record<RetestResult, string> = {
  resolved: "Resolved",
  persisted: "Persisted",
  untested: "Could not be tested: untested",
  blocked: "Could not be tested: blocked",
};

/** One finding as it stood when the retest started. */
export interface RetestFinding {
  id: string;
  title: string;
  severity: Severity;
  wcag: string[];
  pages: string[];
}

export interface Retest {
  /** When the snapshot was taken (ISO). */
  startedAt: string;
  /** YYYY-MM-DD the retest was done. */
  date: string;
  /** The build retested: "BScheduler 4.12.1 (build 2310)". */
  build: string;
  /** Browser, assistive technology and environment used: "Chrome 131 + NVDA 2024.4 on Windows 11, staging". */
  conditions: string;
  /** The findings before the retest. */
  findings: RetestFinding[];
  /** What the retest found for each finding retested, by ID. Findings left out weren't retested. */
  results: Record<string, { result: RetestResult | ""; note?: string }>;
  /** The score, scope and formula the findings were snapshotted under, for the before/after guard. */
  baseline: { score: number; scope: string; formula: string };
}

export const RETEST_FILE = "retest.json";

export function retestPath(auditDir: string): string {
  return join(auditDir, RETEST_FILE);
}

/**
 * What the score depends on: the target level, the pages tested, and (when
 * report-info.json is complete) the roles, languages, workflows, setups and
 * exclusions. Two scores are only compared when these hash the same.
 */
export function scopeFingerprint(scope: { level: string; pages: string[]; info?: ReportInfo }): string {
  const sorted = (list: string[] = []) => [...list].map((s) => s.trim()).sort();
  const i = scope.info;
  const parts = {
    level: scope.level,
    pages: sorted(scope.pages),
    ...(i
      ? {
          roles: sorted(i.roles),
          languages: sorted(i.languages),
          workflows: sorted(i.workflows),
          setups: sorted(i.setups.map((s) => `${s.platform}|${s.browser}|${s.assistiveTech}`)),
          exclusions: sorted(i.exclusions.map((x) => x.item)),
          environment: i.environment.trim(),
        }
      : { info: "missing" }),
  };
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

export function newRetest(opts: {
  findings: RetestFinding[];
  score: number;
  scope: string;
  date: string;
  build: string;
  conditions: string;
  now?: Date;
}): Retest {
  return {
    startedAt: (opts.now ?? new Date()).toISOString(),
    date: opts.date,
    build: opts.build,
    conditions: opts.conditions,
    findings: opts.findings,
    results: {},
    baseline: { score: opts.score, scope: opts.scope, formula: SCORE_FORMULA },
  };
}

export function saveRetest(auditDir: string, retest: Retest): void {
  writeFileSync(retestPath(auditDir), JSON.stringify(retest, null, 2) + "\n", "utf8");
}

const RESULTS = new Set<string>(Object.keys(RETEST_LABEL));
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** What keeps the retest section from being printed. Empty when it's complete. */
export function retestProblems(raw: unknown): string[] {
  if (!raw || typeof raw !== "object") return ["The file isn't a JSON object."];
  const r = raw as Partial<Retest>;
  const p: string[] = [];
  if (typeof r.date !== "string" || !DATE.test(r.date) || Number.isNaN(Date.parse(`${r.date}T00:00:00Z`))) p.push("date must be a date like 2026-12-15.");
  if (typeof r.build !== "string" || !r.build.trim()) p.push("build is blank.");
  if (typeof r.conditions !== "string" || !r.conditions.trim()) p.push("conditions is blank.");
  if (!Array.isArray(r.findings) || r.findings.length === 0) p.push("findings is empty: start the retest again from the menu.");
  const results = r.results && typeof r.results === "object" ? r.results : {};
  const ids = new Set((r.findings ?? []).map((f) => f.id));
  const entries = Object.entries(results);
  if (entries.length === 0) p.push("No finding has a retest result yet.");
  for (const [id, v] of entries) {
    if (!ids.has(id)) p.push(`results.${id} isn't one of the findings in this retest.`);
    else if (!RESULTS.has(v?.result ?? "")) p.push(`results.${id}.result must be resolved, persisted, untested or blocked.`);
  }
  if (!r.baseline || typeof r.baseline.score !== "number") p.push("baseline is missing: start the retest again from the menu.");
  return p;
}

/** The saved retest as it is, finished or not (to continue it). */
export function readRetest(auditDir: string): Retest | undefined {
  try {
    const raw = JSON.parse(readFileSync(retestPath(auditDir), "utf8")) as Retest;
    return raw && typeof raw === "object" && Array.isArray(raw.findings) ? { ...raw, results: raw.results ?? {} } : undefined;
  } catch {
    return undefined;
  }
}

export type LoadedRetest = { retest?: undefined; problems: [] } | { retest: Retest; problems: [] } | { retest?: undefined; problems: string[] };

/** The saved retest, if there is one. No file means no retest section (it's optional). */
export function loadRetest(auditDir: string): LoadedRetest {
  const path = retestPath(auditDir);
  if (!existsSync(path)) return { problems: [] };
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, "utf8"));
  } catch (err) {
    return { problems: [`It isn't valid JSON: ${err instanceof Error ? err.message : String(err)}`] };
  }
  const problems = retestProblems(raw);
  return problems.length ? { problems } : { retest: raw as Retest, problems: [] };
}

/** The retest section of the PDF. */
export interface RetestSection {
  /** The approved sentence, filled in. */
  text: string;
  rows: Array<{ id: string; title: string; severity: Severity; result: string; note?: string }>;
  /** Before/after score, only when the scope and formula are identical; otherwise why it's left out. */
  comparison: { before: number; after: number } | { omitted: string };
}

const fmtDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
const listText = (items: string[]) => (items.length < 3 ? items.join(" and ") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);

/** The approved wording: "We retested [IDs] on [build/date] under [conditions]. Of [N] findings, [A] resolved, [B] persisted and [C] could not be tested." */
export function retestSection(retest: Retest, now: { score: number; scope: string }): RetestSection {
  const byId = new Map(retest.findings.map((f) => [f.id, f]));
  const done = retest.findings.filter((f) => retest.results[f.id]?.result);
  const n = (k: RetestResult[]) => done.filter((f) => k.includes(retest.results[f.id]!.result as RetestResult)).length;
  const text =
    `We retested ${listText(done.map((f) => f.id))} on ${retest.build.trim()}, ${fmtDay(retest.date)}, under ${retest.conditions.trim().replace(/\.$/, "")}. ` +
    `Of ${done.length} finding${done.length === 1 ? "" : "s"}, ${n(["resolved"])} resolved, ${n(["persisted"])} persisted and ${n(["untested", "blocked"])} could not be tested.`;
  const same = retest.baseline.scope === now.scope && retest.baseline.formula === SCORE_FORMULA;
  return {
    text,
    rows: done.map((f) => {
      const r = retest.results[f.id]!;
      return { id: f.id, title: byId.get(f.id)!.title, severity: f.severity, result: RETEST_LABEL[r.result as RetestResult], ...(r.note?.trim() ? { note: r.note.trim() } : {}) };
    }),
    comparison: same
      ? { before: retest.baseline.score, after: now.score }
      : {
          omitted:
            retest.baseline.formula !== SCORE_FORMULA
              ? "No before/after score: the scoring formula changed since the findings were recorded."
              : "No before/after score: the scope (pages, roles, languages, workflows, setups or exclusions) changed since the findings were recorded.",
        },
  };
}

/** "Resolved on December 15, 2026 (BScheduler 4.12.1)", for a finding's Retest field. */
export function retestStatusFor(retest: Retest | undefined, id: string): string | undefined {
  const r = retest?.results[id];
  if (!retest || !r?.result) return undefined;
  return `${RETEST_LABEL[r.result]} on ${fmtDay(retest.date)} (${retest.build.trim()})${r.note?.trim() ? `: ${r.note.trim()}` : ""}`;
}
