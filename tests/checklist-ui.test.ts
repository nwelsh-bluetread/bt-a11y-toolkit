import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { ScreenInfo } from "../src/code-scan/screens.js";
import { parseChecklist, planChecklist, renderChecklist, withAddedScreens } from "../src/wizard/checklist-md.js";
import type { AutomatedRun } from "../src/wizard/session.js";
import { wcag } from "../src/wcag.js";

// The GUI's parser/serializer is the "// <core>" block of the HTML: plain JS, no DOM.
const html = readFileSync(new URL("../assets/checklist-ui/checklist.html", import.meta.url), "utf8");
const core = html.slice(html.indexOf("// <core>"), html.indexOf("// </core>"));
interface Issue { text: string; severity: string; component?: string; details?: Record<string, string> }
interface Check { type: "check"; mark: string; slug: string; unreviewed: boolean; issues: Issue[]; notes: string[]; dirty: boolean; screen: { name: string; platform: string } }
interface Doc {
  screens: Array<{ name: string; platform: string; section: string }>;
  checks: Check[];
  platforms: string[];
  other: { dirty: boolean; entries: Array<{ item?: { platforms: string[]; screen: string; wcag: string; text: string; severity: string; component?: string; details?: Record<string, string> } }> };
}
const ui = new Function(`${core}; return { parseDoc, serialize, screenStatus, answerDiff, addPage, removePage, setPageLink };`)() as {
  addPage(text: string, name: string, platforms: string[], link?: string): { text?: string; name?: string; error?: string; field?: string };
  setPageLink(text: string, name: string, link: string): { text?: string; error?: string };
  removePage(text: string, name: string): string;
  answerDiff(a: Doc, b: Doc): { changed: number; answeredA: number; answeredB: number; sameTitle: boolean };
  parseDoc(text: string): Doc;
  serialize(doc: Doc): string;
  screenStatus(screen: Doc["screens"][number], doc: Doc): { left: number; modalsLeft: number; failed: boolean; unreviewed: number };
};

const screens: ScreenInfo[] = [
  { name: "Login", kind: "mobile", file: "src/Login.tsx", files: ["src/Login.tsx"], features: ["inputs"], group: "Root", deepLink: "login" },
  { name: "Inbox", kind: "mobile", file: "src/Inbox.tsx", files: ["src/Inbox.tsx"], features: ["images"], group: "Main" },
];
const runs: AutomatedRun[] = [
  {
    tool: "rn-code-scan",
    targets: ["ios", "android"],
    ranAt: "",
    findings: [
      {
        ruleId: "rn-input-label",
        title: "Text input has no accessible label — src/Login.tsx",
        description: "",
        severity: "high",
        wcag: wcag("3.3.2"),
        evidence: { file: "src/Login.tsx", lines: [12] },
      },
    ],
  },
];
const md = renderChecklist({ projectName: "Demo", targetLevel: "AA", groups: planChecklist(screens, ["ios", "android"], "AA"), runs });
const find = (doc: Doc, platform: string, screen: string, slug: string) =>
  doc.checks.find((c) => c.screen.platform === platform && c.screen.name === screen && c.slug === slug)!;

describe("checklist GUI", () => {
  it("reads every platform, screen, and check the toolkit renders", () => {
    const doc = ui.parseDoc(md);
    expect(doc.platforms).toEqual(["ios", "android"]);
    expect(doc.screens.filter((s) => s.platform === "ios").map((s) => s.name)).toEqual(["Login", "Inbox", "App-wide (check once)"]);
    expect(doc.screens[0]!.section).toBe("Root");
    expect(doc.checks.length).toBe(parseChecklist(md).rows.length);
    expect(find(doc, "ios", "Login", "input-labels")).toMatchObject({ mark: "!", unreviewed: true });
  });

  it("writes an untouched file back unchanged", () => {
    expect(ui.serialize(ui.parseDoc(md))).toBe(md);
  });

  it("writes edits the report reads, and that survive regenerating the checklist", () => {
    const doc = ui.parseDoc(md);
    const edit = (c: Check, mark: string, issues: Issue[] = []) => Object.assign(c, { mark, issues, dirty: true, unreviewed: false });
    edit(find(doc, "ios", "Login", "sr-name-role-value"), "x");
    edit(find(doc, "ios", "Login", "input-labels"), "!");
    edit(find(doc, "android", "Inbox", "sr-name-role-value"), "!", [
      { text: "Avatar reads as image", severity: "high" },
      { text: "Badge count not announced", severity: "" },
    ]);
    // Issue text on a pass is written as a note, not an issue.
    edit(find(doc, "android", "Login", "sr-name-role-value"), "x", [{ text: "draft", severity: "" }]);
    doc.other.entries.push({ item: { platforms: ["ios"], screen: "Inbox", wcag: "1.4.3", text: "Grey subtitle", severity: "medium" } });
    doc.other.dirty = true;

    const out = ui.serialize(doc);
    const parsed = parseChecklist(out);
    expect(parsed.warnings).toEqual([]);
    const row = (target: string, screen: string, id: string) => parsed.rows.find((r) => r.target === target && r.screen === screen && r.itemId === id)!;
    expect(row("ios", "Login", "sr-name-role-value").status).toBe("pass");
    expect(row("ios", "Login", "input-labels")).toMatchObject({ status: "fail", flagged: true });
    expect(row("ios", "Login", "input-labels").reviewed).toBeUndefined();
    expect(row("android", "Inbox", "sr-name-role-value").issues).toEqual([
      { text: "Avatar reads as image", severity: "high" },
      { text: "Badge count not announced" },
    ]);
    expect(row("android", "Login", "sr-name-role-value")).toMatchObject({ status: "pass", issues: [], notes: ["draft"] });
    expect(parsed.other).toEqual([{ platforms: ["ios"], screen: "Inbox", wcag: ["1.4.3"], text: "Grey subtitle", severity: "medium" }]);

    const regenerated = renderChecklist({
      projectName: "Demo",
      targetLevel: "AA",
      groups: planChecklist(screens, ["ios", "android"], "AA"),
      runs,
      previous: parsed,
    });
    expect(ui.serialize(ui.parseDoc(regenerated))).toBe(regenerated);
    expect(parseChecklist(regenerated).rows.filter((r) => r.status !== "open" && r.reviewed !== false)).toHaveLength(4);
  });

  it("reads indented text without a dash the way the report does", () => {
    const filled = md
      .replace(/- \[ \] (\*\*4\.1\.2\*\* .*`sr-name-role-value`)/, "- [!] $1\n  High - Back caret doesn't read as a button\n  Note: header is an image")
      .replace(/- \[ \] (\*\*1\.4\.3, 1\.4\.11\*\* .*`contrast`)/, "- [x] $1\n      Low - update header");
    const doc = ui.parseDoc(filled);
    expect(ui.serialize(doc)).toBe(filled);
    const c = find(doc, "ios", "Login", "sr-name-role-value");
    expect(c).toMatchObject({ issues: [{ text: "Back caret doesn't read as a button", severity: "high" }], notes: ["header is an image"] });

    c.issues.push({ text: "Menu has no name", severity: "medium" });
    c.dirty = true;
    find(doc, "ios", "Inbox", "sr-name-role-value").dirty = true;
    const parsed = parseChecklist(ui.serialize(doc));
    const row = (screen: string, id: string) => parsed.rows.find((r) => r.target === "ios" && r.screen === screen && r.itemId === id)!;
    expect(row("Login", "sr-name-role-value")).toMatchObject({
      status: "fail",
      issues: [{ text: "Back caret doesn't read as a button", severity: "high" }, { text: "Menu has no name", severity: "medium" }],
      notes: ["header is an image"],
    });
    expect(row("Login", "contrast").notes).toEqual(["update header (low)"]);
  });

  it("writes an issue's component as a backticked prefix and reads it back", () => {
    const doc = ui.parseDoc(md);
    const c = find(doc, "ios", "Login", "sr-name-role-value");
    Object.assign(c, {
      mark: "!",
      dirty: true,
      issues: [
        { text: "Label is cut off", severity: "high", component: "TabItemLong" },
        { text: "", severity: "", component: "TabItemLong" },
        { text: "No name", severity: "medium" },
      ],
    });
    doc.other.entries.push({ item: { platforms: ["ios"], screen: "Inbox", wcag: "", text: "Grey subtitle", severity: "low", component: "Subtitle" } });
    doc.other.dirty = true;

    const out = ui.serialize(doc);
    expect(out).toContain("`sr-name-role-value`: `TabItemLong` — Label is cut off (high)\n  - `TabItemLong`\n  - No name (medium)");
    expect(out).toContain("- [!] iOS · Inbox · `Subtitle` — Grey subtitle (low)");

    const again = ui.parseDoc(out);
    expect(find(again, "ios", "Login", "sr-name-role-value").issues).toEqual([
      { text: "Label is cut off", severity: "high", component: "TabItemLong" },
      { text: "", severity: "", component: "TabItemLong" },
      { text: "No name", severity: "medium" },
    ]);
    expect(again.other.entries.find((e) => e.item?.component)?.item).toMatchObject({ text: "Grey subtitle", component: "Subtitle" });
    // The report keeps the component in the issue text.
    expect(parseChecklist(out).warnings).toEqual([]);
  });

  it("compares a browser copy with the file by answers, not text", () => {
    const file = ui.parseDoc(md);
    // Same answers, different text (e.g. the CLI rewrote the intro): nothing to ask about.
    expect(ui.answerDiff(ui.parseDoc(md.replace(/^# .*$/m, "$&\n\nExtra intro line.")), file)).toMatchObject({ changed: 0, sameTitle: true });

    const edited = ui.parseDoc(md);
    Object.assign(find(edited, "ios", "Login", "sr-name-role-value"), { mark: "x", dirty: true });
    Object.assign(find(edited, "ios", "Inbox", "sr-name-role-value"), { mark: "!", dirty: true, issues: [{ text: "No name", severity: "" }] });
    const diff = ui.answerDiff(ui.parseDoc(ui.serialize(edited)), file);
    expect(diff).toMatchObject({ changed: 2, answeredA: diff.answeredB + 2 });

    expect(ui.answerDiff(ui.parseDoc(md.replace(/^# .*$/m, "# Another project")), file).sameTitle).toBe(false);
  });

  it("counts unreviewed scan pre-fills and other issues in screen status", () => {
    const doc = ui.parseDoc(md);
    const login = doc.screens[0]!;
    expect(ui.screenStatus(login, doc)).toMatchObject({ failed: true, unreviewed: 1 });
    const inbox = doc.screens[1]!;
    expect(ui.screenStatus(inbox, doc).failed).toBe(false);
    doc.other.entries.push({ item: { platforms: ["ios"], screen: "inbox", wcag: "", text: "Something", severity: "" } });
    expect(ui.screenStatus(inbox, doc).failed).toBe(true);
  });
});

describe("checklist GUI — blocked screens", () => {
  type Screen = Doc["screens"][number] & { blocked: { reason: string } | null; heading: { dirty: boolean }; blockedBlock: { dirty: boolean } | null };
  const block = (s: Screen, blocked: { reason: string } | null) => {
    s.blocked = blocked;
    s.heading.dirty = true;
    if (s.blockedBlock) s.blockedBlock.dirty = true;
  };

  it("writes a Blocked line the report reads, and removes it again", () => {
    const doc = ui.parseDoc(md);
    const inbox = doc.screens.find((s) => s.platform === "android" && s.name === "Inbox") as Screen;
    block(inbox, { reason: "Needs a  test account" });
    const out = ui.serialize(doc);
    expect(out).toContain("### Inbox\n\n> **Blocked:** Needs a test account\n");
    expect(parseChecklist(out).screenMarks).toEqual([{ target: "android", screen: "Inbox", blocked: { reason: "Needs a test account" } }]);
    expect(ui.screenStatus(inbox, doc)).toMatchObject({ blocked: true });

    const again = ui.parseDoc(out);
    const reread = again.screens.find((s) => s.platform === "android" && s.name === "Inbox") as Screen;
    expect(reread.blocked).toEqual({ reason: "Needs a test account" });
    block(reread, null);
    expect(parseChecklist(ui.serialize(again)).screenMarks).toEqual([]);
  });

  it("reads an old '- BLOCKED' heading and rewrites it as a Blocked line when edited", () => {
    const legacy = md.replace("### Inbox", "### Inbox - BLOCKED");
    const doc = ui.parseDoc(legacy);
    expect(ui.serialize(doc)).toBe(legacy);
    const inbox = doc.screens.find((s) => s.platform === "ios" && s.name === "Inbox") as Screen;
    expect(inbox.blocked).toEqual({ reason: "" });
    block(inbox, { reason: "Feature flag off" });
    const out = ui.serialize(doc);
    expect(out).toContain("### Inbox\n\n> **Blocked:** Feature flag off\n");
    expect(out).not.toContain("### Inbox - BLOCKED\n\n> **Blocked:** Feature flag off");
  });
});

describe("checklist GUI — screen notes", () => {
  type Screen = Doc["screens"][number] & { note: string; heading: { dirty: boolean }; noteBlocks: Array<{ dirty: boolean }> };
  const setNote = (s: Screen, note: string) => {
    s.note = note;
    s.heading.dirty = true;
    s.noteBlocks.forEach((b) => (b.dirty = true));
  };
  const inboxOf = (doc: Doc) => doc.screens.find((s) => s.platform === "ios" && s.name === "Inbox") as Screen;

  it("writes Note lines the report reads, without counting them as issues", () => {
    const doc = ui.parseDoc(md);
    const inbox = inboxOf(doc);
    setNote(inbox, "Used test account B\n\n  Retest after the March release ");
    const out = ui.serialize(doc);
    expect(out).toContain("### Inbox\n\n> **Note:** Used test account B\n> **Note:** Retest after the March release\n");
    expect(parseChecklist(out).screenMarks).toEqual([{ target: "ios", screen: "Inbox", note: "Used test account B; Retest after the March release" }]);
    expect(ui.screenStatus(inbox, doc)).toMatchObject({ failed: false });
    expect(ui.answerDiff(ui.parseDoc(md), doc).changed).toBe(1);

    const again = ui.parseDoc(out);
    expect(ui.serialize(again)).toBe(out);
    expect(inboxOf(again).note).toBe("Used test account B\nRetest after the March release");
    setNote(inboxOf(again), "");
    expect(parseChecklist(ui.serialize(again)).screenMarks).toEqual([]);
  });

  it("keeps scattered Note lines in place until edited, then writes them together", () => {
    const withNotes = md.replace("### Inbox\n", "### Inbox\n\n> **Note:** first\n").replace(/(### Inbox\n[\s\S]*?\n)(#### )/, "$1> **Note:** second\n\n$2");
    const doc = ui.parseDoc(withNotes);
    expect(ui.serialize(doc)).toBe(withNotes);
    const inbox = inboxOf(doc);
    expect(inbox.note).toBe("first\nsecond");
    setNote(inbox, "first\nsecond\nthird");
    const out = ui.serialize(doc);
    expect(out).toContain("> **Note:** first\n> **Note:** second\n> **Note:** third\n");
    expect(out.match(/^> \*\*Note:\*\*/gm)).toHaveLength(3);
  });
});

describe("checklist GUI — notes for every page", () => {
  type WithNotes = Doc & { notes: { text: string; dirty: boolean } };

  it("writes them at the end of the file, reads them back, and keeps them on regenerate", () => {
    const doc = ui.parseDoc(md) as WithNotes;
    expect(doc.notes.text).toBe("");
    Object.assign(doc.notes, { text: "Test account: tester2 (ask Sam)\n\nCheck the footer on every page.", dirty: true });
    const out = ui.serialize(doc);
    expect(out.endsWith("# Tester notes\n\nNotes for the whole audit. The checklist app shows them on every page.\n\nTest account: tester2 (ask Sam)\n\nCheck the footer on every page.\n")).toBe(true);

    const again = ui.parseDoc(out) as WithNotes;
    expect(again.notes.text).toBe("Test account: tester2 (ask Sam)\n\nCheck the footer on every page.");
    expect(ui.serialize(again)).toBe(out);
    const parsed = parseChecklist(out);
    expect(parsed.notes).toBe("Test account: tester2 (ask Sam)\n\nCheck the footer on every page.");
    expect(parsed.other).toEqual([]);
    expect(parsed.warnings).toEqual([]);

    const regenerated = renderChecklist({ projectName: "Demo", targetLevel: "AA", groups: planChecklist(screens, ["ios", "android"], "AA"), runs, previous: parsed });
    expect((ui.parseDoc(regenerated) as WithNotes).notes.text).toBe(again.notes.text);

    Object.assign(again.notes, { text: "", dirty: true });
    expect(ui.serialize(again)).not.toContain("# Tester notes");
  });
});

describe("checklist GUI — modals on a screen", () => {
  type Screen = Doc["screens"][number] & { modals: Array<{ name: string; done: boolean }>; heading: { dirty: boolean }; modalBlocks: Array<{ dirty: boolean }> };
  const setModals = (s: Screen, modals: Screen["modals"]) => {
    s.modals = modals;
    s.heading.dirty = true;
    s.modalBlocks.forEach((b) => (b.dirty = true));
  };
  const loginOf = (doc: Doc) => doc.screens.find((s) => s.platform === "ios" && s.name === "Login") as Screen;

  it("writes Modal lines the report reads, keeps them on regenerate, and counts untested ones as left", () => {
    const doc = ui.parseDoc(md);
    const login = loginOf(doc);
    const before = ui.screenStatus(login, doc);
    expect(before.modalsLeft).toBe(0);
    setModals(login, [
      { name: "Forgot password — link under the form", done: true },
      { name: "Session timeout", done: false },
    ]);
    const out = ui.serialize(doc);
    expect(out).toContain("> **Modal:** [x] Forgot password — link under the form\n> **Modal:** [ ] Session timeout\n");
    expect(ui.screenStatus(login, doc)).toMatchObject({ modalsLeft: 1, done: false });

    const parsed = parseChecklist(out);
    expect(parsed.screenMarks).toEqual([
      { target: "ios", screen: "Login", modals: [{ name: "Forgot password — link under the form", done: true }, { name: "Session timeout", done: false }] },
    ]);
    const again = ui.parseDoc(out);
    expect(ui.serialize(again)).toBe(out);
    expect(loginOf(again).modals).toEqual(login.modals);

    const regenerated = renderChecklist({ projectName: "Demo", targetLevel: "AA", groups: planChecklist(screens, ["ios", "android"], "AA"), runs, previous: parsed });
    expect(loginOf(ui.parseDoc(regenerated)).modals).toEqual(login.modals);

    setModals(loginOf(again), []);
    expect(parseChecklist(ui.serialize(again)).screenMarks).toEqual([]);
  });
});

describe("checklist GUI — added screens", () => {
  type Screen = Doc["screens"][number] & { added?: boolean; groups: Array<{ checks: Check[] }> };
  const slugsOn = (doc: Doc, platform: string, name: string) =>
    (doc.screens.find((s) => s.platform === platform && s.name === name) as Screen).groups.flatMap((g) => g.checks.map((c) => c.slug));

  it("adds a screen on each platform before App-wide, with the checks every scanned screen has", () => {
    const { text, error } = ui.addPage(md, "  Nav bar ", ["ios", "android"]);
    expect(error).toBeUndefined();
    const doc = ui.parseDoc(text!);
    for (const p of ["ios", "android"]) {
      const names = doc.screens.filter((s) => s.platform === p).map((s) => s.name);
      expect(names).toEqual(["Login", "Inbox", "Nav bar", "App-wide (check once)"]);
      const nav = doc.screens.find((s) => s.platform === p && s.name === "Nav bar") as Screen;
      expect(nav).toMatchObject({ added: true, section: "Added by tester" });
      const shared = slugsOn(doc, p, "Login").filter((slug) => slugsOn(doc, p, "Inbox").includes(slug));
      expect(slugsOn(doc, p, "Nav bar")).toEqual(shared);
      expect(nav.groups.flatMap((g) => g.checks).every((c) => c.mark === " ")).toBe(true);
    }
    expect(ui.serialize(doc)).toBe(text);
    expect(parseChecklist(text!).warnings).toEqual([]);
    expect(ui.addPage(text!, "nav BAR", ["ios"]).error).toMatch(/already/);
    expect(ui.addPage(md, "  ", ["ios"]).error).toMatch(/name/);
  });

  it("keeps an added screen and its answers when the CLI regenerates the checklist", () => {
    const doc = ui.parseDoc(ui.addPage(md, "Nav bar", ["ios", "android"]).text!);
    const check = doc.checks.find((c) => c.screen.platform === "ios" && c.screen.name === "Nav bar")!;
    Object.assign(check, { mark: "!", issues: [{ text: "Tabs not announced as tabs", severity: "high" }], dirty: true });
    const parsed = parseChecklist(ui.serialize(doc));
    expect(parsed.addedScreens).toEqual([
      { target: "ios", name: "Nav bar" },
      { target: "android", name: "Nav bar" },
    ]);

    const regenerated = renderChecklist({
      projectName: "Demo",
      targetLevel: "AA",
      groups: planChecklist(withAddedScreens(screens, parsed), ["ios", "android"], "AA"),
      runs,
      previous: parsed,
    });
    const again = ui.parseDoc(regenerated);
    expect(again.screens.filter((s) => s.platform === "android").map((s) => s.name)).toEqual(["Login", "Inbox", "Nav bar", "App-wide (check once)"]);
    expect((again.screens.find((s) => s.name === "Nav bar") as Screen).added).toBe(true);
    expect(parseChecklist(regenerated).rows.find((r) => r.target === "ios" && r.screen === "Nav bar" && r.itemId === check.slug)).toMatchObject({
      status: "fail",
      issues: [{ text: "Tabs not announced as tabs", severity: "high" }],
    });
    expect(parseChecklist(regenerated).addedScreens).toHaveLength(2);
  });

  it("adds an optional link as the screen's find-it line, and keeps it when the CLI regenerates", () => {
    expect(ui.addPage(md, "Nav bar", ["ios"], "not a link").error).toMatch(/https/);
    const text = ui.addPage(md, "Nav bar", ["ios", "android"], " https://example.com/nav ").text!;
    expect(text).toContain("### Nav bar\n\n*https://example.com/nav*\n\n> **Added by tester:**");
    const doc = ui.parseDoc(text);
    expect(ui.serialize(doc)).toBe(text);
    const parsed = parseChecklist(text);
    expect(parsed.warnings).toEqual([]);
    expect(parsed.addedScreens).toEqual([
      { target: "ios", name: "Nav bar", url: "https://example.com/nav" },
      { target: "android", name: "Nav bar", url: "https://example.com/nav" },
    ]);
    const regenerated = renderChecklist({
      projectName: "Demo",
      targetLevel: "AA",
      groups: planChecklist(withAddedScreens(screens, parsed), ["ios", "android"], "AA"),
      runs,
      previous: parsed,
    });
    expect(regenerated).toContain("### Nav bar\n\n*https://example.com/nav*\n\n> **Added by tester:**");
    expect(ui.removePage(text, "Nav bar")).toBe(md);
  });

  it("sets, changes and removes an added screen's link on every platform, and leaves scanned screens alone", () => {
    const added = ui.addPage(md, "Nav bar", ["ios", "android"]).text!;
    const linked = ui.setPageLink(added, "nav bar", "https://example.com/nav").text!;
    expect(linked).toBe(ui.addPage(md, "Nav bar", ["ios", "android"], "https://example.com/nav").text);
    const changed = ui.setPageLink(linked, "Nav bar", "https://example.com/new").text!;
    expect(changed).toBe(ui.addPage(md, "Nav bar", ["ios", "android"], "https://example.com/new").text);
    expect(ui.setPageLink(changed, "Nav bar", "").text).toBe(added);
    expect(ui.setPageLink(added, "Nav bar", "nope").error).toMatch(/https/);
    expect(ui.setPageLink(md, "Login", "https://example.com/login").text).toBe(md);
  });

  it("removes only added screens, on every platform", () => {
    const added = ui.addPage(md, "Nav bar", ["ios", "android"]).text!;
    expect(ui.removePage(added, "Nav bar")).toBe(md);
    expect(ui.removePage(md, "Login")).toBe(md);
  });
});

describe("checklist GUI — per-project storage", () => {
  it("stamps the installed copy with its audit folder so it doesn't reopen another project's checklist.md", async () => {
    const { mkdtempSync, readFileSync: read } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { installChecklistUi } = await import("../src/wizard/session.js");
    const a = mkdtempSync(join(tmpdir(), "bt-a11y-a-"));
    const b = mkdtempSync(join(tmpdir(), "bt-a11y-b-"));
    const idOf = (dir: string) => read(installChecklistUi(dir), "utf8").match(/const AUDIT_ID = (.+);/)?.[1];
    expect(JSON.parse(idOf(a)!)).toBe(join(a, "a11y-audit"));
    expect(idOf(a)).not.toBe(idOf(b));
  });
});

describe("checklist GUI report fields", () => {
  const withFields = md.replace(
    /- \[ \] (\*\*4\.1\.2\*\* .*`sr-name-role-value`)/,
    "- [!] $1: Close button has no name (critical)\n    Role: Patient\n    Evidence: shots/close.png\n  - Menu has no name (high)",
  );

  it("reads field lines as details of the issue above, not as more issues", () => {
    const doc = ui.parseDoc(withFields);
    const c = doc.checks.find((x) => x.mark === "!" && x.slug === "sr-name-role-value")!;
    expect(c.issues).toEqual([
      { text: "Close button has no name", severity: "critical", details: { role: "Patient", evidence: "shots/close.png" } },
      { text: "Menu has no name", severity: "high" },
    ]);
  });

  it("writes edited details back in the format the CLI reads", () => {
    const doc = ui.parseDoc(withFields);
    const c = doc.checks.find((x) => x.mark === "!" && x.slug === "sr-name-role-value")!;
    c.issues[1]!.details = { owner: "Mobile team", step: "" };
    c.dirty = true;
    const out = ui.serialize(doc);
    expect(out).toContain("  - Menu has no name (high)\n    Owner: Mobile team");
    const row = parseChecklist(out).rows.find((r) => r.status === "fail" && r.itemId === "sr-name-role-value")!;
    expect(row.issues.map((i) => i.details)).toEqual([{ role: "Patient", evidence: "shots/close.png" }, { owner: "Mobile team" }]);
  });

  it("keeps details on Other findings", () => {
    const doc = ui.parseDoc(`${md}\n- [!] iOS · Login · 1.4.3 · Subtitle is grey (medium)\n    Why: Unreadable in sunlight\n`);
    const entry = doc.other.entries.find((e) => e.item?.text === "Subtitle is grey")!;
    expect(entry.item!.details).toEqual({ why: "Unreadable in sunlight" });
    doc.other.dirty = true;
    expect(ui.serialize(doc)).toContain("- [!] iOS · Login · 1.4.3 · Subtitle is grey (medium)\n    Why: Unreadable in sunlight");
  });
});
