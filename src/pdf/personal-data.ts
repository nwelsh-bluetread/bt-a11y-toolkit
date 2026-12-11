/**
 * A safety net against real patient or customer data in audit evidence.
 *
 * Audits use generated test records only. Before the PDF is built, everything
 * testers and tools saved under a11y-audit/ (checklist notes, VoiceOver
 * transcripts and captures, keyboard results, scan findings, retest notes) is
 * searched for things that look like personal data: email addresses, phone
 * numbers, US Social Security numbers, card numbers, dates of birth and
 * medical record numbers. Anything on the report's test-account or allow list
 * is skipped. A match stops the PDF.
 *
 * It can't prove data is generated; it only catches the obvious slips.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

export interface PersonalDataHit {
  /** Path relative to the audit folder, and 1-based line. */
  file: string;
  line: number;
  kind: string;
  /** The match with most characters hidden, so the warning doesn't repeat the data. */
  masked: string;
}

/** Domains reserved for examples and testing (RFC 2606 / 6761). */
const TEST_DOMAIN = /(^|\.)(example\.(com|org|net)|test|example|invalid|localhost)$/i;

const luhn = (digits: string) => {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2) d = d * 2 > 9 ? d * 2 - 9 : d * 2;
    sum += d;
  }
  return sum % 10 === 0;
};

const PATTERNS: Array<{ kind: string; re: RegExp; keep?: (m: string) => boolean }> = [
  { kind: "email address", re: /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, keep: (m) => !TEST_DOMAIN.test(m.split("@")[1]!) },
  // US numbers with separators; 555-01xx is reserved for fiction.
  { kind: "phone number", re: /(?<![\d.])(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}(?![\d.])/g, keep: (m) => !/555[\s.-]?01\d\d$/.test(m.replace(/\D*$/, "")) },
  { kind: "Social Security number", re: /(?<![\d-])\d{3}-\d{2}-\d{4}(?![\d-])/g },
  // 15-16 digits: payment cards, and not millisecond timestamps (13 digits).
  { kind: "card number", re: /(?<!\d)(?:\d[ -]?){14,15}\d(?!\d)/g, keep: (m) => luhn(m.replace(/\D/g, "")) && !/^(\d)\1+$/.test(m.replace(/\D/g, "")) },
  { kind: "date of birth", re: /\b(?:DOB|D\.O\.B\.|date of birth|birth ?date)\b\s*[:#-]?\s*\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4}/gi },
  { kind: "medical record number", re: /\b(?:MRN|medical record(?: number| no\.?)?|patient ID)\b\s*[:#-]?\s*[A-Z0-9-]*\d[A-Z0-9-]{3,}/gi },
];

function mask(s: string): string {
  return s.replace(/[A-Za-z0-9]/g, (c, i: number) => (i < 1 || i >= s.length - 2 ? c : "•"));
}

/** Search one file's text. `allow` entries are exact values or "@domain" for a whole email domain. */
export function findPersonalData(text: string, file: string, allow: string[] = []): PersonalDataHit[] {
  const exact = new Set(allow.map((a) => a.trim().toLowerCase()).filter(Boolean));
  const domains = [...exact].filter((a) => a.startsWith("@"));
  const allowed = (m: string) => {
    const v = m.trim().toLowerCase();
    return exact.has(v) || exact.has(v.replace(/\D/g, "")) || domains.some((d) => v.endsWith(d));
  };
  const hits: PersonalDataHit[] = [];
  text.split(/\r?\n/).forEach((line, i) => {
    for (const { kind, re, keep } of PATTERNS) {
      for (const m of line.matchAll(re)) {
        const value = m[0];
        if ((keep && !keep(value)) || allowed(value)) continue;
        hits.push({ file, line: i + 1, kind, masked: mask(value) });
      }
    }
  });
  return hits;
}

/** Files the toolkit writes from other files (reports, the PDF data, the checklist app), and live sign-in tokens. */
const SKIP = /(^|\/)(report\.(md|json)|scan-details\.md|a11y-audit-summary\.json|report-info\.json|checklist\.html|session\.json|sessions\/.*|test-results\/.*|context\/.*)$/;
const TEXT = /\.(md|txt|json|log|csv)$/i;

/**
 * Search everything testers and tools saved in the audit folder. session.json is
 * searched for its findings only (it also holds URLs and setup answers).
 */
export function scanAuditFolder(auditDir: string, allow: string[] = []): PersonalDataHit[] {
  if (!existsSync(auditDir)) return [];
  const hits: PersonalDataHit[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      const rel = relative(auditDir, path).split("\\").join("/");
      if (statSync(path).isDirectory()) {
        if (!SKIP.test(`${rel}/x`)) walk(path);
      } else if (TEXT.test(name) && !SKIP.test(rel) && !/^a11y-audit-summary/.test(name)) {
        hits.push(...findPersonalData(readFileSync(path, "utf8"), rel, allow));
      }
    }
  };
  walk(auditDir);
  const session = join(auditDir, "session.json");
  if (existsSync(session)) {
    try {
      const s = JSON.parse(readFileSync(session, "utf8")) as { automated?: Array<{ findings?: unknown[] }> };
      const text = (s.automated ?? []).flatMap((r) => (r.findings ?? []).map((f) => JSON.stringify(f))).join("\n");
      hits.push(...findPersonalData(text, "session.json (scan findings)", allow).map((h) => ({ ...h, line: 0 })));
    } catch {
      // An unreadable session is reported elsewhere.
    }
  }
  return hits;
}
