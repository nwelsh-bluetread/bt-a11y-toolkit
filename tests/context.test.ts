import { describe, expect, it } from "vitest";
import type { ScreenInfo } from "../src/code-scan/screens.js";
import { applyContext, mergeContexts, modalsByScreen, parseModals, parseNavigationMap, parseWorkflowModals, reachedFrom, UNLISTED_GROUP } from "../src/context.js";
import { parseChecklist, planChecklist, renderChecklist } from "../src/wizard/checklist-md.js";

/** A navigation map in the same shape teams write by hand (tables + a Mermaid flowchart). */
const MAP = `# Navigation Map

Every screen registered in the app's navigators.

## 1. Root stack: \`src/navigator/index.js\`

| Route name | Screen component | Deep link |
| --- | --- | --- |
| \`Login\` | \`Auth/Login\` | \`login\` |
| \`ResetTab\` _(nested stack, \`src/navigator/ResetTab.js\`)_ | — | \`reset\` |
| ↳ \`ResetPassword\` | \`Auth/ResetPassword\` | — |
| \`Loading\` | \`Auth/LoginStatus\` | \`loading\`\\* |
| \`Main\` _(bottom tabs)_ | — | \`home\` |

## 2. Main bottom tabs: \`src/navigator/Tabs/\`

| Tab → route | Screen component | Deep link |
| --- | --- | --- |
| **\`Home\`** | \`Home\` | \`home\` |
| **\`BillingTab\`** (\`BillingTab.js\`, opens on \`Billing\`) | | \`home/billing\` |
| ↳ \`Billing\` | \`Billing\` | — |
| ↳ \`PayNow\` | \`Billing/PayNow\` | — |
| **\`ProfileTab\`** | | |
| ↳ \`Accessibility\` | \`Settings/Accessibility\` | — |
| **\`SettingsTab\`** | | |
| ↳ \`Accessibility\` | \`Settings/Accessibility\` | — |
| **\`Contact Us\`** | \`Other/ContactUs\` | \`home/contact\` |

## 3. Flow diagram

\`\`\`mermaid
flowchart TD
    Start([App launch]) --> Login
    Loading["Loading<br/>(LoginStatus)"]
    Login <--> ResetPassword
    Login --> Loading
    Loading -- "has account" --> HomeScreen
    HomeScreen["Home"]
    ContactUs["Contact Us"]
    HomeScreen -- "billing enabled" --> Billing
    HomeScreen --> PayNow
    Billing --> PayNow --> Receipt
    SideMenu --> ContactUs
\`\`\`
`;

describe("parseNavigationMap", () => {
  const ctx = parseNavigationMap(MAP);
  const screen = (name: string) => ctx.screens.find((s) => s.name === name)!;

  it("reads every screen with its group, component, and deep link, skipping navigators", () => {
    expect(ctx.screens.map((s) => s.name)).toEqual(["Login", "ResetPassword", "Loading", "Home", "Billing", "PayNow", "Accessibility", "Contact Us"]);
    expect(screen("Login")).toEqual({ name: "Login", group: "Root stack", component: "Auth/Login", deepLink: "login" });
    expect(screen("ResetPassword").group).toBe("Root stack › ResetTab");
    expect(screen("Loading").deepLink).toBe("loading");
    expect(screen("Home").group).toBe("Main bottom tabs › Home");
    expect(screen("PayNow")).toMatchObject({ group: "Main bottom tabs › BillingTab", component: "Billing/PayNow" });
    expect(screen("PayNow").deepLink).toBeUndefined();
  });

  it("gives a tab's deep link to the screen it opens on, and notes routes listed twice", () => {
    expect(screen("Billing").deepLink).toBe("home/billing");
    expect(screen("Accessibility")).toMatchObject({ group: "Main bottom tabs › ProfileTab", alsoIn: ["Main bottom tabs › SettingsTab"] });
  });

  it("reads flowchart edges, chains, two-way arrows, and labels", () => {
    expect(reachedFrom(ctx, "PayNow")).toEqual(["Home", "Billing"]);
    expect(reachedFrom(ctx, "Home")).toEqual(["Loading (LoginStatus) (has account)"]);
    expect(reachedFrom(ctx, "Login")).toEqual(["App launch", "ResetPassword"]);
    expect(reachedFrom(ctx, "Contact Us")).toEqual(["SideMenu"]);
  });

  it("merges several docs", () => {
    const extra = parseNavigationMap("## Extra\n\n| Route | Component |\n| --- | --- |\n| `Help` | `Other/Help` |\n");
    expect(mergeContexts([ctx, extra]).screens.map((s) => s.name)).toContain("Help");
  });
});

describe("applyContext", () => {
  const ctx = parseNavigationMap(MAP);
  const code: ScreenInfo[] = [
    { name: "Login", kind: "mobile", file: "src/screens/Auth/Login.tsx", files: ["src/screens/Auth/Login.tsx"], features: ["inputs"] },
    { name: "PaymentScreen", kind: "mobile", file: "src/screens/Billing/PayNow/index.js", features: ["inputs"] },
    { name: "DebugMenu", kind: "mobile", file: "src/screens/Debug.tsx", features: [] },
  ];
  const merged = applyContext(code, ctx);
  const screen = (name: string) => merged.find((s) => s.name === name)!;

  it("uses the doc's names, order, and groups, with files and features from code", () => {
    expect(merged.map((s) => s.name)).toEqual([...ctx.screens.map((s) => s.name), "DebugMenu"]);
    expect(screen("Login")).toMatchObject({ file: "src/screens/Auth/Login.tsx", features: ["inputs"], group: "Root stack", deepLink: "login" });
  });

  it("matches by component path when the route name differs from the code", () => {
    expect(screen("PayNow")).toMatchObject({ file: "src/screens/Billing/PayNow/index.js", reachedFrom: ["Home", "Billing"] });
  });

  it("keeps doc-only screens (contents unknown) and puts code-only screens in their own group", () => {
    expect(screen("Billing")).toEqual({ name: "Billing", kind: "mobile", group: "Main bottom tabs › BillingTab", deepLink: "home/billing", reachedFrom: ["Home (billing enabled)"] });
    expect(screen("DebugMenu").group).toBe(UNLISTED_GROUP);
  });

  it("leaves code screens untouched when there's no context", () => {
    expect(applyContext(code, mergeContexts([]))).toEqual(code);
  });
});

describe("modals from a navigation map", () => {
  const navMap = `
## Shell dialogs (every signed-in page)

| Route | Component | Deep link | Notes |
|---|---|---|---|
| (dialog) \`MySettingsModalComponent\` | \`src/settings-modal.component.ts\` | — | User menu → **My settings**. Saves on close. |
| ↳ (dialog) \`SmsVerificationModalComponent\` | \`src/sms.component.ts\` | — | Nested in My Settings. |

## Main pages

| Route | Component | Deep link | Notes |
|---|---|---|---|
| \`grid\` | \`src/grid.component.ts\` | \`/app/grid\` | Appointment grid; no dialogs. |
| ↳ \`users\` | \`src/users.component.ts\` | \`/app/admin/users\` | Menu Users. Modals: create user, edit user (\`src/users/*-modal.component.ts\`). |
| ↳ (dialog) \`EditPermissionsModalComponent\` | \`src/perm.component.ts\` | — | Row Actions → Permissions; needs a user. |
| ↳ \`texts\` | \`src/texts.component.ts\` | \`/app/languages/:name/texts\` | Edit-text modal \`src/languages/edit-text-modal.component.ts\`. |
| ↳ \`tenants\` | \`src/tenants.component.ts\` | \`/app/admin/tenants\` | Modals: create tenant. |

## Scheduler dialogs and panels

| Route | Component | Deep link | Notes |
|---|---|---|---|
| (panel) Filters | \`src/filters.ts\` | — | Toolbar. |
| (dialog) Event editor | \`src/editor.component.ts\` | — | **New Event** or double-click a cell. |
| ↳ (dialog) \`AddCustomerComponent\` | \`src/add.component.ts\` | — | From the editor. |

## Billing popups

| Route | Component | Deep link | Notes |
|---|---|---|---|
| (popup) Card expired | \`src/expired.ts\` | — | Opens on sign-in. |
`;
  const web = (path: string): ScreenInfo => ({ name: path, kind: "web", url: `https://x.test${path}` });
  const screens = ["/app/grid", "/app/admin/users", "/app/languages/en/texts", "/app/scheduler", "/app/admin/scheduler-setup"].map(web);

  it("places each modal on the page it opens from, nested ones with their dialog, and 'every page' ones on App-wide", () => {
    const byScreen = modalsByScreen(parseModals(navMap), screens);
    expect(Object.fromEntries(byScreen)).toEqual({
      "": [
        "`MySettingsModal` — User menu → My settings",
        "`SmsVerificationModal` — Nested in My Settings (inside MySettingsModal)",
        // A section that matches no page.
        "Card expired — Opens on sign-in",
      ],
      "/app/admin/users": ["Create user", "Edit user", "`EditPermissionsModal` — Row Actions → Permissions"],
      "/app/languages/en/texts": ["Edit-text modal `edit-text-modal`"],
      "/app/scheduler": ["Event editor — New Event or double-click a cell", "`AddCustomer` — From the editor (inside Event editor)"],
    });
  });

  it("leaves out modals whose page isn't in the audit, and ones that are audited screens themselves", () => {
    const byScreen = modalsByScreen(parseModals(navMap), [...screens, { name: "EditPermissionsModal", kind: "mobile" }]);
    expect([...byScreen.values()].flat().join("\n")).not.toMatch(/tenant|EditPermissions/i);
  });

  it("adds them to the checklist as untested Modal lines, keeping the tester's ticks and edits on regenerate", () => {
    const groups = planChecklist(screens, ["web"], "AA");
    const contextModals = modalsByScreen(parseModals(navMap), screens);
    const first = renderChecklist({ projectName: "Demo", targetLevel: "AA", groups, runs: [], contextModals });
    expect(first).toContain("### /app/scheduler\n\n*https://x.test/app/scheduler*\n\n> **Modal:** [ ] Event editor — New Event or double-click a cell\n");

    // The tester ticks one, rewords another, and adds their own.
    const edited = first
      .replace("> **Modal:** [ ] Event editor — New Event or double-click a cell", "> **Modal:** [x] Event editor — toolbar New Event")
      .replace("> **Modal:** [ ] `AddCustomer`", "> **Modal:** [ ] Duplicate warning\n> **Modal:** [ ] `AddCustomer`");
    const again = renderChecklist({ projectName: "Demo", targetLevel: "AA", groups, runs: [], previous: parseChecklist(edited), contextModals });
    const scheduler = parseChecklist(again).screenMarks.find((m) => m.screen === "/app/scheduler")!;
    expect(scheduler.modals).toEqual([
      { name: "Event editor — toolbar New Event", done: true },
      { name: "Duplicate warning", done: false },
      { name: "`AddCustomer` — From the editor (inside Event editor)", done: false },
    ]);
  });
});

describe("modals from workflow notes", () => {
  const workflows = `# Workflows

## Workflow: Edit an appointment
- **Starts at:** \`scheduler\` — \`/app/scheduler?view=week\`
- **Steps:** 1. Click an event.
- **Interactive parts:** quick-info popup, recurrence alert and delete alert — \`src/canvas/\`; confirm dialog — \`core-confirm-dialog\` in \`src/core/\`; icon-only confirm button (name from \`title\`) — same file; drag/resize.

## Workflow: Session timeout
- **Starts at:** any signed-in page, e.g. \`scheduler\` — \`/app/scheduler\`
- **Interactive parts:** timeout modal — \`src/session-timeout-modal.component.html\`.
`;
  const web = (path: string): ScreenInfo => ({ name: path, kind: "web", url: `https://x.test${path}` });

  it("reads the modals each workflow names, on the page it starts at, and leaves out buttons", () => {
    const modals = parseWorkflowModals(workflows);
    expect(modals.map((m) => m.name.split(" — ")[0])).toEqual(["Quick-info popup", "Recurrence alert", "Delete alert", "Confirm dialog", "Timeout modal"]);
    expect(modals[0]).toMatchObject({ host: { route: "scheduler", link: "/app/scheduler" }, fromWorkflow: true });
    expect(modals[0]!.name).toBe("Quick-info popup — in workflow “Edit an appointment”");
    expect(modals[4]).toMatchObject({ everywhere: true });
  });

  it("doesn't add a workflow's name for a modal the navigation map already lists", () => {
    const nav = parseModals(`## Shared dialogs (every page)

| Route | Component | Deep link | Notes |
|---|---|---|---|
| (dialog) \`SessionTimeoutModalComponent\` | \`src/x.ts\` | — | Opens after inactivity. |
`);
    const byScreen = modalsByScreen([...nav, ...parseWorkflowModals(workflows)], [web("/app/scheduler")]);
    expect(byScreen.get("")).toEqual(["`SessionTimeoutModal` — Opens after inactivity"]);
    expect(byScreen.get("/app/scheduler")).toHaveLength(4);
  });
});
