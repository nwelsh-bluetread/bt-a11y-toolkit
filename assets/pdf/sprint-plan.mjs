#!/usr/bin/env node
// Render a remediation sprint plan JSON (src/wizard/sprint-plan.ts, sprintPlanData) into a client PDF.
// Usage: node sprint-plan.mjs <sprint-plan.json> [out.pdf] [--html]
// Same stylesheet, badges and PDF/UA step as the audit summary (render.mjs).

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CSS, badge, esc, findPdfUaPython, fmtDate, plural, printPdf } from './render.mjs';

const h = (n) => `${(Math.round(n * 100) / 100).toLocaleString('en-US')}h`;
const hours = (r) => (r[0] === r[1] ? h(r[0]) : `${h(r[0])}–${h(r[1])}`);
const range = (s) => (s.start ? `${fmtDate(s.start)} – ${fmtDate(s.end)}` : '');
const sprintList = (ns) => (ns.length > 1 ? `${ns[0]}–${ns.at(-1)}` : String(ns[0] ?? '—'));

export function renderSprintPlan(data) {
  const { plan } = data;
  const t = plan.totals;
  // Weeks of the team's time: its hours per sprint ÷ sprint length (worked out here for plans saved without it).
  const perWeek = plan.teamHoursPerWeek ?? plan.capacity / plan.settings.sprintWeeks;
  const toWeeks = (n) => (n > 0 ? Math.max(0.5, Math.round((n / perWeek) * 2) / 2) : 0);
  const ww = t.teamWeeks ?? t.hours.map(toWeeks);
  const planWw = t.planTeamWeeks ?? toWeeks(t.plan);
  const weeks = (n) => `${n.toLocaleString('en-US')} week${n === 1 ? '' : 's'}`;
  const weeksRange = (r) => (r[0] === r[1] ? weeks(r[0]) : `${r[0].toLocaleString('en-US')}–${weeks(r[1])}`);
  // The headline shrinks for long numbers rather than running out of its tile.
  const headline = h(Math.round(t.plan));
  const headlineSize = headline.length <= 5 ? 34 : headline.length <= 7 ? 28 : 22;
  const s = plan.settings;
  // Each person's hours per sprint (plans saved before that was asked: N people at the same weekly hours).
  const team = s.team ?? Array.from({ length: s.people ?? 1 }, (_, i) => ({ name: `Person ${i + 1}`, hoursPerSprint: (s.hoursPerWeek ?? 0) * s.sprintWeeks }));
  const people = team.length === 1 ? '1 person' : `${team.length} people`;
  const noun = data.pageNoun ?? 'page';
  const items = new Map(plan.items.map((it) => [it.id, it]));
  const appName = data.title;

  const meta = [
    ['Generated', fmtDate(data.generated)],
    ['Target', `WCAG 2.2 ${data.targetLevel}`],
    ['Scope', data.scope],
    ['Team', `${people} · ${h(plan.capacity)} per sprint`],
    ['Sprints', `${plural(plan.sprints.length, 'sprint')} of ${plural(s.sprintWeeks, 'week')}`],
    ...(data.build ? [['Build audited', data.build]] : []),
    ['Prepared by', data.preparedBy],
  ];

  const tiles = [
    { n: t.findings, label: 'Findings in the audit' },
    { n: t.issues, label: 'Unique issues to fix' },
    { n: t.places, label: 'Places to change' },
    { n: t.repeats, label: 'Repeats covered by shared fixes' },
    { n: plan.criteria.length, label: 'Failing WCAG criteria' },
  ];

  // Issues sit under their main WCAG criterion, named once per section. An issue reads as what the
  // tester wrote about it; with no comment (scan findings, bare checklist fails), its own title. The F-IDs stay in the JSON.
  const NOTES_SHOWN = 3;
  const SEV_ORDER = ['critical', 'high', 'medium', 'low'];
  const issueName = (it) => {
    const notes = it.notes ?? [];
    if (!notes.length) return esc(it.title);
    return `${esc(notes[0])}${notes.slice(1, NOTES_SHOWN).map((n) => `<span class="note">${esc(n)}</span>`).join('')}${notes.length > NOTES_SHOWN ? `<span class="note muted">+ ${plural(notes.length - NOTES_SHOWN, 'more note')}</span>` : ''}`;
  };
  const critName = new Map(plan.criteria.map((c) => [c.id, c.name]));
  const critOf = (it) => it.wcag[0] ?? '';
  const critTitle = (id) => (id ? `${id} ${critName.get(id) ?? ''}`.trim() : 'No WCAG criterion');
  const byNumber = (a, b) => (!a ? 1 : !b ? -1 : a.localeCompare(b, undefined, { numeric: true }));
  /** One table section per criterion: its heading once, then its issues. `rows` keep their order within a section. */
  const criterionSections = (rows, ids, cols, row, total = (list) => h(list.reduce((n, r) => n + r.hours, 0))) => ids.map((id) => {
    const list = rows.filter((r) => critOf(r.it) === id);
    return `<tbody>
          <tr class="theme-row"><th colspan="${cols}" scope="rowgroup">${esc(critTitle(id))}<span class="theme-n">${plural(list.length, 'issue')} · ${total(list)}</span></th></tr>
          ${list.map(row).join('')}
        </tbody>`;
  }).join('');
  const fixLabel = (it) => plan.fixTypes.find((f) => f.type === it.fixType)?.label ?? it.fixType;
  const sizeLabel = (it) => plan.sizes?.find((z) => z.size === it.size)?.label;
  const pts = (r) => (r[0] === r[1] ? String(r[0]) : `${r[0]}–${r[1]}`);
  // Points for the kind of change; an app-wide fix's points are shared by the issues it fixes.
  const pointsCell = (it) => (!it.points ? '<span class="muted">—</span>' : `${esc(pts(it.points))}${it.sharedBy ? '<span class="where">shared</span>' : ''}`);
  const alsoFails = (it) => (it.wcag.length > 1 ? ` · also fails ${it.wcag.slice(1).join(', ')}` : '');

  // A component the issue was traced to, or (in grey) the screen to start from when nothing more exact was recorded.
  const componentCell = (it) =>
    !it.component ? '<span class="muted">—</span>'
      : it.componentFrom === 'screen' ? `<span class="muted">${esc(it.component.includes(' + ') ? noun.split('/').map((n) => `${n}s`).join('/') : noun)}: <span class="mono">${esc(it.component)}</span></span>`
      : `<span class="mono">${esc(it.component)}</span>`;
  const screenExample = plan.items.find((it) => it.componentFrom === 'screen' && !it.component.includes(' + '))?.component;
  // Sprint titles use the short fix-type names: "Layout, keyboard and names & labels".
  const shortLabel = (type) => plan.fixTypes.find((f) => f.type === type)?.short ?? plan.fixTypes.find((f) => f.type === type)?.label ?? type;
  const themeTitle = (themes) => {
    const words = themes.map(shortLabel).map((w, i) => (i ? w[0].toLowerCase() + w.slice(1) : w));
    const shown = words.length > 4 ? [...words.slice(0, 3), `${words.length - 3} more`] : words;
    return shown.length > 1 ? `${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}` : shown[0] ?? '';
  };

  // A sprint is titled by its fix types; inside, its issues are grouped by WCAG criterion, in the order they're worked.
  const sprintCard = (sp) => {
    const load = Math.min(100, Math.round((sp.planned / sp.capacity) * 100));
    const rows = sp.items.map((x) => ({ ...x, it: items.get(x.id) }));
    const themes = sp.themes ?? [...new Set(rows.map((r) => r.it.fixType))];
    const blockers = sp.blockers ?? rows.some((r) => r.it.severity === 'critical');
    const row = ({ it, hours: hh }) => {
      const cont = it.sprints.length > 1 ? ` <span class="muted">(part ${it.sprints.indexOf(sp.n) + 1} of ${it.sprints.length})</span>` : '';
      return `<tr><td>${badge(it.severity)}</td><td>${issueName(it)}${cont}<span class="where">${esc(it.on ?? it.where)}</span></td><td class="component">${componentCell(it)}</td><td class="num">${pointsCell(it)}</td><td class="num">${h(hh)}</td></tr>`;
    };
    // Sections: the one with the most severe issue first, then by criterion number; issues by severity within.
    const rank = (it) => SEV_ORDER.indexOf(it.severity);
    rows.sort((a, b) => rank(a.it) - rank(b.it));
    const worst = (id) => Math.min(...rows.filter((r) => critOf(r.it) === id).map((r) => rank(r.it)));
    const ids = [...new Set(rows.map((r) => critOf(r.it)))].sort((a, b) => worst(a) - worst(b) || byNumber(a, b));
    return `
    <section class="card sprint">
      <header>
        <div>
          <p class="eyebrow mono">Sprint ${sp.n}${sp.start ? ` · ${esc(range(sp))}` : ''}${blockers ? ' · Blockers first' : ''}</p>
          <h3>${esc(themeTitle(themes))}</h3>
        </div>
        <p class="load"><strong>${h(sp.planned)}</strong> of ${h(sp.capacity)}</p>
      </header>
      <span class="score-track light" aria-hidden="true"><span style="width:${load}%"></span></span>
      <table>
        <thead><tr><th scope="col">Severity</th><th scope="col">Issue</th><th scope="col">Component</th><th scope="col" class="num">Points</th><th scope="col" class="num">Hours</th></tr></thead>
        ${criterionSections(rows, ids, 5, row)}
      </table>
      <p class="fine">Clears ${plural(sp.findingsCleared, 'finding')}${sp.criteriaCleared.length ? ` · ${sp.criteriaCleared.length === 1 ? 'criterion' : 'criteria'} expected to stop failing: <strong>${sp.criteriaCleared.map(esc).join(', ')}</strong>` : ''}.</p>
    </section>`;
  };

  const criteriaTable = plan.criteria.length ? `
  <h2>Failing <em>WCAG</em> criteria</h2>
  <p class="ref-intro">Every criterion that failed in the audit, the unique issues behind it, and the sprint after which it should pass once retested. Hours count each issue under its main criterion only, so the column adds up to the total.</p>
  <table class="crit-plan">
    <thead><tr><th scope="col">Criterion</th><th scope="col">Level</th><th scope="col" class="num">Findings</th><th scope="col" class="num">Unique issues</th><th scope="col" class="num">Hours</th><th scope="col" class="num">Passes after</th></tr></thead>
    <tbody>${plan.criteria.map((c) => `<tr><th scope="row">${esc(c.id)} ${esc(c.name)}</th><td>${esc(c.level)}</td><td class="num">${c.findings}</td><td class="num">${c.issues}</td><td class="num">${c.hours[1] ? hours(c.hours) : c.issues ? '<span class="muted">counted under another criterion</span>' : '—'}</td><td class="num">${c.clearedIn ? `Sprint ${c.clearedIn}` : '<span class="muted">Needs investigation</span>'}</td></tr>`).join('')}</tbody>
  </table>` : '';

  const issueTable = `
  <h2>Effort by <em>unique</em> issue</h2>
  <p class="ref-intro">One row per unique issue, grouped by the WCAG criterion it fails. <strong>Places</strong> are the code locations, elements or ${noun}s to change; <strong>repeats</strong> are other ${noun}s where the same fix already applies and only needs checking. <strong>Points</strong> size the kind of change; <strong>hours</strong> are those points plus each other place and repeat.</p>
  <table class="issues-plan">
    <thead><tr><th scope="col">Severity</th><th scope="col">Issue</th><th scope="col" class="num">Places</th><th scope="col" class="num">Repeats</th><th scope="col" class="num">Points</th><th scope="col" class="num">Hours</th><th scope="col" class="num">Sprint</th></tr></thead>
    ${criterionSections(
      plan.items.map((it) => ({ it, hours: it.plan })),
      [...new Set(plan.items.map(critOf))].sort(byNumber),
      7,
      ({ it }) => `<tr><td>${badge(it.severity)}</td><td>${issueName(it)}<span class="where">${esc(it.where)}</span><span class="where">${esc([sizeLabel(it), fixLabel(it)].filter(Boolean).join(' · '))}${it.sharedBy ? esc(` · one app-wide fix shared by ${it.sharedBy} issues`) : ''}${esc(alsoFails(it))}${it.overridden ? ' · hours set by hand' : ''}</span></td><td class="num">${it.places}</td><td class="num">${it.repeats}</td><td class="num">${pointsCell(it)}</td><td class="num">${hours(it.total)}</td><td class="num">${sprintList(it.sprints)}</td></tr>`,
      (list) => hours(list.reduce((r, x) => [r[0] + x.it.total[0], r[1] + x.it.total[1]], [0, 0]).map((n) => Math.round(n * 4) / 4)),
    )}
    <tbody><tr class="total"><td colspan="2">Total</td><td class="num">${t.places}</td><td class="num">${t.repeats}</td><td class="num">${t.points ? esc(pts(t.points)) : ''}</td><td class="num">${hours(t.hours)}<span class="where">${esc(weeksRange(ww))} for this team</span></td><td class="num">${plan.sprints.length}</td></tr></tbody>
  </table>`;

  const method = `
  <section class="keep">
  <h2>How the <em>estimate</em> works</h2>
  <div class="grid method">
    <div class="card">
      <h3>Per unique issue</h3>
      <ul class="checks plain">
        <li><strong>First fix:</strong> working out the fix, making it once and retesting it, in story points by the kind of change (table), turned into hours.</li>
        <li><strong>Each other place:</strong> applying it at another code location, element or ${esc(noun)}.</li>
        <li><strong>Each repeat:</strong> ${hours(data.verifyEach)} to check a ${esc(noun)} that a shared fix already covers.</li>
        <li><strong>Component:</strong> the component, file or element to change.${screenExample ? ` In grey (“${esc(noun)}: ${esc(screenExample)}”) when none was recorded for the issue: the ${esc(noun)}’s own file, which is where to start; the fix may belong in a shared component it uses.` : ''}</li>
        <li><strong>QA and retest:</strong> ${plan.qaPercent ? `+${plan.qaPercent}% on top.` : 'included in the points.'}</li>
        <li><strong>App-wide fixes:</strong> color contrast and a disabled feature (orientation lock, font scaling, zoom) are fixed once and the whole app is retested, so their hours are counted once and shared by the issues they fix.</li>
        <li><strong>Weeks:</strong> hours ÷ the team's ${h(perWeek)} a week (everyone's hours per sprint added up, ÷ ${plural(s.sprintWeeks, 'week')}), to the nearest half week.</li>
      </ul>
      <p class="fine">Severity sets the order of work, not the hours. Critical blockers come first. After them, issues of the same fix type share sprints, starting with the type that has the most severe issue, and a component's issues sit together. Leftover room in a sprint is only filled with the same type of work. Sprint loads use the middle of each range.</p>
    </div>
    <div class="card">
      <h3>Points and hours by kind of change</h3>
      <table>
        <thead><tr><th scope="col">Kind of change</th><th scope="col" class="num">Points</th><th scope="col" class="num">First fix</th><th scope="col" class="num">Each other place</th><th scope="col" class="num">Issues</th></tr></thead>
        <tbody>${(plan.sizes ?? []).map((z) => `<tr><td>${esc(z.label)}<span class="where">${esc(z.examples)}</span></td><td class="num">${z.points ? esc(z.points[0] === z.points[1] ? String(z.points[0]) : `${z.points[0]}–${z.points[1]}`) : ''}</td><td class="num">${hours(z.first)}${z.shared ? '<span class="where">once for the app</span>' : ''}</td><td class="num">${z.shared ? '—' : hours(z.each)}</td><td class="num">${z.issues}</td></tr>`).join('')}</tbody>
      </table>
      <p class="fine">1 point is 0.5–1h, 2–3 points 4h, 5 points 8–16h, 8 points 40h${(plan.sizes ?? []).some((z) => z.points?.[1] === 13) ? ' and 13 points 80h' : ''}. Fix types (${esc(plan.fixTypes.map((f) => f.short).join(', '))}) group the work into sprints; they don't change the hours.</p>
    </div>
  </div>
  <p class="fine">A high-level planning estimate, not a quote. It covers the issues the audit found. Criteria that were untested, blocked or out of scope can add work once they're tested. A criterion only passes once every issue behind it is fixed and retested on every platform in scope.</p>
  </section>`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${esc(appName)} · Accessibility Remediation Plan</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,400;0,9..144,600;0,9..144,800;1,9..144,400;1,9..144,600&amp;family=Atkinson+Hyperlegible:ital,wght@0,400;0,700;1,400&amp;family=JetBrains+Mono:wght@400;500;700&amp;display=swap">
<style>${CSS}${EXTRA_CSS}</style>
</head>
<body>
<main>
  <header class="masthead">
    <div>
      <p class="eyebrow">Accessibility remediation · Sprint plan</p>
      <h1>${esc(appName)}</h1>
      <p class="lede">A high-level plan to fix every issue found in the WCAG 2.2 Level ${esc(data.targetLevel)} audit, in sprints. Repeated findings are counted once: a fix to shared code clears every ${esc(noun)} it appears on.</p>
    </div>
    <dl class="meta">${meta.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
  </header>

  <section class="tiles" aria-label="Plan at a glance">
    <div class="tile status-tile">
      <p class="eyebrow">Estimated effort</p>
      <p class="score-big"><strong style="font-size:${headlineSize}pt">${esc(headline)}</strong></p>
      <p class="effort-weeks">≈ ${esc(weeks(planWw))} <span>with this team at ${h(perWeek)}/week</span></p>
      <p class="score-note">Range <strong>${esc(hours(t.hours))}</strong> (${esc(weeksRange(ww))}), ${plan.qaPercent ? `including ${plan.qaPercent}% QA and retest` : 'retesting included'}.</p>
      <p class="score-note">Planned as ${plural(plan.sprints.length, 'sprint')} (${plural(t.weeks, 'calendar week')}), allowing for sprints that aren't completely full.</p>
    </div>
    ${tiles.map((x) => `<div class="tile"><p class="big">${x.n}</p><p>${esc(x.label)}</p></div>`).join('')}
  </section>

  ${issueTable}

  <h2>Sprint <em>roadmap</em></h2>
  <p class="ref-intro">Each ${s.sprintWeeks}-week sprint has ${h(plan.capacity)} of capacity: ${esc(team.map((m) => `${m.name} ${h(m.hoursPerSprint)}`).join(' + '))}.${s.startDate ? '' : ' Dates are set once a start date is agreed.'}</p>
  ${plan.sprints.map(sprintCard).join('')}

  ${criteriaTable}
  ${method}
</main>
</body>
</html>`;
}

const EXTRA_CSS = `
.tiles { grid-template-columns: minmax(0, 2.2fr) repeat(5, minmax(0, 1fr)); }
.status-tile .score-big { margin-bottom: 2px; }
.status-tile .score-big strong { min-width: 0; overflow-wrap: anywhere; }
.effort-weeks { font: 700 10.5pt var(--body); color: var(--aqua); margin-bottom: 6px; }
.effort-weeks span { font-weight: 400; font-size: 8pt; color: var(--text-on-dark); }
.sprint { margin-bottom: 10px; }
.sprint > header { display: flex; justify-content: space-between; align-items: end; gap: 10px; margin-bottom: 8px; }
.load { font: 500 8pt var(--mono-font); color: var(--text-3); white-space: nowrap; }
.load strong { color: var(--ink); font-size: 10pt; }
.score-track.light { background: var(--page); border: 1px solid var(--divider); margin-bottom: 10px; }
.score-track.light span { background: var(--teal); }
.sprint td:first-child, .issues-plan td:first-child { width: 72px; }
.note { display: block; margin-top: 3px; padding-left: 8px; border-left: 2px solid var(--divider); }
.sprint td.component { width: 1.5in; font-size: 7.5pt; color: var(--text-2); overflow-wrap: anywhere; }
.theme-row th { font: 700 8.5pt var(--body); text-transform: none; letter-spacing: 0; color: var(--teal-hover); background: var(--teal-soft); border-bottom: 1px solid var(--divider); padding: 5px 6px; }
.theme-n { font: 400 7pt var(--mono-font); color: var(--text-3); margin-left: 8px; }
.where { display: block; font: 400 6.5pt var(--mono-font); color: var(--text-3); margin-top: 2px; }
.crit-plan th[scope="row"] { font-family: var(--body); text-transform: none; letter-spacing: 0; font-size: 8.5pt; color: var(--ink); background: none; border-bottom: 1px solid var(--divider); }
.checks.plain li { padding-left: 0; }
.checks.plain li::before { content: none; }
.checks.plain li + li { border-top: 1px solid var(--divider); }
td.num, th.num { white-space: nowrap; }
.grid.method { grid-template-columns: 1fr; }
.grid.method .where { display: block; }
`;

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = process.argv.slice(2);
  const files = args.filter((a) => !a.startsWith('--'));
  if (!files[0]) { console.error('Usage: node sprint-plan.mjs <sprint-plan.json> [out.pdf] [--html]'); process.exit(1); }
  const out = resolve(files[1] ?? files[0].replace(/\.json$/i, '') + '.pdf');
  const data = JSON.parse(readFileSync(files[0], 'utf8'));
  printPdf(renderSprintPlan(data), out, { python: findPdfUaPython(), keepHtml: args.includes('--html') });
}
