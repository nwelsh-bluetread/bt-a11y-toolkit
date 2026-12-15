import { SCORE_FORMULA } from "./audit.js";
import { severityGuideMarkdown } from "./severity.js";
import type { Assessment, Finding, Platform, Severity } from "./types.js";

/** Readable names for finding sources that aren't self-explanatory. */
const SOURCE_LABEL: Record<string, string> = {
  voiceover: "VoiceOver (scripted screen reader run)",
  "voiceover-ai": "VoiceOver (AI review of the transcript)",
  keyboard: "Keyboard test (automated)",
};

const SEVERITY_LABEL: Record<Severity, string> = {
  critical: "Critical",
  high: "High",
  medium: "Medium",
  low: "Low",
};

const SEVERITY_ICON: Record<Severity, string> = {
  critical: "🔴",
  high: "🟠",
  medium: "🟡",
  low: "🟢",
};

/**
 * Render the compact console-style report shown in the toolkit spec:
 *
 * ```
 * Accessibility Assessment
 * ────────────────────────────
 * Overall Score: 62%
 * ...
 * ```
 */
/** A level's pass rate, or "not assessed" when the audit didn't cover that level. */
function levelPct(pct: number | undefined): string {
  return pct === undefined ? "not assessed" : `${pct}%`;
}

export function formatConsole(assessment: Assessment): string {
  const { overallScore, counts, wcag, topIssues } = assessment;
  const lines: string[] = [];
  lines.push("Accessibility Assessment");
  lines.push("────────────────────────────");
  lines.push(`Overall Score: ${overallScore}/100 (unique issues by severity below)`);
  lines.push(`Critical: ${counts.critical}`);
  lines.push(`High: ${counts.high}`);
  lines.push(`Medium: ${counts.medium}`);
  lines.push(`Low: ${counts.low}`);
  lines.push(`WCAG A:     ${levelPct(wcag.A)}`);
  lines.push(`WCAG AA:    ${levelPct(wcag.AA)}`);
  lines.push(`WCAG AAA:   ${levelPct(wcag.AAA)}`);
  lines.push("Top Issues");
  lines.push("────────────");
  if (topIssues.length === 0) {
    lines.push("None 🎉");
  } else {
    topIssues.forEach((issue, i) => lines.push(`${i + 1}. ${issue}`));
  }
  return lines.join("\n");
}

/** Machine-readable JSON report (pretty-printed). */
export function formatJson(assessment: Assessment): string {
  return JSON.stringify(assessment, null, 2);
}

/** A full Markdown report suitable for the executive/verification deliverables. */
const PLATFORM_NAME: Record<string, string> = { ios: "iOS", android: "Android", web: "Web", "react-native": "React Native" };
const platformNames = (list: readonly string[]) => list.map((p) => PLATFORM_NAME[p] ?? p).join(", ");

/** "· iOS only" / "· iOS + Android" when the assessment covers several platforms. */
function platformTag(f: Finding, all: readonly string[] | undefined): string {
  if (!all || all.length < 2) return "";
  const on = f.platforms?.length ? all.filter((p) => f.platforms!.includes(p as Platform)) : all;
  if (on.length === 0) return "";
  const names = on.map((p) => PLATFORM_NAME[p] ?? p).join(" + ");
  return on.length === all.length ? ` · ${names}` : ` · ${names} only`;
}

export function formatMarkdown(assessment: Assessment): string {
  const { overallScore, counts, wcag, categories, findings, platform, targetLevel, generatedAt } =
    assessment;
  const lines: string[] = [];
  lines.push(`# Accessibility Assessment`);
  lines.push("");
  lines.push(`- **Generated:** ${generatedAt}`);
  lines.push(`- **Platform:** ${assessment.platforms ? platformNames(assessment.platforms) : platform}`);
  lines.push(`- **Target WCAG level:** ${targetLevel}`);
  lines.push(`- **Overall score:** ${overallScore}/100 (100 − 10 per critical, 5 per high, 2 per medium, 0.5 per low unique issue)`);
  lines.push("");

  lines.push(`## Summary`);
  lines.push("");
  lines.push(`| Severity | Unique issues |`);
  lines.push(`| --- | --- |`);
  (Object.keys(counts) as Severity[]).forEach((s) =>
    lines.push(`| ${SEVERITY_ICON[s]} ${SEVERITY_LABEL[s]} | ${counts[s]} |`),
  );
  lines.push("");
  lines.push(`${findings.length} finding${findings.length === 1 ? "" : "s"} logged. ${SCORE_FORMULA}`);
  lines.push("");
  lines.push(...severityGuideMarkdown(assessment.findings));
  lines.push(`| WCAG Level | Passing |`);
  lines.push(`| --- | --- |`);
  lines.push(`| A | ${levelPct(wcag.A)} |`);
  lines.push(`| AA | ${levelPct(wcag.AA)} |`);
  lines.push(`| AAA | ${levelPct(wcag.AAA)} |`);
  lines.push("");

  lines.push(`## Accessibility Scorecard`);
  lines.push("");
  lines.push(`| Category | Score | Priority | Findings |`);
  lines.push(`| --- | --- | --- | --- |`);
  for (const c of categories) {
    lines.push(
      `| ${c.category} | ${c.score}% | ${SEVERITY_ICON[c.severity]} ${SEVERITY_LABEL[c.severity]} | ${c.findingCount} |`,
    );
  }
  lines.push("");

  lines.push(`## Findings`);
  lines.push("");
  if (findings.length === 0) {
    lines.push("No findings. 🎉");
  } else {
    for (const f of sortFindings(findings)) {
      lines.push(`### ${SEVERITY_ICON[f.severity]} ${f.title}${platformTag(f, assessment.platforms)}`);
      lines.push("");
      lines.push(`- **Rule:** \`${f.ruleId}\``);
      lines.push(`- **Severity:** ${SEVERITY_LABEL[f.severity]}`);
      lines.push(`- **WCAG:** ${f.wcag.map((c) => `${c.id} ${c.name} (${c.level})`).join(", ")}`);
      if (f.nodeId || f.nodeType) {
        lines.push(`- **Element:** ${f.nodeType ?? "unknown"}${f.nodeId ? ` (\`${f.nodeId}\`)` : ""}`);
      }
      if (f.platforms?.length) lines.push(`- **Platforms:** ${platformNames(f.platforms)}`);
      if (f.source) lines.push(`- **Source:** ${SOURCE_LABEL[f.source] ?? f.source}`);
      lines.push(`- **Description:** ${f.description}`);
      if (f.remediation) lines.push(`- **Remediation:** ${f.remediation}`);
      for (const key of EVIDENCE_KEYS) {
        const value = f.evidence?.[key];
        if (typeof value === "string" && value) lines.push(`- **${EVIDENCE_LABEL[key]}:** ${value}`);
      }
      lines.push("");
    }
  }

  return lines.join("\n");
}

/** Evidence fields worth surfacing to a human reader, in display order. */
const EVIDENCE_KEYS = ["page", "screen", "screenshot", "notes"] as const;
const EVIDENCE_LABEL: Record<(typeof EVIDENCE_KEYS)[number], string> = {
  page: "Page",
  screen: "Screen",
  screenshot: "Evidence",
  notes: "Notes",
};

const SEVERITY_RANK: Record<Severity, number> = { critical: 0, high: 1, medium: 2, low: 3 };

/** Sort findings by severity (critical first), then by rule id. */
export function sortFindings(findings: Finding[]): Finding[] {
  return [...findings].sort(
    (a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || a.ruleId.localeCompare(b.ruleId),
  );
}
