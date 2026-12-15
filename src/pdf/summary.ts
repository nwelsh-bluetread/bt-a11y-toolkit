/**
 * Executive-summary PDF for a guided audit.
 *
 * `buildSummaryData` turns the audit (scans + checklist) into the JSON the PDF
 * renderer expects; `renderSummaryPdf` runs the vendored renderer
 * (assets/pdf/render.mjs), which prints HTML with headless Chrome and, when
 * pikepdf is available, post-processes the file to PDF/UA-1.
 *
 * Wording on the cover (key takeaway, principle summaries) is generated from
 * the findings. Anything in `a11y-audit/summary-overrides.json` replaces the
 * generated value — e.g. a hand-written `keyTakeaway`, `title`, or `phases`.
 */
import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { AuditTarget } from "../checklist.js";
import type { ScreenInfo } from "../code-scan/screens.js";
import { SCORE_FORMULA } from "../audit.js";
import { SEVERITY_MEANING, SEVERITY_NOTE, SEVERITY_SOURCES, severitySourcesFor } from "../severity.js";
import type { Assessment, Finding, FindingDetails, Severity } from "../types.js";
import { WCAG } from "../wcag.js";
import { FINDING_EDITS_FILE, isVagueTitle, issueIds, issueKeys, wcagMappingProblems, type FindingEdits } from "../issues.js";
import type { ParsedChecklist } from "../wizard/checklist-md.js";
import { EXCLUSION_TYPES, type ReportInfo, type Setup } from "./report-info.js";
import { retestSection, retestStatusFor, scopeFingerprint, type Retest, type RetestFinding, type RetestSection } from "../wizard/retest.js";
import { buildCoverage, conformance, conformanceText, criterionResult, levelResults, SCORE_NOT_A_PASS_MARK, type CriterionResult } from "../wizard/coverage.js";
import { buildQuickWins, effortText, impactText, quickWinTitle, topQuickWins } from "../wizard/quick-wins.js";
import { blockedScreens, type AuditSession } from "../wizard/session.js";
import { issueText, sharedComponents } from "../wizard/shared-components.js";
import { comparePlatforms, PLATFORM_LABEL } from "../wizard/platforms.js";

/** One finding in the renderer's input schema. */
export interface SummaryFinding {
  title: string;
  /** Findings with the same group are merged in the PDF (pages unioned, "N logs" shown). */
  group: string;
  rule: string;
  severity: Severity;
  reportedBy: string;
  wcag: string[];
  pages: string[];
  location?: string;
  /** Code-scan findings: how many lines in `location`'s file have the problem (the location text stops listing at 10). */
  codeLines?: number;
  element?: string;
  /** The component a tester logged the issue in. All logs for one component are one group. */
  component?: string;
  description: string;
  remediation?: string;
  /** Stable ID, shared by every finding in a group: "F-3A9C1E". Hashed from the group, so it's the same on every run. */
  id?: string;
  /** The report fields (step, role, setup, task, expected, evidence, why, owner): what a tester recorded, or how an automated finding was found. */
  details?: FindingDetails;
  /** The F-ID it had before finding-edits.json merged it into this issue as a duplicate. */
  mergedFrom?: string;
  /** How it was set: a tester's own reason, or the tool's rating. */
  severityFrom?: string;
  /** Retest status and date. "Not retested" until a retest records one. */
  retest?: string;
}

/** The renderer's input schema (see the a11y-report-pdf skill). */
export interface SummaryData {
  title: string;
  auditDate: string;
  generated: string;
  targetLevel: string;
  scope: string;
  /** "screen" for mobile-only audits, so the PDF says "3 screens" rather than "3 pages". */
  pageNoun: string;
  preparedBy: string;
  overallScore: number;
  /** WCAG version the criteria are from. */
  wcagVersion?: string;
  /** The build tested (report-info.json), printed on every finding. */
  build?: string;
  /** The published scoring formula (audit.ts SCORE_FORMULA), printed under the score breakdown. */
  scoreFormula?: string;
  /** "quick-scan": an automated one-page scan, which has no cover statement. */
  kind?: "quick-scan";
  scoreNote?: string;
  levelPassing?: Partial<Record<string, number>>;
  levelNote?: string;
  /** What each severity means and where automated severities come from. */
  severityGuide?: { note: string; levels: Record<string, string>; sources: Array<{ source: string; how: string }> };
  keyTakeaway: string;
  principleSummaries: Record<string, string>;
  findings: SummaryFinding[];
  /** Each in-scope criterion's result across platforms, shown in the WCAG reference table. */
  criteriaResults?: Record<string, { result: CriterionResult; reason?: string; note?: string }>;
  /** Criteria at each level by result. */
  levelResults?: Array<{ level: string; total: number; counts: Record<CriterionResult, number> }>;
  /** All-or-nothing conformance at the target level: every applicable criterion must pass. */
  conformance?: { level: string; pass: number; applicable: number; conformant: boolean; text: string; scoreNote: string };
  /** The fixes worth the most for the least code, for the "Fix these first" section. */
  quickWins?: Array<{ title: string; issues: string; effort: string; impact: string; screens: number; quick: boolean }>;
  /** iOS vs Android side by side, when the audit covers both. */
  platformComparison?: {
    names: string[];
    rows: Array<{ label: string; values: Array<string | number> }>;
    summary: string;
    only: Array<{ platform: string; issues: Array<{ title: string; severity: Severity; screens: number }>; more: number }>;
    differ: Array<{ id: string; name: string; statuses: string[] }>;
    note?: string;
  };
  /** Components used on several screens that have issues, most widely used first. */
  sharedComponents?: Array<{ name: string; file: string; screens: number; worst: Severity; issues: string[] }>;
  /** How many more shared components report.md lists beyond the ones shown. */
  sharedComponentsMore?: number;
  /** Screens testers couldn't test, listed in the PDF's detailed results. */
  blockedScreens?: Array<{ screen: string; platforms: string[]; reason: string; open: number }>;
  /** The cover statement and the scope and conditions tables it cites, from report-info.json. */
  statement?: Statement;
  /** The optional retest section, from retest.json. */
  retest?: RetestSection;
  /** Hash of what the score depends on (level, pages, and report-info's scope), for the retest's before/after guard. */
  scopeFingerprint?: string;
  footer: string;
  [override: string]: unknown;
}

/** The cover statement (legal wording, filled in) and Tables 1 and 2. */
export interface Statement {
  /** "internal": the organization built and assessed its own product (internal validation). */
  kind: "internal" | "client";
  organization: string;
  /** YYYY-MM-DD, inclusive. */
  dates: { start: string; end: string };
  /** The cover paragraph, word for word, with every blank filled in. */
  text: string;
  /** Internal validation only: the approved disclosure of who builds the product and operates the organization. */
  disclosure?: string;
  /** Table 1. */
  scope: Array<{ label: string; items: string[] }>;
  /** Table 2. */
  setups: Setup[];
  methods: { automated: string[]; manual: string[] };
  /** "Generated test records only. Test accounts: …" */
  testData: string;
  /** Left out of scope on purpose (Legacy pages, feature flag off, PDFs…): untested, with the effect on the tested workflows. */
  exclusions: Array<{ item: string; type: string; reason: string; effect: string }>;
  /** In scope, but testers couldn't reach them: untested. */
  blocked: Array<{ item: string; reason: string }>;
  signoff: Array<{ label: string; name: string; role: string; date: string }>;
}

const TARGET_LABEL: Record<AuditTarget, string> = { web: "Web", ios: "iOS", android: "Android" };
const SEVERITY_RANK: Record<Severity, number> = { critical: 0, high: 1, medium: 2, low: 3 };
const PRINCIPLE_OF = (wcag: string[]) => "POUR"[Number(wcag[0]?.[0] ?? 4) - 1] ?? "R";

export function summaryPdfName(date = new Date()): string {
  return `a11y-audit-summary-${date.toISOString().slice(0, 10)}.pdf`;
}

export function buildSummaryData(
  session: AuditSession,
  assessment: Assessment,
  checklist: ParsedChecklist,
  overrides: Record<string, unknown> = {},
  now = new Date(),
  info?: ReportInfo,
  retest?: Retest,
): SummaryData {
  const { project, screens } = session;
  // One group (and F-ID) per unique issue: the same grouping the score counts.
  const keys = issueKeys(assessment.findings);
  const ids = issueIds(keys);
  const mapped = assessment.findings.map((f, i) => ({ ...toSummaryFinding(f, screens, project.targets), group: keys[i]!, id: ids.get(keys[i]!)! }));
  // The scan finding leads its group, so the group keeps the scan's title, description, and fix.
  const ordered = [...mapped.filter((f) => !f.rule.startsWith("manual:")), ...mapped.filter((f) => f.rule.startsWith("manual:"))];
  const findings = ordered.map((f) => {
    const status = retestStatusFor(retest, f.id!);
    return status ? { ...f, retest: status } : f;
  });
  const counts = assessment.counts;

  const blocked = blockedScreens(checklist);
  // The scope counts only screens that were tested. A screen blocked on every platform it
  // applies to isn't scored; it's listed separately (cover note + Blocked pages section).
  const blockedTargets = new Map(blocked.map((b) => [b.screen, b.platforms]));
  const fullyBlocked = (s: (typeof screens)[number]) => {
    const on = blockedTargets.get(s.name);
    if (!on) return false;
    const applies = s.kind === "web" ? ["web"] : project.targets.filter((t) => t !== "web");
    return applies.length > 0 && applies.every((t) => on.includes(t as AuditTarget));
  };
  // Screens excluded in report-info.json (Legacy, feature flag off) are out of scope: listed under Exclusions, not tested.
  const excluded = new Set(checklist.excludedScreens ?? []);
  const tested = screens.filter((s) => !fullyBlocked(s) && !excluded.has(s.name));
  const mobile = tested.filter((s) => s.kind === "mobile").length;
  const pages = tested.filter((s) => s.kind === "web").length;
  const platforms = project.targets.map((t) => TARGET_LABEL[t]).join(" + ");
  const scope = [mobile && `${mobile} screen${mobile === 1 ? "" : "s"}`, pages && `${pages} page${pages === 1 ? "" : "s"}`]
    .filter(Boolean)
    .join(" + ");

  const answered = checklist.rows.filter((r) => r.status !== "open").length;
  const fingerprint = scopeFingerprint({ level: project.targetLevel, pages: tested.map((s) => s.url ?? s.name), info });
  const coverage = buildCoverage(session, checklist);
  const tools = [...new Set(session.automated.map((r) => TOOL_LABEL[r.tool] ?? r.tool))];

  const data: SummaryData = {
    title: project.name,
    auditDate: now.toISOString().slice(0, 10),
    generated: now.toISOString(),
    targetLevel: project.targetLevel,
    scope: `${scope || "App"}${blocked.length ? " tested" : ""} · ${platforms}`,
    pageNoun: pages && !mobile ? "page" : mobile && !pages ? "screen" : "screen/page",
    preparedBy: info ? info.organization.trim() : "AllScreens Accessibility",
    overallScore: assessment.overallScore,
    scoreFormula: SCORE_FORMULA,
    scopeFingerprint: fingerprint,
    ...(retest ? { retest: retestSection(retest, { score: assessment.overallScore, scope: fingerprint }) } : {}),
    wcagVersion: "2.2",
    ...(info ? { build: info.build.trim() } : {}),
    ...(Object.keys(assessment.wcag).length
      ? {
          levelPassing: assessment.wcag,
        }
      : {}),
    severityGuide: { note: SEVERITY_NOTE, levels: SEVERITY_MEANING, sources: severitySourcesFor(assessment.findings) },
    keyTakeaway: keyTakeaway(findings, counts, platforms),
    principleSummaries: principleSummaries(findings),
    findings,
    quickWins: topQuickWins(buildQuickWins(session, checklist), 5).map((w) => ({
      title: quickWinTitle(w),
      issues: w.kind === "issue" ? `${w.members.length} component${w.members.length === 1 ? "" : "s"}` : w.issues.join("; "),
      effort: effortText(w),
      impact: impactText(w),
      screens: w.screens,
      quick: w.quickWin,
    })),
    ...sharedSummary(session),
    ...platformSummary(session, assessment, checklist, coverage, blocked),
    criteriaResults: Object.fromEntries(coverage.rows.map((r) => [r.id, criterionResult(r)])),
    levelResults: levelResults(coverage),
    conformance: (() => {
      const c = conformance(coverage);
      return { level: c.level, pass: c.pass, applicable: c.applicable, conformant: c.conformant, text: conformanceText(c), scoreNote: SCORE_NOT_A_PASS_MARK };
    })(),
    ...(blocked.length
      ? { blockedScreens: blocked.map((b) => ({ screen: b.screen, platforms: b.platforms.map((t) => TARGET_LABEL[t]), reason: b.reasons.join("; "), open: b.open })) }
      : {}),
    ...(info
      ? {
          auditDate: info.dates.end,
          statement: buildStatement(info, {
            level: project.targetLevel,
            // A page named by its own path ("/book") is listed by its URL alone.
            pages: tested.map((s) => (!s.url ? s.name : s.url.replace(/^https?:\/\/[^/]+/, "") === s.name ? s.url : `${s.name} (${s.url})`)),
            blocked: blocked.map((b) => ({ item: `${b.screen} (${b.platforms.map((t) => TARGET_LABEL[t]).join(", ")})`, reason: b.reasons.join("; ") || "Couldn't be reached or tested" })),
            automated: session.automated.map((r) => `${TOOL_LABEL[r.tool] ?? r.tool} (run ${r.ranAt.slice(0, 10)})`),
            manual: [
              `Manual checklist review: ${answered} of ${checklist.rows.length} checks completed`,
              ...(session.screenReader?.workflows.length ? [`Scripted screen reader workflows: ${session.screenReader.workflows.length}`] : []),
            ],
          }),
        }
      : {}),
    footer:
      `Automated checks (${tools.length ? tools.join(", ") : "none run"}) cover only part of WCAG. ` +
      `Findings marked "manual" come from hands-on screen reader and device testing (${answered} of ${checklist.rows.length} checklist checks completed). ` +
      "Full conformance requires manual review of every flow.",
  };
  // The cover statement, its tables and the score formula are fixed wording: overrides can't replace them.
  const { statement: _s, scoreFormula: _f, kind: _k, retest: _r, scopeFingerprint: _p, ...allowed } = overrides;
  return { ...data, ...allowed };
}

const fmtDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

/** The cover paragraph and Tables 1 and 2. The paragraph is the approved legal wording: change it only with legal sign-off. */
export function buildStatement(
  info: ReportInfo,
  audit: { level: string; pages: string[]; blocked: Array<{ item: string; reason: string }>; automated: string[]; manual: string[] },
): Statement {
  const { start, end } = info.dates;
  const when = start === end ? `On ${fmtDay(start)}` : `Between ${fmtDay(start)} and ${fmtDay(end)}`;
  const org = info.organization.trim();
  const text =
    `${when}, ${org} assessed ${info.build.trim()} (${info.environment.trim()}) against WCAG 2.2 Level ${audit.level} ` +
    "for the pages, roles, languages and workflows in Table 1. Table 2 identifies the browser and assistive-technology combinations used, " +
    "manual and automated methods, and exclusions. Findings describe the conditions observed. Untested functions and later releases " +
    "require separate assessment. This report provides technical findings for the stated scope. It provides no legal opinion or certification.";
  const internal = info.internal || undefined;
  const person = (label: string, p: { name: string; role: string; date: string }) => ({ label, name: p.name.trim(), role: p.role.trim(), date: p.date });
  return {
    kind: internal ? "internal" : "client",
    organization: org,
    dates: { start, end },
    text,
    // Approved wording: change it only with legal sign-off.
    ...(internal ? { disclosure: `Internal validation: ${internal.product.trim()} is developed by ${internal.developer.trim()}, which also operates ${org}.` } : {}),
    scope: [
      { label: "Pages and screens", items: audit.pages },
      { label: "Roles", items: info.roles },
      { label: "Languages", items: info.languages },
      { label: "Workflows tested end to end", items: info.workflows },
    ],
    setups: info.setups,
    testData: `Generated test records only; no real patient or customer data. Test accounts: ${info.testData.accounts.map((a) => a.trim()).join(", ")}.`,
    methods: { automated: audit.automated, manual: [...audit.manual, ...(info.manualMethods ?? [])] },
    exclusions: info.exclusions.map((x) => ({
      item: x.screens?.length ? `${x.item} (${x.screens.map((n) => n.trim()).join(", ")})` : x.item,
      type: EXCLUSION_TYPES[x.type],
      reason: x.reason,
      effect: x.effect,
    })),
    blocked: audit.blocked,
    signoff: [person("Preparer", info.preparedBy), person("Second reviewer", info.reviewedBy)],
  };
}

const STATUS_TEXT: Record<string, string> = {
  fail: "Failed",
  pass: "Passed under stated conditions",
  na: "Not applicable",
  blocked: "Blocked",
  "scan-clear": "Untested",
  "not-tested": "Untested",
  "not-applicable": "Not applicable (web only)",
};

function platformSummary(
  session: AuditSession,
  assessment: Assessment,
  checklist: ParsedChecklist,
  coverage: ReturnType<typeof buildCoverage>,
  blocked: ReturnType<typeof blockedScreens>,
): Pick<SummaryData, "platformComparison"> {
  const c = comparePlatforms(assessment.findings, checklist, coverage, blocked, session.project.targets.filter((t) => t !== "web"), session.automated);
  if (!c) return {};
  const s = c.summaries;
  return {
    platformComparison: {
      names: c.targets.map((t) => PLATFORM_LABEL[t]),
      rows: [
        { label: "Issues found", values: s.map((x) => x.findings.total) },
        { label: "Critical / high", values: s.map((x) => `${x.findings.critical} / ${x.findings.high}`) },
        { label: "Checklist checks done", values: s.map((x) => `${x.checks.answered} of ${x.checks.total}`) },
        { label: "WCAG criteria failed", values: s.map((x) => x.criteria.fail) },
        { label: "WCAG criteria passed under stated conditions", values: s.map((x) => x.criteria.pass) },
        { label: "WCAG criteria untested", values: s.map((x) => x.criteria["not-tested"] + x.criteria["scan-clear"]) },
        ...(s.some((x) => x.criteria.blocked) ? [{ label: "WCAG criteria blocked", values: s.map((x) => x.criteria.blocked) }] : []),
        ...(s.some((x) => x.blocked) ? [{ label: "Blocked screens", values: s.map((x) => x.blocked) }] : []),
      ],
      summary: `${c.shared} problem${c.shared === 1 ? " was" : "s were"} found on both platforms; ${c.targets
        .map((t) => `${c.only[t]?.reduce((n, i) => n + i.screens.length, 0) ?? 0} only on ${PLATFORM_LABEL[t]}`)
        .join(", ")}. Problems found in the code count for both, since the app shares its code.`,
      only: c.targets.map((t) => ({
        platform: PLATFORM_LABEL[t],
        issues: (c.only[t] ?? []).slice(0, 5).map((i) => ({ title: i.title, severity: i.severity, screens: i.screens.length })),
        more: Math.max(0, (c.only[t]?.length ?? 0) - 5),
      })),
      differ: c.criteria.map((r) => ({ id: r.id, name: r.name, statuses: c.targets.map((t) => STATUS_TEXT[r.byTarget[t] ?? ""] ?? "—") })),
      ...(c.measuredOnly.length
        ? { note: c.measuredOnly.map((m) => `${m.tool} ran on ${m.targets.map((t) => PLATFORM_LABEL[t]).join(" and ")} only, so its findings aren't a difference between platforms.`).join(" ") }
        : {}),
    },
  };
}

const SHARED_SHOWN = 12;

function sharedSummary(session: AuditSession): Pick<SummaryData, "sharedComponents" | "sharedComponentsMore"> {
  const list = sharedComponents(session.screens, session.automated.flatMap((r) => r.findings));
  if (!list.length) return {};
  return {
    sharedComponents: list.slice(0, SHARED_SHOWN).map((c) => ({ name: c.name, file: c.file, screens: c.screens.length, worst: c.worst, issues: c.issues.map(issueText) })),
    ...(list.length > SHARED_SHOWN ? { sharedComponentsMore: list.length - SHARED_SHOWN } : {}),
  };
}

const TOOL_LABEL: Record<string, string> = {
  "rn-code-scan": "React Native code scan",
  axe: "axe-core",
  lighthouse: "Lighthouse",
  "device-target-size": "touch target measurement on Android",
  "browserstack-ios": "BrowserStack App Accessibility (iOS)",
  "browserstack-android": "BrowserStack App Accessibility (Android)",
  voiceover: "VoiceOver (scripted screen reader runs)",
  keyboard: "Keyboard tests (automated)",
};

const REPORTED_BY: Record<string, string> = {
  "rn-code-scan": "code scan",
  device: "measured on device",
  browserstack: "BrowserStack",
  voiceover: "VoiceOver",
  "voiceover-ai": "VoiceOver (AI review)",
  keyboard: "keyboard test",
};

function toSummaryFinding(f: Finding, screens: ScreenInfo[], targets: AuditTarget[]): SummaryFinding {
  const file = typeof f.evidence?.file === "string" ? f.evidence.file : undefined;
  const lines = Array.isArray(f.evidence?.lines) ? (f.evidence.lines as number[]) : [];
  const page = typeof f.evidence?.page === "string" && !file ? f.evidence.page : undefined;
  const screen = typeof f.evidence?.screen === "string" ? f.evidence.screen : undefined;
  const component = f.source === "manual" && typeof f.evidence?.component === "string" ? f.evidence.component : undefined;
  // Show the platform only when the audit covers more than one and the finding doesn't apply to all of them.
  const platforms = (f.platforms ?? []).filter((p): p is AuditTarget => targets.includes(p as AuditTarget));
  const tag = platforms.length && platforms.length < targets.length ? ` (${platforms.map((p) => TARGET_LABEL[p]).join(", ")})` : "";

  let where: string[];
  if (file) {
    const onScreens = screens.filter((s) => s.files?.includes(file)).map((s) => s.name);
    where = onScreens.length ? onScreens.map((n) => `${n}${tag}`) : [`App-wide${tag}`];
  } else if (page) {
    where = [page];
  } else {
    where = [`${screen ?? f.nodeId ?? "App-wide"}${tag}`];
  }

  // Code-scan titles end in " — path"; the path goes in Location instead.
  const title = f.title.replace(/ \(\d+×\)/, "").split(" — ")[0]!;
  return {
    title,
    group: f.issueKey ?? f.ruleId,
    ...(f.mergedFrom ? { mergedFrom: f.mergedFrom } : {}),
    rule: f.ruleId,
    severity: f.severity,
    reportedBy: REPORTED_BY[f.source ?? ""] ?? f.source ?? "manual",
    wcag: f.wcag.map((c) => c.id),
    pages: where,
    ...(file ? { location: `${file}${lines.length ? `:${lines.slice(0, 10).join(", ")}${lines.length > 10 ? ", …" : ""}` : ""}`, codeLines: lines.length || 1 } : {}),
    ...((page || f.source === "browserstack") && f.nodeId && f.nodeId !== page ? { element: f.nodeId } : {}),
    ...(component ? { component } : {}),
    description: f.description || title,
    ...(f.remediation ? { remediation: f.remediation } : {}),
    details: findingDetails(f, file, lines, page),
    severityFrom: severityFrom(f),
    retest: "Not retested",
  };
}

/** One entry per finding group, as a retest snapshots them. */
export function retestFindings(data: SummaryData): RetestFinding[] {
  const byId = new Map<string, RetestFinding>();
  const rank: Record<Severity, number> = { critical: 0, high: 1, medium: 2, low: 3 };
  for (const f of data.findings) {
    const id = f.id!;
    const g = byId.get(id) ?? { id, title: f.component ? `'${f.component}' component` : f.title, severity: f.severity, wcag: [], pages: [] };
    if (rank[f.severity] < rank[g.severity]) g.severity = f.severity;
    for (const w of f.wcag) if (!g.wcag.includes(w)) g.wcag.push(w);
    for (const p of f.pages) if (!g.pages.includes(p)) g.pages.push(p);
    byId.set(id, g);
  }
  return [...byId.values()].sort((a, b) => rank[a.severity] - rank[b.severity] || a.id.localeCompare(b.id));
}

/** What setup found an automated finding, for the Setup field. Manual findings use what the tester wrote. */
const AUTOMATED_SETUP: Record<string, string> = {
  axe: "axe-core (automated)",
  lighthouse: "Lighthouse (automated, headless Chrome)",
  "rn-code-scan": "Source code scan (automated)",
  keyboard: "Keyboard test (automated, Chrome)",
  voiceover: "VoiceOver on macOS (scripted run)",
  "voiceover-ai": "VoiceOver on macOS (scripted run, AI review)",
  browserstack: "BrowserStack App Accessibility (automated)",
  device: "Measured on an Android device (automated)",
};

/** A tester's fields, plus what the toolkit knows for automated findings: the tool as the setup, the code or element as the evidence. */
function findingDetails(f: Finding, file: string | undefined, lines: number[], page: string | undefined): FindingDetails {
  const d: FindingDetails = { ...f.details };
  if (!d.setup && f.source && f.source !== "manual") d.setup = AUTOMATED_SETUP[f.source] ?? `${f.source} (automated)`;
  if (!d.evidence) {
    if (file) d.evidence = `${file}${lines.length ? `:${lines.slice(0, 10).join(", ")}` : ""}`;
    else if (f.source !== "manual" && f.nodeId && f.nodeId !== page) d.evidence = `Element ${f.nodeId}${page ? ` on ${page}` : ""}`;
  }
  return d;
}

/** Why the finding has its severity: the tester's reason, or which tool rating set it. */
function severityFrom(f: Finding): string {
  const why = f.details?.why?.trim();
  if (why) return why;
  if (f.source === "manual" || !f.source) return "Tester's judgement; no reason recorded.";
  const src = SEVERITY_SOURCES.find((s) => s.key === f.source);
  return src ? `${src.source}: ${src.how}` : `Set by ${f.source}.`;
}


function keyTakeaway(findings: SummaryFinding[], counts: Record<Severity, number>, platforms: string): string {
  if (findings.length === 0) return `No accessibility issues found so far on ${platforms}. Finish the manual checklist before drawing any conclusion about conformance.`;
  const worst = [...findings].sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity])[0]!;
  const serious = counts.critical + counts.high;
  const lead = serious
    ? `${[counts.critical && `${counts.critical} critical`, counts.high && `${counts.high} high-severity`].filter(Boolean).join(" and ")} issue${serious === 1 ? " creates" : "s create"} barriers on ${platforms}.`
    : `${findings.length} lower-severity issue${findings.length === 1 ? "" : "s"} found on ${platforms}.`;
  return `${lead} Fix first: ${worst.title.replace(/[.\s]+$/, "")}.`;
}

function principleSummaries(findings: SummaryFinding[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of ["P", "O", "U", "R"]) {
    const list = findings.filter((f) => PRINCIPLE_OF(f.wcag) === key).sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);
    if (list.length === 0) continue;
    // Name the WCAG criteria behind the worst findings, not the findings' own wording.
    // Findings with no criterion (they fall under Robust) have no name to show, so skip them.
    const names = list.map((f) => f.wcag[0]?.trim()).filter((id): id is string => !!id).map((id) => (WCAG[id] ? `${id} ${WCAG[id]!.name}` : id));
    const top = [...new Set(names)].slice(0, 1);
    if (top.length) out[key] = `Most serious: ${listText(top)}`;
  }
  return out;
}

/** "A", "A and B", "A, B, and C". */
function listText(items: string[]): string {
  return items.length < 3 ? items.join(" and ") : `${items.slice(0, -1).join(", ")}, and ${items.at(-1)}`;
}

/** Overrides from a11y-audit/summary-overrides.json, if present. */
export function loadSummaryOverrides(dir: string): Record<string, unknown> {
  const path = join(dir, "summary-overrides.json");
  if (!existsSync(path)) return {};
  return JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
}

/** The companion PDF the renderer writes beside the summary: the WCAG reference, blocked pages, failing criteria and all findings. */
export function detailsPdfPath(pdfPath: string): string {
  return pdfPath.replace(/\.pdf$/i, "") + "-details.pdf";
}

/** Path to the vendored renderer (works from src/ under tsx and from dist/). */
export function rendererPath(): string {
  return join(dirname(fileURLToPath(import.meta.url)), "..", "..", "assets", "pdf", "render.mjs");
}

/** Path to the sprint plan renderer, next to the summary's. */
export function sprintPlanRendererPath(): string {
  return join(dirname(rendererPath()), "sprint-plan.mjs");
}

/**
 * Render the PDF (the summary, or another renderer such as the sprint plan's). Pass `pdfuaPython` (a Python with pikepdf) to apply the
 * PDF/UA-1 fix-up. Resolves with the renderer's output; rejects with a
 * readable message when Chrome isn't available or rendering fails.
 */
export function renderSummaryPdf(jsonPath: string, pdfPath: string, pdfuaPython?: string, renderer = rendererPath()): Promise<string> {
  const env = pdfuaPython ? { ...process.env, PDFUA_PYTHON: pdfuaPython } : process.env;
  return new Promise((resolve, reject) => {
    execFile(process.execPath, [renderer, jsonPath, pdfPath], { timeout: 120_000, env }, (err, stdout, stderr) => {
      if (err) {
        // The renderer exits with code 2 when it can't find Chrome.
        const missingChrome = (err as { code?: unknown }).code === 2 || /No Chrome/.test(stderr);
        reject(new Error(missingChrome ? "Chrome/Chromium not found — install Google Chrome or set CHROME_PATH." : stderr.trim() || err.message));
        return;
      }
      resolve(`${stdout}${stderr}`.trim());
    });
  });
}

// ---------- what keeps the PDF from being built ----------

/** The fields every finding record needs (lawyer review, item 6), in the order the PDF prints them. */
const RECORD_FIELDS = [
  ["step", "workflow step"],
  ["role", "role"],
  ["setup", "setup (browser + assistive technology)"],
  ["task", "affected task"],
  ["expected", "expected behavior"],
  ["evidence", "evidence"],
  ["why", "severity rationale"],
  ["fix", "fix (in words; a rule's documentation link isn't a fix)"],
  ["owner", "owner"],
] as const;
type RecordField = (typeof RECORD_FIELDS)[number][0];

export interface RecordProblem {
  id: string;
  title: string;
  pages: string[];
  wcag: string[];
  /** Report fields with nothing recorded. */
  missing: RecordField[];
  /** Mapping and title problems, in plain words. */
  problems: string[];
}

const isLinkOnly = (s: string) => /^https?:\/\/\S+$/.test(s.trim());

/**
 * Each issue whose record is incomplete or whose WCAG mapping needs a decision.
 * Checked on the records as the PDF prints them, so automated findings get credit
 * for what the toolkit fills in (setup, evidence, the tool's severity rating).
 */
export function findingRecordProblems(data: SummaryData, edits: FindingEdits = {}): RecordProblem[] {
  const groups = new Map<string, SummaryFinding[]>();
  for (const f of data.findings) {
    const list = groups.get(f.id!);
    if (list) list.push(f);
    else groups.set(f.id!, [f]);
  }
  const out: RecordProblem[] = [];
  for (const [id, items] of groups) {
    const lead = items[0]!;
    const has = (k: RecordField): boolean => {
      if (k === "fix") return items.some((f) => !!f.remediation?.trim() && !isLinkOnly(f.remediation));
      // A tool's own rating is its rationale; a tester's finding needs the tester's reason.
      if (k === "why") return items.some((f) => !!f.details?.why?.trim() || f.reportedBy !== "manual");
      return items.some((f) => !!f.details?.[k]?.trim());
    };
    const wcag = [...new Set(items.flatMap((f) => f.wcag))];
    const edit = edits[id];
    const confirmed = Array.isArray(edit?.wcag) && edit.wcag.length > 0;
    // Each finding against its own mapping: an issue can group several logs (a component's).
    const problems = !wcag.length
      ? wcagMappingProblems({ wcag, text: "", confirmed })
      : [
          ...new Set(
            items.flatMap((f) =>
              f.wcag.length || confirmed
                ? wcagMappingProblems({ wcag: f.wcag, text: `${f.title}. ${f.description}`, confirmed })
                : [`has a log with no WCAG criterion ("${f.title}"). Add one in the checklist ([x.y.z] after its text), set "wcag" for the whole issue, or move it out with "backlog".`],
            ),
          ),
        ];
    if (items.every((f) => isVagueTitle({ ruleId: f.rule, title: f.title }))) problems.push('has the checklist\'s generic title. Add a "title" that says what fails and where.');
    const missing = RECORD_FIELDS.map(([k]) => k).filter((k) => !has(k));
    if (missing.length || problems.length)
      out.push({ id, title: lead.component ? `'${lead.component}' component` : lead.title, pages: [...new Set(items.flatMap((f) => f.pages))], wcag, missing, problems });
  }
  const rank: Record<Severity, number> = { critical: 0, high: 1, medium: 2, low: 3 };
  const sev = (id: string) => Math.min(...groups.get(id)!.map((f) => rank[f.severity]));
  return out.sort((a, b) => sev(a.id) - sev(b.id) || a.id.localeCompare(b.id));
}

/** Blocked marks that should be exclusions: Blocked is only for in-scope pages testers couldn't reach (lawyer review, item 4). */
export function blockedMisuseProblems(blocked: Array<{ screen: string; reasons: string[] }>): string[] {
  return blocked
    .filter((b) => b.reasons.some((r) => /legacy|feature[- ]?flag/i.test(r)))
    .map(
      (b) =>
        `${b.screen} is marked Blocked (${b.reasons.join("; ")}), but Blocked is only for in-scope pages testers couldn't reach. ` +
        `Add it to an exclusion's "screens" in report-info.json (type "legacy" or "feature-flag", with its effect on the tested workflows) and remove its Blocked line.`,
    );
}

const RECORD_FIELD_LABEL: Record<RecordField, string> = Object.fromEntries(RECORD_FIELDS) as Record<RecordField, string>;

/** One line per problem issue, for the terminal. */
export function formatRecordProblem(p: RecordProblem): string {
  const parts = [...p.problems.map((x) => `WCAG ${p.wcag.join(", ") || "—"} ${x}`.replace(/^WCAG — has/, "Has"))];
  if (p.missing.length) parts.push(`missing: ${p.missing.map((k) => RECORD_FIELD_LABEL[k]).join(", ")}`);
  return `${p.id} ${p.title}: ${parts.join("; ")}`;
}

/**
 * finding-edits.json with a fill-in entry for every problem issue: blanks for what's
 * missing, and an "_about" note (title, pages, what's needed). Values testers already
 * entered are kept; "_about" is dropped from issues that no longer have problems.
 */
export function findingEditsTemplate(edits: FindingEdits, problems: RecordProblem[]): FindingEdits {
  const out: FindingEdits = {};
  for (const [id, e] of Object.entries(edits)) {
    const { _about: _drop, ...rest } = e;
    out[id] = rest;
  }
  for (const p of problems) {
    const e = { ...out[p.id] };
    if (p.problems.some((x) => x.includes("generic title")) && e.title === undefined) e.title = "";
    if (p.problems.some((x) => x.includes('"wcag"') || x.includes("criterion")) && e.wcag === undefined) e.wcag = [];
    for (const k of p.missing) if (e[k] === undefined) e[k] = "";
    e._about = {
      title: p.title,
      wcag: p.wcag,
      pages: p.pages.length > 3 ? [...p.pages.slice(0, 3), `+ ${p.pages.length - 3} more`] : p.pages,
      needs: [...p.problems, ...p.missing.map((k) => `${k}: ${RECORD_FIELD_LABEL[k]}`)],
    };
    out[p.id] = e;
  }
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
}

export { FINDING_EDITS_FILE };
