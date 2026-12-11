import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { findingsToAssessment, SCORE_FORMULA } from "../src/audit.js";
import { buildSummaryData, rendererPath } from "../src/pdf/summary.js";
import type { Finding } from "../src/types.js";
import { wcag } from "../src/wcag.js";
import { emptyChecklist } from "../src/wizard/checklist-md.js";
import { runWizard, type WizardDeps } from "../src/wizard/index.js";
import type { Choice, Prompter } from "../src/wizard/prompts.js";
import { loadRetest, newRetest, retestProblems, retestSection, type Retest } from "../src/wizard/retest.js";
import { newSession, saveSession } from "../src/wizard/session.js";

const { render } = (await import(rendererPath())) as { render: (data: unknown, part?: "summary" | "details") => string };

const finding = (title: string, severity: Finding["severity"], c: string): Finding => ({
  ruleId: `manual:${title}`,
  title,
  description: title,
  severity,
  wcag: wcag(c),
  platforms: ["web"],
  source: "manual",
  evidence: { page: "https://example.test/book" },
});
const findings = [finding("Time slots need a mouse", "critical", "2.1.1"), finding("Field has no label", "high", "3.3.2"), finding("Low contrast hint", "low", "1.4.3")];
const session = newSession({ name: "BScheduler", type: "web", targets: ["web"], targetLevel: "AA", urls: ["https://example.test/book"] }, [
  { name: "Book", kind: "web", url: "https://example.test/book" },
]);
const data = buildSummaryData(session, findingsToAssessment(findings, { platforms: ["web"], targetLevel: "AA" }), emptyChecklist());
const ids = Object.fromEntries(data.findings.map((f) => [f.title, f.id!]));

function retestOf(results: Retest["results"], scope = data.scopeFingerprint!): Retest {
  const r = newRetest({
    findings: data.findings.map((f) => ({ id: f.id!, title: f.title, severity: f.severity, wcag: f.wcag, pages: f.pages })),
    score: data.overallScore,
    scope,
    date: "2026-12-15",
    build: "BScheduler 4.12.1 (build 2310)",
    conditions: "Chrome 131 + NVDA 2024.4 on Windows 11, staging",
  });
  r.results = results;
  return r;
}

describe("retest section", () => {
  const r = retestOf({
    [ids["Time slots need a mouse"]!]: { result: "resolved" },
    [ids["Field has no label"]!]: { result: "persisted", note: "Still unlabeled on Safari" },
    [ids["Low contrast hint"]!]: { result: "blocked" },
  });

  it("fills in the approved sentence, counting untested and blocked as could not be tested", () => {
    const s = retestSection(r, { score: 80, scope: data.scopeFingerprint! });
    expect(s.text).toBe(
      `We retested ${r.findings.map((f) => f.id).join(", ").replace(/, (?=[^,]*$)/, " and ")} on BScheduler 4.12.1 (build 2310), December 15, 2026, under Chrome 131 + NVDA 2024.4 on Windows 11, staging. ` +
        "Of 3 findings, 1 resolved, 1 persisted and 1 could not be tested.",
    );
    expect(s.rows.find((x) => x.id === ids["Field has no label"])).toMatchObject({ result: "Persisted", note: "Still unlabeled on Safari" });
  });

  it("compares scores only when the scope and formula are identical", () => {
    expect(retestSection(r, { score: 80, scope: data.scopeFingerprint! }).comparison).toEqual({ before: data.overallScore, after: 80 });
    expect(retestSection(r, { score: 80, scope: "different" }).comparison).toEqual({ omitted: expect.stringMatching(/scope .* changed/) });
    const oldFormula = { ...r, baseline: { ...r.baseline, formula: "old" } };
    expect(retestSection(oldFormula, { score: 80, scope: data.scopeFingerprint! }).comparison).toEqual({ omitted: expect.stringMatching(/formula changed/) });
    expect(r.baseline.formula).toBe(SCORE_FORMULA);
  });

  it("only lists the findings that were retested", () => {
    const one = retestOf({ [ids["Time slots need a mouse"]!]: { result: "resolved" } });
    expect(retestSection(one, { score: 1, scope: "" }).text).toMatch(/^We retested F-[0-9A-F]+ on .*Of 1 finding, 1 resolved, 0 persisted and 0 could not be tested\.$/);
  });

  it("isn't printed until every chosen finding has a result", () => {
    expect(retestProblems(retestOf({ [ids["Time slots need a mouse"]!]: { result: "" } }))).toContain(
      `results.${ids["Time slots need a mouse"]}.result must be resolved, persisted, untested or blocked.`,
    );
    expect(retestProblems(retestOf({}))).toContain("No finding has a retest result yet.");
    expect(retestProblems(r)).toEqual([]);
  });

  it("goes in the PDF, and on each finding's Retest field", () => {
    const withRetest = buildSummaryData(session, findingsToAssessment(findings, { platforms: ["web"], targetLevel: "AA" }), emptyChecklist(), {}, new Date(), undefined, r);
    const html = render({ ...withRetest, kind: "quick-scan" }, "summary").replace(/<[^>]+>/g, " ").replace(/&#39;/g, "'").replace(/\s+/g, " ");
    expect(html).toContain("Retest " + withRetest.retest!.text);
    expect(html).toContain("Score before the retest");
    const details = render({ ...withRetest, kind: "quick-scan" }, "details").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    expect(details).toContain("Persisted on December 15, 2026 (BScheduler 4.12.1 (build 2310)): Still unlabeled on Safari");
  });
});

describe("retest in the wizard", () => {
  let cwd: string;
  beforeEach(() => {
    cwd = mkdtempSync(join(tmpdir(), "bt-a11y-retest-"));
  });
  afterEach(() => rmSync(cwd, { recursive: true, force: true }));

  function scripted(rules: Array<{ match: RegExp; answer: unknown }>): Prompter & { log: string[] } {
    const log: string[] = [];
    const respond = (m: string, c?: Choice<unknown>[]) => {
      log.push(m);
      const rule = rules.find((r) => r.match.test(m));
      if (!rule) throw new Error(`Unscripted prompt: ${m}`);
      return typeof rule.answer === "function" ? (rule.answer as (m: string, c?: Choice<unknown>[]) => unknown)(m, c) : rule.answer;
    };
    return {
      log,
      select: async (m, c) => respond(m, c as Choice<unknown>[]) as never,
      checkbox: async (m, c) => respond(m, c as Choice<unknown>[]) as never,
      input: async (m, o) => (respond(m) ?? o?.default ?? "") as string,
      confirm: async (m, o) => (respond(m) ?? o?.default) as boolean,
    };
  }
  const deps = (prompter: Prompter): WizardDeps & { output: string[] } => {
    const output: string[] = [];
    const fail = async (): Promise<never> => {
      throw new Error("should not run");
    };
    return { output, prompter, cwd, out: (t) => output.push(t), resolveUrls: async () => [], scanAxe: fail, scanLighthouse: fail, scanCode: fail, discoverScreens: fail, hasModule: async () => true, runCommand: async () => 0 };
  };

  it("is offered once there's an audit, snapshots the findings, and saves each answer so it can be finished later", async () => {
    const s = newSession({ name: "BScheduler", type: "web", targets: ["web"], targetLevel: "AA", urls: ["https://example.test/book"] }, [
      { name: "Book", kind: "web", url: "https://example.test/book" },
    ]);
    s.automated.push({ tool: "axe", targets: ["web"], ranAt: "2026-12-01T00:00:00Z", findings: findings.map((f) => ({ ...f, source: "axe", ruleId: `axe:${f.title}` })) });
    saveSession(cwd, s);
    writeFileSync(join(cwd, "a11y-audit", "checklist.md"), "");

    let answered = 0;
    const p = scripted([
      { match: /What would you like to do/, answer: (_: string, c?: Choice<unknown>[]) => (expect(c!.map((x) => x.value)).toContain("retest"), "retest") },
      { match: /Build retested/, answer: "BScheduler 4.12.1" },
      { match: /Date of the retest/, answer: "2026-12-15" },
      { match: /Conditions/, answer: "Chrome 131 + NVDA on Windows 11" },
      { match: /Findings to retest/, answer: (_: string, c?: Choice<unknown>[]) => c!.map((x) => x.value) },
      { match: /^\(\d\/3\)/, answer: () => (++answered === 1 ? "resolved" : "later") },
      { match: /Note/, answer: "Fixed in 4.12.1" },
    ]);
    await runWizard(deps(p));
    const dir = join(cwd, "a11y-audit");
    const saved = JSON.parse(readFileSync(join(dir, "retest.json"), "utf8")) as Retest;
    expect(saved.findings).toHaveLength(3);
    expect(Object.values(saved.results).filter((r) => r.result)).toEqual([{ result: "resolved", note: "Fixed in 4.12.1" }]);
    expect(loadRetest(dir).problems.length).toBeGreaterThan(0);

    // Finish it later: only the two left are asked.
    const q = scripted([
      { match: /What would you like to do/, answer: "retest" },
      { match: /There's a retest of BScheduler 4\.12\.1/, answer: "continue" },
      { match: /^\(\d\/2\)/, answer: "persisted" },
      { match: /Note/, answer: "" },
    ]);
    await runWizard(deps(q));
    expect(q.log.filter((m) => /^\(\d\/2\)/.test(m))).toHaveLength(2);
    expect(loadRetest(dir).retest).toBeDefined();

    // Remove it: no Retest section.
    await runWizard(deps(scripted([{ match: /What would you like to do/, answer: "retest" }, { match: /There's a retest/, answer: "remove" }])));
    expect(existsSync(join(dir, "retest.json"))).toBe(false);
  });
});
