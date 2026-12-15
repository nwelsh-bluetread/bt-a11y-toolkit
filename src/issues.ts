/**
 * Unique issues: what the score, the severity totals and the PDF's finding
 * records all count. One issue is one F-ID, however many pages, tools or
 * testers reported it, and it counts once, at its worst severity.
 *
 * A finding belongs to an issue by:
 *  - its component, for issues a tester logged in a component;
 *  - its check and title, for other manual findings;
 *  - its rule, for automated findings (the same rule on 40 pages is one issue);
 *  - a scan rule's issue, for a bare checklist failure with no description
 *    ("Inputs are missing a label") when a scan rule for the same check found it.
 *
 * Testers adjust issues in `a11y-audit/finding-edits.json`, keyed by F-ID: a
 * clearer title, the WCAG mapping, the report fields, a real fix, a duplicate
 * merged into another issue, or a functional bug moved to the backlog.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { MANUAL_CHECKLIST } from "./checklist.js";
import { FINDING_DETAIL_KEYS, type Finding, type FindingDetailKey, type Severity } from "./types.js";
import { WCAG } from "./wcag.js";

const RANK: Record<Severity, number> = { critical: 0, high: 1, medium: 2, low: 3 };
const CHECKS = new Map(MANUAL_CHECKLIST.map((i) => [i.id, i]));

/** The title reports show: code-scan titles lose their " — path" and " (3×)" suffixes. */
export function issueTitle(f: Pick<Finding, "title">): string {
  return f.title.replace(/ \(\d+×\)/, "").split(" — ")[0]!;
}

const componentOf = (f: Finding) => (f.source === "manual" && typeof f.evidence?.component === "string" ? f.evidence.component : undefined);

function baseKey(f: Finding): string {
  const component = componentOf(f);
  if (component) return `component|${component.toLowerCase()}`;
  return f.source === "manual" ? `${f.ruleId}|${issueTitle(f)}` : f.ruleId;
}

/**
 * Each finding's issue key, in order. A finding that already has one keeps it.
 *
 * A check a tester failed without describing the problem is the same problem as the
 * scan rule for that check, so it joins that rule's issue instead of counting twice.
 * A scan rule belongs to a check when its main criterion is one of the check's.
 * Findings testers described stay separate, so their wording isn't lost.
 */
export function issueKeys(findings: Finding[]): string[] {
  const keys = findings.map((f) => f.issueKey ?? baseKey(f));
  const rules = new Map<string, { primary: string; n: number; rank: number }>();
  findings.forEach((f, i) => {
    if (f.issueKey || f.ruleId.startsWith("manual:") || !f.wcag[0]) return;
    const r = rules.get(keys[i]!) ?? { primary: f.wcag[0].id, n: 0, rank: RANK[f.severity] };
    r.n++;
    r.rank = Math.min(r.rank, RANK[f.severity]);
    rules.set(keys[i]!, r);
  });
  // The most severe matching rule, then the most widespread, so merging never raises a minor rule's severity.
  const better = (a: { n: number; rank: number }, b?: { n: number; rank: number }) => !b || a.rank < b.rank || (a.rank === b.rank && a.n > b.n);
  return findings.map((f, i) => {
    const check = CHECKS.get(f.ruleId.replace(/^manual:/, ""));
    if (f.issueKey || !f.ruleId.startsWith("manual:") || !check || componentOf(f) || issueTitle(f) !== check.failTitle) return keys[i]!;
    let best: string | undefined;
    for (const [key, r] of rules) if (check.wcag.includes(r.primary) && better(r, best ? rules.get(best) : undefined)) best = key;
    return best ?? keys[i]!;
  });
}

/** A stable F-ID per key ("F-3A9C1E"), hashed from the key so it's the same on every run. */
export function issueIds(keys: Iterable<string>): Map<string, string> {
  const ids = new Map<string, string>();
  const taken = new Set<string>();
  for (const key of [...new Set(keys)].sort()) {
    for (let len = 6; ; len += 2) {
      const id = `F-${createHash("sha1").update(key).digest("hex").slice(0, len).toUpperCase()}`;
      if (!taken.has(id)) {
        taken.add(id);
        ids.set(key, id);
        break;
      }
    }
  }
  return ids;
}

export interface Issue {
  key: string;
  id: string;
  /** The worst severity among its findings. */
  severity: Severity;
  findings: Finding[];
}

/** The unique issues, most severe first. */
export function uniqueIssues(findings: Finding[]): Issue[] {
  const keys = issueKeys(findings);
  const ids = issueIds(keys);
  const byKey = new Map<string, Issue>();
  findings.forEach((f, i) => {
    const key = keys[i]!;
    const issue = byKey.get(key) ?? { key, id: ids.get(key)!, severity: f.severity, findings: [] };
    issue.findings.push(f);
    if (RANK[f.severity] < RANK[issue.severity]) issue.severity = f.severity;
    byKey.set(key, issue);
  });
  return [...byKey.values()].sort((a, b) => RANK[a.severity] - RANK[b.severity] || a.id.localeCompare(b.id));
}

// ---------- finding-edits.json ----------

export const FINDING_EDITS_FILE = "finding-edits.json";

/** A tester's changes to one issue. Blank strings are ignored, so a fill-in template changes nothing. */
export type FindingEdit = Partial<Record<FindingDetailKey, string>> & {
  /** A title that says what fails and where. */
  title?: string;
  /** The WCAG criteria it fails, replacing the tool's or check's mapping. Setting it also confirms a mapping the toolkit queried. */
  wcag?: string[];
  /** The recommended fix, in words (a rule's documentation link isn't a fix). */
  fix?: string;
  /** Another issue's F-ID: this is the same issue, so it's counted there once and cross-referenced. */
  duplicateOf?: string;
  /** Why it isn't an accessibility failure (ex: a functional bug). Moves it out of the report to backlog.md. */
  backlog?: string;
  /** Read-only hints the report writes (title, pages, what's missing). Ignored. */
  _about?: unknown;
};
export type FindingEdits = Record<string, FindingEdit>;

export function findingEditsPath(auditDir: string): string {
  return join(auditDir, FINDING_EDITS_FILE);
}

/** Read finding-edits.json. Missing file: no edits. Invalid JSON throws, so a typo never silently drops edits. */
export function loadFindingEdits(auditDir: string): FindingEdits {
  const path = findingEditsPath(auditDir);
  if (!existsSync(path)) return {};
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, "utf8"));
  } catch (err) {
    throw new Error(`${path} isn't valid JSON: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${path} must be an object keyed by F-ID.`);
  return raw as FindingEdits;
}

const filled = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";

export interface BacklogItem {
  id: string;
  title: string;
  reason: string;
  pages: string[];
}

export interface EditedFindings {
  findings: Finding[];
  /** Issues moved out of the report ("backlog"). */
  backlog: BacklogItem[];
  /** Edits that couldn't be applied: an unknown F-ID or criterion, or a duplicate of a missing issue. */
  problems: string[];
}

const where = (f: Finding) => {
  const e = f.evidence ?? {};
  return String((typeof e.page === "string" && e.page) || (typeof e.screen === "string" && e.screen) || f.nodeId || "App-wide");
};

/**
 * Pin every finding to its issue, then apply finding-edits.json. Returns copies;
 * the input isn't changed.
 */
export function applyFindingEdits(input: Finding[], edits: FindingEdits = {}): EditedFindings {
  const keys = issueKeys(input);
  const ids = issueIds(keys);
  const keyOf = new Map([...ids].map(([k, id]) => [id, k]));
  const problems: string[] = [];
  for (const id of Object.keys(edits)) if (!keyOf.has(id)) problems.push(`${id} in ${FINDING_EDITS_FILE} matches no finding. Its text may have changed in the checklist; move the edit to its new F-ID.`);

  // Follow duplicateOf to the issue it's counted under.
  const target = (id: string): string | undefined => {
    const seen = new Set<string>();
    let cur = id;
    while (filled(edits[cur]?.duplicateOf)) {
      if (seen.has(cur)) return undefined;
      seen.add(cur);
      cur = edits[cur]!.duplicateOf!.trim();
    }
    return keyOf.has(cur) ? cur : undefined;
  };
  for (const [id, e] of Object.entries(edits)) {
    if (!filled(e?.duplicateOf) || !keyOf.has(id)) continue;
    if (!target(id)) problems.push(`${id}: duplicateOf ${e.duplicateOf} isn't an issue in this report (or the duplicates loop).`);
    else if (filled(e.backlog)) problems.push(`${id}: set duplicateOf or backlog, not both.`);
  }

  const out: Finding[] = [];
  const backlog = new Map<string, BacklogItem>();
  input.forEach((orig, i) => {
    const ownId = ids.get(keys[i]!)!;
    const finalId = target(ownId) ?? ownId;
    const f: Finding = { ...orig, issueKey: keyOf.get(finalId)!, ...(finalId !== ownId ? { mergedFrom: ownId } : {}) };
    const own = edits[ownId];
    if (filled(own?.backlog)) {
      const b = backlog.get(ownId) ?? { id: ownId, title: filled(own.title) ? own.title.trim() : issueTitle(orig), reason: own.backlog.trim(), pages: [] };
      if (!b.pages.includes(where(orig))) b.pages.push(where(orig));
      backlog.set(ownId, b);
      return;
    }
    const e = edits[finalId];
    if (e) {
      if (filled(e.title)) f.title = e.title.trim();
      if (filled(e.fix)) f.remediation = e.fix.trim();
      if (Array.isArray(e.wcag) && e.wcag.length) {
        const unknown = e.wcag.filter((w) => !WCAG[w]);
        if (unknown.length) problems.push(`${finalId}: unknown WCAG criteria ${unknown.join(", ")}.`);
        else f.wcag = e.wcag.map((w) => WCAG[w]!);
      }
      const details = { ...f.details };
      for (const k of FINDING_DETAIL_KEYS) if (filled(e[k])) details[k] = e[k]!.trim();
      if (Object.keys(details).length) f.details = details;
    }
    out.push(f);
  });
  return { findings: out, backlog: [...backlog.values()], problems: [...new Set(problems)] };
}

/** backlog.md: issues moved out of the accessibility report, for the development backlog. */
export function formatBacklogMarkdown(items: BacklogItem[]): string {
  const lines = [
    "# Backlog: not accessibility findings",
    "",
    `Moved out of the accessibility report with "backlog" in ${FINDING_EDITS_FILE}. They aren't counted in the score or the totals.`,
    "",
  ];
  if (!items.length) lines.push("None.");
  for (const b of items) lines.push(`- **${b.id}** ${b.title} — ${b.reason} (${b.pages.join(", ")})`);
  return lines.join("\n") + "\n";
}

// ---------- WCAG mapping checks ----------

const TRAP = /\btrap|never leaves|can'?t (leave|escape|exit|get out)|cannot (leave|escape|exit)|stuck|cycles? inside/i;
const KEYBOARD = /keyboard|\btab(bing|s)?\b|focus|reach|focusable/i;
/** A modal and focus in the same phrase: "Modals don't focus", "no way to focus on this popup". */
const MODAL_FOCUS = /\b(modal|dialog|pop-?up|popover|drawer)s?\b[^.;:]{0,40}\bfocus|\bfocus[^.;:]{0,40}\b(modal|dialog|pop-?up|popover|drawer)s?\b/i;

/**
 * Mapping mistakes the lawyers flagged, checked on an issue's title and description.
 * An issue whose "wcag" was set in finding-edits.json is taken as confirmed.
 */
export function wcagMappingProblems(issue: { wcag: string[]; text: string; confirmed: boolean }): string[] {
  const p: string[] = [];
  if (!issue.wcag.length) {
    p.push('has no WCAG criterion. Add "wcag": ["x.y.z"], or "backlog": "<why it isn\'t an accessibility failure>" to move it out of the report.');
    return p;
  }
  if (issue.confirmed) return p;
  if (issue.wcag.includes("2.1.2") && !TRAP.test(issue.text))
    p.push('is mapped to 2.1.2, which is only for keyboard traps (focus can\'t leave). Something that can\'t be reached is 2.1.1. Set "wcag".');
  if (issue.wcag.includes("2.5.3") && KEYBOARD.test(issue.text))
    p.push('is mapped to 2.5.3 (accessible name includes the visible label) but reads like a keyboard problem, which is 2.1.1. Set "wcag".');
  if (MODAL_FOCUS.test(issue.text) && !issue.wcag.includes("2.4.3"))
    p.push('reads like a modal focus problem, which is 2.4.3 (Focus Order). Set "wcag".');
  return p;
}

/** A manual finding still titled with its check's generic failure wording. */
export function isVagueTitle(f: Pick<Finding, "ruleId" | "title">): boolean {
  const check = CHECKS.get(f.ruleId.replace(/^manual:/, ""));
  return !!check && f.ruleId.startsWith("manual:") && issueTitle(f) === check.failTitle;
}

/** The checklist's default criteria for a failed check, narrowed when the check covers two different failures. */
export function failureWcag(checkId: string, checkWcag: string[], text: string): string[] {
  // "keyboard-operable" covers 2.1.1 (reachable) and 2.1.2 (no traps): a failure is one or the other.
  if (checkId === "keyboard-operable") return TRAP.test(text) ? ["2.1.2"] : ["2.1.1"];
  return checkWcag;
}
