/**
 * High-level remediation sprint plan: an optional part of an audit, started
 * from the `npx bt-a11y` menu once there are findings. It builds its own client PDF.
 *
 * The unit of work is a unique issue: one finding group in the PDF (one F-ID).
 * Each one is sized in story points on BlueTread's scale (FIX_SIZES), and the
 * points turn into hours (POINT_HOURS), counting repeats once:
 *
 *   first fix      the size's points, as hours, including its retest   FIX_SIZES[size].first
 *   other places   each other code location / element / page to change FIX_SIZES[size].each
 *   repeats        each other screen it showed up on, already fixed     VERIFY_EACH (a check only)
 *   QA / retest    an optional extra share (0 by default: points include retesting)  qaPercent
 *
 * Disabled features (orientation lock, font scaling, zoom) and color contrast are
 * fixed once for the whole app and then the whole app is retested, so their hours
 * are charged once and shared by every issue of that kind. The fix type only
 * groups issues into themed sprints; it doesn't set the hours.
 *
 * A shared component used on 30 screens is one place to change plus 29
 * repeats to check, not 30 fixes. Hours are a range (low–high); sprints are
 * packed with the midpoint, highest severity first, against the team's
 * capacity. Every failing WCAG criterion is listed with its hours and the
 * sprint it should stop failing in.
 *
 * `a11y-audit/estimate-overrides.json` can change the hours for a size, give a
 * rule or issue another size or fix type, or set the hours for one issue by F-ID.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ScreenInfo } from "../code-scan/screens.js";
import type { SummaryData, SummaryFinding } from "../pdf/summary.js";
import type { Severity } from "../types.js";
import { MANUAL_CHECKLIST } from "../checklist.js";
import { WCAG } from "../wcag.js";
import { componentName } from "./quick-wins.js";

/** [low, high] hours. */
export type Hours = [number, number];

export type FixType =
  | "names"
  | "semantics"
  | "contrast"
  | "layout"
  | "keyboard"
  | "pointer"
  | "target"
  | "announce"
  | "forms"
  | "media"
  | "motion"
  | "content"
  | "navigation"
  | "investigate";

export interface FixTypeInfo {
  label: string;
  /** One or two words, for sprint titles: "Keyboard", "Layout". */
  short: string;
}

/** What kind of fix an issue needs. Groups issues into themed sprints; the hours come from its size. */
export const FIX_TYPES: Record<FixType, FixTypeInfo> = {
  names: { label: "Accessible names & text alternatives", short: "Names & labels" },
  semantics: { label: "Roles, structure & state", short: "Roles & state" },
  contrast: { label: "Color & contrast", short: "Contrast" },
  layout: { label: "Text size, reflow & layout", short: "Layout" },
  keyboard: { label: "Keyboard & focus", short: "Keyboard" },
  pointer: { label: "Gestures & pointer input", short: "Gestures" },
  target: { label: "Touch target size", short: "Touch targets" },
  announce: { label: "Announcements & status messages", short: "Announcements" },
  forms: { label: "Forms, input & errors", short: "Forms" },
  media: { label: "Captions & media alternatives", short: "Media" },
  motion: { label: "Motion, timing & animation", short: "Motion" },
  content: { label: "Content & wording", short: "Content" },
  navigation: { label: "Navigation & consistency", short: "Navigation" },
  investigate: { label: "Needs investigation", short: "Investigation" },
};

/** Story points to hours. 13 points isn't on the scale it came from; it's taken as 80h. */
export const POINT_HOURS: Record<number, Hours> = { 1: [0.5, 1], 2: [4, 4], 3: [4, 4], 5: [8, 16], 8: [40, 40], 13: [80, 80] };
const POINTS = Object.keys(POINT_HOURS).map(Number);
export const pointsToHours = ([lo, hi]: Hours): Hours => [POINT_HOURS[lo]![0], POINT_HOURS[hi]![1]];

/** What kind of change, on the points scale. This sets the hours. */
export type FixSize = "disabled" | "contrast" | "blocked" | "specific" | "label" | "reading" | "target" | "investigate";

export interface FixSizeEstimate {
  label: string;
  /** What counts as this size, for the PDF's method table. */
  examples: string;
  /** Story points, low–high. */
  points: Hours;
  /** Working out the fix, making it once, and retesting it: the points as hours. */
  first: Hours;
  /** Each further place to change (code location, element, page). */
  each: Hours;
  /** Fixed once for the whole app: the hours are shared by every issue of this kind. */
  shared?: boolean;
}

const size = (label: string, examples: string, points: Hours, each: Hours, shared = false): FixSizeEstimate => ({
  label, examples, points, first: pointsToHours(points), each, ...(shared ? { shared } : {}),
});

export const FIX_SIZES: Record<FixSize, FixSizeEstimate> = {
  disabled: size("Disabled feature", "orientation lock, font scaling or zoom turned off; the whole app needs retesting", [8, 13], [0, 0], true),
  contrast: size("Color contrast", "change the colors once, then retest everything", [5, 5], [0, 0], true),
  blocked: size("Blocked for keyboard or screen reader", "a function that can't be used, like a modal", [3, 3], [0.5, 1]),
  specific: size("Specific fix", "from a missing focus indicator (1 point) to a focus order across several elements (3 points)", [1, 3], [0.5, 1]),
  label: size("Screen reader label", "add a label, name or alt text", [1, 1], [0.25, 0.5]),
  reading: size("Incorrect reading", "wrong role, state, heading or announcement", [1, 1], [0.25, 0.5]),
  target: size("Touch target size", "make a control bigger", [1, 1], [0.25, 0.5]),
  investigate: size("Needs investigation", "the cause isn't known yet", [1, 3], [0.5, 1]),
};
const FIX_SIZE_NAMES = Object.keys(FIX_SIZES);

/** Scanner rules whose size isn't what their fix type suggests. */
const RULE_SIZE: Record<string, FixSize> = {
  "rn-font-scaling": "disabled",
  "rn-font-scaling-cap": "disabled",
  "rn-font-scaling-global": "disabled",
  "rn-orientation-lock": "disabled",
  "meta-viewport": "disabled",
};

/** Which app-wide feature a disabled-feature issue turns off; issues for the same feature share one fix. */
const disabledFeature = (rules: string[], wcag: string[]) =>
  rules.some((r) => r.includes("font-scaling")) || wcag.includes("1.4.4") ? "font scaling"
    : rules.some((r) => r.includes("orientation")) || wcag.includes("1.3.4") ? "orientation"
      : rules.includes("meta-viewport") ? "zoom"
        : undefined;

const CONTRAST_CRITERIA = ["1.4.3", "1.4.6", "1.4.11"];
/** A focus problem in one of these is a function that can't be used, not a focus-order tweak. */
const OVERLAY = /\b(modal|dialog|pop-?up|bottom sheet|drawer|overlay)s?\b/i;

/** Checking a repeat (the same problem on another screen) once its shared fix is in. */
export const VERIFY_EACH: Hours = [0.02, 0.08];
/** Points already include retesting, so there's no extra QA share unless the overrides add one. */
export const DEFAULT_QA_PERCENT = 0;

/** Rules whose fix differs from what their main criterion suggests. */
const RULE_FIX_TYPE: Record<string, FixType> = {
  "rn-control-name": "names",
  "rn-image-alt": "names",
  "rn-input-label": "names",
  "rn-label-in-name": "names",
  "rn-control-role": "semantics",
  "rn-control-state": "semantics",
  "rn-hidden-control": "semantics",
  "rn-heading-role": "semantics",
  "rn-input-purpose": "forms",
  "rn-paste-blocked": "forms",
  "rn-font-scaling": "layout",
  "rn-font-scaling-cap": "layout",
  "rn-font-scaling-global": "layout",
  "rn-target-size": "target",
  "rn-contrast": "contrast",
  "rn-orientation-lock": "layout",
  "rn-reduce-motion": "motion",
  // axe / Lighthouse rules whose criterion is 4.1.2 or 1.3.1 but whose fix is a name.
  "button-name": "names",
  "link-name": "names",
  "image-alt": "names",
  "input-image-alt": "names",
  "label": "names",
  "select-name": "names",
  "aria-input-field-name": "names",
  "aria-toggle-field-name": "names",
  "frame-title": "names",
  "svg-img-alt": "names",
  "role-img-alt": "names",
  "color-contrast": "contrast",
  "document-title": "content",
  "html-has-lang": "content",
  "html-lang-valid": "content",
  "link-in-text-block": "contrast",
  "meta-viewport": "layout",
  "target-size": "target",
  // Best-practice rules with no WCAG criterion.
  "page-has-heading-one": "semantics",
  "heading-order": "semantics",
  "empty-heading": "semantics",
  "region": "semantics",
  "landmark-one-main": "semantics",
  "landmark-unique": "semantics",
  "landmark-no-duplicate-banner": "semantics",
  "landmark-no-duplicate-contentinfo": "semantics",
  "landmark-no-duplicate-main": "semantics",
  "landmark-complementary-is-top-level": "semantics",
  "landmark-banner-is-top-level": "semantics",
  "landmark-contentinfo-is-top-level": "semantics",
  "landmark-main-is-top-level": "semantics",
  "tabindex": "keyboard",
  "accesskeys": "keyboard",
  "skip-link": "navigation",
  "image-redundant-alt": "names",
};

/** By the issue's main WCAG criterion, when the rule isn't listed. */
const CRITERION_FIX_TYPE: Record<string, FixType> = {
  "1.1.1": "names",
  "1.2.1": "media", "1.2.2": "media", "1.2.3": "media", "1.2.4": "media", "1.2.5": "media",
  "1.3.1": "semantics", "1.3.2": "semantics", "1.3.3": "content", "1.3.4": "layout", "1.3.5": "forms",
  "1.4.1": "contrast", "1.4.2": "motion", "1.4.3": "contrast", "1.4.4": "layout", "1.4.5": "content",
  "1.4.10": "layout", "1.4.11": "contrast", "1.4.12": "layout", "1.4.13": "keyboard",
  "2.1.1": "keyboard", "2.1.2": "keyboard", "2.1.4": "keyboard",
  "2.2.1": "motion", "2.2.2": "motion", "2.3.1": "motion", "2.3.3": "motion",
  "2.4.1": "navigation", "2.4.2": "content", "2.4.3": "keyboard", "2.4.4": "content", "2.4.5": "navigation",
  "2.4.6": "content", "2.4.7": "keyboard", "2.4.11": "keyboard",
  "2.5.1": "pointer", "2.5.2": "pointer", "2.5.3": "names", "2.5.4": "pointer", "2.5.7": "pointer", "2.5.8": "target",
  "3.1.1": "content", "3.1.2": "content",
  "3.2.1": "keyboard", "3.2.2": "forms", "3.2.3": "navigation", "3.2.4": "navigation", "3.2.6": "navigation",
  "3.3.1": "forms", "3.3.2": "names", "3.3.3": "forms", "3.3.4": "forms", "3.3.7": "forms", "3.3.8": "forms",
  "4.1.2": "semantics", "4.1.3": "announce",
};

/** `a11y-audit/estimate-overrides.json`. */
export interface EstimateOverrides {
  qaPercent?: number;
  /** Change a size's points or hours: { "contrast": { "points": [3, 3] }, "label": { "each": [0.1, 0.25] } }. */
  sizes?: Partial<Record<FixSize, Partial<Pick<FixSizeEstimate, "points" | "first" | "each">>>>;
  /** Put a rule under another fix type (sprint theme): { "rn-contrast": "layout" }. */
  rules?: Record<string, FixType>;
  /** Give a rule or one issue (by F-ID) another size: { "rn-target-size": "specific", "F-3A9C1E": "blocked" }. */
  sized?: Record<string, FixSize>;
  /** Set one issue's hours (before QA) by F-ID: { "F-3A9C1E": 6 } or { "F-3A9C1E": [4, 8] }. */
  issues?: Record<string, number | Hours>;
}

export const OVERRIDES_FILE = "estimate-overrides.json";

/** One person on the remediation team and the hours they can give it each sprint. */
export interface TeamMember {
  /** A name or role, as it should read in the client PDF: "Developer", "Sam (QA)". */
  name: string;
  hoursPerSprint: number;
}

/** The team the plan is packed for, as asked in the wizard. Saved so the next plan asks with the same defaults. */
export interface SprintSettings {
  sprintWeeks: number;
  /** Everyone working on remediation; a sprint's capacity is the sum of their hours. */
  team: TeamMember[];
  /** YYYY-MM-DD the first sprint starts, or "" to number sprints without dates. */
  startDate: string;
}

export const DEFAULT_HOURS_PER_SPRINT = 40;
export const DEFAULT_SETTINGS: SprintSettings = {
  sprintWeeks: 2,
  team: [
    { name: "Person 1", hoursPerSprint: DEFAULT_HOURS_PER_SPRINT },
    { name: "Person 2", hoursPerSprint: DEFAULT_HOURS_PER_SPRINT },
  ],
  startDate: "",
};

/** Hours the whole team can put into remediation in one sprint. */
export const teamCapacity = (settings: SprintSettings) => settings.team.reduce((n, m) => n + m.hoursPerSprint, 0);

/** "Alex 20h + Sam 80h". */
export const teamText = (team: TeamMember[]) => team.map((m) => `${m.name} ${h(m.hoursPerSprint)}`).join(" + ");
export const SETTINGS_FILE = "sprint-settings.json";

/** One unique issue to fix. */
export interface PlanItem {
  id: string;
  title: string;
  severity: Severity;
  fixType: FixType;
  /** What kind of change, on the points scale; sets the hours. */
  size: FixSize;
  /** For an app-wide fix (contrast, a disabled feature): how many issues share its hours, this one included. */
  sharedBy?: number;
  /** Story points for its kind of change (the first fix). Left out when its hours were set by hand. */
  points?: Hours;
  wcag: string[];
  /** Findings in the report it clears. */
  findings: number;
  /** Distinct places to change: code locations, elements, or pages. */
  places: number;
  /** Other screens/pages it showed up on that the same fix covers. */
  repeats: number;
  /** Where it is, for the PDF: "StyledModal.tsx · 3 screens: Login, Billing, Orders". */
  where: string;
  /** Every screen or page it was found on (URLs as their path), not counting app-wide. */
  screens: string[];
  /** What testers wrote about it, one entry per distinct comment. Empty for scan findings and checks failed without a comment. */
  notes: string[];
  /** "1 screen: Dashboard", "8 screens: Login, … + 5 more", or "App-wide". */
  on: string;
  /** The component (or file, or web element) to change, when there's one to name: "StyledModal", "Checkbox + 1 more". */
  component?: string;
  /** Set when `component` is only the screen it was found on (no component, file or element was recorded): where to start looking. */
  componentFrom?: "screen";
  /** Before QA. */
  hours: Hours;
  /** Including QA / retest. */
  total: Hours;
  /** Hours used to pack sprints: the midpoint of `total`. */
  plan: number;
  /** "estimate-overrides.json" when the hours were set by hand. */
  overridden?: boolean;
  /** Sprints it's worked in (more than one when it's bigger than a sprint). */
  sprints: number[];
}

export interface Sprint {
  n: number;
  /** YYYY-MM-DD, when a start date was given. */
  start?: string;
  end?: string;
  capacity: number;
  /** Planned hours in this sprint (midpoints). */
  planned: number;
  /** In the order they're worked: theme by theme, a component's issues together. */
  items: Array<{ id: string; hours: number }>;
  /** Fix types worked on, in order: the sprint's theme. */
  themes: FixType[];
  /** Whether it has critical issues (blockers). */
  blockers: boolean;
  /** Findings whose issue is finished in this sprint. */
  findingsCleared: number;
  /** Failing criteria with no work left after this sprint. */
  criteriaCleared: string[];
}

export interface CriterionPlan {
  id: string;
  name: string;
  level: string;
  findings: number;
  issues: number;
  /** Hours of the issues whose main criterion this is (so totals add up). */
  hours: Hours;
  /** The sprint it should stop failing in (after a retest). */
  clearedIn: number;
}

export interface SprintPlan {
  settings: SprintSettings;
  qaPercent: number;
  /** The team's hours per week on remediation (sprint capacity ÷ sprint length), for converting hours to weeks. */
  teamHoursPerWeek: number;
  capacity: number;
  items: PlanItem[];
  sprints: Sprint[];
  criteria: CriterionPlan[];
  totals: { findings: number; issues: number; places: number; repeats: number; points: Hours; hours: Hours; plan: number; weeks: number; teamWeeks: Hours; planTeamWeeks: number };
  /** Fix types used, with the hours behind them, for the method table. */
  fixTypes: Array<{ type: FixType; label: string; short: string; issues: number }>;
  /** The hours table, with how many issues are each size. */
  sizes: Array<{ size: FixSize; label: string; examples: string; points: Hours; first: Hours; each: Hours; shared: boolean; issues: number }>;
}

const RANK: Record<Severity, number> = { critical: 0, high: 1, medium: 2, low: 3 };
const round = (n: number, step = 0.5) => Math.round(n / step) * step;
const add = (a: Hours, b: Hours): Hours => [a[0] + b[0], a[1] + b[1]];

/**
 * Where an issue sits on the points scale:
 *   disabled   orientation lock, font scaling or zoom turned off (scanner rules, 1.3.4)
 *   contrast   text or UI contrast (1.4.3, 1.4.6, 1.4.11)
 *   label      a missing name, label or alt text
 *   reading    the wrong role, state, heading or announcement
 *   target     a touch target that's too small
 *   blocked    a manual finding that something can't be used by keyboard (2.1.1, 2.1.2),
 *              or a focus problem in a modal, dialog, pop-up, sheet, drawer or overlay
 *   specific   everything else
 * A rule or an issue's F-ID can be given another size in the overrides.
 */
export function sizeOf(id: string, group: (Pick<SummaryFinding, "rule" | "wcag"> & { title?: string })[], fixType: FixType, overrides: EstimateOverrides = {}): FixSize {
  const rules = [...new Set(group.flatMap((f) => [f.rule, f.rule.replace(/^axe:|^lighthouse:|^browserstack:/, "")]))];
  const set = overrides.sized?.[id] ?? rules.map((r) => overrides.sized?.[r] ?? RULE_SIZE[r]).find(Boolean);
  if (set) return set;
  const wcag = group.flatMap((f) => f.wcag);
  if (wcag.includes("1.3.4")) return "disabled";
  if (fixType === "contrast" && wcag.some((c) => CONTRAST_CRITERIA.includes(c))) return "contrast";
  if (fixType === "investigate") return "investigate";
  if (fixType === "names") return "label";
  if (fixType === "target") return "target";
  if (fixType === "semantics" || fixType === "announce" || fixType === "content") return "reading";
  if (group.every((f) => f.rule.startsWith("manual:")) && (wcag.some((c) => c === "2.1.1" || c === "2.1.2") || (fixType === "keyboard" && group.some((f) => OVERLAY.test(f.title ?? ""))))) return "blocked";
  return "specific";
}

/** The size's table, with the overrides applied. */
const sizeEstimate = (z: FixSize, overrides: EstimateOverrides): FixSizeEstimate => {
  const o = overrides.sizes?.[z] ?? {};
  const base = FIX_SIZES[z];
  return { ...base, ...o, first: o.first ?? (o.points ? pointsToHours(o.points) : base.first) };
};

export function fixTypeOf(f: Pick<SummaryFinding, "rule" | "wcag">, overrides: EstimateOverrides = {}): FixType {
  const rule = f.rule.replace(/^axe:|^lighthouse:/, "");
  return overrides.rules?.[f.rule] ?? overrides.rules?.[rule] ?? RULE_FIX_TYPE[rule] ?? CRITERION_FIX_TYPE[f.wcag[0] ?? ""] ?? "investigate";
}

/**
 * Places to change and repeats for one group of findings.
 *   code scan    each line in each file is a place; screens beyond those files are repeats
 *   web          each distinct element is a place (the same selector on many pages is one template fix)
 *   component    a tester's component logs are one place
 *   otherwise    each page or screen is a place
 */
function placesAndRepeats(group: SummaryFinding[]): { places: number; repeats: number } {
  const files = new Map<string, { lines: number; pages: Set<string> }>();
  const elements = new Map<string, Set<string>>();
  const component = new Set<string>();
  const loose = new Set<string>();
  let hasComponent = false;
  for (const f of group) {
    if (f.location && f.codeLines) {
      const file = f.location.split(":")[0]!;
      const e = files.get(file) ?? { lines: 0, pages: new Set<string>() };
      e.lines = Math.max(e.lines, f.codeLines);
      for (const p of f.pages) e.pages.add(p);
      files.set(file, e);
    } else if (f.component) {
      hasComponent = true;
      for (const p of f.pages) component.add(p);
    } else if (f.element) {
      const pages = elements.get(f.element) ?? new Set<string>();
      for (const p of f.pages) pages.add(p);
      elements.set(f.element, pages);
    } else for (const p of f.pages) loose.add(p);
  }
  const places = Math.max(1, [...files.values()].reduce((n, e) => n + e.lines, 0) + elements.size + loose.size + (hasComponent ? 1 : 0));
  // One fix covers every screen that renders the file, element or component: each screen after the first is a repeat to check.
  const extra = (pages: Set<string>) => Math.max(0, pages.size - 1);
  const repeats = [...files.values()].reduce((n, e) => n + extra(e.pages), 0) + [...elements.values()].reduce((n, p) => n + extra(p), 0) + extra(component);
  return { places, repeats };
}

/** A page as readers know it: a URL by its path ("/dashboard"), a screen by its name. */
export function screenLabel(page: string): string {
  try {
    const u = new URL(page);
    return u.pathname + u.search || "/";
  } catch {
    return page;
  }
}

/** Screens named after the count, up to `shown` of them: "1 screen: Dashboard", "5 pages: /, /login, /billing + 2 more". */
export function screensText(screens: string[], noun: string, shown = 3): string {
  if (!screens.length) return "";
  // "screen/page" → "screens/pages".
  const nouns = screens.length === 1 ? noun : noun.split("/").map((n) => `${n}s`).join("/");
  const names = screens.length > shown ? `${screens.slice(0, shown).join(", ")} + ${screens.length - shown} more` : screens.join(", ");
  return `${screens.length} ${nouns}: ${names}`;
}

/** The audit's screens, so an issue with no component can name the screen's own file instead. */
export type ScreenFiles = Array<Pick<ScreenInfo, "name" | "file">>;

/** "LiveChat (iOS)" → "LiveChat": the platform tag the summary adds when only some platforms have the issue. */
const withoutPlatform = (page: string) => page.replace(/ \((?:iOS|Android|Web)(?:, (?:iOS|Android|Web))*\)$/, "");

/**
 * What to change, from the most to the least exact:
 *   component   a component the tester named
 *   file        the code-scan findings' files, by component name
 *   element     the one web element every finding points to
 *   screen      otherwise, the screens it was found on: each screen's own source file
 *               (LiveChat → src/screens/Other/LiveChat/index.js → "LiveChat"), a web page's path,
 *               or the screen's name. Where to start looking, not necessarily the component to change.
 */
function componentOf(group: SummaryFinding[], screens: ScreenFiles): { name: string; from: "component" | "file" | "element" | "screen" } | undefined {
  const more = (list: string[]) => (list.length > 1 ? `${list[0]} + ${list.length - 1} more` : list[0]!);
  const tester = group.find((f) => f.component)?.component;
  if (tester) return { name: tester, from: "component" };
  const files = [...new Set(group.filter((f) => f.location).map((f) => componentName(f.location!.split(":")[0]!)))];
  if (files.length) return { name: more(files), from: "file" };
  const elements = [...new Set(group.map((f) => f.element).filter((e): e is string => Boolean(e)))];
  if (elements.length === 1 && group.every((f) => f.element)) return { name: elements[0]!, from: "element" };
  const onScreens = [
    ...new Set(
      group
        .flatMap((f) => f.pages)
        .filter((p) => !p.startsWith("App-wide"))
        .map((p) => {
          const name = withoutPlatform(p);
          const file = screens.find((sc) => sc.name === name)?.file;
          return file ? componentName(file) : screenLabel(name);
        }),
    ),
  ];
  return onScreens.length ? { name: more(onScreens), from: "screen" } : undefined;
}

function whereText(group: SummaryFinding[], noun: string, screens: string[]): string {
  const files = [...new Set(group.filter((f) => f.location).map((f) => f.location!.split(":")[0]!.split("/").at(-1)!))];
  const component = group.find((f) => f.component)?.component;
  const lead = component ? `'${component}' component` : files.length ? (files.length > 2 ? `${files.slice(0, 2).join(", ")} + ${files.length - 2} more` : files.join(", ")) : "";
  const appWide = group.some((f) => f.pages.some((p) => p.startsWith("App-wide")));
  return [lead, screensText(screens, noun) || (appWide ? "App-wide" : "")].filter(Boolean).join(" · ") || "App-wide";
}

const CHECKS = new Map(MANUAL_CHECKLIST.map((c) => [c.id, c]));
const NOTE_MAX = 160;

/**
 * A tester's own comment on a finding, or undefined for scan findings and checklist
 * checks failed without one (their text is the check's generic wording).
 */
export function testerNote(f: SummaryFinding): string | undefined {
  if (!f.rule.startsWith("manual:")) return undefined;
  const check = CHECKS.get(f.rule.slice("manual:".length));
  if (check && f.title === check.failTitle) return undefined;
  const text = (f.description || f.title).trim();
  if (!text || (!check && /^Problem in /.test(text) && f.component)) return undefined;
  return text.length > NOTE_MAX ? `${text.slice(0, NOTE_MAX - 1).trimEnd()}…` : text;
}

/** The issue's own name: the scan rule's title, or the checklist check's failure wording. Never a tester's comment or component. */
function genericTitle(group: SummaryFinding[]): string {
  const scan = group.find((f) => !f.rule.startsWith("manual:"));
  if (scan) return scan.title;
  const check = CHECKS.get(group[0]!.rule.slice("manual:".length));
  if (check) return check.failTitle;
  return group.find((f) => !testerNote(f))?.title ?? "Issue found in manual testing";
}

/** One plan item per finding group (F-ID, kept in the JSON; the PDF shows the criterion and title), highest severity first, then the most findings cleared per hour. */
export function planItems(
  data: Pick<SummaryData, "findings" | "pageNoun">,
  overrides: EstimateOverrides = {},
  qaPercent = DEFAULT_QA_PERCENT,
  screenFiles: ScreenFiles = [],
): PlanItem[] {
  const groups = new Map<string, SummaryFinding[]>();
  for (const f of data.findings) {
    const id = f.id ?? f.group;
    groups.set(id, [...(groups.get(id) ?? []), f]);
  }
  const items: PlanItem[] = [];
  const rulesOf = new Map<string, string[]>();
  for (const [id, group] of groups) {
    rulesOf.set(id, group.map((f) => f.rule));
    const lead = group[0]!;
    const severity = group.reduce<Severity>((s, f) => (RANK[f.severity] < RANK[s] ? f.severity : s), lead.severity);
    const wcag = [...new Set(group.flatMap((f) => f.wcag))];
    const fixType = fixTypeOf({ rule: lead.rule, wcag: lead.wcag.length ? lead.wcag : wcag }, overrides);
    const size = sizeOf(id, group, fixType, overrides);
    const est = sizeEstimate(size, overrides);
    const { places, repeats } = placesAndRepeats(group);
    const screens = [...new Set(group.flatMap((f) => f.pages).filter((p) => !p.startsWith("App-wide")).map(screenLabel))];
    const set = overrides.issues?.[id];
    const hours: Hours =
      set !== undefined
        ? typeof set === "number"
          ? [set, set]
          : set
        : est.shared
          ? est.first // Shared below with the other issues fixed by the same app-wide change; it includes retesting everything.
          : [0, 1].map((i) => est.first[i]! + est.each[i]! * (places - 1) + VERIFY_EACH[i]! * repeats) as Hours;
    const total = hours.map((h) => round(h * (1 + qaPercent / 100), 0.25)) as Hours;
    items.push({
      id,
      title: genericTitle(group),
      notes: [...new Set(group.map(testerNote).filter((n): n is string => Boolean(n)))],
      severity,
      fixType,
      size,
      ...(set === undefined ? { points: est.points } : {}),
      wcag,
      findings: group.length,
      places,
      repeats,
      where: whereText(group, data.pageNoun ?? "page", screens),
      screens,
      on: screensText(screens, data.pageNoun ?? "page") || "App-wide",
      ...(() => {
        const c = componentOf(group, screenFiles);
        return c ? { component: c.name, ...(c.from === "screen" ? { componentFrom: "screen" as const } : {}) } : {};
      })(),
      hours: hours.map((h) => round(h, 0.25)) as Hours,
      total,
      plan: round((total[0] + total[1]) / 2, 0.25),
      ...(set !== undefined ? { overridden: true } : {}),
      sprints: [],
    });
  }
  // An app-wide fix (one color pass, turning a feature back on) is charged once, shared by its issues.
  const pools = new Map<string, PlanItem[]>();
  for (const it of items) {
    if (it.overridden || !sizeEstimate(it.size, overrides).shared) continue;
    const key = it.size === "disabled" ? `disabled:${disabledFeature(rulesOf.get(it.id) ?? [], it.wcag) ?? it.id}` : it.size;
    pools.set(key, [...(pools.get(key) ?? []), it]);
  }
  for (const pool of pools.values()) {
    if (pool.length < 2) continue;
    for (const it of pool) {
      it.sharedBy = pool.length;
      it.hours = it.hours.map((x) => round(x / pool.length, 0.25)) as Hours;
      it.total = it.total.map((x) => round(x / pool.length, 0.25)) as Hours;
      it.plan = round((it.total[0] + it.total[1]) / 2, 0.25);
    }
  }
  return items.sort((a, b) => RANK[a.severity] - RANK[b.severity] || b.findings / Math.max(b.plan, 0.25) - a.findings / Math.max(a.plan, 0.25) || a.id.localeCompare(b.id));
}

const addDays = (date: string, days: number) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

/**
 * Pack items into sprints in priority order. Each goes in the earliest sprint with
 * room (so a small item can fill a gap a bigger, more urgent one left); an item
 * bigger than a whole sprint starts in the next empty one and runs on.
 */
/**
 * The order work is done in: themed blocks. Blockers (critical) come first, then every
 * other issue of a fix type together, so a sprint works on one kind of fix at a time.
 * Themes run in order of their worst severity, then the most findings. Within a theme,
 * issues in the same component sit together, the component with the worst issue first.
 */
export function themedOrder(items: PlanItem[]): PlanItem[] {
  const block = (list: PlanItem[]): PlanItem[] => {
    const themes = new Map<FixType, PlanItem[]>();
    for (const it of list) themes.set(it.fixType, [...(themes.get(it.fixType) ?? []), it]);
    const worst = (g: PlanItem[]) => Math.min(...g.map((it) => RANK[it.severity]));
    const typeOrder = Object.keys(FIX_TYPES);
    return [...themes.entries()]
      .sort(([ta, a], [tb, b]) => worst(a) - worst(b) || b.reduce((n, it) => n + it.findings, 0) - a.reduce((n, it) => n + it.findings, 0) || typeOrder.indexOf(ta) - typeOrder.indexOf(tb))
      .flatMap(([, group]) => {
        // Items arrive severity-first; keep that order, but pull each component's issues together.
        const components = [...new Set(group.map((it) => it.component ?? ""))];
        return components.flatMap((c) => group.filter((it) => (it.component ?? "") === c));
      });
  };
  return [...block(items.filter((it) => it.severity === "critical")), ...block(items.filter((it) => it.severity !== "critical"))];
}

/**
 * Fill sprints in the given order. When the next issue doesn't fit, the rest of the
 * sprint is filled with later issues of the same theme (blockers only with blockers),
 * then the plan moves on. An issue bigger than a whole sprint starts in an empty one and runs on.
 */
export function packSprints(items: PlanItem[], settings: SprintSettings): Sprint[] {
  const capacity = teamCapacity(settings);
  const used: number[] = [];
  const sprintItems: Array<Array<{ id: string; hours: number }>> = [];
  const ensure = (i: number) => {
    while (used.length <= i) {
      used.push(0);
      sprintItems.push([]);
    }
  };
  const fits = (i: number, it: PlanItem) => used[i]! + it.plan <= capacity + 1e-9;
  const place = (i: number, it: PlanItem, hours = it.plan) => {
    used[i]! += hours;
    sprintItems[i]!.push({ id: it.id, hours: round(hours, 0.25) });
    it.sprints.push(i + 1);
  };
  const queue = [...items];
  for (const it of queue) it.sprints = [];
  let c = 0;
  ensure(0);
  while (queue.length) {
    const item = queue.shift()!;
    if (item.plan > capacity) {
      if (used[c]! > 0) ensure(++c);
      for (let left = item.plan; left > 1e-9; ) {
        const h = Math.min(capacity, left);
        place(c, item, h);
        left -= h;
        if (left > 1e-9) ensure(++c);
      }
      continue;
    }
    if (!fits(c, item)) {
      const blocker = item.severity === "critical";
      for (let j = 0; j < queue.length; j++) {
        const next = queue[j]!;
        if (next.fixType === item.fixType && (next.severity === "critical") === blocker && next.plan <= capacity && fits(c, next)) {
          place(c, next);
          queue.splice(j--, 1);
        }
      }
      ensure(++c);
    }
    place(c, item);
  }
  const byId = new Map(items.map((it) => [it.id, it]));
  const lastSprint = new Map(items.map((it) => [it.id, Math.max(...it.sprints)]));
  return used.map((planned, i) => {
    const n = i + 1;
    const done = items.filter((it) => lastSprint.get(it.id) === n);
    return {
      n,
      ...(settings.startDate
        ? { start: addDays(settings.startDate, i * settings.sprintWeeks * 7), end: addDays(settings.startDate, (i + 1) * settings.sprintWeeks * 7 - 3) }
        : {}),
      capacity,
      planned: round(planned, 0.25),
      items: sprintItems[i]!,
      themes: [...new Set(sprintItems[i]!.map((x) => byId.get(x.id)!.fixType))],
      blockers: sprintItems[i]!.some((x) => byId.get(x.id)!.severity === "critical"),
      findingsCleared: done.reduce((s, it) => s + it.findings, 0),
      criteriaCleared: [],
    };
  });
}

/** Hours as weeks of the team's time, to the nearest half week (never 0 for real work). */
export const workWeeks = (hours: number, perWeek: number) => (hours > 0 ? Math.max(0.5, Math.round((hours / perWeek) * 2) / 2) : 0);

const byId = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });

export function buildSprintPlan(
  data: Pick<SummaryData, "findings" | "pageNoun" | "criteriaResults">,
  settings: SprintSettings,
  overrides: EstimateOverrides = {},
  screenFiles: ScreenFiles = [],
): SprintPlan {
  const qaPercent = overrides.qaPercent ?? DEFAULT_QA_PERCENT;
  const items = themedOrder(planItems(data, overrides, qaPercent, screenFiles));
  const sprints = packSprints(items, settings);
  // List issues in the order they're worked: by sprint, then as packed.
  const position = new Map(sprints.flatMap((sp) => sp.items.map((x) => x.id)).map((id, i) => [id, i] as const).reverse());
  items.sort((a, b) => position.get(a.id)! - position.get(b.id)!);
  const capacity = teamCapacity(settings);
  const teamHoursPerWeek = capacity / settings.sprintWeeks;

  // Failing criteria: any criterion with a finding fails, plus any the coverage results mark failed.
  const failing = [
    ...new Set([
      ...items.flatMap((it) => it.wcag),
      ...Object.entries(data.criteriaResults ?? {}).filter(([, r]) => r.result === "fail").map(([id]) => id),
    ]),
  ];
  const criteria: CriterionPlan[] = failing.sort(byId).map((id) => {
    const on = items.filter((it) => it.wcag.includes(id));
    const main = on.filter((it) => it.wcag[0] === id);
    const clearedIn = on.length ? Math.max(...on.flatMap((it) => it.sprints)) : 0;
    return {
      id,
      name: WCAG[id]?.name ?? "",
      level: WCAG[id]?.level ?? "",
      findings: on.reduce((n, it) => n + it.findings, 0),
      issues: on.length,
      hours: main.reduce<Hours>((h, it) => add(h, it.total), [0, 0]),
      clearedIn,
    };
  });
  for (const c of criteria) if (c.clearedIn) sprints[c.clearedIn - 1]?.criteriaCleared.push(c.id);

  const used = [...new Set(items.map((it) => it.fixType))];
  const hoursTotal: Hours = [Math.ceil(items.reduce((n, it) => n + it.total[0], 0)), Math.ceil(items.reduce((n, it) => n + it.total[1], 0))];
  const planTotal = round(items.reduce((n, it) => n + it.plan, 0), 0.5);
  return {
    settings,
    qaPercent,
    teamHoursPerWeek,
    capacity,
    items,
    sprints,
    criteria,
    totals: {
      findings: items.reduce((n, it) => n + it.findings, 0),
      // An app-wide fix's points count once, however many issues share it.
      points: items.reduce<Hours>((r, it) => (it.points ? add(r, it.points.map((p) => p / (it.sharedBy ?? 1)) as Hours) : r), [0, 0]).map((p) => Math.round(p)) as Hours,
      issues: items.length,
      places: items.reduce((n, it) => n + it.places, 0),
      repeats: items.reduce((n, it) => n + it.repeats, 0),
      hours: hoursTotal,
      plan: planTotal,
      weeks: sprints.length * settings.sprintWeeks,
      teamWeeks: hoursTotal.map((x) => workWeeks(x, teamHoursPerWeek)) as Hours,
      planTeamWeeks: workWeeks(planTotal, teamHoursPerWeek),
    },
    fixTypes: (Object.keys(FIX_TYPES) as FixType[])
      .filter((t) => used.includes(t))
      .map((t) => ({ type: t, label: FIX_TYPES[t].label, short: FIX_TYPES[t].short, issues: items.filter((it) => it.fixType === t).length })),
    sizes: (Object.keys(FIX_SIZES) as FixSize[]).map((z) => {
      const est = sizeEstimate(z, overrides);
      return { size: z, label: est.label, examples: est.examples, points: est.points, first: est.first, each: est.each, shared: Boolean(est.shared), issues: items.filter((it) => it.size === z).length };
    }),
  };
}

/** The renderer's input (assets/pdf/sprint-plan.mjs). */
export interface SprintPlanData {
  title: string;
  generated: string;
  targetLevel: string;
  scope: string;
  pageNoun: string;
  preparedBy: string;
  build?: string;
  verifyEach: Hours;
  plan: SprintPlan;
}

export function sprintPlanData(summary: SummaryData, plan: SprintPlan, now = new Date()): SprintPlanData {
  return {
    title: summary.title,
    generated: now.toISOString(),
    targetLevel: summary.targetLevel,
    scope: summary.scope,
    pageNoun: summary.pageNoun,
    preparedBy: summary.preparedBy,
    ...(summary.build ? { build: summary.build } : {}),
    verifyEach: VERIFY_EACH,
    plan,
  };
}

export function sprintPlanPdfName(date = new Date()): string {
  return `a11y-sprint-plan-${date.toISOString().slice(0, 10)}.pdf`;
}

const FIX_TYPE_NAMES = Object.keys(FIX_TYPES);
const isHours = (v: unknown): v is Hours => Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === "number" && n >= 0) && v[0] <= v[1];

/** Read estimate-overrides.json. Throws with every problem listed when it's malformed. */
export function loadEstimateOverrides(auditDir: string): EstimateOverrides {
  const path = join(auditDir, OVERRIDES_FILE);
  if (!existsSync(path)) return {};
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, "utf8"));
  } catch (err) {
    throw new Error(`${path} isn't valid JSON: ${err instanceof Error ? err.message : String(err)}`);
  }
  const o = (raw ?? {}) as EstimateOverrides;
  const problems: string[] = [];
  if (o.qaPercent !== undefined && !(typeof o.qaPercent === "number" && o.qaPercent >= 0)) problems.push("qaPercent must be a number ≥ 0");
  if ("fixTypes" in o) problems.push(`fixTypes: hours are now set by size; use "sizes" (${FIX_SIZE_NAMES.join(", ")})`);
  for (const [size, est] of Object.entries(o.sizes ?? {})) {
    if (!FIX_SIZE_NAMES.includes(size)) problems.push(`sizes.${size}: not a size (${FIX_SIZE_NAMES.join(", ")})`);
    for (const key of ["first", "each"] as const) if (est?.[key] !== undefined && !isHours(est[key])) problems.push(`sizes.${size}.${key} must be [low, high] hours`);
    if (est?.points !== undefined && !(isHours(est.points) && est.points.every((n) => POINTS.includes(n)))) problems.push(`sizes.${size}.points must be [low, high] points from ${POINTS.join(", ")}`);
  }
  for (const [key, size] of Object.entries(o.sized ?? {})) if (!FIX_SIZE_NAMES.includes(size)) problems.push(`sized.${key}: "${size}" isn't a size (${FIX_SIZE_NAMES.join(", ")})`);
  for (const [rule, type] of Object.entries(o.rules ?? {})) if (!FIX_TYPE_NAMES.includes(type)) problems.push(`rules.${rule}: "${type}" isn't a fix type (${FIX_TYPE_NAMES.join(", ")})`);
  for (const [id, h] of Object.entries(o.issues ?? {})) if (!(typeof h === "number" ? h >= 0 : isHours(h))) problems.push(`issues.${id} must be hours, or [low, high] hours`);
  if (problems.length) throw new Error(`${path} has problems:\n${problems.map((p) => `  • ${p}`).join("\n")}`);
  return o;
}

export function loadSprintSettings(auditDir: string): SprintSettings {
  const path = join(auditDir, SETTINGS_FILE);
  if (!existsSync(path)) return { ...DEFAULT_SETTINGS };
  try {
    const saved = JSON.parse(readFileSync(path, "utf8")) as Partial<SprintSettings> & { people?: number; hoursPerWeek?: number };
    const sprintWeeks = saved.sprintWeeks ?? DEFAULT_SETTINGS.sprintWeeks;
    // Settings saved before per-person hours: N people at the same hours per week.
    const team =
      saved.team?.length
        ? saved.team
        : saved.people && saved.hoursPerWeek
          ? Array.from({ length: saved.people }, (_, i) => ({ name: `Person ${i + 1}`, hoursPerSprint: saved.hoursPerWeek! * sprintWeeks }))
          : DEFAULT_SETTINGS.team;
    return { sprintWeeks, team, startDate: saved.startDate ?? "" };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSprintSettings(auditDir: string, settings: SprintSettings): void {
  writeFileSync(join(auditDir, SETTINGS_FILE), JSON.stringify(settings, null, 2) + "\n", "utf8");
}

const h = (n: number) => `${(Math.round(n * 100) / 100).toLocaleString("en-US")}h`;
export const weeksText = (n: number, unit = true) => `${n}${unit ? ` week${n === 1 ? "" : "s"}` : ""}`;
export const hoursText = (r: Hours) => (r[0] === r[1] ? h(r[0]) : `${h(r[0])}–${h(r[1])}`);

/** A few lines for the terminal. */
export function sprintPlanConsole(plan: SprintPlan): string[] {
  const t = plan.totals;
  return [
    `${t.findings} findings → ${t.issues} unique issue${t.issues === 1 ? "" : "s"} (${t.places} place${t.places === 1 ? "" : "s"} to change, ${t.repeats} repeat${t.repeats === 1 ? "" : "s"} covered by shared fixes)`,
    `Estimate: ${h(t.plan)} planned (≈ ${weeksText(t.planTeamWeeks)} for this team at ${h(plan.teamHoursPerWeek)}/week) · range ${hoursText(t.hours)} (${weeksText(t.teamWeeks[0], false)}–${weeksText(t.teamWeeks[1])}) · ${plan.qaPercent ? `includes ${plan.qaPercent}% QA/retest` : "retesting included in the points"}`,
    `${plan.sprints.length} sprint${plan.sprints.length === 1 ? "" : "s"} of ${plan.settings.sprintWeeks} week${plan.settings.sprintWeeks === 1 ? "" : "s"} at ${h(plan.capacity)} each (${teamText(plan.settings.team)})`,
    ...plan.sprints.map(
      (s) =>
        `  Sprint ${s.n}${s.start ? ` (${s.start} → ${s.end})` : ""}${s.blockers ? " · blockers first" : ""}: ${s.themes.map((t) => FIX_TYPES[t].short).join(", ")} · ${s.items.length} issue${s.items.length === 1 ? "" : "s"}, ${h(s.planned)} of ${h(s.capacity)}${s.criteriaCleared.length ? ` · criteria cleared: ${s.criteriaCleared.join(", ")}` : ""}`,
    ),
  ];
}
