import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { computeOverallScore, findingsToAssessment, SCORE_FORMULA } from "../src/audit.js";
import { loadReportInfo, reportInfoProblems, reportInfoTemplate, type ReportInfo } from "../src/pdf/report-info.js";
import { buildSummaryData, rendererPath, type SummaryData } from "../src/pdf/summary.js";
import type { Finding } from "../src/types.js";
import { wcag } from "../src/wcag.js";
import { parseChecklist } from "../src/wizard/checklist-md.js";
import { newSession } from "../src/wizard/session.js";

const { render } = (await import(rendererPath())) as { render: (data: unknown, part?: "summary" | "details") => string };

const info: ReportInfo = {
  organization: "AllScreens Accessibility",
  internal: { product: "BScheduler", developer: "BLUE TREAD L.L.C." },
  dates: { start: "2026-12-01", end: "2026-12-09" },
  build: "BScheduler 4.12.0 (build 2291)",
  environment: "staging, https://staging.example.com",
  roles: ["Patient", "Front-desk staff"],
  languages: ["English (US)"],
  workflows: ["Book an appointment", "Cancel an appointment"],
  setups: [
    { platform: "macOS 15.2", browser: "Safari 18", assistiveTech: "VoiceOver" },
    { platform: "Windows 11", browser: "Chrome 131", assistiveTech: "NVDA 2024.4" },
  ],
  testData: { generatedOnly: true, accounts: ["patient1@example.com", "frontdesk1@example.com"] },
  exclusions: [{ item: "Visit-summary PDFs", type: "pdf", reason: "Out of scope for this release", effect: "Book an appointment: the confirmation PDF (step 5) wasn't tested" }],
  preparedBy: { name: "Alex Tester", role: "Accessibility analyst", date: "2026-12-09" },
  reviewedBy: { name: "Sam Reviewer", role: "QA lead", date: "2026-12-10" },
};

const session = newSession({ name: "BScheduler", type: "web", targets: ["web"], targetLevel: "AA", urls: ["https://staging.example.com/book"] }, [
  { name: "Book", kind: "web", url: "https://staging.example.com/book" },
  { name: "Account", kind: "web", url: "https://staging.example.com/account" },
]);
const findings: Finding[] = [
  { ruleId: "manual:keyboard", title: "Booking step 3 can't be completed with a keyboard", description: "Time slots only respond to a mouse click.", severity: "critical", wcag: wcag("2.1.1"), platforms: ["web"], source: "manual", evidence: { page: "https://staging.example.com/book" } },
  { ruleId: "axe:label", title: "Form field has no label", description: "", severity: "high", wcag: wcag("3.3.2"), platforms: ["web"], source: "axe", evidence: { page: "https://staging.example.com/book" } },
  { ruleId: "axe:contrast", title: "Low contrast text", description: "", severity: "low", wcag: wcag("1.4.3"), platforms: ["web"], source: "axe", evidence: { page: "https://staging.example.com/account" } },
];
const assessment = findingsToAssessment(findings, { platforms: ["web"], targetLevel: "AA" });
// The Account page is blocked: testers couldn't reach it.
const checklist = { ...parseChecklist(""), screenMarks: [{ target: "web" as const, screen: "Account", blocked: { reason: "test account has no access" } }] };
const data = buildSummaryData(session, assessment, checklist, {}, new Date("2026-12-10T12:00:00Z"), info);
/** The text a reader sees: tags and the <title> stripped. */
const visible = (html: string) => html.replace(/<style>[\s\S]*?<\/style>/, "").replace(/<[^>]+>/g, " ").replace(/&#39;/g, "'").replace(/\s+/g, " ");

describe("report-info.json", () => {
  it("rejects the untouched template, so a blank never prints", () => {
    const problems = reportInfoProblems(reportInfoTemplate());
    expect(problems).toEqual(expect.arrayContaining([expect.stringMatching(/^internal must be set/), "build is blank.", "roles has a blank entry.", expect.stringMatching(/^preparedBy.date/)]));
  });

  it("accepts a complete file", () => {
    expect(reportInfoProblems(info)).toEqual([]);
    expect(reportInfoProblems({ ...info, internal: false, exclusions: [] })).toEqual([]);
  });

  it("needs a second, different reviewer on every report, signing after the assessment ends", () => {
    const required = "reviewedBy is required: a second reviewer, different from preparedBy, must review and approve the report.";
    expect(reportInfoProblems({ ...info, reviewedBy: undefined as never })).toContain(required);
    expect(reportInfoProblems({ ...info, internal: false, reviewedBy: undefined as never })).toContain(required);
    expect(reportInfoProblems({ ...info, reviewedBy: { ...info.preparedBy } })).toContain("reviewedBy must be a different person from preparedBy.");
    expect(reportInfoProblems({ ...info, reviewedBy: { ...info.reviewedBy!, date: "2026-11-30" } })).toContain("reviewedBy.date is before the assessment ended (dates.end).");
  });

  it("needs every exclusion typed, with its effect on the tested workflows", () => {
    const x = info.exclusions[0]!;
    expect(reportInfoProblems({ ...info, exclusions: [{ ...x, effect: " " }] })).toEqual([
      'exclusions[0] (Visit-summary PDFs) needs effect: say how it affects the tested workflows, or "None: not part of any tested workflow".',
    ]);
    expect(reportInfoProblems({ ...info, exclusions: [{ ...x, type: "widget" as never }] })).toEqual([
      "exclusions[0] (Visit-summary PDFs) type must be one of: pdf, video, third-party, native-app, legacy, feature-flag, other.",
    ]);
  });

  it("needs a generated-test-data statement and the test accounts", () => {
    const problems = reportInfoProblems({ ...info, testData: { generatedOnly: false as never, accounts: [] } });
    expect(problems.some((p) => p.startsWith("testData.generatedOnly must be true"))).toBe(true);
    expect(problems.some((p) => p.startsWith("testData.accounts"))).toBe(true);
  });

  it("needs the developer's legal name for an internal validation", () => {
    expect(reportInfoProblems({ ...info, internal: { product: "BScheduler", developer: " " } })).toContain("internal.developer is blank.");
  });

  it("needs versions for every browser and screen reader", () => {
    const setups = [
      { platform: "macOS", browser: "Safari 18", assistiveTech: "VoiceOver" },
      { platform: "Windows 11", browser: "Chrome", assistiveTech: "NVDA" },
      { platform: "Windows 11", browser: "Edge 131", assistiveTech: "Keyboard only" },
    ];
    expect(reportInfoProblems({ ...info, setups })).toEqual([
      'setups[0] (Safari 18 + VoiceOver): VoiceOver is versioned by the OS, so platform needs its version, like "macOS 15.2".',
      'setups[1] (Chrome + NVDA): browser needs its version, like "Chrome 131".',
      'setups[1] (Chrome + NVDA): assistiveTech needs its version, like "NVDA 2024.4".',
    ]);
  });

  it("takes Legacy and feature-flag exclusions with the screens they cover", () => {
    const legacy = { item: "Legacy admin pages", type: "legacy" as const, reason: "Being retired", effect: "None: not part of any tested workflow", screens: ["/app/grid"] };
    expect(reportInfoProblems({ ...info, exclusions: [legacy, { ...legacy, type: "feature-flag", screens: [""] }] })).toEqual([
      'exclusions[1] (Legacy admin pages) screens must be a list of checklist screen headings, like "/app/grid".',
    ]);
  });

  it("checks dates", () => {
    expect(reportInfoProblems({ ...info, dates: { start: "2026-12-10", end: "2026-12-01" } })).toContain("dates.start is after dates.end.");
    expect(reportInfoProblems({ ...info, dates: { start: "Dec 1", end: "2026-12-01" } })).toContain("dates.start must be a date like 2026-12-01.");
  });

  it("writes the template when the file is missing and reports it incomplete", () => {
    const dir = mkdtempSync(join(tmpdir(), "report-info-"));
    const first = loadReportInfo(dir);
    expect(first.info).toBeUndefined();
    expect(JSON.parse(readFileSync(join(dir, "report-info.json"), "utf8")).internal).toBeNull();
    writeFileSync(join(dir, "report-info.json"), JSON.stringify(info));
    expect(loadReportInfo(dir).info).toEqual(info);
  });
});

describe("cover statement", () => {
  const st = data.statement!;

  it("fills in the approved wording", () => {
    expect(st.text).toBe(
      "Between December 1, 2026 and December 9, 2026, AllScreens Accessibility assessed BScheduler 4.12.0 (build 2291) (staging, https://staging.example.com) " +
        "against WCAG 2.2 Level AA for the pages, roles, languages and workflows in Table 1. Table 2 identifies the browser and assistive-technology " +
        "combinations used, manual and automated methods, and exclusions. Findings describe the conditions observed. Untested functions and later " +
        "releases require separate assessment. This report provides technical findings for the stated scope. It provides no legal opinion or certification.",
    );
  });

  it("discloses an internal validation and lists both signatures", () => {
    expect(st.kind).toBe("internal");
    expect(st.disclosure).toBe("Internal validation: BScheduler is developed by BLUE TREAD L.L.C., which also operates AllScreens Accessibility.");
    expect(st.signoff.map((s) => s.label)).toEqual(["Preparer", "Second reviewer"]);
  });

  it("lists blocked pages apart from exclusions, and keeps both out of the scope", () => {
    expect(st.exclusions).toEqual([
      { item: "Visit-summary PDFs", type: "PDF", reason: "Out of scope for this release", effect: "Book an appointment: the confirmation PDF (step 5) wasn't tested" },
    ]);
    expect(st.blocked).toEqual([{ item: "Account (Web)", reason: "test account has no access" }]);
    expect(st.scope[0]!.items).toEqual(["Book (https://staging.example.com/book)"]);
  });

  it("can't be replaced by summary-overrides.json", () => {
    const tampered = buildSummaryData(session, assessment, checklist, { statement: { text: "Fully accessible." }, scoreFormula: "x", kind: "quick-scan" }, new Date(), info);
    expect(tampered.statement).toEqual(st);
    expect(tampered.scoreFormula).toBe(SCORE_FORMULA);
    expect(tampered.kind).toBeUndefined();
  });

  it("has no disclosure for a client's product", () => {
    const client = buildSummaryData(session, assessment, checklist, {}, new Date(), { ...info, internal: false });
    expect(client.statement!.kind).toBe("client");
    expect(client.statement!.disclosure).toBeUndefined();
  });
});

describe("rendered PDF", () => {
  const summary = render(data, "summary");
  const details = render(data, "details");
  const cover = summary.slice(0, summary.indexOf('class="page-break scope-page"'));

  it("never calls an internal validation an audit", () => {
    for (const html of [summary, details]) {
      expect(html).toContain("Internal validation ·");
      const words = visible(html).match(/[^.]*\baudit\b[^.]*/gi) ?? [];
      expect(words).toEqual([]);
    }
  });

  it("puts the statement, the disclosure, the critical barrier and the worked score on page 1", () => {
    const text = visible(cover);
    expect(text).toContain(data.statement!.text);
    expect(text).toContain(data.statement!.disclosure);
    expect(text).toContain("Critical barriers");
    expect(text).toContain("Booking step 3 can't be completed with a keyboard");
    // 100 − (10×1 + 5×1 + 2×0 + 0.5×1) = 84.5
    expect(assessment.overallScore).toBe(84.5);
    expect(text).toContain("100 − (10×1 + 5×1 + 2×0 + 0.5×1) = 84.5");
    expect(text).toMatch(/1 blocked page and 1 excluded item: untested, so not scored/);
  });

  it("counts failed, untested and blocked criteria next to the score", () => {
    const levelResults = [
      { level: "A", counts: { pass: 2, fail: 3, na: 0, "platform-na": 0, "not-verified": 25, blocked: 1 } },
      { level: "AA", counts: { pass: 0, fail: 1, na: 0, "platform-na": 0, "not-verified": 23, blocked: 0 } },
    ];
    const text = visible(render({ ...data, levelResults, conformance: { ...data.conformance, pass: 2, applicable: 55 } }, "summary"));
    expect(text).toContain("2 of 55 passed under stated conditions; 4 failed, 48 untested, and 1 blocked.");
  });

  it("prints Tables 1 and 2 and the sign-off after the cover", () => {
    const text = visible(summary);
    expect(text).toContain("Table 1. Scope: pages and screens, roles, languages and workflows tested end to end");
    expect(text).toContain("Workflows tested end to end");
    expect(text).toContain("Table 2. Conditions: browser and screen-reader combinations, methods, test data and exclusions");
    expect(text).toContain("Generated test records only; no real patient or customer data.");
    expect(text).toContain("Blocked (in scope, but couldn't be reached; untested) Account (Web): test account has no access.");
    expect(text).toContain("Prepared by AllScreens Accessibility.");
    expect(text).toMatch(/Second reviewer Sam Reviewer QA lead December 10, 2026/);
    expect(text).toContain("Chrome 131 + NVDA 2024.4 on Windows 11");
    expect(text).toContain("Visit-summary PDFs (PDF): Out of scope for this release. Effect on tested workflows: Book an appointment: the confirmation PDF (step 5) wasn't tested.");
    expect(text).toContain("Sam Reviewer QA lead December 10, 2026");
    expect(text).toContain(SCORE_FORMULA);
  });

  it("refuses a score that doesn't match the formula, and a guided report with no statement", () => {
    expect(() => render({ ...data, overallScore: 90 })).toThrow(/doesn't match the published formula/);
    const { statement: _omit, ...bare } = data;
    expect(() => render(bare)).toThrow(/no "statement"/);
    expect(() => render({ ...bare, kind: "quick-scan" } satisfies Partial<SummaryData>)).not.toThrow();
  });

  it("says None when there's no critical barrier", () => {
    const calm = findings.filter((f) => f.severity !== "critical");
    const a = findingsToAssessment(calm, { platforms: ["web"], targetLevel: "AA" });
    expect(a.overallScore).toBe(computeOverallScore(calm));
    const html = render(buildSummaryData(session, a, checklist, {}, new Date(), info));
    expect(visible(html)).toContain("None observed under the stated conditions.");
  });
});

describe("finding records", () => {
  const detailed: Finding[] = [
    {
      ...findings[0]!,
      details: { step: "Book an appointment › 3. Choose a time", role: "Patient", setup: "Chrome 131 + NVDA 2024.4 on Windows 11", task: "Choosing a time", expected: "Each time slot can be chosen with Tab and Enter", evidence: "evidence/book-time.mp4", why: "Keyboard users can't book at all", owner: "Web team" },
    },
    { ...findings[1]!, nodeId: "#email" },
  ];
  const a = findingsToAssessment(detailed, { platforms: ["web"], targetLevel: "AA" });
  const d = buildSummaryData(session, a, checklist, {}, new Date(), info);
  const html = visible(render(d, "details"));
  const manual = d.findings.find((f) => f.rule === "manual:keyboard")!;
  const scan = d.findings.find((f) => f.rule === "axe:label")!;

  it("gives each group a stable ID, the same on every run", () => {
    const again = buildSummaryData(session, a, checklist, {}, new Date(), info);
    expect(d.findings.map((f) => f.id)).toEqual(again.findings.map((f) => f.id));
    expect(d.findings[0]!.id).toMatch(/^F-[0-9A-F]{6}$/);
    expect(new Set(d.findings.map((f) => f.id)).size).toBe(2);
  });

  it("prints every field in order, using the tester's details", () => {
    const card = html.slice(html.indexOf(manual.id!));
    const order = ["Page, build and step", "Role", "WCAG", "Setup", "Observed barrier", "Expected", "Evidence", "Severity", "Fix", "Owner", "Retest"];
    const at = order.map((label) => card.indexOf(` ${label} `));
    expect(at.every((n) => n > 0)).toBe(true);
    expect([...at].sort((x, y) => x - y)).toEqual(at);
    for (const text of ["/book · step: Book an appointment › 3. Choose a time", "Build: BScheduler 4.12.0 (build 2291)", "Patient", "2.1.1 Keyboard (WCAG 2.2, Level A)", "Chrome 131 + NVDA 2024.4 on Windows 11", "Affected task: Choosing a time", "Each time slot can be chosen with Tab and Enter", "evidence/book-time.mp4", "Critical: Keyboard users can't book at all", "Web team", "Not retested"]) {
      expect(card).toContain(text);
    }
  });

  it("says what's missing on automated findings instead of leaving it blank", () => {
    const card = html.slice(html.indexOf(scan.id!));
    expect(card).toContain("Setup axe-core (automated)");
    expect(card).toContain("Element #email on https://staging.example.com/book");
    expect(card).toContain("WCAG 3.3.2 requires:");
    expect(card).toContain("High: axe (web): axe's own impact rating");
    expect(card).toMatch(/Role Not recorded/);
    expect(card).toMatch(/Owner Not assigned/);
  });

  it("uses only the five statuses", () => {
    const both = visible(render(d, "details")) + visible(render(d, "summary"));
    for (const old of ["Not yet verified", "✓ Pass ", "Web only", " N/A"]) expect(both).not.toContain(old);
    expect(both).toContain("Passed under stated conditions");
    expect(both).toContain("Untested");
  });
});

/** Wording the lawyer ruled out (item 6). The approved statement and disclosure may say what the report is *not*. */
const BANNED: RegExp[] = [
  /\bADA\b/,
  /\bcomplian(t|ce)\b/i,
  /\bcertif(ied|ication|y)\b/i,
  /lawsuit[- ]proof/i,
  /100% accessible/i,
  /fully accessible/i,
  /\bguarantee/i,
  /continuous(ly)? monitor/i,
  /\b(must|need to|required to) comply by\b/i,
  /\blegal deadline/i,
  /\bmeets? (level|wcag)\b/i,
  /\bconformant\b/i,
  /\bbadge\b|\bseal\b/i,
];
const APPROVED = [
  "It provides no legal opinion or certification.",
  "Internal validation: BScheduler is developed by BLUE TREAD L.L.C., which also operates AllScreens Accessibility.",
];
const bannedIn = (text: string) => {
  let t = text;
  for (const ok of APPROVED) t = t.split(ok).join(" ");
  return BANNED.filter((re) => re.test(t)).map(String);
};

describe("banned wording", () => {
  it("never appears in the summary, details or quick-scan PDF, internal or client", () => {
    const client = buildSummaryData(session, assessment, checklist, {}, new Date(), { ...info, internal: false });
    const quick = { ...buildSummaryData(session, findingsToAssessment([], { platforms: ["web"], targetLevel: "AA" }), checklist), kind: "quick-scan" };
    for (const d of [data, client, quick]) {
      for (const part of ["summary", "details"] as const) expect(bannedIn(visible(render(d, part)))).toEqual([]);
    }
  });

  it("never appears in the markdown report", async () => {
    const { formatMarkdown } = await import("../src/report.js");
    const { buildCoverage, formatConformanceMarkdown, formatCoverageMarkdown } = await import("../src/wizard/coverage.js");
    const coverage = buildCoverage(session, checklist);
    expect(bannedIn([formatMarkdown(assessment), formatCoverageMarkdown(coverage), formatConformanceMarkdown(coverage)].join("\n"))).toEqual([]);
  });

  it("never appears in the prospect one-pager", () => {
    const page = readFileSync(new URL("../docs/client/prospect-one-pager.html", import.meta.url), "utf8");
    expect(bannedIn(visible(page))).toEqual([]);
  });
});
