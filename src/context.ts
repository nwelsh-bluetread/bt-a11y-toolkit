import type { ScreenInfo } from "./code-scan/screens.js";

/**
 * Audit context: documents the team already has about the app (a navigation
 * map, a sitemap, flow notes) that shape the audit before anything runs.
 *
 * From a Markdown navigation map the toolkit reads:
 * - tables of screens — route name, screen component, deep link — grouped by
 *   the section heading and the tab/stack row they sit under ("↳" rows);
 * - Mermaid flowcharts — `A --> B` edges — to tell testers how each screen is
 *   reached.
 * Prose isn't interpreted; the files are copied into the audit folder and
 * linked from the checklist so testers can read them.
 */

export interface ContextScreen {
  /** Route name, as passed to navigate() — matches the name code discovery finds. */
  name: string;
  /** Where it sits, e.g. "Main bottom tabs › BillingTab". */
  group: string;
  /** Screen component path as written in the doc (may be abbreviated). */
  component?: string;
  deepLink?: string;
  /** Other groups the same route also appears in. */
  alsoIn?: string[];
}

export interface NavigationContext {
  screens: ContextScreen[];
  /** Directed edges from flow diagrams: from → to, with an optional condition label. */
  flows: Array<{ from: string; to: string; label?: string }>;
  /** Labels shown on flow nodes, e.g. Loading["Loading<br/>(LoginValidationStatus)"]. */
  nodeLabels: Record<string, string>;
}

const EMPTY = /^(—|-|–|n\/a|)$/i;

/** Parse every navigation table and flowchart in a Markdown document. */
export function parseNavigationMap(md: string): NavigationContext {
  const screens: ContextScreen[] = [];
  const flows: NavigationContext["flows"] = [];
  const nodeLabels: Record<string, string> = {};

  let section = "Screens";
  let header: { route: number; component: number; link: number } | undefined;
  let parent: string | undefined;
  /** A navigator's deep link goes to the screen it opens on ("opens on `Billing`"). */
  let opensOn: { screen: string; link: string } | undefined;
  let inMermaid = false;

  const add = (s: ContextScreen) => {
    const existing = screens.find((x) => x.name === s.name);
    if (!existing) screens.push(s);
    else if (existing.group !== s.group) existing.alsoIn = [...new Set([...(existing.alsoIn ?? []), s.group])];
  };

  for (const raw of md.split(/\r?\n/)) {
    const line = raw.trim();

    if (/^```mermaid/.test(line)) {
      inMermaid = true;
      continue;
    }
    if (inMermaid) {
      if (line.startsWith("```")) inMermaid = false;
      else parseMermaidLine(line, flows, nodeLabels);
      continue;
    }

    const heading = /^#{2,3}\s+(.+)$/.exec(line);
    if (heading) {
      section = cleanHeading(heading[1]!);
      header = undefined;
      parent = undefined;
      continue;
    }

    if (!line.startsWith("|")) {
      if (line) header = header && line.startsWith("|") ? header : undefined;
      continue;
    }
    const cells = line.replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
    if (cells.every((c) => /^:?-{2,}:?$/.test(c))) continue; // separator row

    if (!header) {
      header = headerColumns(cells);
      continue;
    }

    const first = cells[header.route] ?? "";
    const name = firstCode(first) ?? stripMd(first);
    if (!name) continue;
    const isChild = first.startsWith("↳");
    const isBold = /\*\*/.test(first);
    const component = header.component >= 0 ? cellValue(cells[header.component]) : undefined;
    const deepLink = header.link >= 0 ? cellValue(cells[header.link]) : undefined;
    const route = name.replace(/\s*→.*$/, "").trim();

    if (!isChild) parent = undefined;
    const group = isChild && parent ? `${section} › ${parent}` : section;

    if (!component) {
      // A navigator (tab, nested stack) — its "↳" rows are its screens.
      parent = route;
      const initial = /opens on `([^`]+)`/.exec(first)?.[1];
      opensOn = initial && deepLink ? { screen: initial, link: deepLink } : undefined;
      continue;
    }
    if (isBold && !isChild) parent = route;
    // A bold tab row that renders a screen directly ("**`Home`** | `Home`") is itself a screen.
    const link = deepLink ?? (isChild && opensOn?.screen === route ? opensOn.link : undefined);
    add({ name: route, group: isBold && !isChild ? `${section} › ${route}` : group, component, ...(link ? { deepLink: link } : {}) });
  }

  return { screens, flows, nodeLabels };
}

function headerColumns(cells: string[]): { route: number; component: number; link: number } {
  const find = (re: RegExp) => cells.findIndex((c) => re.test(c.toLowerCase()));
  const route = find(/route|screen name|tab|^name|screen$/);
  return {
    route: route >= 0 ? route : 0,
    component: find(/component|file|source/),
    link: find(/deep ?link|path|url|link/),
  };
}

function cleanHeading(text: string): string {
  return text
    .replace(/^\d+[.)]\s*/, "")
    .replace(/:\s*`[^`]*`.*$/, "")
    .replace(/`/g, "")
    .trim();
}

function firstCode(cell: string): string | undefined {
  return /`([^`]+)`/.exec(cell)?.[1]?.trim();
}

function stripMd(cell: string): string {
  return cell.replace(/[*_↳]/g, "").replace(/\(.*?\)/g, "").trim();
}

function cellValue(cell: string | undefined): string | undefined {
  if (cell === undefined) return undefined;
  const value = firstCode(cell) ?? stripMd(cell);
  return EMPTY.test(value) ? undefined : value.replace(/\\\*$|\*$/, "");
}

/** Read `A --> B`, `A -- "label" --> B`, `A <--> B`, and chains `A --> B --> C`. */
function parseMermaidLine(line: string, flows: NavigationContext["flows"], labels: Record<string, string>): void {
  if (!line || /^(flowchart|graph|subgraph|end\b|%%|classDef|style|class )/.test(line)) return;
  // Node definitions with labels anywhere on the line: Id["Label"], Id{{"Label"}}, Id(["Label"]).
  const NODE = /([A-Za-z0-9_]+)\s*[[({]+(?:"([^"]*)"|([^\])}]*))[\])}]+/g;
  for (const m of line.matchAll(NODE)) {
    labels[m[1]!] = (m[2] ?? m[3] ?? "").replace(/<br\s*\/?>/g, " ").replace(/\s+/g, " ").trim();
  }
  const simplified = line.replace(NODE, "$1");
  const tokens = simplified.split(/\s*(<-->|-->|--\s*"[^"]*"\s*-->|-\.->|==>)\s*/);
  for (let i = 1; i + 1 < tokens.length; i += 2) {
    const from = tokens[i - 1]!.trim();
    const arrow = tokens[i]!;
    const to = tokens[i + 1]!.trim();
    if (!/^[A-Za-z0-9_]+$/.test(from) || !/^[A-Za-z0-9_]+$/.test(to)) continue;
    const label = /"([^"]*)"/.exec(arrow)?.[1];
    flows.push({ from, to, ...(label ? { label } : {}) });
    if (arrow === "<-->") flows.push({ from: to, to: from });
  }
}

/** How a screen is reached, from the flow diagrams (node ids map to route names where they match). */
export function reachedFrom(ctx: NavigationContext, route: string): string[] {
  const id = Object.entries(ctx.nodeLabels).find(([, label]) => label === route || label.startsWith(`${route} `))?.[0];
  const targets = new Set([route, ...(id ? [id] : [])]);
  const sources = ctx.flows
    .filter((f) => targets.has(f.to))
    .map((f) => {
      const name = ctx.nodeLabels[f.from] ?? f.from;
      return f.label ? `${name} (${f.label})` : name;
    });
  return [...new Set(sources)];
}

/** Merge several parsed docs into one. */
export function mergeContexts(contexts: NavigationContext[]): NavigationContext {
  const merged: NavigationContext = { screens: [], flows: [], nodeLabels: {} };
  for (const c of contexts) {
    for (const s of c.screens) if (!merged.screens.some((m) => m.name === s.name)) merged.screens.push(s);
    merged.flows.push(...c.flows);
    Object.assign(merged.nodeLabels, c.nodeLabels);
  }
  return merged;
}

export const UNLISTED_GROUP = "Other screens (found in code, not in the context doc)";

/**
 * Combine the screens found in code with the context doc. The doc decides the
 * list, order, and grouping; code supplies files and features. Doc screens the
 * code scan didn't find are kept (contents unknown); code screens missing from
 * the doc are kept at the end under UNLISTED_GROUP.
 */
export function applyContext(code: ScreenInfo[], ctx: NavigationContext): ScreenInfo[] {
  if (ctx.screens.length === 0) return code;
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const used = new Set<ScreenInfo>();

  const merged = ctx.screens.map((doc): ScreenInfo => {
    const byName = code.find((c) => !used.has(c) && norm(c.name) === norm(doc.name));
    // Fall back to the component path, e.g. "Billing/PayNow" → src/screens/Billing/PayNow/index.js.
    const component = doc.component && !doc.component.startsWith("…") ? doc.component : undefined;
    const byFile =
      byName ??
      (component
        ? code.find((c) => !used.has(c) && c.file && new RegExp(`(^|/)${component.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(/index)?\\.[jt]sx?$`).test(c.file))
        : undefined);
    if (byFile) used.add(byFile);
    const from = reachedFrom(ctx, doc.name);
    return {
      ...(byFile ?? { kind: "mobile" as const }),
      name: doc.name,
      group: doc.group,
      ...(doc.deepLink ? { deepLink: doc.deepLink } : {}),
      ...(from.length ? { reachedFrom: from } : {}),
    };
  });

  const unlisted = code.filter((c) => !used.has(c)).map((c) => ({ ...c, group: UNLISTED_GROUP }));
  return [...merged, ...unlisted];
}

// ── Modals ───────────────────────────────────────────────────────────────────

/** A modal (dialog, popup, sheet) from a navigation map, and the page row it opens from. */
export interface ContextModal {
  /** "`TenantChangeModal` — Opened by Change next to the current tenant", as listed under the screen. */
  name: string;
  /** The page row it opens from (route name and deep link / URL), if the doc nests it under one. */
  host?: { route: string; link?: string };
  /** The section heading it's listed under; a top-level dialog row is matched to a page by this. */
  section: string;
  /** Listed as opening from every page (e.g. "Shell dialogs (every signed-in page)"). */
  everywhere?: boolean;
  /** From workflow notes, which name modals loosely ("tenant-change modal"), not the navigation map. */
  fromWorkflow?: boolean;
}

const MODAL_TAG = /\((dialog|modal|popup|popover|alert|sheet|bottom sheet|action sheet)\)/i;

/**
 * Modals in a navigation map:
 * - rows tagged "(dialog)", "(modal)", "(popup)", "(sheet)"… — a "↳" row opens from the
 *   page row above it (or, under another dialog row, from inside that dialog); a top-level
 *   one belongs to its section ("Scheduler dialogs" → the scheduler page);
 * - page rows whose notes mention them: "Modals: create tenant, edit tenant" or
 *   "Create/edit + view modals in the same folder."
 */
export function parseModals(md: string): ContextModal[] {
  const out: ContextModal[] = [];
  let section = "";
  let everywhere = false;
  let header: { route: number; link: number; notes: number } | undefined;
  let page: { route: string; link?: string } | undefined;
  /** The last top-level dialog row, for nested "↳" dialogs under it. */
  let topDialog: ContextModal | undefined;
  let inFence = false;

  for (const raw of md.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith("```")) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const heading = /^#{2,4}\s+(.+)$/.exec(line);
    if (heading) {
      section = cleanHeading(heading[1]!);
      everywhere = /\b(every|all)\b[^)]*\b(page|screen)s?\b|\bshell\b|\bglobal\b/i.test(heading[1]!);
      header = undefined;
      page = undefined;
      topDialog = undefined;
      continue;
    }
    if (!line.startsWith("|")) {
      if (line) header = undefined;
      continue;
    }
    const cells = line.replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
    if (cells.every((c) => /^:?-{2,}:?$/.test(c))) continue;
    if (!header) {
      const cols = headerColumns(cells);
      header = { route: cols.route, link: cols.link, notes: cells.findIndex((c) => /note|description|detail|how/i.test(c)) };
      continue;
    }

    const first = cells[header.route] ?? "";
    const notes = header.notes >= 0 ? (cells[header.notes] ?? "") : "";
    const isChild = first.trim().startsWith("↳");
    if (MODAL_TAG.test(first)) {
      const code = firstCode(first)?.replace(/Component$/, "");
      const label = code ? `\`${code}\`` : stripMd(first.replace(MODAL_TAG, ""));
      if (!label) continue;
      const how = firstSentence(notes);
      const modal: ContextModal = { name: how ? `${label} — ${how}` : label, section };
      if (isChild && topDialog) {
        // Nested in the dialog above: opens from the same page.
        modal.name = `${modal.name} (inside ${stripTicks(topDialog.name.split(" — ")[0]!)})`;
        Object.assign(modal, topDialog.host ? { host: topDialog.host } : {}, topDialog.everywhere ? { everywhere: true } : {});
      } else if (isChild && page) {
        modal.host = page;
      } else if (everywhere) {
        modal.everywhere = true;
      }
      if (!isChild) topDialog = modal;
      out.push(modal);
      continue;
    }

    // A page row.
    if (/\((panel|tab)\)/i.test(first)) continue;
    const route = firstCode(first) ?? stripMd(first);
    if (!route) continue;
    const link = header.link >= 0 ? cellValue(cells[header.link]) : undefined;
    page = { route: route.replace(/\s*\(.*$/, "").trim(), ...(link ? { link } : {}) };
    topDialog = undefined;
    for (const name of modalsInNotes(notes)) out.push({ name, host: page, section });
  }
  return out;
}

/** "Menu `Tenants`. Modals: create tenant, edit tenant (`src/…`)." → ["create tenant", "edit tenant"]. */
function modalsInNotes(notes: string): string[] {
  const found: string[] = [];
  for (const sentence of plain(notes).split(/(?<=[.;])\s+/)) {
    if (!/\b(modal|dialog|popup)s?\b/i.test(sentence) || /\bno (modals?|dialogs?|popups?)\b/i.test(sentence)) continue;
    const list = /\b(?:modals?|dialogs?)\s*:\s*(.+)$/i.exec(sentence);
    const items = list ? list[1]!.replace(/\s*\([^)]*\)/g, "").split(/\s*,\s*/) : [sentence];
    for (const item of items) {
      const text = item.replace(/[.;]+$/, "").trim();
      if (text) found.push(text.charAt(0).toUpperCase() + text.slice(1));
    }
  }
  return found;
}

const MODAL_WORD = /\b(modal|dialog|popup|pop-up|popover|alert|confirm(?:ation)?|lightbox|prompt|(?:bottom |action )?sheet)s?\b/i;

/**
 * Modals from workflow notes (docs/client/ai-context-prompt.md, workflows.md): each workflow's
 * "**Interactive parts:**" line names them ("tenant-change modal — `src/…`; remove dialog — …"),
 * and they open on the page in its "**Starts at:**" line. A workflow that starts on "any" page
 * lists them as shared.
 */
export function parseWorkflowModals(md: string): ContextModal[] {
  const out: ContextModal[] = [];
  for (const block of md.split(/^##\s+Workflow:\s*/im).slice(1)) {
    const title = block.split("\n")[0]!.trim();
    const starts = /\*\*Starts at:?\*\*:?\s*(.+)/i.exec(block)?.[1] ?? "";
    const codes = [...starts.matchAll(/`([^`]+)`/g)].map((m) => m[1]!);
    const link = codes.find((c) => c.startsWith("/"))?.replace(/[?#].*$/, "");
    const route = codes.find((c) => !c.startsWith("/")) ?? link;
    const where: Partial<ContextModal> = /^\s*any\b/i.test(starts) ? { everywhere: true } : route ? { host: { route, ...(link ? { link } : {}) } } : {};
    const parts = /\*\*Interactive parts:?\*\*:?\s*(.+)/i.exec(block)?.[1] ?? "";
    for (const item of parts.split(/;\s*/)) {
      // What it is, before " — `file`"; code spans read as their text, asides in brackets dropped.
      const what = item.split(/\s+[—–]\s+/)[0]!.replace(/`([^`]*)`/g, "$1").replace(/\([^)]*\)/g, "");
      for (const segment of what.split(/,\s*|\s+and\s+/)) {
        const name = segment.replace(/\s+/g, " ").trim().replace(/[.:]+$/, "");
        if (!name || name.length > 70 || !MODAL_WORD.test(name)) continue;
        // "icon-only confirm button" is a button, not a dialog.
        if (/\b(button|link|field|input)s?\b/i.test(name) && !/\b(modal|dialog|popup)s?\b/i.test(name)) continue;
        out.push({ name: `${name.charAt(0).toUpperCase()}${name.slice(1)} — in workflow “${title}”`, section: "", fromWorkflow: true, ...where });
      }
    }
  }
  return out;
}

const stripTicks = (s: string) => s.replace(/`/g, "");
/** "`TenantChangeModal` — …", "Tenant-change modal — …" → "tenantchange": the same modal named two ways. */
const modalKey = (name: string) =>
  stripTicks(name.split(" — ")[0]!)
    .toLowerCase()
    .replace(/\b(modal|dialog|popup|component|container|the|a)s?\b/g, "")
    .replace(/[^a-z0-9]/g, "");
const sameModal = (a: string, b: string) => {
  const [x, y] = [modalKey(a), modalKey(b)];
  return x === y || (x.length >= 5 && y.length >= 5 && (x.includes(y) || y.includes(x)));
};
// File paths in backticks read as their component: `src/…/edit-text-modal.component.ts` → `edit-text-modal`.
const plain = (s: string) =>
  s
    .replace(/\*\*/g, "")
    .replace(/`([^`]*)`/g, (m, p: string) =>
      /\/|\.(?:[jt]sx?|html|vue|svelte)$/.test(p) && !/\s/.test(p) ? `\`${p.split("/").pop()!.replace(/(\.component)?\.\w+$/, "")}\`` : m,
    )
    .replace(/\s+/g, " ")
    .trim();

/** "Opened by **Change** next to the tenant; only when …" → "Opened by Change next to the tenant". */
function firstSentence(notes: string): string {
  const s = plain(notes).split(/(?<=[.;])\s+|;\s*/)[0]?.replace(/[.;]+$/, "").trim() ?? "";
  return s.length > 110 ? `${s.slice(0, 107).trimEnd()}…` : s;
}

/**
 * Which audited screen each modal belongs to: name → modal lines ("" = App-wide). A nested
 * modal goes on the page it's under (matched by URL path or route name); a top-level one on
 * the page its section is named after; anything else, or "every page" ones, on App-wide.
 * Modals that are audited screens themselves, or whose page isn't in the audit, are left out.
 */
export function modalsByScreen(modals: ContextModal[], screens: ScreenInfo[]): Map<string, string[]> {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const pathOf = (s: ScreenInfo) => {
    try {
      return s.url ? new URL(s.url).pathname.replace(/\/$/, "") || "/" : undefined;
    } catch {
      return undefined;
    }
  };
  const routeMatches = (pattern: string, path: string) =>
    new RegExp(`^${pattern.replace(/\/$/, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/:[A-Za-z_]\w*/g, "[^/]+")}/?$`, "i").test(path);
  const byHost = (host: { route: string; link?: string }) =>
    screens.find((s) => {
      const path = pathOf(s) ?? (s.name.startsWith("/") ? s.name : undefined);
      if (path && host.link?.startsWith("/") && routeMatches(host.link, path)) return true;
      return norm(s.name) === norm(host.route) || (host.link !== undefined && norm(s.name) === norm(host.link));
    });
  const bySection = (section: string) => {
    const key = norm(section.replace(/\b(dialogs?|modals?|popups?|panels?|sheets?|and|the|screens?|pages?)\b|\(.*?\)|&/gi, ""));
    if (!key) return undefined;
    const hits = screens.filter((s) => {
      const segs = (pathOf(s) ?? s.name).split("/").map(norm);
      return norm(s.name) === key || segs.includes(key);
    });
    return hits.sort((a, b) => (pathOf(a) ?? a.name).length - (pathOf(b) ?? b.name).length)[0];
  };

  const out = new Map<string, string[]>();
  const screenNames = new Set(screens.map((s) => norm(s.name)));
  for (const m of modals) {
    const label = stripTicks(m.name.split(" — ")[0]!);
    if (screenNames.has(norm(label))) continue;
    let key: string | undefined;
    if (m.everywhere) key = "";
    else if (m.host) {
      const s = byHost(m.host);
      if (!s) continue;
      key = s.name;
    } else key = bySection(m.section)?.name ?? "";
    const list = out.get(key) ?? [];
    // A workflow's loose name for a modal already listed ("tenant-change modal" for `TenantChangeModal`) isn't added again.
    if (!list.some((x) => (m.fromWorkflow ? sameModal(x, m.name) : x.toLowerCase() === m.name.toLowerCase()))) list.push(m.name);
    out.set(key, list);
  }
  return out;
}
