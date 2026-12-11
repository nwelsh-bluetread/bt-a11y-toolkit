import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { findPersonalData, scanAuditFolder } from "../src/pdf/personal-data.js";

const kinds = (text: string, allow?: string[]) => findPersonalData(text, "f.md", allow).map((h) => h.kind);

describe("personal-data check", () => {
  it("flags things that look like real personal data", () => {
    expect(kinds("Signed in as jane.doe@gmail.com")).toEqual(["email address"]);
    expect(kinds("Called (312) 555-8841 to confirm")).toEqual(["phone number"]);
    expect(kinds("SSN 123-45-6789 shown on screen")).toEqual(["Social Security number"]);
    expect(kinds("Card 4111 1111 1111 1111 accepted")).toEqual(["card number"]);
    expect(kinds("Patient header reads DOB: 04/12/1961")).toEqual(["date of birth"]);
    expect(kinds("VoiceOver read MRN 00482213")).toEqual(["medical record number"]);
  });

  it("accepts generated and reserved values", () => {
    expect(kinds("patient1@example.com, qa@bscheduler.test")).toEqual([]);
    expect(kinds("Call 312-555-0142")).toEqual([]);
    expect(kinds("tester@bluetread.com", ["@bluetread.com"])).toEqual([]);
    expect(kinds("demo.patient@gmail.com", ["demo.patient@gmail.com"])).toEqual([]);
    // WCAG numbers, dates, timestamps and failed-Luhn digit runs aren't personal data.
    expect(kinds("1.4.3 Contrast on 2026-12-11, at 1733900000000, ref 1234 5678 9012 3456")).toEqual([]);
  });

  it("masks the value it reports", () => {
    const [hit] = findPersonalData("x\njane.doe@gmail.com", "notes.md");
    expect(hit).toMatchObject({ file: "notes.md", line: 2 });
    expect(hit!.masked).not.toContain("doe");
  });

  it("scans tester evidence but not generated reports", () => {
    const dir = mkdtempSync(join(tmpdir(), "pd-"));
    mkdirSync(join(dir, "screen-reader", "transcripts"), { recursive: true });
    writeFileSync(join(dir, "checklist.md"), "- [x] 1.1.1\n    Evidence: screenshot of jane.doe@gmail.com\n");
    writeFileSync(join(dir, "screen-reader", "transcripts", "book.md"), "VoiceOver: patient1@example.com, button\n");
    writeFileSync(join(dir, "report.md"), "jane.doe@gmail.com\n");
    writeFileSync(join(dir, "session.json"), JSON.stringify({ urls: ["https://x"], automated: [{ findings: [{ title: "Text reads 123-45-6789" }] }] }));
    const hits = scanAuditFolder(dir, ["patient1@example.com"]);
    expect(hits.map((h) => `${h.file}:${h.kind}`)).toEqual(["checklist.md:email address", "session.json (scan findings):Social Security number"]);
  });
});
