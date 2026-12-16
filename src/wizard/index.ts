/**
 * `bt-a11y start` — the guided audit.
 *
 *   1. A few questions: project name, website / mobile app, WCAG level, then the
 *      screens (found in the code and confirmed) or pages to audit.
 *   2. The automated checks run on their own: React Native code scan, axe, Lighthouse.
 *   3. A per-screen manual checklist is printed and written to a11y-audit/checklist.md,
 *      tailored to what each screen contains. Testers fill it in, then run
 *      `bt-a11y report` to build the audit.
 *
 * Re-running keeps answers already filled in to checklist.md.
 */
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, isAbsolute, join, relative } from "node:path";
import { CONTEXT_DIR } from "../context-check.js";
import { applyContext, mergeContexts, modalsByScreen, parseModals, parseNavigationMap, parseWorkflowModals, UNLISTED_GROUP, type NavigationContext } from "../context.js";
import { MANUAL_CHECKLIST, TEST_MODES, TEST_PASSES, type AuditTarget, type ChecklistItem } from "../checklist.js";
import { isReactNativeProject, RN_RULES, type CodeScanResult } from "../code-scan/react-native.js";
import { FEATURE_LABEL, isFile, screensFromUrls, type ScreenDiscovery, type ScreenInfo } from "../code-scan/screens.js";
import { loadReportInfo } from "../pdf/report-info.js";
import { askReportInfo, type MachineGuesses } from "./report-info-flow.js";
import { buildSummaryData, detailsPdfPath, retestFindings } from "../pdf/summary.js";
import { runQuickScan } from "../quick-scan.js";
import { addKeyboardRun, loadKeyboardResults, writeKeyboardSummary } from "../keyboard/audit-run.js";
import { runWarnings } from "../keyboard/summary.js";
import type { KeyboardProgress } from "../keyboard/runner.js";
import { addScreenReaderRun } from "../screen-reader/audit-run.js";
import { findWorkflowFiles, grepFor, listSessions, listWorkflows, writeBaselines } from "../screen-reader/baseline.js";
import { keyboardResultsDir, screenReaderPaths } from "../screen-reader/paths.js";
import type { Assessment, Finding, Severity, WcagLevel } from "../types.js";
import { findingOnSection, planChecklist, renderChecklist, renderScanDetails, withAddedScreens, type ParsedChecklist, type PlannedGroup } from "./checklist-md.js";
import { browserStackStep, findBrowserStackCsvs } from "./browserstack.js";
import { newRetest, readRetest, RETEST_LABEL, retestPath, saveRetest, type Retest, type RetestResult } from "./retest.js";
import { applyReviews } from "./review.js";
import {
  buildSprintPlan,
  loadEstimateOverrides,
  loadSprintSettings,
  OVERRIDES_FILE,
  saveSprintSettings,
  sprintPlanConsole,
  sprintPlanData,
  sprintPlanPdfName,
  DEFAULT_HOURS_PER_SPRINT,
  type EstimateOverrides,
  type SprintSettings,
  type TeamMember,
} from "./sprint-plan.js";
import type { Prompter } from "./prompts.js";
import { SCANNERS, WEB_CHECKED, webScannersToRun, type ScannerId } from "./web-scanners.js";
import {
  buildSessionAssessment,
  checklistPath,
  installChecklistUi,
  loadChecklist,
  loadSession,
  newSession,
  saveSession,
  SESSION_DIR,
  upsertRun,
  writeReports,
  type AuditSession,
  type MobileStack,
  type ProjectType,
} from "./session.js";

type ScanProgress = (event:
  | { type: "start"; total: number }
  | { type: "page"; url: string; index: number; total: number }
  | { type: "skip"; url: string; error: string }) => void;

type Scanner = (urls: string[], level: WcagLevel, onProgress: ScanProgress) => Promise<Assessment>;

/** Side effects the wizard needs, injectable so the flow can be tested. */
export interface WizardDeps {
  prompter: Prompter;
  cwd: string;
  out: (text: string) => void;
  resolveUrls: (opts: { urls?: string[]; urlsFile?: string; sitemap?: string }) => Promise<string[]>;
  scanAxe: Scanner;
  scanLighthouse: Scanner;
  scanCode: (root: string, level: WcagLevel, platforms: AuditTarget[]) => Promise<CodeScanResult>;
  discoverScreens: (root: string) => Promise<ScreenDiscovery>;
  /** Whether an optional package can be imported. */
  hasModule: (name: string) => Promise<boolean>;
  /** Run a command in `cwd` with inherited stdio; resolves to the exit code. */
  runCommand: (cmd: string, args: string[]) => Promise<number>;
  /** Render a summary JSON to a PDF (quick scan); resolves to whether a PDF was written. */
  buildPdf?: (dataPath: string, pdfPath: string) => Promise<boolean>;
  /** Render a sprint plan JSON to its client PDF; resolves to whether a PDF was written. */
  buildSprintPlanPdf?: (dataPath: string, pdfPath: string) => Promise<boolean>;
  /** Run `bt-a11y sr <args>` (VoiceOver, macOS only); resolves to the exit code. Absent where it can't run. */
  runScreenReader?: (args: string[]) => Promise<number>;
  /** This machine's OS/browser versions and git name, suggested in the report details (tests pass their own). */
  machine?: MachineGuesses;
  /** Milliseconds clock for the run timers (tests pass a fake one). Defaults to Date.now. */
  now?: () => number;
  /** Run the keyboard tests (results saved to a11y-audit/keyboard/results/); resolves to how many pages/workflows ran. */
  runKeyboard?: (opts: { pages: string[]; workflows: "all" | string[]; signIn?: string; onProgress?: KeyboardProgress }) => Promise<number>;
}

const TARGET_LABEL: Record<AuditTarget, string> = { web: "Website", ios: "iOS", android: "Android" };
const MAX_PAGES = 25;

export async function runWizard(deps: WizardDeps): Promise<void> {
  const { prompter: p, cwd, out } = deps;
  const whole = stopwatch(deps);
  out(`\n${bold("BlueTread Accessibility Audit")}\n`);

  let session = loadSession(cwd);
  let fresh = false;
  if (session) out(`Found an audit for ${bold(session.project.name)} (${describeProject(session)}, ${session.screens.length} ${session.project.type === "web" ? "pages" : "screens"}).`);
  const action = await p.select("What would you like to do?", [
    ...(session
      ? [
          { name: "Re-run the scans and refresh the checklist", value: "rerun", description: "Keeps answers already filled in to checklist.md" },
          { name: "Start a new audit", value: "new", description: "Replaces the saved setup and screen list" },
          {
            name: "Report details for the PDF",
            value: "reportinfo",
            description: "Dates, build, scope, browsers and assistive technology, exclusions and sign-off for the PDF's cover and Tables 1 and 2. Pre-filled where the toolkit knows",
          },
          {
            name: "Retest findings after fixes (optional)",
            value: "retest",
            description: "Record each finding as resolved, persisted, or not tested on a new build. Adds a Retest section to the PDF",
          },
          {
            name: "Plan remediation sprints (optional)",
            value: "sprints",
            description: "Hours per unique issue (repeats counted once) packed into sprints for your team, with when each failing criterion clears. Builds a client PDF",
          },
        ]
      : [{ name: "Full audit", value: "new", description: "Automated scans, then a per-screen manual checklist and report" }]),
    { name: "Quick scan of one web page", value: "quick", description: "Automated checks only (axe + Lighthouse) and a summary PDF. Doesn't touch the full audit" },
    ...(deps.runKeyboard
      ? [{ name: "Keyboard test", value: "kb", description: "Tabs through pages in a browser: focus visible, order, traps, unreachable controls. Findings go on the checklist" }]
      : []),
    ...(deps.runScreenReader
      ? [{ name: "Screen reader test (VoiceOver)", value: "sr", description: "VoiceOver on one page, every audit page, or saved workflows; findings go on the checklist. Takes over the Mac while it runs" }]
      : []),
  ]);
  if (action === "quick") {
    await quickScan(deps);
    return;
  }
  if (action === "sr") {
    await screenReaderTest(deps, session);
    return;
  }
  if (action === "kb") {
    await keyboardMenu(deps, session);
    return;
  }
  if (action === "reportinfo" && session) {
    const dir = join(cwd, SESSION_DIR);
    // Complete already: go through every field to change any; otherwise just the missing ones.
    const left = await askReportInfo(deps, dir, session, { all: !!loadReportInfo(dir).info, ...(deps.machine ? { machine: deps.machine } : {}) });
    if (!left.length) out(`Next: run ${bold("npx bt-a11y report")} to build the PDF.`);
    return;
  }
  if (action === "retest" && session) {
    await retestFlow(deps, session);
    return;
  }
  if (action === "sprints" && session) {
    await sprintPlanFlow(deps, session);
    return;
  }
  if (action === "new") session = undefined;

  if (!session) {
    const context = await contextStep(deps);
    session = await setup(deps, context.ctx);
    if (context.files.length) session.context = { files: copyContextFiles(cwd, context.files) };
    fresh = true;
  } else if (session.screens.some((s) => s.kind === "mobile")) {
    session.screens = await refreshScreens(deps, session.screens, loadContext(cwd, session));
  }
  saveSession(cwd, session);

  if (fresh && session.project.targets.includes("web")) await signInStep(deps, session);
  const scanners = session.project.targets.includes("web") ? await webScannersToRun(deps) : [];
  const voiceOver = await screenReaderInAudit(deps, session, fresh);
  if (fresh) await offerGitignore(deps);
  // New audits are asked; re-runs only when there's a BrowserStack export here that hasn't been imported.
  if (session.project.targets.some((t) => t !== "web") && (fresh || findBrowserStackCsvs(cwd).length) && (await browserStackStep(deps, session))) saveSession(cwd, session);

  // ── Everything below runs without prompts ──
  const automated = stopwatch(deps);
  await runAutomated(deps, session, scanners);
  if (voiceOver.length) await runVoiceOver(deps, session, voiceOver);
  const automatedTime = automated.total();
  saveSession(cwd, session);

  const { groups, previous } = writeChecklistFiles(cwd, session);
  const checklistUi = installChecklistUi(cwd);
  const { markdown } = writeReports(cwd, session);

  displayChecklist(deps, session, groups);
  // Answers a person gave — not [!] lines the scan pre-filled.
  const answered = previous.rows.filter((r) => r.status !== "open" && r.reviewed !== false).length;
  out("");
  out(green(`✓ Checklist: ${checklistPath(cwd)}`) + (answered ? dim(` (kept ${answered} answers)`) : ""));
  out(green(`✓ Checklist app: ${checklistUi}`) + dim(" (open it in Chrome or Edge to fill in checklist.md: npx bt-a11y checklist)"));
  out(green(`✓ Report so far (automated results): ${markdown}`));
  out(dim(`\n⏱ Automated checks took ${automatedTime} · whole run ${whole.total()} (including the setup questions)`));
  out(`\nNext: test each screen and mark the checklist, then run ${bold("npx bt-a11y report")} to build the report and summary PDF. It asks for the report details the PDF needs (or fill them in any time from the menu: Report details for the PDF).\n`);
}

async function quickScan(deps: WizardDeps): Promise<void> {
  const { out } = deps;
  const result = await runQuickScan(deps);
  if (!result) return;
  out("");
  out(green(`✓ Report: ${result.markdown}`));
  if (result.pdf) out(green(`✓ Summary PDF: ${result.pdf}`));
  if (result.pdf && existsSync(detailsPdfPath(result.pdf))) out(green(`✓ Details PDF: ${detailsPdfPath(result.pdf)}`));
  out(`\nScore ${result.assessment.overallScore}/100 · ${count(result.assessment.findings)}. Automated checks only: a full audit (${bold("npx bt-a11y")} → Full audit) adds manual testing.\n`);
}

/** Sites behind a login: pick a saved sign-in for the automated page tests (only asked when some are saved). */
/**
 * Retest findings after fixes. Starting one snapshots the findings as they are now (with their
 * IDs); each is then recorded as resolved, persisted, untested or blocked. Saved after every
 * answer, so it can be finished later. Builds the PDF's Retest section.
 */
async function retestFlow(deps: WizardDeps, session: AuditSession): Promise<void> {
  const { prompter: p, cwd, out } = deps;
  const dir = join(cwd, SESSION_DIR);
  // The findings as they stand now, the same way the report counts them.
  const checklist = loadChecklist(cwd, session.screens.map((s) => s.name));
  const reported = applyReviews(session, checklist).session;
  const info = loadReportInfo(dir).info;
  const data = buildSummaryData(reported, buildSessionAssessment(reported, checklist), checklist, {}, new Date(), info);
  const currentIds = new Set(data.findings.map((f) => f.id));

  let retest: Retest | undefined = readRetest(dir);
  if (retest) {
    const done = Object.values(retest.results).filter((r) => r.result).length;
    const total = Object.keys(retest.results).length;
    const what = await p.select(`There's a retest of ${retest.build} (${retest.date}): ${done} of ${total} findings recorded.`, [
      { name: "Continue it", value: "continue" },
      { name: "Start a new retest", value: "new", description: "Replaces it, starting from the findings as they are now" },
      { name: "Remove it", value: "remove", description: "The PDF won't have a Retest section" },
    ]);
    if (what === "remove") {
      unlinkSync(retestPath(dir));
      out(green("✓ Retest removed."));
      return;
    }
    if (what === "new") retest = undefined;
  }

  if (!retest) {
    const findings = retestFindings(data);
    if (!findings.length) {
      out("There are no findings to retest.");
      return;
    }
    out(dim("Retest the findings on the fixed build. Each one is recorded as resolved, persisted, or not tested."));
    const build = await p.input("Build retested (version and build number):", { required: true });
    const date = await p.input("Date of the retest (YYYY-MM-DD):", {
      default: new Date().toISOString().slice(0, 10),
      required: true,
      validate: (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v.trim()) && !Number.isNaN(Date.parse(`${v.trim()}T00:00:00Z`)) ? true : "Use a date like 2026-12-15"),
    });
    const setups = info ? [...info.setups.map((x) => `${x.browser} + ${x.assistiveTech} on ${x.platform}`), info.environment].join("; ") : undefined;
    const conditions = await p.input("Conditions (browsers, assistive technology, environment):", { ...(setups ? { default: setups } : {}), required: true });
    const chosen = await p.checkbox(
      "Findings to retest:",
      findings.map((f) => ({ name: `${f.id} · ${f.severity} · ${f.title}`, value: f.id, checked: true })),
      { required: true },
    );
    retest = newRetest({ findings, score: data.overallScore, scope: data.scopeFingerprint!, date: date.trim(), build: build.trim(), conditions: conditions.trim() });
    for (const id of chosen) retest.results[id] = { result: "" };
    saveRetest(dir, retest);
  }

  const byId = new Map(retest.findings.map((f) => [f.id, f]));
  const pending = Object.entries(retest.results).filter(([, r]) => !r.result).map(([id]) => id);
  for (const [i, id] of pending.entries()) {
    const f = byId.get(id)!;
    const hint = currentIds.has(id) ? "still in the current findings" : "no longer in the current findings";
    const result = await p.select<RetestResult | "later">(`(${i + 1}/${pending.length}) ${id} · ${f.title} ${dim(`(${hint})`)}`, [
      { name: RETEST_LABEL.resolved, value: "resolved" },
      { name: RETEST_LABEL.persisted, value: "persisted" },
      { name: RETEST_LABEL.untested, value: "untested" },
      { name: RETEST_LABEL.blocked, value: "blocked" },
      { name: "Finish later", value: "later", description: "Saves what's recorded so far and stops" },
    ]);
    if (result === "later") break;
    const note = await p.input("Note (optional, Enter to skip):");
    retest.results[id] = { result, ...(note.trim() ? { note: note.trim() } : {}) };
    saveRetest(dir, retest);
  }

  const left = Object.values(retest.results).filter((r) => !r.result).length;
  out("");
  out(green(`✓ Retest saved: ${retestPath(dir)}`));
  out(
    left
      ? `${left} finding${left === 1 ? "" : "s"} still to record. Choose "Retest findings" again to finish; the PDF waits until then.`
      : `Next: update the checklist for what you retested, then run ${bold("npx bt-a11y report")}. The PDF gets a Retest section.`,
  );
}

/**
 * A high-level remediation plan from the findings as they stand: hours per unique issue,
 * packed into sprints for the team's capacity (asked, then remembered), as a client PDF.
 */
async function sprintPlanFlow(deps: WizardDeps, session: AuditSession): Promise<void> {
  const { prompter: p, cwd, out } = deps;
  const dir = join(cwd, SESSION_DIR);
  let overrides: EstimateOverrides;
  try {
    overrides = loadEstimateOverrides(dir);
  } catch (err) {
    out(err instanceof Error ? err.message : String(err));
    out(`Fix ${OVERRIDES_FILE}, or delete it to use the built-in estimates.`);
    return;
  }
  // The findings as they stand now, the same way the report counts them.
  const checklist = loadChecklist(cwd, session.screens.map((s) => s.name));
  const reported = applyReviews(session, checklist).session;
  const data = buildSummaryData(reported, buildSessionAssessment(reported, checklist), checklist, {}, new Date(), loadReportInfo(dir).info);
  if (!data.findings.length) {
    out("There are no findings to plan. Fill in the checklist and run npx bt-a11y report first.");
    return;
  }

  const saved = loadSprintSettings(dir);
  out(dim("Sprints are packed for the team's capacity. Answers are remembered for next time."));
  const positive = (whole: boolean) => (v: string) => {
    const n = Number(v.trim());
    return Number.isFinite(n) && n > 0 && (!whole || Number.isInteger(n)) ? true : `Enter a ${whole ? "whole " : ""}number above 0`;
  };
  const sprintWeeks = Number(await p.input("Sprint length (weeks):", { default: String(saved.sprintWeeks), required: true, validate: positive(true) }));
  const people = Number(await p.input("People working on remediation (developers + QA):", { default: String(saved.team.length), required: true, validate: positive(true) }));
  out(dim("For each person: a name or role (it's printed in the PDF) and the hours they can put into remediation per sprint."));
  const team: TeamMember[] = [];
  for (let i = 0; i < people; i++) {
    const before = saved.team[i];
    const name = (await p.input(`Person ${i + 1}: name or role:`, { default: before?.name ?? `Person ${i + 1}`, required: true })).trim();
    const hoursPerSprint = Number(
      await p.input(`${name}: hours per ${sprintWeeks}-week sprint on remediation:`, {
        default: String(before?.hoursPerSprint ?? saved.team.at(-1)?.hoursPerSprint ?? DEFAULT_HOURS_PER_SPRINT),
        required: true,
        validate: positive(false),
      }),
    );
    team.push({ name, hoursPerSprint });
  }
  const startDate = (
    await p.input("First sprint starts (YYYY-MM-DD, Enter to leave dates out):", {
      default: saved.startDate,
      validate: (v) => (!v.trim() || (/^\d{4}-\d{2}-\d{2}$/.test(v.trim()) && !Number.isNaN(Date.parse(`${v.trim()}T00:00:00Z`))) ? true : "Use a date like 2027-01-04, or leave it empty"),
    })
  ).trim();
  const settings: SprintSettings = { sprintWeeks, team, startDate };
  saveSprintSettings(dir, settings);

  // Issues with no component or file are pointed at the screen they were found on, by its source file.
  const plan = buildSprintPlan(data, settings, overrides, session.screens);
  out("");
  for (const line of sprintPlanConsole(plan)) out(line);

  const now = new Date();
  const dataPath = join(dir, "a11y-sprint-plan.json");
  writeFileSync(dataPath, JSON.stringify(sprintPlanData(data, plan, now), null, 2) + "\n", "utf8");
  out("");
  out(green(`✓ Sprint plan data: ${dataPath}`));
  if (deps.buildSprintPlanPdf) {
    const pdfPath = join(dir, sprintPlanPdfName(now));
    if (await deps.buildSprintPlanPdf(dataPath, pdfPath)) out(green(`✓ Sprint plan PDF: ${pdfPath}`));
  }
  out(dim(`Adjust the estimates in ${join(dir, OVERRIDES_FILE)} (hours per fix type, a rule's fix type, or one issue's hours by F-ID), then run this again.`));
}

async function signInStep(deps: WizardDeps, session: AuditSession): Promise<void> {
  const saved = listSessions(screenReaderPaths(deps.cwd).sessions);
  if (saved.length === 0) return;
  const choice = await deps.prompter.select("Do the pages need a sign-in? (for the keyboard tests)", [
    { name: "No, they're public", value: "" },
    ...saved.map((s) => ({ name: `Use the saved sign-in "${s}"`, value: s })),
  ]);
  if (choice) session.project.signIn = choice;
}

/** Keyboard tests on their own: every audit page, one page, or saved workflows. */
async function keyboardMenu(deps: WizardDeps, session: AuditSession | undefined): Promise<void> {
  const { prompter: p, cwd, out } = deps;
  const saved = listWorkflows(screenReaderPaths(cwd).workflows);
  const auditUrls = session?.project.urls ?? [];
  const what = await p.select("What should the keyboard tests cover?", [
    ...(auditUrls.length ? [{ name: `Every page in this audit (${auditUrls.length}) + saved workflows`, value: "audit" }] : []),
    { name: "One page", value: "page" },
    ...(saved.length ? [{ name: `Saved workflows (${saved.length})`, value: "saved" }] : []),
  ]);
  let pages: string[] = [];
  let workflows: "all" | string[] = [];
  if (what === "audit") {
    pages = auditUrls;
    workflows = "all";
  } else if (what === "saved") {
    workflows = await p.checkbox("Which workflows?", saved.map((w) => ({ name: w.name, value: w.name, description: w.file })), { required: true });
  } else {
    const url = await p.input("Page URL:", { required: true, validate: (v) => (/^https?:\/\//.test(v.trim()) ? true : "Start with http:// or https://") });
    pages = [url.trim()];
  }
  const target = session ?? newSession({ name: "", type: "web", targets: ["web"], targetLevel: "AA", urls: [] });
  await runKeyboardTests(deps, target, pages, workflows);
  if (!session) {
    out(`\nNo audit here, so the results aren't on a checklist. They're saved in ${relative(cwd, keyboardResultsDir(cwd))}/; start a website audit (${bold("npx bt-a11y")}) to review them.\n`);
    return;
  }
  saveSession(cwd, session);
  writeChecklistFiles(cwd, session);
  writeReports(cwd, session);
  out(`\nNext: open ${bold("npx bt-a11y checklist")} and confirm (Fail) or dismiss (Pass/N/A) each "not reviewed yet" line.\n`);
}

/**
 * Optional VoiceOver step of a website audit (macOS). A new audit asks for
 * workflow files and copies them into a11y-audit/screen-reader/workflows/; a
 * re-run offers to run them again. Returns the workflow names to run (none = skip).
 */
async function screenReaderInAudit(deps: WizardDeps, session: AuditSession, fresh: boolean): Promise<string[]> {
  const { prompter: p, cwd, out } = deps;
  if (!deps.runScreenReader || !session.project.targets.includes("web")) return [];
  const paths = screenReaderPaths(cwd);

  if (!fresh) {
    const names = session.screenReader?.workflows ?? [];
    if (names.length === 0) return [];
    const ok = await p.confirm(`Run the ${names.length} VoiceOver workflow${names.length === 1 ? "" : "s"} again? (takes over the Mac for a few minutes per page)`, { default: false });
    return ok ? names : [];
  }

  const add = await p.confirm("Add screen reader testing with VoiceOver? (needs a workflow file; takes over the Mac while it runs)", { default: false });
  if (!add) return [];
  const existing = listWorkflows(paths.workflows);
  let found: { path: string; name: string }[] = [];
  const raw = await p.input("Workflow file(s) or folder (comma-separated):", {
    default: existing.length ? relative(cwd, paths.workflows) : undefined,
    required: true,
    validate: (v) => {
      const r = findWorkflowFiles(splitPaths(v).map((f) => resolvePath(cwd, f)));
      return "error" in r ? r.error : true;
    },
  });
  const r = findWorkflowFiles(splitPaths(raw).map((f) => resolvePath(cwd, f)));
  if ("error" in r) return [];
  found = r.files;

  mkdirSync(paths.workflows, { recursive: true });
  for (const f of found) {
    const dest = join(paths.workflows, basename(f.path));
    if (resolvePath(cwd, f.path) !== dest) copyFileSync(f.path, dest);
  }
  const names = [...new Set(found.map((f) => f.name))];
  session.screenReader = { workflows: names };
  out(dim(`${names.length} VoiceOver workflow${names.length === 1 ? "" : "s"} in ${relative(cwd, paths.workflows)}/. They run after the other automated checks.`));
  return names;
}

/** Run the audit's VoiceOver workflows and add what they found to the session. */
async function runVoiceOver(deps: WizardDeps, session: AuditSession, names: string[]): Promise<void> {
  const { cwd, out } = deps;
  out(`\n${bold("VoiceOver")} ${dim(`— ${names.length} workflow${names.length === 1 ? "" : "s"}`)}`);
  out(yellow("  Hands off the keyboard and mouse until it finishes: VoiceOver drives the whole Mac."));
  const timer = stopwatch(deps);
  await deps.runScreenReader!(["test", "-g", grepFor(names)]);
  const merged = addScreenReaderRun(session, screenReaderPaths(cwd).transcripts, cwd);
  if (!merged) {
    out(red("  ✗ VoiceOver saved no transcripts. Run it on its own later: npx bt-a11y sr test, then npx bt-a11y sr findings"));
    return;
  }
  out(`  ${green("✓")} ${merged.findings} finding${merged.findings === 1 ? "" : "s"} to review · ${timer.total()}${merged.outside.length ? dim(` (${merged.outside.length} page${merged.outside.length === 1 ? "" : "s"} outside the audit, filed under app-wide)`) : ""}`);
}

/**
 * Run VoiceOver on one page, the audit's pages, or saved workflows, then turn the
 * transcripts into findings (pre-filled on the checklist when there's an audit).
 */
async function screenReaderTest(deps: WizardDeps, session: AuditSession | undefined): Promise<void> {
  const { prompter: p, cwd, out } = deps;
  const paths = screenReaderPaths(cwd);
  const saved = listWorkflows(paths.workflows);
  const auditUrls = session?.project.urls ?? [];

  const what = await p.select("What should VoiceOver test?", [
    ...(auditUrls.length
      ? [{ name: `Every page in this audit (${auditUrls.length})`, value: "audit", description: "Reads each page, then Tabs through every control" }]
      : []),
    { name: "One page", value: "page", description: "Reads the page, then Tabs through every control" },
    ...(saved.length
      ? [{ name: `Saved workflows (${saved.length})`, value: "saved", description: `Scripted flows in ${relative(cwd, paths.workflows)}/, e.g. from /sr-workflow` }]
      : []),
  ]);

  let names: string[];
  if (what === "saved") {
    names = await p.checkbox("Which workflows?", saved.map((w) => ({ name: w.name, value: w.name, description: w.file })), { required: true });
  } else {
    const pages =
      what === "audit"
        ? auditUrls
        : [
            (
              await p.input("Page URL:", {
                required: true,
                validate: (v) => (/^https?:\/\//.test(v.trim()) ? true : "Start with http:// or https://"),
              })
            ).trim(),
          ];
    const sessions = listSessions(paths.sessions);
    let signIn: string | undefined;
    if (sessions.length) {
      signIn =
        (await p.select("Sign in first?", [
          { name: "No, the pages are public", value: "" },
          ...sessions.map((s) => ({ name: `Use the saved sign-in "${s}"`, value: s })),
        ])) || undefined;
    } else {
      out(dim(`Pages behind a login: save a sign-in first with npx bt-a11y sr login <url>, then pick it here.`));
    }
    const written = writeBaselines(paths.workflows, pages, { session: signIn });
    const kept = written.filter((b) => !b.written).length;
    out(dim(`${written.length} workflow${written.length === 1 ? "" : "s"} in ${relative(cwd, paths.workflows)}/${kept ? ` (${kept} kept as they were)` : ""}.`));
    names = written.map((b) => b.name);
  }

  out(`\nVoiceOver reads every item aloud, so this takes a few minutes per page. Make sure the site is running.`);
  out(yellow("Keep hands off the keyboard and mouse until it finishes: VoiceOver drives the whole Mac."));
  if (!(await p.confirm("Start VoiceOver now?", { default: true }))) {
    out(`\nNot started. Run it later with ${bold(`npx bt-a11y sr test -g "${grepFor(names)}"`)}, then ${bold("npx bt-a11y sr findings")}.\n`);
    return;
  }
  await deps.runScreenReader!(["test", "-g", grepFor(names)]);
  // Transcripts are saved even when steps fail, so findings always run.
  out("");
  await deps.runScreenReader!(["findings"]);
  if (session) out(`\nNext: open ${bold("npx bt-a11y checklist")} and confirm or dismiss each "not reviewed yet" line.\n`);
}

/** Rewrite checklist.md (keeping testers' answers) and scan-details.md from the session's screens and runs. */
export function writeChecklistFiles(cwd: string, session: AuditSession): { groups: PlannedGroup[]; previous: ParsedChecklist } {
  const previous = loadChecklist(cwd, session.screens.map((s) => s.name));
  // Keep screens testers added in the checklist (e.g. the nav bar) when it's regenerated.
  const screens = withAddedScreens(session.screens, previous);
  const groups = planChecklist(screens, session.project.targets, session.project.targetLevel);
  writeFileSync(
    checklistPath(cwd),
    renderChecklist({
      projectName: session.project.name,
      targetLevel: session.project.targetLevel,
      groups,
      runs: session.automated,
      previous,
      contextFiles: session.context?.files,
      contextModals: modalsByScreen(
        contextDocs(cwd, session).flatMap((text) => [...parseModals(text), ...parseWorkflowModals(text)]),
        screens,
      ),
    }),
    "utf8",
  );
  writeFileSync(
    join(cwd, SESSION_DIR, "scan-details.md"),
    renderScanDetails({ projectName: session.project.name, groups, runs: session.automated }) + "\n",
    "utf8",
  );
  return { groups, previous };
}

// ── 0. Context ───────────────────────────────────────────────────────────────

/** Ask for docs that describe the app (navigation map, sitemap, flows) before anything else. */
async function contextStep(deps: WizardDeps): Promise<{ files: string[]; ctx: NavigationContext }> {
  const { prompter: p, cwd, out } = deps;
  const suggestion = findContextDoc(cwd);
  const raw = await p.input("Any context docs to start from? (navigation map, sitemap, flow notes — paths, comma-separated; Enter to skip)", {
    default: suggestion,
    validate: (v) => {
      const missing = splitPaths(v).filter((f) => !isFile(resolvePath(cwd, f)));
      return missing.length === 0 ? true : `Not found: ${missing.join(", ")}`;
    },
  });
  const files = splitPaths(raw).map((f) => resolvePath(cwd, f));
  if (files.length === 0) return { files, ctx: mergeContexts([]) };

  const ctx = mergeContexts(files.filter((f) => /\.(md|markdown|txt)$/i.test(f)).map((f) => parseNavigationMap(readFileSync(f, "utf8"))));
  const groups = new Set(ctx.screens.map((s) => s.group));
  out(
    ctx.screens.length
      ? dim(`Context: ${ctx.screens.length} screens in ${groups.size} group${groups.size === 1 ? "" : "s"}${ctx.flows.length ? `, ${ctx.flows.length} navigation links` : ""}.`)
      : dim("Context saved with the audit (no screen tables found to read)."),
  );
  return { files, ctx };
}

/** Likely context docs, offered as the default: an a11y-context/ folder (docs/client/ai-context-prompt.md), else a nav map in the repo root or docs/. */
function findContextDoc(cwd: string): string | undefined {
  const prepared = join(cwd, CONTEXT_DIR);
  if (existsSync(prepared)) {
    const docs = readdirSync(prepared).filter((f) => /\.(md|markdown)$/i.test(f)).sort((a, b) => Number(!/nav|map|route/i.test(a)) - Number(!/nav|map|route/i.test(b)));
    if (docs.length) return docs.map((f) => `${CONTEXT_DIR}/${f}`).join(", ");
  }
  for (const dir of [".", "docs", "doc"]) {
    const abs = join(cwd, dir);
    if (!existsSync(abs)) continue;
    const hit = readdirSync(abs).find((f) => /^(nav(igation)?[-_ ]?map|site[-_ ]?map|screens|routes|navigation)\.(md|markdown)$/i.test(f));
    if (hit) return dir === "." ? hit : `${dir}/${hit}`;
  }
  return undefined;
}

/**
 * Add context docs to an existing audit (`bt-a11y context add`), e.g. workflows.md after the
 * navigation map, and rewrite the checklist from them, keeping answers. No scans are re-run.
 */
export function addContextFiles(cwd: string, session: AuditSession, files: string[]): void {
  const added = copyContextFiles(cwd, files);
  session.context = { files: [...new Set([...(session.context?.files ?? []), ...added])] };
  saveSession(cwd, session);
  writeChecklistFiles(cwd, session);
}

function copyContextFiles(cwd: string, files: string[]): string[] {
  const dir = join(cwd, SESSION_DIR, "context");
  mkdirSync(dir, { recursive: true });
  return files.map((f) => {
    copyFileSync(f, join(dir, basename(f)));
    return `context/${basename(f)}`;
  });
}

/** Text of the audit's context docs (navigation map, sitemap, notes). */
function contextDocs(cwd: string, session: AuditSession): string[] {
  return (session.context?.files ?? [])
    .map((f) => join(cwd, SESSION_DIR, f))
    .filter((f) => existsSync(f) && /\.(md|markdown|txt)$/i.test(f))
    .map((f) => readFileSync(f, "utf8"));
}

/** Re-read the context docs saved with the audit. */
function loadContext(cwd: string, session: AuditSession): NavigationContext {
  return mergeContexts(contextDocs(cwd, session).map((text) => parseNavigationMap(text)));
}

function splitPaths(value: string): string[] {
  return value.split(",").map((s) => s.trim()).filter(Boolean);
}

function resolvePath(cwd: string, path: string): string {
  const expanded = path.replace(/^~(?=\/|$)/, homedir());
  return isAbsolute(expanded) ? expanded : join(cwd, expanded);
}

// ── 1. Setup ─────────────────────────────────────────────────────────────────

async function setup(deps: WizardDeps, ctx: NavigationContext): Promise<AuditSession> {
  const { prompter: p, cwd, out } = deps;

  const name = await p.input("Project / client name:", { default: detectProjectName(cwd), required: true });
  const type = await p.select<ProjectType>("What are you auditing?", [
    { name: "Mobile app (iOS + Android)", value: "mobile" },
    { name: "Website / web app", value: "web" },
    { name: "Both", value: "both" },
  ]);
  const targetLevel = await p.select<WcagLevel>(
    "Target WCAG conformance level?",
    [
      { name: "A", value: "A", description: "Minimum — removes the most severe barriers" },
      { name: "AA (recommended)", value: "AA", description: "The usual target. Includes all of Level A" },
      { name: "AAA", value: "AAA", description: "Enhanced — rarely required for a whole product" },
    ],
    { default: "AA" },
  );

  const targets: AuditTarget[] = [];
  if (type !== "web") targets.push("ios", "android");
  if (type !== "mobile") targets.push("web");
  const stack: MobileStack | undefined = type === "web" ? undefined : detectStack(cwd);

  const screens: ScreenInfo[] = [];
  if (type !== "web") screens.push(...(await mobileScreens(deps, stack!, ctx)));
  let urls: string[] | undefined;
  if (type !== "mobile") {
    urls = await webPages(deps);
    screens.push(...screensFromUrls(urls));
  }
  out("");
  return newSession({ name, type, targets, stack, targetLevel, urls }, screens);
}

/** Find screens (code + context doc), let the user pick groups in scope, and confirm or edit the list. */
async function mobileScreens(deps: WizardDeps, stack: MobileStack, ctx: NavigationContext): Promise<ScreenInfo[]> {
  const { prompter: p, cwd, out } = deps;
  let detected: ScreenInfo[] = [];

  if (stack === "react-native") {
    out(dim("\nLooking for screens in the navigation code…"));
    try {
      detected = (await deps.discoverScreens(cwd)).screens;
    } catch (err) {
      out(red(`Couldn't read the navigation code: ${message(err)}`));
    }
  } else if (ctx.screens.length === 0) {
    out(dim(`\nNo React Native project here${stack === "unknown" ? "" : ` (looks like ${stack})`} — the code scan only supports React Native, so list the screens yourself.`));
  }
  let screens = applyContext(detected, ctx);

  if (screens.length > 0) {
    printScreens(out, screens, stack === "react-native");
    const groups = [...new Set(screens.map((s) => s.group).filter((g): g is string => Boolean(g)))];
    if (groups.length > 1) {
      const chosen = await p.checkbox(
        "Which parts of the app are in scope?",
        groups.map((g) => ({ name: `${g} (${screens.filter((s) => s.group === g).length})`, value: g, checked: g !== UNLISTED_GROUP })),
        { required: true },
      );
      screens = screens.filter((s) => !s.group || chosen.includes(s.group));
    }
    if (await p.confirm(`Audit these ${screens.length} screens?`, { default: true })) return screens;
  } else if (stack === "react-native") {
    out(dim("No screens found in the navigation code."));
  }

  const raw = await p.input("Screens to audit (comma-separated):", {
    default: screens.map((s) => s.name).join(", ") || undefined,
    required: true,
  });
  const all = applyContext(detected, ctx);
  return splitNames(raw).map((name) => all.find((s) => s.name === name) ?? { name, kind: "mobile" as const });
}

function printScreens(out: (t: string) => void, screens: ScreenInfo[], fromCode: boolean): void {
  const grouped = screens.some((s) => s.group);
  const notInCode = fromCode ? screens.filter((s) => !s.file).length : 0;
  out(`\nFound ${bold(String(screens.length))} screens${notInCode ? dim(` (${notInCode} listed in the context doc but not found in code — their contents are unknown)`) : ""}:`);
  if (!grouped) {
    for (const s of screens) {
      const features = s.features?.length ? dim(` · ${s.features.map((f) => FEATURE_LABEL[f]).join(", ")}`) : "";
      out(`  • ${s.name.padEnd(24)} ${dim(s.file ?? "")}${features}`);
    }
    return;
  }
  for (const group of [...new Set(screens.map((s) => s.group ?? "Other"))]) {
    const names = screens.filter((s) => (s.group ?? "Other") === group).map((s) => (fromCode && !s.file ? `${s.name}*` : s.name));
    out(`  ${bold(group)} ${dim(`(${names.length})`)}`);
    out(dim(`    ${names.join(", ")}`));
  }
  if (notInCode) out(dim("  * not found in code"));
}

/** Re-discover screens on a re-run: keep the user's list, refresh files/features and context details. */
async function refreshScreens(deps: WizardDeps, saved: ScreenInfo[], ctx: NavigationContext): Promise<ScreenInfo[]> {
  let fresh: ScreenInfo[] = [];
  try {
    fresh = (await deps.discoverScreens(deps.cwd)).screens;
  } catch {
    // Not a React Native project (or unreadable) — context alone can still refresh details.
  }
  const all = applyContext(fresh, ctx);
  // Keep the user's selection, refreshed and in the current logical order (hand-added screens last).
  const position = new Map(all.map((s, i) => [s.name, i]));
  return saved
    .map((s, i) => ({ s: s.kind === "mobile" ? (all.find((f) => f.name === s.name) ?? s) : s, i }))
    .sort((a, b) => (position.get(a.s.name) ?? all.length + a.i) - (position.get(b.s.name) ?? all.length + b.i))
    .map(({ s }) => s);
}

async function webPages(deps: WizardDeps): Promise<string[]> {
  const { prompter: p, cwd, out } = deps;
  for (;;) {
    const raw = await p.input("Pages to audit — URLs (space-separated), a sitemap URL, or a URL list file:", {
      default: ["urls.txt", `${CONTEXT_DIR}/urls.txt`].find((f) => existsSync(join(cwd, f))),
      required: true,
    });
    const tokens = splitList(raw);
    let urls: string[] = [];
    try {
      if (tokens.length === 1 && !/^https?:\/\//.test(tokens[0]!)) {
        if (!isFile(join(cwd, tokens[0]!))) {
          out(red(`Not a URL or a file: ${tokens[0]}`));
          continue;
        }
        urls = await deps.resolveUrls({ urlsFile: join(cwd, tokens[0]!) });
      } else if (tokens.length === 1 && /sitemap|\.xml$/i.test(tokens[0]!)) {
        out(dim("Reading sitemap…"));
        urls = await deps.resolveUrls({ sitemap: tokens[0]! });
      } else {
        const bad = tokens.filter((t) => !/^https?:\/\//.test(t));
        if (bad.length) {
          out(red(`Each URL must start with http:// or https:// (${bad.join(", ")})`));
          continue;
        }
        urls = await deps.resolveUrls({ urls: tokens });
      }
    } catch (err) {
      out(red(`Couldn't get the page list: ${message(err)}`));
      continue;
    }
    if (urls.length === 0) {
      out(red("No pages found."));
      continue;
    }
    if (urls.length > MAX_PAGES && !(await p.confirm(`Found ${urls.length} pages. Audit all of them? (No = first ${MAX_PAGES})`, { default: false }))) {
      urls = urls.slice(0, MAX_PAGES);
    }
    out(dim(`${urls.length} page(s).`));
    return urls;
  }
}

async function offerGitignore(deps: WizardDeps): Promise<void> {
  const { prompter: p, cwd, out } = deps;
  if (!existsSync(join(cwd, ".git"))) return;
  const path = join(cwd, ".gitignore");
  const current = existsSync(path) ? readFileSync(path, "utf8") : "";
  if (current.split("\n").some((l) => l.trim().replace(/\/$/, "") === SESSION_DIR)) return;
  if (await p.confirm(`Add ${SESSION_DIR}/ to .gitignore so audit findings aren't committed?`, { default: true })) {
    appendFileSync(path, `${current && !current.endsWith("\n") ? "\n" : ""}${SESSION_DIR}/\n`);
    out(dim(`Added ${SESSION_DIR}/ to .gitignore.`));
  }
}

// ── 2. Automated checks ──────────────────────────────────────────────────────

async function runAutomated(deps: WizardDeps, session: AuditSession, scanners: ScannerId[]): Promise<void> {
  const { out, cwd } = deps;
  const { targets, targetLevel, stack, urls } = session.project;
  const mobile = targets.filter((t) => t !== "web");
  out(bold("\nRunning automated checks…"));

  if (mobile.length > 0 && (stack === "react-native" || isReactNativeProject(cwd))) {
    const timer = stopwatch(deps);
    try {
      const result = await deps.scanCode(cwd, targetLevel, mobile);
      upsertRun(session, {
        tool: "rn-code-scan",
        targets: mobile,
        ranAt: new Date().toISOString(),
        filesScanned: result.filesScanned,
        checked: result.checked,
        signals: result.signals,
        findings: result.findings,
      });
      out(`\n${green("✓")} React Native code scan ${dim(`— ${result.filesScanned} files · ${result.checked.length} WCAG criteria checked · ${timer.total()}`)}`);
      printFindingSummary(out, result.findings);
    } catch (err) {
      out(red(`\n✗ Code scan failed: ${message(err)}`));
    }
  } else if (mobile.length > 0) {
    out(dim("\n– No code scan (not a React Native project). The manual checklist covers every criterion."));
  }

  for (const tool of scanners) {
    out(`\n${bold(SCANNERS[tool].label)} ${dim(`— ${urls!.length} page(s)`)}`);
    const scan = tool === "axe" ? deps.scanAxe : deps.scanLighthouse;
    const timer = stopwatch(deps);
    try {
      const assessment = await scan(urls!, targetLevel, (e) => {
        if (e.type === "page") out(dim(`  [${e.index + 1}/${e.total}] ${e.url}${timer.progress(e.index, e.total)}`));
        else if (e.type === "skip") out(red(`  ! skipped ${e.url} (${e.error})`));
      });
      upsertRun(session, {
        tool,
        targets: ["web"],
        ranAt: new Date().toISOString(),
        pages: urls!.length,
        wcag: assessment.wcag,
        checked: WEB_CHECKED[tool],
        findings: assessment.findings,
      });
      out(`${green("✓")} ${SCANNERS[tool].label} ${dim(`— ${count(assessment.findings)} · ${timer.total()}`)}`);
    } catch (err) {
      out(red(`✗ ${SCANNERS[tool].label} failed after ${timer.total()}: ${message(err)}`));
    }
  }

  if (targets.includes("web") && urls?.length && deps.runKeyboard) {
    if (await deps.hasModule("playwright")) await runKeyboardTests(deps, session, urls, "all");
    else out(dim("\n– No keyboard tests (needs Playwright: npm install -D playwright)."));
  }
}

/** Run the keyboard tests and add what they found to the session. */
async function runKeyboardTests(deps: WizardDeps, session: AuditSession, pages: string[], workflows: "all" | string[]): Promise<void> {
  const { out, cwd } = deps;
  out(`\n${bold("Keyboard tests")} ${dim(`— ${pages.length} page${pages.length === 1 ? "" : "s"}${workflows === "all" ? " + saved workflows" : workflows.length ? ` + ${workflows.length} workflow${workflows.length === 1 ? "" : "s"}` : ""}`)}`);
  const timer = stopwatch(deps);
  try {
    await deps.runKeyboard!({
      pages,
      workflows,
      signIn: session.project.signIn,
      onProgress: (e) => {
        if (e.type === "start") out(dim(`  [${e.index + 1}/${e.total}] ${e.name}${timer.progress(e.index, e.total)}`));
        if (e.type === "error") out(red(`  ! ${e.name}: ${e.error}`));
      },
    });
  } catch (err) {
    out(red(`✗ Keyboard tests failed after ${timer.total()}: ${message(err)}`));
    return;
  }
  for (const { result } of loadKeyboardResults(cwd).filter(({ result }) => pages.includes(result.name))) {
    for (const w of runWarnings(result)) out(yellow(`  ⚠ ${result.name}: ${w}`));
  }
  const merged = addKeyboardRun(session, cwd);
  const summary = writeKeyboardSummary(cwd, session.project.name || undefined);
  if (merged) out(`${green("✓")} Keyboard tests ${dim(`— ${merged.findings.length} finding${merged.findings.length === 1 ? "" : "s"} to review · ${timer.total()}`)}`);
  if (summary) out(dim(`  Every check, pass or fail, per page: ${relative(cwd, summary)}`));
}

function printFindingSummary(out: (t: string) => void, findings: Finding[]): void {
  const byRule = new Map<string, Finding[]>();
  for (const f of findings) byRule.set(f.ruleId, [...(byRule.get(f.ruleId) ?? []), f]);
  if (byRule.size === 0) {
    out(dim("  No issues found in code — the manual checklist still needs to confirm."));
    return;
  }
  const ordered = [...byRule].sort((a, b) => SEVERITY_ORDER[a[1][0]!.severity] - SEVERITY_ORDER[b[1][0]!.severity]);
  for (const [ruleId, list] of ordered) {
    const places = list.reduce((n, f) => n + ((f.evidence?.lines as number[] | undefined)?.length ?? 1), 0);
    out(`  ${red("✗")} ${RN_RULES[ruleId]?.title ?? ruleId} ${dim(`— ${places} place${places === 1 ? "" : "s"} in ${list.length} file${list.length === 1 ? "" : "s"} · ${list[0]!.severity}`)}`);
  }
}

// ── 3. Display the checklist ─────────────────────────────────────────────────

function displayChecklist(deps: WizardDeps, session: AuditSession, groups: PlannedGroup[]): void {
  const { out } = deps;
  for (const group of groups) {
    const screens = group.sections.filter((s) => s.screen).map((s) => s.screen!);
    const noun = group.kind === "web" ? "page" : "screen";
    const platforms = group.targets.map((t) => TARGET_LABEL[t]);
    out(`\n${bold(`Manual checklist — ${group.title} · WCAG ${session.project.targetLevel}`)}`);
    out(
      dim(
        `${screens.length} ${noun}${screens.length === 1 ? "" : "s"}. Go ${noun} by ${noun}, doing every check on each ${noun} (screen reader → voice → visual → touch → cognitive → keyboard)` +
          (platforms.length > 1 ? ` — all of ${platforms[0]} first, then the same passes on ${platforms.slice(1).join(" and ")}.` : "."),
      ),
    );

    // Each check, with how many screens it's done on (or app-wide).
    const onCount = new Map<string, { item: ChecklistItem; screens: number; appWide: boolean; ifPresent: boolean }>();
    for (const section of group.sections) {
      for (const { item, ifPresent } of section.checks) {
        const entry = onCount.get(item.id) ?? { item, screens: 0, appWide: false, ifPresent: false };
        if (section.screen) entry.screens++;
        else entry.appWide = true;
        if (ifPresent) entry.ifPresent = true;
        onCount.set(item.id, entry);
      }
    }
    const order = new Map(MANUAL_CHECKLIST.map((i, n) => [i.id, n]));
    let n = 0;
    for (const testPass of TEST_PASSES) {
      const inPass = testPass.modes.flatMap((m) =>
        [...onCount.values()].filter((c) => c.item.mode === m).sort((a, b) => order.get(a.item.id)! - order.get(b.item.id)!),
      );
      if (inPass.length === 0) continue;
      const lines = inPass.reduce((sum, c) => sum + c.screens + (c.appWide ? 1 : 0), 0);
      ++n;
      out(`\n  ${bold(TEST_PASSES.length > 1 ? `${n}. ${testPass.title}` : testPass.title)} ${dim(`(${inPass.length} checks · ${lines} to mark per platform)`)}`);
      for (const mode of testPass.modes.map((id) => TEST_MODES.find((m) => m.id === id)!)) {
        const checks = inPass.filter((c) => c.item.mode === mode.id);
        if (checks.length === 0) continue;
        if (testPass.modes.length > 1) out(`    ${dim(mode.title)}`);
        for (const c of checks) {
          const where = [c.screens ? `${c.screens} ${noun}${c.screens === 1 ? "" : "s"}` : "", c.appWide ? (c.ifPresent ? "app-wide, if present" : "app-wide") : ""].filter(Boolean).join(" + ");
          out(`      ☐ ${c.item.title} ${dim(`(${c.item.wcag.join(", ")}) — ${where}`)}`);
        }
      }
    }

    const flagged = screens
      .map((screen) => ({ screen, n: session.automated.flatMap((r) => r.findings).filter((f) => findingOnSection(f, { heading: "", screen, checks: [] }, screens)).length }))
      .filter((x) => x.n > 0);
    if (flagged.length) {
      out(`\n  ${yellow("⚑ Automated findings by " + noun + ":")} ${dim(flagged.map((x) => `${x.screen.name} (${x.n})`).join(", "))}`);
    }
  }
}

// ── Helpers ──────────────────────────────────────────────────────────────────

const SEVERITY_ORDER: Record<Severity, number> = { critical: 0, high: 1, medium: 2, low: 3 };

function describeProject(session: AuditSession): string {
  return `${session.project.targets.map((t) => TARGET_LABEL[t]).join(" + ")} · WCAG ${session.project.targetLevel}`;
}

function detectProjectName(cwd: string): string {
  try {
    const pkg = JSON.parse(readFileSync(join(cwd, "package.json"), "utf8")) as { name?: string };
    if (pkg.name) return pkg.name;
  } catch {
    // No package.json — fall back to the folder name.
  }
  return basename(cwd);
}

function detectStack(cwd: string): MobileStack {
  if (isReactNativeProject(cwd)) return "react-native";
  if (existsSync(join(cwd, "pubspec.yaml"))) return "flutter";
  if (existsSync(join(cwd, "ios")) || existsSync(join(cwd, "android"))) return "native";
  return "unknown";
}

function splitList(value: string): string[] {
  return value.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean);
}

function splitNames(value: string): string[] {
  return [...new Set(value.split(",").map((s) => s.trim()).filter(Boolean))];
}

function count(findings: Finding[]): string {
  return `${findings.length} finding${findings.length === 1 ? "" : "s"}`;
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** "8s", "1m 05s", "1h 02m". */
export function formatDuration(ms: number): string {
  const sec = Math.max(0, Math.round(ms / 1000));
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ${String(sec % 60).padStart(2, "0")}s`;
  return `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, "0")}m`;
}

/** A step's stopwatch: time so far, an estimate of what's left, and the total at the end. */
function stopwatch(deps: WizardDeps) {
  const now = deps.now ?? Date.now;
  const start = now();
  return {
    /** ` · 1m 05s, ~3m left` for item `index` (0-based, about to start) of `total`. */
    progress: (index: number, total: number) => {
      const ms = now() - start;
      const left = index > 0 && index < total ? `, ~${formatDuration((ms / index) * (total - index))} left` : "";
      return ` · ${formatDuration(ms)}${left}`;
    },
    total: () => formatDuration(now() - start),
  };
}

const color = process.stdout.isTTY && !process.env.NO_COLOR;
const ansi = (code: string) => (s: string) => (color ? `\x1b[${code}m${s}\x1b[0m` : s);
const bold = ansi("1");
const dim = ansi("2");
const green = ansi("32");
const red = ansi("31");
const yellow = ansi("33");
