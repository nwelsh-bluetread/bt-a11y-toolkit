import { describe, it, expect } from "vitest";
import { runAudit, computeOverallScore, computeTopIssues } from "../src/audit.js";
import { formatConsole, formatJson, formatMarkdown } from "../src/report.js";
import type { Finding } from "../src/types.js";
import { wcag } from "../src/wcag.js";
import { sampleTree } from "./fixtures.js";

describe("runAudit", () => {
  const assessment = runAudit(sampleTree, { platform: "web", targetLevel: "AA" });

  it("produces findings and a score between 0 and 100", () => {
    expect(assessment.findings.length).toBeGreaterThan(0);
    expect(assessment.overallScore).toBeGreaterThanOrEqual(0);
    expect(assessment.overallScore).toBeLessThanOrEqual(100);
  });

  it("counts severities by unique issue", () => {
    const total =
      assessment.counts.critical +
      assessment.counts.high +
      assessment.counts.medium +
      assessment.counts.low;
    expect(total).toBe(new Set(assessment.findings.map((f) => f.ruleId)).size);
    expect(total).toBeLessThanOrEqual(assessment.findings.length);
  });

  it("produces a scorecard sorted by ascending score", () => {
    const scores = assessment.categories.map((c) => c.score);
    const sorted = [...scores].sort((a, b) => a - b);
    expect(scores).toEqual(sorted);
  });

  it("provides WCAG rollups as percentages", () => {
    for (const level of ["A", "AA", "AAA"] as const) {
      expect(assessment.wcag[level]).toBeGreaterThanOrEqual(0);
      expect(assessment.wcag[level]).toBeLessThanOrEqual(100);
    }
  });
});

describe("computeOverallScore", () => {
  it("returns 100 with no findings", () => {
    expect(computeOverallScore([])).toBe(100);
  });

  let n = 0;
  const issue = (severity: Finding["severity"], ruleId = `rule-${n++}`): Finding => ({ ruleId, title: ruleId, description: "", severity, wcag: wcag("1.1.1") });
  const sev = (s: Finding["severity"], count: number) => Array.from({ length: count }, () => issue(s));

  it("subtracts 10/5/2/0.5 per critical/high/medium/low unique issue, unrounded", () => {
    // 100 − (10×2 + 5×3 + 2×4 + 0.5×1) = 56.5
    expect(computeOverallScore([...sev("critical", 2), ...sev("high", 3), ...sev("medium", 4), ...sev("low", 1)])).toBe(56.5);
  });

  it("never goes below 0", () => {
    expect(computeOverallScore(sev("critical", 11))).toBe(0);
  });

  it("counts an issue reported many times once, at its worst severity", () => {
    // One rule on 3 pages (low, high, low) is one high issue: 100 − 5.
    expect(computeOverallScore([issue("low", "axe:label"), issue("high", "axe:label"), issue("low", "axe:label")])).toBe(95);
  });
});

describe("computeTopIssues", () => {
  it("ranks by weighted severity", () => {
    const findings: Finding[] = [
      { ruleId: "a", title: "A", description: "", severity: "low", wcag: wcag("1.1.1") },
      { ruleId: "b", title: "B", description: "", severity: "critical", wcag: wcag("4.1.2") },
    ];
    const top = computeTopIssues(findings);
    expect(top[0]).toContain("B");
  });
});

describe("formatters", () => {
  const assessment = runAudit(sampleTree, { platform: "web" });

  it("renders the console report with the expected header", () => {
    const out = formatConsole(assessment);
    expect(out).toContain("Accessibility Assessment");
    expect(out).toContain("Overall Score:");
    expect(out).toContain("WCAG AA:");
  });

  it("renders valid JSON", () => {
    expect(() => JSON.parse(formatJson(assessment))).not.toThrow();
  });

  it("renders markdown with a scorecard table", () => {
    const md = formatMarkdown(assessment);
    expect(md).toContain("# Accessibility Assessment");
    expect(md).toContain("## Accessibility Scorecard");
  });
});

describe("computeTopIssues", () => {
  it("labels per-file findings by the issue, not the first file", async () => {
    const { computeTopIssues } = await import("../src/audit.js");
    const f = (file: string): Finding => ({
      ruleId: "rn-image-alt",
      title: `Image has no text alternative (3×) — ${file}`,
      description: "",
      severity: "medium",
      wcag: wcag("1.1.1"),
    });
    expect(computeTopIssues([f("a.tsx"), f("b.tsx")])).toEqual(["Image has no text alternative (2)"]);
  });
});
