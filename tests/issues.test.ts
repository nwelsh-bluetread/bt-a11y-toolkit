/** Lawyer review, items 4 and 6–9: unique issues, finding-edits.json, WCAG mapping checks, complete records, exclusions vs. blocked. */
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { computeOverallScore, findingsToAssessment } from "../src/audit.js";
import { applyFindingEdits, failureWcag, issueIds, issueKeys, uniqueIssues, wcagMappingProblems } from "../src/issues.js";
import type { ReportInfo } from "../src/pdf/report-info.js";
import { blockedMisuseProblems, buildSummaryData, findingEditsTemplate, findingRecordProblems, rendererPath } from "../src/pdf/summary.js";
import type { Finding } from "../src/types.js";
import { wcag } from "../src/wcag.js";
import { parseChecklist } from "../src/wizard/checklist-md.js";
import { allFindings, checklistFindings, loadChecklist, newSession, saveSession } from "../src/wizard/session.js";

const { render } = (await import(rendererPath())) as { render: (data: unknown, part?: "summary" | "details") => string };
const visible = (html: string) => html.replace(/<style>[\s\S]*?<\/style>/, "").replace(/<[^>]+>/g, " ").replace(/&#39;/g, "'").replace(/\s+/g, " ");

const info: ReportInfo = {
  organization: "AllScreens Accessibility",
  internal: { product: "BScheduler", developer: "BLUE TREAD L.L.C." },
  dates: { start: "2026-12-01", end: "2026-12-09" },
  build: "BScheduler 4.12.0 (build 2291)",
  environment: "staging",
  roles: ["Patient"],
  languages: ["English (US)"],
  workflows: ["Book an appointment"],
  setups: [{ platform: "Windows 11", browser: "Chrome 131", assistiveTech: "NVDA 2024.4" }],
  testData: { generatedOnly: true, accounts: ["patient1@example.com"] },
  exclusions: [],
  preparedBy: { name: "Alex Tester", role: "Accessibility analyst", date: "2026-12-09" },
  reviewedBy: { name: "Sam Reviewer", role: "QA lead", date: "2026-12-10" },
};

const BOOK = "https://staging.example.com/book";
const ACCOUNT = "https://staging.example.com/account";
const axe = (ruleId: string, page: string, severity: Finding["severity"] = "high", ids = ["4.1.2"]): Finding => ({
  ruleId: `axe:${ruleId}`,
  title: `${ruleId} problem`,
  description: `${ruleId} problem`,
  severity,
  wcag: wcag(...ids),
  source: "axe",
  nodeId: "#el",
  remediation: `https://dequeuniversity.com/rules/axe/4.10/${ruleId}`,
  evidence: { page },
});
const manual = (title: string, ids: string[], severity: Finding["severity"] = "high"): Finding => ({
  ruleId: "manual:other",
  title,
  description: title,
  severity,
  wcag: wcag(...ids),
  source: "manual",
  evidence: { screen: "/book" },
});
const idOf = (findings: Finding[], i: number) => issueIds(issueKeys(findings)).get(issueKeys(findings)[i]!)!;

describe("unique issues (item 8)", () => {
  it("counts one rule on many pages once, at its worst severity, in the score and the totals", () => {
    const findings = [axe("label", BOOK, "low"), axe("label", ACCOUNT, "high"), axe("label", BOOK, "low"), axe("contrast", BOOK, "medium", ["1.4.3"])];
    const issues = uniqueIssues(findings);
    expect(issues.map((i) => [i.key, i.severity, i.findings.length])).toEqual([
      ["axe:label", "high", 3],
      ["axe:contrast", "medium", 1],
    ]);
    const a = findingsToAssessment(findings);
    expect(a.counts).toEqual({ critical: 0, high: 1, medium: 1, low: 0 });
    expect(a.overallScore).toBe(100 - 5 - 2);
    expect(computeOverallScore(findings)).toBe(93);
  });

  it("gives every issue the same F-ID on every run", () => {
    const findings = [axe("label", BOOK), axe("contrast", BOOK, "medium", ["1.4.3"])];
    expect(idOf(findings, 0)).toMatch(/^F-[0-9A-F]{6}$/);
    expect(idOf([...findings].reverse(), 1)).toBe(idOf(findings, 0));
  });
});

describe("finding-edits.json", () => {
  const findings = [axe("label", BOOK), axe("label", ACCOUNT), manual("Edit bookable services button does not work", []), manual("Save button can't be reached", ["2.1.1"]), manual("Save button skipped by Tab", ["2.1.1"])];
  const [label, , bug, reach, skipped] = [0, 1, 2, 3, 4].map((i) => idOf(findings, i));

  it("renames, remaps, adds a real fix and the report fields", () => {
    const { findings: out, problems } = applyFindingEdits(findings, {
      [label!]: { title: "Booking and Account form fields have no label", wcag: ["1.3.1", "4.1.2"], fix: "Add a <label for> to each field.", role: "Patient", owner: "Web team", step: "" },
    });
    expect(problems).toEqual([]);
    const edited = out.filter((f) => f.ruleId === "axe:label");
    expect(edited).toHaveLength(2);
    for (const f of edited) {
      expect(f.title).toBe("Booking and Account form fields have no label");
      expect(f.wcag.map((w) => w.id)).toEqual(["1.3.1", "4.1.2"]);
      expect(f.remediation).toBe("Add a <label for> to each field.");
      // Blank values from the fill-in template change nothing.
      expect(f.details).toEqual({ role: "Patient", owner: "Web team" });
    }
    // Renaming doesn't change the issue (or its F-ID).
    expect(idOf(out, 0)).toBe(label);
  });

  it("moves a functional bug to the backlog and counts a duplicate once, cross-referenced", () => {
    const { findings: out, backlog } = applyFindingEdits(findings, {
      [bug!]: { backlog: "Functional bug: the button does nothing for anyone" },
      [skipped!]: { duplicateOf: reach! },
    });
    expect(backlog).toEqual([{ id: bug, title: "Edit bookable services button does not work", reason: "Functional bug: the button does nothing for anyone", pages: ["/book"] }]);
    expect(out.some((f) => f.title.startsWith("Edit bookable"))).toBe(false);
    const merged = out.find((f) => f.title === "Save button skipped by Tab")!;
    expect(merged.mergedFrom).toBe(skipped);
    expect(idOf(out, out.indexOf(merged))).toBe(reach);
    // label + reach: two issues, both high.
    expect(uniqueIssues(out)).toHaveLength(2);
    expect(computeOverallScore(out)).toBe(90);
  });

  it("reports edits it can't apply", () => {
    const { problems } = applyFindingEdits(findings, { "F-000000": { title: "x" }, [reach!]: { duplicateOf: "F-FFFFFF" }, [label!]: { wcag: ["9.9.9"] } });
    expect(problems).toEqual([
      "F-000000 in finding-edits.json matches no finding. Its text may have changed in the checklist; move the edit to its new F-ID.",
      `${reach}: duplicateOf F-FFFFFF isn't an issue in this report (or the duplicates loop).`,
      `${label}: unknown WCAG criteria 9.9.9.`,
    ]);
  });
});

describe("WCAG mapping (item 7)", () => {
  const check = (ids: string[], text: string, confirmed = false) => wcagMappingProblems({ wcag: ids, text, confirmed });

  it("needs a criterion, or a move to the backlog", () => {
    expect(check([], "Edit button does not work")[0]).toMatch(/^has no WCAG criterion/);
  });

  it("uses 2.1.2 only for real traps", () => {
    expect(check(["2.1.1", "2.1.2"], "Datepicker: no way to reach close button")[0]).toMatch(/only for keyboard traps/);
    expect(check(["2.1.2"], "Focus cycles inside the page and never leaves it")).toEqual([]);
    expect(check(["2.1.2"], "Focus is trapped in the date picker")).toEqual([]);
  });

  it("flags keyboard issues filed under 2.5.3 and modal focus outside 2.4.3", () => {
    expect(check(["2.5.3"], "Details button (+) not focusable at all")[0]).toMatch(/keyboard problem, which is 2.1.1/);
    expect(check(["2.1.1"], "quick-popup: no way to focus on this popup")).toEqual(['reads like a modal focus problem, which is 2.4.3 (Focus Order). Set "wcag".']);
    expect(check(["2.4.3"], "Dialog doesn't return focus")).toEqual([]);
  });

  it("takes a mapping set in finding-edits.json as confirmed", () => {
    expect(check(["2.5.3"], "Details button not focusable", true)).toEqual([]);
  });

  it("maps a keyboard check failure to 2.1.1, or 2.1.2 only when it describes a trap", () => {
    expect(failureWcag("keyboard-operable", ["2.1.1", "2.1.2"], "Work queue: no way to tab into each item")).toEqual(["2.1.1"]);
    expect(failureWcag("keyboard-operable", ["2.1.1", "2.1.2"], "Focus gets stuck in the editor")).toEqual(["2.1.2"]);
    expect(failureWcag("focus-order", ["1.3.2", "2.4.3"], "x")).toEqual(["1.3.2", "2.4.3"]);
    const parsed = parseChecklist(
      ["# Website", "", "## All checks, screen by screen", "", "### /book", "", "- [!] **2.1.1, 2.1.2** Everything works with a keyboard, and there are no keyboard traps · `keyboard-operable`: Work queue: no way to tab into each item (high)"].join("\n"),
    );
    expect(checklistFindings(parsed).map((f) => f.wcag.map((w) => w.id))).toEqual([["2.1.1"]]);
  });
});

describe("complete finding records (item 6)", () => {
  const session = newSession({ name: "BScheduler", type: "web", targets: ["web"], targetLevel: "AA", urls: [BOOK] }, [{ name: "/book", kind: "web", url: BOOK }]);
  const findings = [axe("label", BOOK), manual("Not everything works with a keyboard, or focus gets trapped", ["2.1.1", "2.1.2"], "critical")];
  findings[1]!.ruleId = "manual:keyboard-operable";
  const data = (f: Finding[]) => buildSummaryData(session, findingsToAssessment(f), parseChecklist(""), {}, new Date("2026-12-10T12:00:00Z"), info);
  const [label, keyboard] = [0, 1].map((i) => idOf(findings, i));

  it("lists what each issue is missing, most severe first, and doesn't accept a rule link as the fix", () => {
    const problems = findingRecordProblems(data(findings));
    expect(problems.map((p) => p.id)).toEqual([keyboard, label]);
    // A scan finding gets its setup, evidence and severity rationale from the tool.
    expect(problems[1]!.missing).toEqual(["step", "role", "task", "expected", "fix", "owner"]);
    expect(problems[0]!.missing).toEqual(["step", "role", "setup", "task", "expected", "evidence", "why", "fix", "owner"]);
    // The generic title mentions traps, so 2.1.2 isn't queried until it's renamed.
    expect(problems[0]!.problems).toEqual(['has the checklist\'s generic title. Add a "title" that says what fails and where.']);
    const slots = { ...manual("Time slots can't be reached with Tab", ["2.1.1", "2.1.2"], "critical"), ruleId: "manual:keyboard-operable" };
    expect(findingRecordProblems(data([slots]))[0]!.problems).toEqual([
      'is mapped to 2.1.2, which is only for keyboard traps (focus can\'t leave). Something that can\'t be reached is 2.1.1. Set "wcag".',
    ]);
  });

  it("passes once finding-edits.json fills every field", () => {
    const full = { step: "Book › 3. Choose a time", role: "Patient", setup: "Chrome 131 + NVDA 2024.4", task: "Choosing a time", expected: "Each slot works with Tab and Enter", evidence: "evidence/book.mp4", why: "Keyboard users can't book", fix: "Make each slot a button.", owner: "Web team" };
    const edits = { [label!]: full, [keyboard!]: { ...full, title: "Time slots can't be reached with Tab", wcag: ["2.1.1"] } };
    const edited = applyFindingEdits(findings, edits).findings;
    expect(findingRecordProblems(data(edited), edits)).toEqual([]);
  });

  it("writes a fill-in entry per problem issue and keeps what testers entered", () => {
    const problems = findingRecordProblems(data(findings));
    const template = findingEditsTemplate({ [label!]: { role: "Patient", _about: "old" } }, problems);
    expect(template[label!]).toMatchObject({ role: "Patient", step: "", fix: "", owner: "" });
    expect(template[keyboard!]).toMatchObject({ title: "", why: "" });
    expect((template[keyboard!]!._about as { needs: string[] }).needs).toContain("owner: owner");
  });
});

describe("exclusions vs. blocked (item 4)", () => {
  it("rejects Blocked for Legacy and feature-flag pages", () => {
    expect(blockedMisuseProblems([{ screen: "/app/grid", reasons: ["Legacy"] }, { screen: "/public/contact", reasons: ["Feature flag turned off"] }, { screen: "/account/session-locked", reasons: ["page does not load"] }])).toHaveLength(2);
  });

  it("drops excluded screens from the scope, the checklist and the findings, and lists them as exclusions", () => {
    const cwd = mkdtempSync(join(tmpdir(), "excluded-"));
    const dir = join(cwd, "a11y-audit");
    mkdirSync(dir);
    const session = newSession({ name: "BScheduler", type: "web", targets: ["web"], targetLevel: "AA", urls: [BOOK] }, [
      { name: "/book", kind: "web", url: BOOK },
      { name: "/app/grid", kind: "web", url: "https://staging.example.com/app/grid" },
    ]);
    session.automated.push({ tool: "axe", targets: ["web"], ranAt: "2026-12-02T10:00:00Z", findings: [axe("label", BOOK), axe("region", "https://staging.example.com/app/grid", "medium", ["1.3.1"])] } as never);
    saveSession(cwd, session);
    writeFileSync(
      join(dir, "checklist.md"),
      [
        "# Website",
        "",
        "## All checks, screen by screen",
        "",
        "### /book",
        "",
        "- [ ] **2.4.2** Pages have descriptive titles · `page-titled`",
        "",
        "### /app/grid",
        "",
        "> **Blocked:** Legacy",
        "",
        "- [ ] **2.4.2** Pages have descriptive titles · `page-titled`",
      ].join("\n"),
    );
    const legacy = { item: "Legacy grid", type: "legacy" as const, reason: "Being retired", effect: "None: not part of any tested workflow", screens: ["/app/grid"] };
    writeFileSync(join(dir, "report-info.json"), JSON.stringify({ ...info, exclusions: [legacy] }));
    const checklist = loadChecklist(cwd, session.screens.map((s) => s.name));
    expect(checklist.excludedScreens).toEqual(["/app/grid"]);
    expect(checklist.rows.map((r) => r.screen)).toEqual(["/book"]);
    expect(checklist.screenMarks).toEqual([]);
    expect(allFindings(session, checklist).map((f) => f.ruleId)).toEqual(["axe:label"]);
    const d = buildSummaryData(session, findingsToAssessment(allFindings(session, checklist)), checklist, {}, new Date(), { ...info, exclusions: [legacy] });
    expect(d.statement!.scope[0]!.items).toEqual([BOOK]);
    expect(d.statement!.exclusions).toEqual([{ item: "Legacy grid (/app/grid)", type: "Legacy page", reason: "Being retired", effect: "None: not part of any tested workflow" }]);
    expect(d.statement!.blocked).toEqual([]);
  });
});

describe("score section (item 9)", () => {
  const session = newSession({ name: "BScheduler", type: "web", targets: ["web"], targetLevel: "AA", urls: [BOOK] }, [{ name: "/book", kind: "web", url: BOOK }]);
  const many = Array.from({ length: 11 }, (_, i) => axe(`rule-${i}`, BOOK, "critical"));
  const findings = [...many, axe("rule-0", ACCOUNT, "critical")];
  const text = visible(render(buildSummaryData(session, findingsToAssessment(findings), parseChecklist(""), {}, new Date(), info), "summary"));

  it("prints 0/100, Doesn't conform yet, the worked formula, and the raw counts beside the score", () => {
    expect(text).toContain("0 /100 Doesn't conform yet");
    expect(text).toContain("100 − (10×11 + 5×0 + 2×0 + 0.5×0) = 0 (floored at 0): unique issues, each counted once (12 findings logged).");
    expect(text).toMatch(/11 Total issues 11 ■ Critical 0 ▲ High 0 ● Medium 0 ○ Low/);
    expect(text).toContain("It can't go below 0. Excluded items and blocked screens weren't tested");
  });

  it("shows unique issues in the tiles", () => {
    expect(text).toMatch(/11 Total issues/);
  });
});
