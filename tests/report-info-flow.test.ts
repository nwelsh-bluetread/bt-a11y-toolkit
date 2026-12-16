import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { reportInfoProblems, reportInfoTemplate } from "../src/pdf/report-info.js";
import type { Choice, Prompter } from "../src/wizard/prompts.js";
import { askReportInfo } from "../src/wizard/report-info-flow.js";
import type { AuditSession } from "../src/wizard/session.js";

/** Answers by matching the question; `undefined` takes the suggested default. Unscripted questions fail the test. */
function scripted(rules: Array<[RegExp, unknown]>): Prompter & { asked: string[]; defaults: Map<string, unknown> } {
  const asked: string[] = [];
  const defaults = new Map<string, unknown>();
  const respond = (message: string, def: unknown) => {
    asked.push(message);
    defaults.set(message, def);
    const rule = rules.find(([re]) => re.test(message));
    if (!rule) throw new Error(`Unscripted prompt: ${message}`);
    return rule[1] === undefined ? def : rule[1];
  };
  return {
    asked,
    defaults,
    select: async (m, _c: Choice<unknown>[], o) => respond(m, o?.default) as never,
    checkbox: async (m) => respond(m, undefined) as never,
    input: async (m, o) => {
      const v = String(respond(m, o?.default) ?? "");
      const ok = o?.validate?.(v) ?? true;
      if (ok !== true) throw new Error(`"${v}" rejected for ${m}: ${ok}`);
      return v;
    },
    confirm: async (m, o) => respond(m, o?.default) as boolean,
  };
}

const session = {
  version: 2,
  createdAt: "2026-12-14T20:27:39.056Z",
  updatedAt: "2026-12-15T19:17:43.297Z",
  project: { name: "AllScreens Accessibility", type: "web", targets: ["web"], targetLevel: "AA", urls: ["https://allscreensaccessibility.com/"] },
  screens: [],
  automated: [
    { tool: "axe", targets: ["web"], ranAt: "2026-12-15T19:17:18.414Z" },
    { tool: "keyboard", targets: ["web"], ranAt: "2026-12-15T19:17:43.296Z" },
    { tool: "voiceover", targets: ["web"], ranAt: "2026-12-15T19:20:00.000Z" },
  ],
} as unknown as AuditSession;
const machine = { platform: "macOS 26.6.2", browser: "Google Chrome 131.0.6778.86", name: "Pat Tester", today: "2026-12-16" };

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "report-info-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));
const saved = () => JSON.parse(readFileSync(join(dir, "report-info.json"), "utf8"));

describe("askReportInfo", () => {
  it("fills in a blank file from suggested answers plus what only a person knows, and it validates", async () => {
    const p = scripted([
      [/Organization/, undefined],
      [/built by a company/, false],
      [/First day|Last day/, undefined],
      [/version and build/, undefined],
      [/Environment/, undefined],
      [/roles|Languages/, undefined],
      [/Workflows/, "Book a discovery call; Request the sample report"],
      [/Setup 1/, undefined],
      [/Add another/, false],
      [/generated test records/, true],
      [/Test accounts/, undefined],
      [/left out of scope/, false],
      [/Prepared by/, undefined],
      [/Your role/, "L2 Software Engineer"],
      [/Date prepared|Date reviewed/, undefined],
      [/reviewer's name/, "Sam Reviewer"],
      [/reviewer's role/, "Reviewer"],
    ]);
    const left = await askReportInfo({ prompter: p, out: () => {} }, dir, session, { machine });
    expect(left).toEqual([]);
    const info = saved();
    expect(reportInfoProblems(info)).toEqual([]);
    expect(info).toMatchObject({
      internal: false,
      dates: { start: "2026-12-15", end: "2026-12-16" },
      build: "Live site as tested on 2026-12-16",
      environment: "production, https://allscreensaccessibility.com",
      roles: ["Visitor (no sign-in)"],
      workflows: ["Book a discovery call", "Request the sample report"],
      setups: [{ platform: "macOS 26.6.2", browser: "Google Chrome 131.0.6778.86", assistiveTech: "Keyboard, VoiceOver" }],
      testData: { generatedOnly: true, accounts: ["None (no sign-in)"] },
      exclusions: [],
      preparedBy: { name: "Pat Tester", date: "2026-12-16" },
    });
  });

  it("asks only for what's missing, and rejects a reviewer who is the preparer", async () => {
    const complete = {
      ...reportInfoTemplate(),
      internal: false,
      dates: { start: "2026-12-14", end: "2026-12-15" },
      build: "1.0",
      environment: "staging",
      roles: ["Visitor"],
      languages: ["English"],
      workflows: ["Browse"],
      setups: [{ platform: "macOS 15.2", browser: "Chrome 131", assistiveTech: "VoiceOver" }],
      testData: { generatedOnly: true, accounts: ["test@example.com"], allow: [] },
      exclusions: [{ item: "Help PDF", type: "pdf", reason: "Third party", effect: "None: not part of any tested workflow" }],
      preparedBy: { name: "Pat Tester", role: "Engineer", date: "2026-12-15" },
      reviewedBy: { name: "", role: "", date: "" },
    };
    writeFileSync(join(dir, "report-info.json"), JSON.stringify(complete));
    const p = scripted([
      [/reviewer's name/, "pat tester"],
      [/reviewer's role|Date reviewed/, undefined],
    ]);
    await expect(askReportInfo({ prompter: p, out: () => {} }, dir, session, { machine })).rejects.toThrow(/different person/);
    expect(p.asked.every((m) => /reviewer/i.test(m))).toBe(true);
    expect(saved().exclusions).toHaveLength(1);
  });

  it("asks nothing when the file is already complete", async () => {
    const complete = {
      ...reportInfoTemplate(),
      internal: false,
      dates: { start: "2026-12-14", end: "2026-12-15" },
      build: "1.0",
      environment: "staging",
      roles: ["Visitor"],
      languages: ["English"],
      workflows: ["Browse"],
      setups: [{ platform: "macOS 15.2", browser: "Chrome 131", assistiveTech: "VoiceOver" }],
      testData: { generatedOnly: true, accounts: ["test@example.com"], allow: [] },
      exclusions: [],
      preparedBy: { name: "Pat Tester", role: "Engineer", date: "2026-12-15" },
      reviewedBy: { name: "Sam Reviewer", role: "Reviewer", date: "2026-12-16" },
    };
    writeFileSync(join(dir, "report-info.json"), JSON.stringify(complete));
    const p = scripted([]);
    expect(await askReportInfo({ prompter: p, out: () => {} }, dir, session, { machine })).toEqual([]);
    expect(p.asked).toEqual([]);
  });
});
