/**
 * `bt-a11y context check [folder]`: read an a11y-context/ folder (written from
 * docs/client/ai-context-prompt.md) the way the audit will: pages and groups from the
 * navigation map, modals, flows, URLs, workflows, and anything that looks like a secret.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { parseModals, parseNavigationMap } from "./context.js";

export const CONTEXT_DIR = "a11y-context";

/** Lines to print, and whether anything the audit needs can't be read. */
export function checkContext(dir: string): { lines: string[]; ok: boolean } {
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return { lines: [`No folder at ${dir}.`], ok: false };
  const out: string[] = [];
  const problems: string[] = [];
  const notes: string[] = [];
  const files = readdirSync(dir).filter((f) => /\.(md|markdown|txt)$/i.test(f));
  const read = (f: string) => readFileSync(join(dir, f), "utf8");
  const navFile = files.find((f) => /nav(igation)?[-_ ]?map|routes|screens|site[-_ ]?map/i.test(f) && /\.md|\.markdown/i.test(f));

  if (!navFile) problems.push("No navigation map (navigation-map.md) found.");
  else {
    const md = read(navFile);
    const ctx = parseNavigationMap(md);
    const modals = parseModals(md);
    // Dialog rows are read as table rows too; count them as modals, not pages.
    const dialogRows = new Set(
      md
        .split(/\r?\n/)
        .filter((l) => /^\|\s*(↳\s*)?\((dialog|modal|popup|popover|alert|sheet|bottom sheet|action sheet)\)/i.test(l.trim()))
        .map((l) => /`([^`]+)`/.exec(l)?.[1] ?? ""),
    );
    const pages = ctx.screens.filter((s) => !dialogRows.has(s.name));
    const groups = new Set(pages.map((s) => s.group));
    const links = pages.filter((s) => s.deepLink).length;
    out.push(
      `${navFile}: ${pages.length} pages in ${groups.size} groups, ${links} with a deep link / URL path, ${modals.length} modals, ${ctx.flows.length} flow links`,
    );
    if (ctx.screens.length === 0)
      problems.push(`${navFile}: no page tables could be read. Tables need a header row like | Route | Component | Deep link | Auth | Notes |.`);
    if (ctx.flows.length === 0) notes.push(`${navFile}: no Mermaid flowchart, so the checklist can't say how each page is reached.`);
    const placed = modals.filter((m) => m.host || m.everywhere).length;
    if (modals.length)
      notes.push(
        `${navFile}: ${placed} of ${modals.length} modals are nested under a page or shared; the rest are matched to a page by their section name when the checklist is made, else listed under App-wide.`,
      );

    // Tables the parser skips: a header without a route column, or rows with too few cells.
    const tables = md.split(/\r?\n/).filter((l) => /^\|.*\|\s*$/.test(l.trim()) && /route|screen|page/i.test(l) && /component|file/i.test(l)).length;
    if (tables === 0 && ctx.screens.length) notes.push(`${navFile}: tables don't have both a Route and a Component column.`);
    const dupes = ctx.screens.filter((s, i) => ctx.screens.findIndex((x) => x.name === s.name) !== i);
    if (dupes.length) notes.push(`${navFile}: route names listed twice (kept once): ${[...new Set(dupes.map((d) => d.name))].slice(0, 8).join(", ")}`);
  }

  const urlsFile = files.find((f) => /^urls?\.txt$/i.test(f));
  if (urlsFile) {
    const lines = read(urlsFile)
      .split(/\r?\n/)
      .map((l) => l.trim());
    const urls = lines.filter((l) => l && !l.startsWith("#"));
    const bad = urls.filter((u) => !/^https?:\/\/\S+$/.test(u));
    out.push(`${urlsFile}: ${urls.length} URLs, ${lines.filter((l) => /^#.*\bTODO\b/i.test(l)).length} TODO notes`);
    if (bad.length)
      problems.push(`${urlsFile}: ${bad.length} line(s) aren't a bare URL (comments must be on their own "#" line): ${bad.slice(0, 3).join(" | ")}`);
    const hosts = new Set(urls.filter((u) => !bad.includes(u)).map((u) => new URL(u).host));
    if (hosts.size > 1) notes.push(`${urlsFile}: URLs on ${hosts.size} hosts (${[...hosts].join(", ")}); check they're all the test environment.`);
  } else notes.push("No urls.txt (only needed for websites).");

  const wfFile = files.find((f) => /workflow|flows?/i.test(f) && f !== navFile);
  if (wfFile) {
    const text = read(wfFile);
    const flows = text.match(/^##\s+Workflow:/gim)?.length ?? 0;
    const incomplete = text
      .split(/^##\s+Workflow:/im)
      .slice(1)
      .filter((w) => !/\*\*Starts at\b/.test(w) || !/\*\*Steps\b/.test(w))
      .map((w) => w.split("\n")[0]!.trim());
    out.push(`${wfFile}: ${flows} workflows`);
    if (!flows) notes.push(`${wfFile}: no "## Workflow: <name>" headings.`);
    if (incomplete.length) notes.push(`${wfFile}: missing Starts at or Steps: ${incomplete.join(", ")}`);
  } else notes.push("No workflows.md.");

  const qFile = files.find((f) => /question/i.test(f));
  if (qFile) out.push(`${qFile}: ${read(qFile).match(/^\s*\d+\.\s/gm)?.length ?? 0} questions`);

  // Things that look like secrets.
  for (const f of files) {
    const hit = read(f).match(/(password|passwd|secret|api[_-]?key|token)\s*[:=]\s*\S{6,}|eyJ[A-Za-z0-9_-]{20,}|(sk|pk)_(live|test)_[A-Za-z0-9]{10,}/i);
    if (hit) problems.push(`${basename(f)}: looks like it contains a secret ("${hit[0].slice(0, 24)}…"). Remove it before sharing.`);
  }

  for (const n of notes) out.push(`  note: ${n}`);
  for (const p of problems) out.push(`  PROBLEM: ${p}`);
  out.push(problems.length ? "\nFix the problems above before starting the audit." : "\nReady: 'npx bt-a11y' offers these files as the context docs.");
  return { lines: out, ok: problems.length === 0 };
}
