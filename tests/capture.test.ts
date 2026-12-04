import { describe, expect, it } from "vitest";
import type { ScreenInfo } from "../src/code-scan/screens.js";
import { insertCapture } from "../src/screen-reader/capture.js";
import { parseChecklist, planChecklist, renderChecklist } from "../src/wizard/checklist-md.js";

const screens: ScreenInfo[] = [
  { name: "/account/login", kind: "web", url: "https://app.test/account/login" },
  { name: "/app/scheduler", kind: "web", url: "https://app.test/app/scheduler" },
];
const md = renderChecklist({ projectName: "Demo", targetLevel: "AA", groups: planChecklist(screens, ["web"], "AA"), runs: [] });

describe("bt-a11y sr capture", () => {
  it("puts what VoiceOver said under the page in front, matched by URL, and keeps it on regenerate", () => {
    const one = insertCapture(md, screens, "Sign in with  microsoft, button", "https://app.test/account/login/?next=x#top");
    expect(one.screen).toBe("/account/login");
    expect(one.md).toContain("### /account/login\n\n*https://app.test/account/login*\n\n> **Captured:** “Sign in with microsoft, button”\n\n");
    // A second capture on the same page goes right after the first.
    const two = insertCapture(one.md, screens, "group", "https://app.test/account/login");
    expect(two.md).toContain("> **Captured:** “Sign in with microsoft, button”\n> **Captured:** “group”\n");

    const parsed = parseChecklist(two.md);
    expect(parsed.warnings).toEqual([]);
    expect(parsed.screenMarks).toEqual([{ target: "web", screen: "/account/login", captured: ["“Sign in with microsoft, button”", "“group”"] }]);
    const again = renderChecklist({ projectName: "Demo", targetLevel: "AA", groups: planChecklist(screens, ["web"], "AA"), runs: [], previous: parsed });
    expect(parseChecklist(again).screenMarks).toEqual(parsed.screenMarks);
  });

  it("puts captures from pages outside the audit, or with no URL, under App-wide", () => {
    const out = insertCapture(md, screens, "Close, button", "https://app.test/app/other");
    expect(out.screen).toBeUndefined();
    expect(out.md).toMatch(/### App-wide[^\n]*\n[\s\S]*?> \*\*Captured:\*\* “Close, button” on https:\/\/app\.test\/app\/other\n/);
    expect(insertCapture(md, screens, "Close, button").md).toContain("> **Captured:** “Close, button”");
  });

  it("adds a drafted issue when the phrase shows what's wrong, and keeps it on regenerate", () => {
    const out = insertCapture(md, screens, "switch", "https://app.test/app/scheduler");
    const line = "> **Captured:** “switch” → 4.1.2 `sr-name-role-value`: Switch has no accessible name: VoiceOver says only “switch”, so users can't tell what it does.";
    expect(out.md).toContain(line);
    const parsed = parseChecklist(out.md);
    const again = renderChecklist({ projectName: "Demo", targetLevel: "AA", groups: planChecklist(screens, ["web"], "AA"), runs: [], previous: parsed });
    expect(again).toContain(line);
  });

  it("refuses a checklist without a Website part", () => {
    const mobile = renderChecklist({ projectName: "Demo", targetLevel: "AA", groups: planChecklist([{ name: "Login", kind: "mobile" }], ["ios"], "AA"), runs: [] });
    expect(() => insertCapture(mobile, [], "x", "https://a.test")).toThrow(/Website/);
  });
});
