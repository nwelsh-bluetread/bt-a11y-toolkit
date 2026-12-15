import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { findingsToAssessment } from "../src/audit.js";
import { buildSummaryData, sprintPlanRendererPath, type SummaryFinding } from "../src/pdf/summary.js";
import type { Finding } from "../src/types.js";
import { MANUAL_CHECKLIST } from "../src/checklist.js";
import { wcag } from "../src/wcag.js";
import { emptyChecklist } from "../src/wizard/checklist-md.js";
import { runWizard, type WizardDeps } from "../src/wizard/index.js";
import type { Choice, Prompter } from "../src/wizard/prompts.js";
import { newSession, saveSession } from "../src/wizard/session.js";
import {
  buildSprintPlan,
  FIX_SIZES,
  loadEstimateOverrides,
  loadSprintSettings,
  teamCapacity,
  testerNote,
  themedOrder,
  packSprints,
  planItems,
  screenLabel,
  screensText,
  pointsToHours,
  sizeOf,
  VERIFY_EACH,
  workWeeks,
  type PlanItem,
  type SprintPlanData,
  type SprintSettings,
} from "../src/wizard/sprint-plan.js";

const { renderSprintPlan } = (await import(sprintPlanRendererPath())) as { renderSprintPlan: (data: unknown) => string };

const screens = ["Login", "Inbox", "Profile", "Settings"];
const session = newSession(
  { name: "Acme App", type: "mobile", targets: ["ios", "android"], targetLevel: "AA" },
  screens.map((name) => ({ name, kind: "mobile" as const, file: `src/${name}.tsx`, files: [`src/${name}.tsx`, "src/StyledModal.tsx"], features: [] })),
);

const findings: Finding[] = [
  // A shared component on all 4 screens, 2 lines to change.
  {
    ruleId: "rn-control-name",
    title: "Touchable has no accessible name (2×) — src/StyledModal.tsx",
    description: "No name.",
    severity: "high",
    wcag: wcag("4.1.2", "1.1.1"),
    platforms: ["ios", "android"],
    source: "rn-code-scan",
    evidence: { file: "src/StyledModal.tsx", lines: [10, 22] },
  },
  {
    ruleId: "manual:accessible-auth",
    title: "Password field blocks paste",
    description: "Password field blocks paste",
    severity: "critical",
    wcag: wcag("3.3.8"),
    platforms: ["ios", "android"],
    source: "manual",
    nodeId: "Login",
    evidence: { screen: "Login" },
  },
  {
    ruleId: "rn-font-scaling",
    title: "Font scaling disabled — src/Inbox.tsx",
    description: "allowFontScaling={false}",
    severity: "critical",
    wcag: wcag("1.4.4"),
    platforms: ["ios", "android"],
    source: "rn-code-scan",
    evidence: { file: "src/Inbox.tsx", lines: [5] },
  },
];
const data = buildSummaryData(session, findingsToAssessment(findings, { platforms: ["ios", "android"], targetLevel: "AA" }), emptyChecklist());
const settings: SprintSettings = { sprintWeeks: 2, team: [{ name: "Developer", hoursPerSprint: 20 }], startDate: "2027-01-04" };

describe("planItems", () => {
  const items = planItems(data, {}, 0);
  const modal = items.find((i) => i.title.startsWith("Touchable"))!;

  it("counts a shared component once: its code lines are places, the other screens are repeats", () => {
    expect(modal).toMatchObject({ fixType: "names", size: "label", places: 2, repeats: 3, findings: 1 });
    const f = FIX_SIZES.label;
    expect(modal.hours).toEqual([0, 1].map((i) => Math.round((f.first[i]! + f.each[i]! + VERIFY_EACH[i]! * 3) * 4) / 4));
  });

  it("puts rules under their fix type, ahead of their criterion's", () => {
    expect(items.find((i) => i.wcag.includes("1.4.4"))!.fixType).toBe("layout");
    expect(items.find((i) => i.wcag.includes("3.3.8"))!.fixType).toBe("forms");
  });

  it("orders by severity first", () => {
    expect(items.map((i) => i.severity)).toEqual(["critical", "critical", "high"]);
  });

  it("treats one selector on many pages as one template fix", () => {
    const web: SummaryFinding[] = ["/a", "/b", "/c"].map((page) => ({
      id: "F-1",
      title: "Button has no name",
      group: "button-name",
      rule: "button-name",
      severity: "high",
      reportedBy: "axe",
      wcag: ["4.1.2"],
      pages: [page],
      element: "#nav .menu",
      description: "",
    }));
    const [item] = planItems({ findings: web.map((f) => ({ ...f, pages: [`https://acme.test${f.pages[0]}`] })), pageNoun: "page" }, {}, 0);
    expect(item).toMatchObject({ places: 1, repeats: 2, findings: 3, fixType: "names", screens: ["/a", "/b", "/c"], where: "3 pages: /a, /b, /c" });
  });

  it("adds QA on top and applies hand-set hours by F-ID", () => {
    const withQa = planItems(data, { issues: { [modal.id]: 4 } }, 50).find((i) => i.id === modal.id)!;
    expect(withQa).toMatchObject({ hours: [4, 4], total: [6, 6], plan: 6, overridden: true });
  });
});

describe("screen names", () => {
  it("names up to 3 screens after the count, then + N more", () => {
    expect(screensText(["Dashboard"], "screen")).toBe("1 screen: Dashboard");
    expect(screensText(["Login", "Billing", "Orders"], "screen")).toBe("3 screens: Login, Billing, Orders");
    expect(screensText(["/", "/login", "/billing", "/orders", "/help"], "page")).toBe("5 pages: /, /login, /billing + 2 more");
    expect(screensText(["Login", "/help"], "screen/page")).toBe("2 screens/pages: Login, /help");
    expect(screensText([], "screen")).toBe("");
  });

  it("shows a URL as its path", () => {
    expect(screenLabel("https://acme.test/dashboard")).toBe("/dashboard");
    expect(screenLabel("https://acme.test/")).toBe("/");
    expect(screenLabel("https://acme.test/search?q=x")).toBe("/search?q=x");
    expect(screenLabel("Login (iOS)")).toBe("Login (iOS)");
  });

  it("keeps the F-ID and screens in the plan JSON", () => {
    const item = planItems(data, {}, 0).find((i) => i.notes.includes("Password field blocks paste"))!;
    expect(item.id).toMatch(/^F-[0-9A-F]{6,}$/);
    expect(item).toMatchObject({ screens: ["Login"], where: "1 screen: Login" });
  });
});

describe("issue text: the tester's comment, else the issue's own title", () => {
  const f = (rule: string, title: string, extra: Partial<SummaryFinding> = {}): SummaryFinding => ({
    id: "F-1", title, group: "g", rule, severity: "medium", reportedBy: "manual", wcag: ["1.3.4"], pages: ["Login"], description: title, ...extra,
  });

  it("knows a comment from a scan finding or a check failed without one", () => {
    expect(testerNote(f("rn-orientation-lock", "Screen orientation is locked"))).toBeUndefined();
    const check = MANUAL_CHECKLIST.find((c) => c.id === "input-labels")!;
    expect(testerNote(f("manual:input-labels", check.failTitle, { description: `${check.failTitle}. Marked as failing in the manual checklist (check: ${check.title}).` }))).toBeUndefined();
    expect(testerNote(f("manual:input-labels", "Search field has no label"))).toBe("Search field has no label");
    expect(testerNote(f("manual:other", "Chat bubble overlaps the tab bar"))).toBe("Chat bubble overlaps the tab bar");
    expect(testerNote(f("manual:other", "x", { description: "y".repeat(400) }))!.length).toBe(160);
  });

  it("titles a component's logs by the check, keeps every comment, and puts the component in its own column", () => {
    const check = MANUAL_CHECKLIST.find((c) => c.id === "input-labels")!;
    const logs = ["TabItemLong isn't announced as selected", "TabItemLong has no name"].map((t) =>
      f("manual:input-labels", t, { group: "component|tabitemlong", component: "TabItemLong" }),
    );
    expect(planItems({ findings: logs, pageNoun: "screen" }, {}, 0)[0]).toMatchObject({
      title: check.failTitle,
      notes: ["TabItemLong isn't announced as selected", "TabItemLong has no name"],
      component: "TabItemLong",
    });
  });

  it("titles scan findings by the rule, with no notes", () => {
    expect(planItems({ findings: [f("rn-orientation-lock", "App orientation lock")], pageNoun: "screen" }, {}, 0)[0]).toMatchObject({ title: "App orientation lock", notes: [] });
  });
});

describe("component column", () => {
  const manual = (title: string, pages: string[], extra: Partial<SummaryFinding> = {}): SummaryFinding => ({
    id: `F-${title}`, title, group: title, rule: `manual:${title}`, severity: "high", reportedBy: "manual", wcag: ["4.1.2"], pages, description: title, ...extra,
  });
  const screenFiles = [
    { name: "LiveChat", file: "src/screens/Other/LiveChat/index.js" },
    { name: "PaymentHistory", file: "src/screens/Billing/PaymentHistory.tsx" },
    { name: "Orders", file: "src/screens/Billing/OrderList.tsx" },
  ];
  const plan = (findings: SummaryFinding[]) => planItems({ findings, pageNoun: "screen" }, {}, 0, screenFiles);

  it("falls back to the screen's own source file when the tester recorded no component", () => {
    expect(plan([manual("Livechat doesn't declare button", ["LiveChat (iOS)"])])[0]).toMatchObject({ component: "LiveChat", componentFrom: "screen" });
    expect(plan([manual("Entire card not focusable", ["PaymentHistory", "Orders"])])[0]).toMatchObject({ component: "PaymentHistory + 1 more", componentFrom: "screen" });
  });

  it("uses the screen name, or a page's path, when the audit has no file for it", () => {
    expect(plan([manual("x", ["Settings"])])[0]).toMatchObject({ component: "Settings", componentFrom: "screen" });
    expect(plan([manual("y", ["https://acme.test/billing"])])[0]).toMatchObject({ component: "/billing", componentFrom: "screen" });
  });

  it("prefers what was recorded: a named component, a code file, or the web element", () => {
    expect(plan([manual("a", ["LiveChat"], { component: "ChatButton" })])[0]).toMatchObject({ component: "ChatButton" });
    expect(plan([manual("a", ["LiveChat"], { component: "ChatButton" })])[0]!.componentFrom).toBeUndefined();
    expect(plan([manual("b", ["LiveChat"], { location: "src/components/ChatFab.tsx:4", codeLines: 1 })])[0]).toMatchObject({ component: "ChatFab" });
    expect(plan([manual("c", ["App-wide"])])[0]!.component).toBeUndefined();
  });

  it("prints screen fallbacks in grey, marked as the screen", () => {
    const base = buildSprintPlan(data, settings);
    const items = plan([manual("Livechat doesn't declare button", ["LiveChat"]), manual("Entire card not focusable", ["PaymentHistory", "Orders"])]);
    const p = { ...base, items, sprints: [{ ...base.sprints[0]!, items: items.map((i) => ({ id: i.id, hours: 1 })), themes: ["semantics" as const] }] };
    for (const i of items) i.sprints = [1];
    const html = renderSprintPlan({ title: "Acme", generated: "2026-12-14T00:00:00Z", targetLevel: "AA", scope: "x", pageNoun: "screen", preparedBy: "BlueTread", verifyEach: VERIFY_EACH, plan: p });
    expect(html).toContain('<span class="muted">screen: <span class="mono">LiveChat</span></span>');
    expect(html).toContain('<span class="muted">screens: <span class="mono">PaymentHistory + 1 more</span></span>');
    expect(html).toContain("In grey (“screen: LiveChat”)");
    expect(renderSprintPlan({ title: "Acme", generated: "2026-12-14T00:00:00Z", targetLevel: "AA", scope: "x", pageNoun: "screen", preparedBy: "BlueTread", verifyEach: VERIFY_EACH, plan: { ...base, items: base.items.map(({ componentFrom: _, ...i }) => i) } })).not.toContain("In grey");
  });
});

describe("packSprints", () => {
  const item = (id: string, plan: number, severity: PlanItem["severity"] = "high", fixType: PlanItem["fixType"] = "names", component?: string): PlanItem => ({
    id, title: id, severity, fixType, size: "specific", wcag: ["4.1.2"], findings: 1, places: 1, repeats: 0, where: "", screens: [], notes: [], on: "App-wide", hours: [plan, plan], total: [plan, plan], plan, sprints: [],
    ...(component ? { component } : {}),
  });

  it("fills a sprint's leftover room with smaller issues of the same theme, and runs oversize items across sprints", () => {
    const items = [item("A", 15), item("B", 10), item("C", 4), item("D", 50)];
    const sprints = packSprints(items, settings); // 20h each
    expect(sprints.map((s) => s.items.map((x) => x.id))).toEqual([["A", "C"], ["B"], ["D"], ["D"], ["D"]]);
    expect(items.find((i) => i.id === "D")!.sprints).toEqual([3, 4, 5]);
    expect(sprints.map((s) => s.planned)).toEqual([19, 10, 20, 20, 10]);
    expect(sprints[0]).toMatchObject({ start: "2027-01-04", end: "2027-01-15", capacity: 20 });
    expect(sprints[1]!.start).toBe("2027-01-18");
    expect(sprints[0]).toMatchObject({ themes: ["names"], blockers: false });
  });

  it("doesn't pull another theme's issue into the gap, so themes stay together", () => {
    const items = [item("A", 15), item("B", 10), item("K", 4, "high", "keyboard")];
    const sprints = packSprints(items, settings);
    expect(sprints.map((s) => s.items.map((x) => x.id))).toEqual([["A"], ["B", "K"]]);
    expect(sprints[1]!.themes).toEqual(["names", "keyboard"]);
  });

  it("doesn't let a non-blocker fill a gap in the blockers' sprint ahead of other blockers", () => {
    const items = [item("C1", 15, "critical"), item("C2", 10, "critical"), item("M", 4, "medium")];
    const sprints = packSprints(items, settings);
    expect(sprints.map((s) => s.items.map((x) => x.id))).toEqual([["C1"], ["C2", "M"]]);
    expect(sprints.map((s) => s.blockers)).toEqual([true, true]);
  });
});

describe("themedOrder", () => {
  const item = (id: string, severity: PlanItem["severity"], fixType: PlanItem["fixType"], component?: string, findings = 1): PlanItem => ({
    id, title: id, severity, fixType, size: "specific", wcag: [], findings, places: 1, repeats: 0, where: "", screens: [], notes: [], on: "App-wide", hours: [1, 1], total: [1, 1], plan: 1, sprints: [],
    ...(component ? { component } : {}),
  });

  it("puts blockers first, then each fix type together (worst severity, then most findings), a component's issues side by side", () => {
    const order = themedOrder([
      item("crit-layout", "critical", "layout"),
      item("high-names-modal", "high", "names", "StyledModal"),
      item("high-kb", "high", "keyboard", undefined, 9),
      item("crit-kb", "critical", "keyboard"),
      item("med-names-checkbox", "medium", "names", "Checkbox"),
      item("med-names-modal", "medium", "names", "StyledModal"),
      item("low-contrast", "low", "contrast"),
    ]).map((i) => i.id);
    expect(order).toEqual(["crit-layout", "crit-kb", "high-kb", "high-names-modal", "med-names-modal", "med-names-checkbox", "low-contrast"]);
  });
});

describe("buildSprintPlan", () => {
  const plan = buildSprintPlan(data, settings);

  it("lists every failing criterion with the sprint it clears in", () => {
    const ids = plan.criteria.map((c) => c.id);
    expect(ids).toEqual(expect.arrayContaining(["1.1.1", "1.4.4", "3.3.8", "4.1.2"]));
    for (const c of plan.criteria) expect(c.clearedIn).toBeGreaterThan(0);
    const cleared = plan.sprints.flatMap((s) => s.criteriaCleared).sort();
    expect(cleared).toEqual([...ids].sort());
  });

  it("lists issues in the order they're worked, sprint by sprint, each with its component", () => {
    const sprintOf = plan.items.map((i) => i.sprints[0]!);
    expect(sprintOf).toEqual([...sprintOf].sort((a, b) => a - b));
    expect(plan.items.find((i) => i.title.startsWith("Touchable"))).toMatchObject({ component: "StyledModal", on: "4 screens: Login, Inbox, Profile + 1 more" });
    expect(plan.items.find((i) => i.title === "Font scaling disabled")).toMatchObject({ component: "Inbox", on: "1 screen: Inbox" });
  });

  it("attributes each issue's hours to one criterion, so they add up to the total", () => {
    const sum = plan.criteria.reduce((n, c) => n + c.hours[1], 0);
    expect(sum).toBeCloseTo(plan.items.reduce((n, i) => n + i.total[1], 0));
    expect(plan.totals).toMatchObject({ findings: 3, issues: 3, repeats: 3 });
  });

  it("converts hours to weeks of the team's time: everyone's hours per sprint, over the sprint length", () => {
    expect(workWeeks(954, 50)).toBe(19);
    expect(workWeeks(552, 40)).toBe(14);
    expect(workWeeks(6, 50)).toBe(0.5);
    expect(workWeeks(0, 50)).toBe(0);
    // 40h + 10h a week, in 2-week sprints (80h + 20h per sprint): 50h a week.
    const team = buildSprintPlan(data, { sprintWeeks: 2, team: [{ name: "A", hoursPerSprint: 80 }, { name: "B", hoursPerSprint: 20 }], startDate: "" });
    expect(team.teamHoursPerWeek).toBe(50);
    expect(team.totals.planTeamWeeks).toBe(workWeeks(team.totals.plan, 50));
    expect(team.totals.teamWeeks).toEqual(team.totals.hours.map((x) => workWeeks(x, 50)));
    // A bigger team takes fewer weeks.
    const solo = buildSprintPlan(data, { sprintWeeks: 2, team: [{ name: "A", hoursPerSprint: 80 }], startDate: "" });
    expect(solo.teamHoursPerWeek).toBe(40);
    expect(solo.totals.planTeamWeeks).toBeGreaterThanOrEqual(team.totals.planTeamWeeks);
  });

  it("keeps a big estimate inside its tile: planned hours as the headline, shrunk when long, weeks beside it", () => {
    const big = structuredClone(plan);
    big.teamHoursPerWeek = 50;
    Object.assign(big.totals, { hours: [552, 1356], plan: 954, teamWeeks: [11, 27], planTeamWeeks: 19 });
    const html = renderSprintPlan({ title: "Acme", generated: "2026-12-11T00:00:00Z", targetLevel: "AA", scope: "x", pageNoun: "screen", preparedBy: "BlueTread", verifyEach: VERIFY_EACH, plan: big });
    expect(html).toContain('<strong style="font-size:34pt">954h</strong>');
    expect(html).toContain("≈ 19 weeks <span>with this team at 50h/week</span>");
    expect(html).toContain("552h–1,356h</strong> (11–27 weeks)");
    Object.assign(big.totals, { plan: 12345.6 });
    expect(renderSprintPlan({ title: "Acme", generated: "2026-12-11T00:00:00Z", targetLevel: "AA", scope: "x", pageNoun: "screen", preparedBy: "BlueTread", verifyEach: VERIFY_EACH, plan: big })).toContain('font-size:28pt">12,346h<');
  });

  it("renders a client PDF page with the roadmap, criteria and per-issue tables", () => {
    const html = renderSprintPlan({ title: "Acme App", generated: "2026-12-11T00:00:00Z", targetLevel: "AA", scope: "4 screens", pageNoun: "screen", preparedBy: "BlueTread", verifyEach: VERIFY_EACH, plan } satisfies SprintPlanData);
    expect(html).toContain("Sprint <em>roadmap</em>");
    expect(html).toContain("3.3.8 Accessible Authentication (Minimum)");
    // The F-IDs stay in the JSON only.
    for (const it of plan.items) expect(html).not.toContain(it.id);
    // Each criterion is a section, named once; the tester's comment is the issue.
    expect(html).toMatch(/scope="rowgroup">3\.3\.8 Accessible Authentication \(Minimum\)<span class="theme-n">1 issue · [\d.]+h<\/span><\/th><\/tr>\s*<tr><td>.*?<\/td><td>Password field blocks paste</);
    expect(html).toContain('scope="rowgroup">4.1.2 Name, Role, Value<');
    // Within a sprint: the section with the most severe issue first, then by criterion number.
    const sev = (id: string, n: number) => Math.min(...plan.items.filter((i) => i.wcag[0] === id && i.sprints.includes(n)).map((i) => ["critical", "high", "medium", "low"].indexOf(i.severity)));
    const cards = html.split('<section class="card sprint">').slice(1).map((c) => c.slice(0, c.indexOf("</section>")));
    expect(cards.length).toBe(plan.sprints.length);
    cards.forEach((card, i) => {
      const order = [...card.matchAll(/scope="rowgroup">([\d.]+) /g)].map((m) => m[1]!);
      expect(order).toEqual([...order].sort((a, b) => sev(a, i + 1) - sev(b, i + 1) || a.localeCompare(b, undefined, { numeric: true })));
    });
    expect(html).toContain("1 screen: Login");
    expect(html).toContain("4 screens: Login, Inbox, Profile + 1 more");
    expect(html).toContain('<span class="mono">StyledModal</span>');
    expect(html).toMatch(/Blockers first<\/p>\s*<h3>/);
    // Short fix-type names in sprint titles.
    expect(html).not.toContain("<h3>Text size, reflow");
    expect(html).toMatch(/<h3>(Layout|Forms|Names & labels|Names &amp; labels)[^<]*<\/h3>/);
    expect(html).toContain("January 4, 2027");
  });
});

describe("team capacity", () => {
  it("adds up each person's own hours per sprint", () => {
    const team: SprintSettings = { sprintWeeks: 2, team: [{ name: "Alex", hoursPerSprint: 20 }, { name: "Sam", hoursPerSprint: 80 }], startDate: "" };
    expect(teamCapacity(team)).toBe(100);
    const plan = buildSprintPlan(data, team);
    expect(plan.capacity).toBe(100);
    for (const s of plan.sprints) expect(s.capacity).toBe(100);
    const html = renderSprintPlan({ title: "Acme", generated: "2026-12-14T00:00:00Z", targetLevel: "AA", scope: "x", pageNoun: "screen", preparedBy: "BlueTread", verifyEach: VERIFY_EACH, plan });
    expect(html).toContain("Each 2-week sprint has 100h of capacity: Alex 20h + Sam 80h.");
    expect(html).toContain("2 people · 100h per sprint");
  });

  it("fits more issues in a sprint when one person has more hours", () => {
    const one = buildSprintPlan(data, { sprintWeeks: 2, team: [{ name: "A", hoursPerSprint: 1 }], startDate: "" });
    const two = buildSprintPlan(data, { sprintWeeks: 2, team: [{ name: "A", hoursPerSprint: 1 }, { name: "B", hoursPerSprint: 80 }], startDate: "" });
    expect(two.sprints.length).toBeLessThan(one.sprints.length);
    expect(two.sprints).toHaveLength(1);
  });

  let dir: string;
  beforeEach(() => (dir = mkdtempSync(join(tmpdir(), "team-"))));
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("reads settings saved before per-person hours as N people at the same hours", () => {
    writeFileSync(join(dir, "sprint-settings.json"), JSON.stringify({ sprintWeeks: 2, people: 3, hoursPerWeek: 10, startDate: "" }));
    expect(loadSprintSettings(dir)).toEqual({
      sprintWeeks: 2,
      team: [1, 2, 3].map((i) => ({ name: `Person ${i}`, hoursPerSprint: 20 })),
      startDate: "",
    });
  });
});

describe("sizeOf: BlueTread's points scale", () => {
  const scan = (rule: string, ...wcag: string[]) => ({ rule, wcag });
  const manual = (...wcag: string[]) => ({ rule: "manual:x", wcag });
  it("sizes each kind of change", () => {
    expect(sizeOf("F-1", [scan("rn-orientation-lock", "1.3.4")], "layout")).toBe("disabled");
    expect(sizeOf("F-1", [scan("rn-font-scaling", "1.4.4")], "layout")).toBe("disabled");
    expect(sizeOf("F-1", [scan("rn-contrast", "1.4.3")], "contrast")).toBe("contrast");
    expect(sizeOf("F-1", [scan("rn-control-name", "4.1.2")], "names")).toBe("label");
    expect(sizeOf("F-1", [scan("rn-heading-role", "1.3.1")], "semantics")).toBe("reading");
    expect(sizeOf("F-1", [scan("rn-target-size", "2.5.8")], "target")).toBe("target");
    expect(sizeOf("F-1", [manual("2.1.1")], "keyboard")).toBe("blocked");
    expect(sizeOf("F-1", [manual("2.4.7")], "keyboard")).toBe("specific");
    expect(sizeOf("F-1", [{ ...manual("2.4.3"), title: "VoiceOver focus escapes the booking modal" }], "keyboard")).toBe("blocked");
    expect(sizeOf("F-1", [{ ...manual("2.4.3"), title: "Focus order skips the Save button" }], "keyboard")).toBe("specific");
    expect(sizeOf("F-1", [scan("link-in-text-block", "1.4.1")], "contrast")).toBe("specific");
    expect(sizeOf("F-1", [manual()], "investigate")).toBe("investigate");
  });
  it("can be set by rule or by F-ID in the overrides", () => {
    expect(sizeOf("F-1", [scan("rn-heading-role", "1.3.1")], "semantics", { sized: { "rn-heading-role": "specific" } })).toBe("specific");
    expect(sizeOf("F-1", [scan("rn-heading-role", "1.3.1")], "semantics", { sized: { "F-1": "blocked" } })).toBe("blocked");
  });
  it("turns points into hours", () => {
    expect(pointsToHours([1, 1])).toEqual([0.5, 1]);
    expect(pointsToHours([1, 3])).toEqual([0.5, 4]);
    expect(pointsToHours([5, 5])).toEqual([8, 16]);
    expect(FIX_SIZES.disabled.first).toEqual([40, 80]);
    expect(FIX_SIZES.blocked.first).toEqual([4, 4]);
  });
  const finding = (id: string, rule: string, wcag: string, page: string) => ({ ...data.findings[0]!, id, group: id, rule, wcag: [wcag], pages: [page], location: `src/${page}.tsx:5`, codeLines: 1 });
  it("prices a heading fix as one point, and changes hours with the sizes overrides", () => {
    const [it] = planItems({ findings: [finding("F-1", "rn-heading-role", "1.3.1", "Profile")], pageNoun: "screen" });
    expect(it!.total).toEqual([0.5, 1]);
    const [big] = planItems({ findings: [finding("F-1", "rn-heading-role", "1.3.1", "Profile")], pageNoun: "screen" }, { sizes: { reading: { points: [3, 3] } } }, 0);
    expect(big!.hours).toEqual([4, 4]);
  });
  it("charges an app-wide fix once, shared by its issues", () => {
    const items = planItems({ findings: [finding("F-1", "rn-contrast", "1.4.3", "Login"), finding("F-2", "rn-contrast", "1.4.11", "Help"), finding("F-3", "rn-orientation-lock", "1.3.4", "App")], pageNoun: "screen" });
    const contrast = items.filter((i) => i.size === "contrast");
    expect(contrast.map((i) => i.sharedBy)).toEqual([2, 2]);
    expect(contrast.reduce((n, i) => n + i.total[0], 0)).toBe(8);
    expect(contrast.reduce((n, i) => n + i.total[1], 0)).toBe(16);
    expect(items.find((i) => i.size === "disabled")).toMatchObject({ total: [40, 80] });
    expect(items.find((i) => i.size === "disabled")!.sharedBy).toBeUndefined();
    expect(items.find((i) => i.size === "disabled")!.points).toEqual([8, 13]);
    const p = buildSprintPlan({ ...data, findings: [finding("F-1", "rn-contrast", "1.4.3", "Login"), finding("F-2", "rn-contrast", "1.4.11", "Help"), finding("F-3", "rn-heading-role", "1.3.1", "Help")] }, settings);
    expect(p.totals.points).toEqual([6, 6]); // one color pass (5) + one heading (1)
    const html = renderSprintPlan({ title: "Acme", generated: "2026-12-15T00:00:00Z", targetLevel: "AA", scope: "x", pageNoun: "screen", preparedBy: "BlueTread", verifyEach: VERIFY_EACH, plan: p });
    expect(html).toContain('<th scope="col" class="num">Points</th><th scope="col" class="num">Hours</th>');
    expect(html).toContain('5<span class="where">shared</span>');
  });
});

describe("estimate-overrides.json", () => {
  let dir: string;
  beforeEach(() => (dir = mkdtempSync(join(tmpdir(), "sprint-"))));
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("is optional, and lists every problem when it's wrong", () => {
    expect(loadEstimateOverrides(dir)).toEqual({});
    writeFileSync(join(dir, "estimate-overrides.json"), JSON.stringify({ qaPercent: -1, rules: { x: "nope" }, sizes: { label: { first: [9, 3], points: [4, 4] }, huge: {} }, sized: { "F-1": "big" } }));
    expect(() => loadEstimateOverrides(dir)).toThrow(/qaPercent[\s\S]*sizes\.label\.first[\s\S]*sizes\.label\.points[\s\S]*sizes\.huge[\s\S]*sized\.F-1[\s\S]*rules\.x/);
    writeFileSync(join(dir, "estimate-overrides.json"), JSON.stringify({ fixTypes: { layout: { first: [1, 2] } } }));
    expect(() => loadEstimateOverrides(dir)).toThrow(/use "sizes"/);
  });
});

describe("wizard: Plan remediation sprints", () => {
  let cwd: string;
  beforeEach(() => (cwd = mkdtempSync(join(tmpdir(), "sprint-wiz-"))));
  afterEach(() => rmSync(cwd, { recursive: true, force: true }));

  it("asks for the team, remembers it, and builds the plan data and PDF", async () => {
    const s = structuredClone(session);
    s.automated.push({ tool: "rn-code-scan", targets: ["ios", "android"], ranAt: "2026-12-01T00:00:00Z", findings: findings.filter((f) => f.source !== "manual") });
    saveSession(cwd, s);
    mkdirSync(join(cwd, "a11y-audit"), { recursive: true });
    writeFileSync(join(cwd, "a11y-audit", "checklist.md"), "");

    const answers: Array<[RegExp, unknown]> = [
      [/What would you like to do/, (c: Choice<unknown>[]) => (expect(c.map((x) => x.value)).toContain("sprints"), "sprints")],
      [/Sprint length/, "1"],
      [/People/, "2"],
      [/Person 1: name or role/, "Junior dev"],
      [/Junior dev: hours per 1-week sprint/, "20"],
      [/Person 2: name or role/, "Senior dev"],
      [/Senior dev: hours per 1-week sprint/, "80"],
      [/First sprint starts/, ""],
    ];
    const asked: string[] = [];
    const respond = (m: string, c?: Choice<unknown>[]) => {
      asked.push(m);
      const a = answers.find(([re]) => re.test(m));
      if (!a) throw new Error(`Unscripted prompt: ${m}`);
      return typeof a[1] === "function" ? (a[1] as (c?: Choice<unknown>[]) => unknown)(c) : a[1];
    };
    const prompter: Prompter = {
      select: async (m, c) => respond(m, c as Choice<unknown>[]) as never,
      checkbox: async (m, c) => respond(m, c as Choice<unknown>[]) as never,
      input: async (m) => respond(m) as string,
      confirm: async (m) => respond(m) as boolean,
    };
    const built: string[] = [];
    const output: string[] = [];
    const fail = async (): Promise<never> => {
      throw new Error("should not run");
    };
    const deps: WizardDeps = {
      prompter, cwd, out: (t) => output.push(t), resolveUrls: async () => [], scanAxe: fail, scanLighthouse: fail, scanCode: fail, discoverScreens: fail,
      hasModule: async () => true, runCommand: async () => 0,
      buildSprintPlanPdf: async (dataPath, pdfPath) => (built.push(dataPath, pdfPath), true),
    };
    await runWizard(deps);

    const dir = join(cwd, "a11y-audit");
    expect(JSON.parse(readFileSync(join(dir, "sprint-settings.json"), "utf8"))).toEqual({
      sprintWeeks: 1,
      team: [
        { name: "Junior dev", hoursPerSprint: 20 },
        { name: "Senior dev", hoursPerSprint: 80 },
      ],
      startDate: "",
    });
    const written = JSON.parse(readFileSync(join(dir, "a11y-sprint-plan.json"), "utf8")) as SprintPlanData;
    expect(written.plan.capacity).toBe(100);
    expect(output.join("\n")).toContain("at 100h each (Junior dev 20h + Senior dev 80h)");
    expect(written.plan.totals.issues).toBe(2);
    expect(built[1]).toMatch(/a11y-sprint-plan-\d{4}-\d{2}-\d{2}\.pdf$/);
    expect(output.join("\n")).toMatch(/2 findings → 2 unique issues/);
    expect(existsSync(join(dir, "estimate-overrides.json"))).toBe(false);
  });
});
