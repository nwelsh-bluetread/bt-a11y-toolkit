#!/usr/bin/env node
// Render an accessibility audit JSON file into an executive-summary PDF.
// Usage: node render.mjs <report.json> [out.pdf] [--html]
// Also writes <out>-details.pdf: the WCAG reference, blocked pages, failing criteria and all findings, kept out of the summary.
// Zero dependencies: builds HTML, then prints it with headless Chrome/Chromium.
//
// Vendored from the a11y-report-pdf Claude skill so `bt-a11y report` can build the
// PDF on any machine. Keep the two copies in sync when changing the design.
// Local additions: `pageNoun` ("screen" for mobile apps), `levelNote` (caption
// under the level pass rates), and merged findings keep every distinct `location`.
// `statement` (required unless `kind` is "quick-scan"): the legal cover paragraph,
// Tables 1 and 2 and the sign-off, built by src/pdf/summary.ts from report-info.json.
// The printed score must equal 100 − 10/5/2/0.5 per finding, or rendering fails.

import { readFileSync, writeFileSync, existsSync, readdirSync, unlinkSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve, join } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { homedir } from 'node:os';

// ---------- reference data ----------

const WCAG = {
  '1.1.1': ['Non-text Content', 'A', 'Images, icons and other non-text content have a text alternative.'],
  '1.2.1': ['Audio-only and Video-only (Prerecorded)', 'A', 'Recorded audio has a transcript; silent video has a text or audio description.'],
  '1.2.2': ['Captions (Prerecorded)', 'A', 'Recorded video with sound has captions.'],
  '1.2.3': ['Audio Description or Media Alternative (Prerecorded)', 'A', 'Recorded video has an audio description or a full text alternative.'],
  '1.2.4': ['Captions (Live)', 'AA', 'Live video with sound has captions.'],
  '1.2.5': ['Audio Description (Prerecorded)', 'AA', 'Recorded video describes important visual details in audio.'],
  '1.3.1': ['Info and Relationships', 'A', 'Headings, lists, tables, labels and groups are marked up so assistive technology understands the structure.'],
  '1.3.2': ['Meaningful Sequence', 'A', 'Content is read in a logical order.'],
  '1.3.3': ['Sensory Characteristics', 'A', "Instructions don't rely only on shape, size, position or sound."],
  '1.3.4': ['Orientation', 'AA', 'Content works in both portrait and landscape.'],
  '1.3.5': ['Identify Input Purpose', 'AA', 'Common fields (name, email, address) are marked so browsers can autofill them.'],
  '1.4.1': ['Use of Color', 'A', 'Color is never the only way information is shown.'],
  '1.4.2': ['Audio Control', 'A', 'Audio that plays automatically can be paused or muted.'],
  '1.4.3': ['Contrast (Minimum)', 'AA', 'Text has enough contrast with its background (4.5:1, or 3:1 for large text).'],
  '1.4.4': ['Resize Text', 'AA', 'Text can be zoomed to 200% without losing content or function.'],
  '1.4.5': ['Images of Text', 'AA', 'Real text is used instead of pictures of text.'],
  '1.4.10': ['Reflow', 'AA', 'Content fits a 320px-wide screen without scrolling in two directions.'],
  '1.4.11': ['Non-text Contrast', 'AA', 'Controls, focus indicators and meaningful graphics have 3:1 contrast.'],
  '1.4.12': ['Text Spacing', 'AA', 'Nothing breaks when users increase line, letter or word spacing.'],
  '1.4.13': ['Content on Hover or Focus', 'AA', "Tooltips and pop-ups can be dismissed, hovered over and don't vanish unexpectedly."],
  '2.1.1': ['Keyboard', 'A', 'Everything can be done with a keyboard alone.'],
  '2.1.2': ['No Keyboard Trap', 'A', 'Keyboard focus never gets stuck in one place.'],
  '2.1.4': ['Character Key Shortcuts', 'A', 'Single-key shortcuts can be turned off or remapped.'],
  '2.2.1': ['Timing Adjustable', 'A', 'Users can turn off, adjust or extend time limits.'],
  '2.2.2': ['Pause, Stop, Hide', 'A', 'Moving, blinking or auto-updating content can be paused or hidden.'],
  '2.3.1': ['Three Flashes or Below Threshold', 'A', 'Nothing flashes more than three times a second.'],
  '2.4.1': ['Bypass Blocks', 'A', 'Users can skip repeated content such as navigation.'],
  '2.4.2': ['Page Titled', 'A', 'Every page has a descriptive title.'],
  '2.4.3': ['Focus Order', 'A', 'Keyboard focus moves in a logical order.'],
  '2.4.4': ['Link Purpose (In Context)', 'A', "Each link's purpose is clear from its text or context."],
  '2.4.5': ['Multiple Ways', 'AA', 'There is more than one way to find a page, such as navigation and search.'],
  '2.4.6': ['Headings and Labels', 'AA', 'Headings and labels describe their topic or purpose.'],
  '2.4.7': ['Focus Visible', 'AA', 'Users can always see which element has keyboard focus.'],
  '2.4.11': ['Focus Not Obscured (Minimum)', 'AA', "Focused elements aren't hidden behind sticky headers or overlays."],
  '2.5.1': ['Pointer Gestures', 'A', 'Multi-finger or path gestures have a simple single-tap alternative.'],
  '2.5.2': ['Pointer Cancellation', 'A', 'Actions happen on release, so accidental taps can be cancelled.'],
  '2.5.3': ['Label in Name', 'A', "A control's accessible name includes its visible label."],
  '2.5.4': ['Motion Actuation', 'A', 'Features triggered by shaking or tilting have an alternative and can be turned off.'],
  '2.5.7': ['Dragging Movements', 'AA', 'Anything done by dragging can also be done with single clicks.'],
  '2.5.8': ['Target Size (Minimum)', 'AA', 'Click and tap targets are at least 24×24 px or well spaced.'],
  '3.1.1': ['Language of Page', 'A', 'The page declares its language.'],
  '3.1.2': ['Language of Parts', 'AA', 'Passages in a different language are marked.'],
  '3.2.1': ['On Focus', 'A', "Moving focus to an element doesn't trigger unexpected changes."],
  '3.2.2': ['On Input', 'A', "Changing a setting doesn't cause unexpected changes without warning."],
  '3.2.3': ['Consistent Navigation', 'AA', 'Navigation appears in the same order on every page.'],
  '3.2.4': ['Consistent Identification', 'AA', 'Things that do the same job are labelled the same way.'],
  '3.2.6': ['Consistent Help', 'A', 'Help options appear in the same place on every page.'],
  '3.3.1': ['Error Identification', 'A', 'Errors are clearly identified and described in text.'],
  '3.3.2': ['Labels or Instructions', 'A', 'Fields have labels or instructions.'],
  '3.3.3': ['Error Suggestion', 'AA', 'Error messages suggest how to fix the problem.'],
  '3.3.4': ['Error Prevention (Legal, Financial, Data)', 'AA', 'Important submissions can be reviewed, corrected or undone.'],
  '3.3.7': ['Redundant Entry', 'A', "Users aren't asked to re-enter information they already provided."],
  '3.3.8': ['Accessible Authentication (Minimum)', 'AA', "Logging in doesn't require solving puzzles or memorizing; paste and password managers work."],
  '4.1.2': ['Name, Role, Value', 'A', 'Every control exposes its name, role and state to assistive technology.'],
  '4.1.3': ['Status Messages', 'AA', 'Status updates are announced without moving focus.'],
};

const SEVERITIES = [
  { key: 'critical', label: 'Critical', weight: 10 },
  { key: 'high', label: 'High', weight: 5 },
  { key: 'medium', label: 'Medium', weight: 2 },
  { key: 'low', label: 'Low', weight: 0.5 },
];
const SEV_RANK = Object.fromEntries(SEVERITIES.map((s, i) => [s.key, i]));

const PRINCIPLES = [
  { key: 'P', plain: 'People can see, hear or have read aloud everything on screen: text, images and video.', example: 'Ex: a photo has a description that a screen reader reads aloud.', name: 'Perceivable', question: 'Can every user see or hear the content?',
    pass: ['Text alternatives for images and icons', 'Sufficient text and UI contrast', 'Content reflows and resizes without loss', 'Information not conveyed by color alone'] },
  { key: 'O', plain: 'People can use every button, link and form, with a mouse, a keyboard or their voice.', example: "Ex: someone who can't use a mouse can reach every button with the Tab key.", name: 'Operable', question: 'Can every user navigate and interact?',
    pass: ['Every control reachable and usable by keyboard', 'Clear, visible focus indicator throughout', 'No keyboard traps in menus, modals or date pickers', 'Skip link, logical focus order and descriptive page titles'] },
  { key: 'U', plain: 'Pages, forms and error messages are clear, so people know what to do and how to fix mistakes.', example: 'Ex: an error says “Enter a date formatted like 12/31/2026”, not just “Invalid”.', name: 'Understandable', question: 'Is the content and behavior clear?',
    pass: ['Every field has a visible label', 'Errors explain what went wrong and how to fix it', 'Page language declared', 'Consistent labels and navigation'] },
  { key: 'R', plain: 'The code tells screen readers what each thing is, so they read it out correctly.', example: 'Ex: a toggle is read as “Notifications, on, switch”, not just “switch”.', name: 'Robust', question: 'Does it work with assistive technology?',
    pass: ['Semantic HTML with valid, well-formed markup', 'Custom components expose correct name, role and state', 'Status updates are announced to screen readers', 'Landmarks identify page regions'] },
];

// ---------- helpers ----------

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const sevLabel = (k) => SEVERITIES[SEV_RANK[k]]?.label ?? k;
// Severity is never shown by color alone: every badge pairs a shape with the word.
const SHAPES = { critical: '■', high: '▲', medium: '●', low: '○' };
const shape = (k) => `<span class="shape" aria-hidden="true">${SHAPES[k] ?? ''}</span>`;
const badge = (k, label = sevLabel(k)) => `<span class="badge sev-${k}">${shape(k)}${esc(label)}</span>`;
const pageLabel = (p) => {
  try { const u = new URL(p); return u.pathname + u.search || '/'; } catch { return p; }
};
const isUrl = (s) => /^https?:\/\//.test(s ?? '');
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const fmtDate = (d) => {
  const dt = new Date(d);
  return isNaN(dt) ? d : dt.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
};

const dateRange = ({ start, end }) => (start === end ? fmtDate(start) : `${fmtDate(start)} – ${fmtDate(end)}`);
// The published formula: 100 minus each unique issue's weight, never below 0, not rounded.
const formulaScore = (totals) => Math.max(0, 100 - SEVERITIES.reduce((n, s) => n + totals[s.key] * s.weight, 0));
const num = (n) => String(Math.round(n * 10) / 10);

function normalize(f) {
  const sev = String(f.severity).toLowerCase();
  const wcag = (f.wcag ?? []).map((w) => (typeof w === 'string' ? { id: w } : w))
    .map((w) => ({ ...w, name: w.name ?? WCAG[w.id]?.[0] ?? '', level: w.level ?? WCAG[w.id]?.[1] ?? '' }));
  const principle = f.principle ?? (wcag[0] ? 'POUR'[Number(wcag[0].id[0]) - 1] : 'R');
  return { ...f, severity: sev, wcag, principle, pages: [].concat(f.page ?? f.pages ?? []) };
}

// Merge findings that share a rule (same issue reported on several pages).
function groupFindings(findings) {
  const map = new Map();
  for (const f of findings) {
    const key = f.group ?? f.rule ?? f.title;
    const g = map.get(key);
    if (!g) { map.set(key, { ...f, count: 1, pages: [...f.pages], locations: f.location ? [f.location] : [], items: [f] }); continue; }
    g.count++;
    g.items.push(f);
    for (const p of f.pages) if (!g.pages.includes(p)) g.pages.push(p);
    if (f.location && !g.locations.includes(f.location)) g.locations.push(f.location);
    if (f.reportedBy && g.reportedBy && !g.reportedBy.split(' + ').includes(f.reportedBy)) g.reportedBy += ` + ${f.reportedBy}`;
    if (SEV_RANK[f.severity] < SEV_RANK[g.severity]) g.severity = f.severity;
  }
  return [...map.values()].sort((a, b) => SEV_RANK[a.severity] - SEV_RANK[b.severity] || b.count - a.count);
}

// A group of issues logged in one component reads "'Button' component (2 logs)".
const groupLabel = (g) => (g.component ? `'${g.component}' component (${plural(g.count, 'log')})` : g.short ?? g.title);

const listText = (items) => (items.length < 3 ? items.join(' and ') : `${items.slice(0, -1).join(', ')}, and ${items.at(-1)}`);
const countBy = (list) => Object.fromEntries(SEVERITIES.map((s) => [s.key, list.filter((f) => f.severity === s.key).length]));

// ---------- HTML ----------

// The WCAG reference, blocked pages, failing criteria and all findings can run dozens of
// pages, so they print as a companion PDF beside the summary: <out>-details.pdf.
const detailsPdfPath = (pdfPath) => pdfPath.replace(/\.pdf$/i, '') + '-details.pdf';

/** part: 'summary' (the executive summary) or 'details' (the companion PDF). */
export function render(data, part = 'summary') {
  const findings = data.findings.map(normalize);
  // Everything counts unique issues (one per F-ID, at its worst severity), never raw findings,
  // so an issue reported on many pages or by several tools is counted once.
  const issues = groupFindings(findings);
  const totals = countBy(issues);
  const total = issues.length;
  const logged = findings.length;
  const st = data.statement;
  if (!st && data.kind !== 'quick-scan') {
    throw new Error('The summary data has no "statement" (the cover statement and Tables 1 and 2). Fill in a11y-audit/report-info.json, then run bt-a11y report again.');
  }
  if (data.overallScore != null && Number(data.overallScore) !== formulaScore(totals)) {
    throw new Error(`The score (${data.overallScore}) doesn't match the published formula for these issues (${num(formulaScore(totals))}). The PDF must print a score readers can recompute.`);
  }
  // Internal validation: the organization assessed a product it built, so the PDF never calls it an audit.
  const internal = st?.kind === 'internal';
  const docKind = internal ? 'Internal validation' : 'Accessibility audit';
  const docTitle = internal ? 'Internal Accessibility Validation' : 'Accessibility Audit';
  const byP = Object.fromEntries(PRINCIPLES.map((p) => [p.key, findings.filter((f) => f.principle === p.key)]));
  // Issues by the principle of their lead finding, so each is counted under one principle.
  const issuesByP = Object.fromEntries(PRINCIPLES.map((p) => [p.key, issues.filter((g) => g.principle === p.key)]));
  const failing = PRINCIPLES.filter((p) => byP[p.key].length);
  const maxP = Math.max(1, ...PRINCIPLES.map((p) => issuesByP[p.key].length));
  const level = data.targetLevel ?? 'AA';
  const appName = data.title ?? `${data.client ?? '[Client Name]'} Web App`;
  const noun = data.pageNoun ?? 'page';
  const Noun = noun[0].toUpperCase() + noun.slice(1);

  const allPages = [...new Set(findings.flatMap((f) => f.pages))];
  const urlPages = allPages.filter(isUrl);
  const scope = data.scope ?? `${plural(urlPages.length, 'page')}${allPages.length > urlPages.length ? ' + global shell' : ''}`;
  const inferredUsed = findings.some((f) => f.wcagInferred);
  const blocked = data.blockedScreens ?? [];

  const meta = [
    st ? ['Assessed', dateRange(st.dates)] : ['Audit date', fmtDate(data.auditDate ?? data.generated ?? new Date().toISOString())],
    ['Target', data.standard ?? `WCAG 2.2 ${level}`],
    ['Scope', blocked.length ? `${scope} · ${plural(blocked.length, `blocked ${noun}`)} (not scored)` : scope],
    ...(st ? [['Prepared by', st.organization], ...st.signoff.map((x) => [x.label, `${x.name}, ${x.role}`])] : [['Prepared by', data.preparedBy ?? 'AllScreens Accessibility']]),
  ];

  const tiles = [{ n: total, label: 'Total issues' }, ...SEVERITIES.map((s) => ({ n: totals[s.key], label: s.label, sev: s.key }))];

  const principleCard = (p) => {
    const list = byP[p.key];
    const groups = groupFindings(list);
    const pass = list.length === 0;
    const summary = data.principleSummaries?.[p.key] ?? (pass ? 'No issues found.' : '');
    const body = pass
      ? `<ul class="checks">${(data.passNotes?.[p.key] ?? p.pass).map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`
      : `<ul class="issues">${groups.slice(0, 4).map((g) => `
          <li>${badge(g.severity)}<span class="issue-title">${esc(g.component ? `'${g.component}' component` : g.short ?? g.title)}${g.count > 1 ? ` <span class="muted">(${plural(g.count, 'log')})</span>` : ''}</span>
          <code>${esc(g.wcag[0]?.id ?? '')}${g.wcagInferred ? '*' : ''}</code></li>`).join('')}</ul>
          ${groups.length > 4 ? `<p class="more">+ ${plural(groups.length - 4, 'more issue type')} in All findings (details PDF)</p>` : ''}`;
    return `
      <section class="card principle">
        <header>
          <span class="letter" aria-hidden="true">${p.key}</span>
          <div><h3>${p.name}</h3><p class="question">${p.question}</p></div>
          <span class="status ${pass ? 'pass' : 'fail'}">${pass ? 'No findings' : 'Findings to fix'}</span>
        </header>
        ${summary ? `<p class="summary">${esc(summary)}</p>` : ''}
        ${pass ? '' : `<p class="summary-n">${plural(issuesByP[p.key].length, 'unique issue')} found</p>`}
        ${body}
      </section>`;
  };

  const bars = PRINCIPLES.map((p) => {
    const c = countBy(issuesByP[p.key]);
    const n = issuesByP[p.key].length;
    const segs = SEVERITIES.filter((s) => c[s.key]).map((s) =>
      `<span class="seg sev-${s.key}" style="width:${(c[s.key] / maxP) * 100}%" title="${s.label}: ${c[s.key]}">${c[s.key] / maxP >= 0.1 ? SHAPES[s.key] : ''}</span>`).join('');
    const desc = n ? SEVERITIES.filter((s) => c[s.key]).map((s) => `<span class="sev-ink sev-${s.key}">${shape(s.key)}</span>${c[s.key]} ${s.label.toLowerCase()}`).join(' · ') : 'No issues found';
    // The breakdown is printed as text, so the segment colors are never the only cue (WCAG 1.4.1).
    return `<div class="bar-row" role="listitem">
      <span class="bar-name">${p.name}</span>
      <span class="track" aria-hidden="true">${segs}</span>
      <span class="bar-n">${n}</span>
      <span class="bar-desc">${desc}</span></div>`;
  }).join('');

  // The phases list each unique issue (F-ID) once, with how many findings it clears.
  const uniqueIssues = issues.map((g) => ({ ...g, logs: g.count }));
  const fixName = (u) => {
    const name = u.short ?? u.title;
    return u.component && !name.toLowerCase().includes(u.component.toLowerCase()) ? `${u.component}: ${name}` : name;
  };
  const fixLabel = (u) => (u.logs > 1 ? `${u.name} (${plural(u.logs, 'log')})` : u.name);

  // Phase fixes: unique issues that would print the same line (same title and component, but a
  // slightly different description or criteria) merge into one fix, so no line repeats across phases.
  // Each keeps its worst severity and the total findings it clears.
  const fixMap = new Map();
  for (const u of uniqueIssues) {
    const name = fixName(u);
    const key = name.trim().toLowerCase();
    const fx = fixMap.get(key) ?? { name, severity: u.severity, logs: 0 };
    fx.logs += u.logs;
    if (SEV_RANK[u.severity] < SEV_RANK[fx.severity]) fx.severity = u.severity;
    fixMap.set(key, fx);
  }
  const fixesAll = [...fixMap.values()];

  // Phases list one fix per line, in its worst severity's phase, biggest payoff first.
  // Each lists at most PHASE_MAX; the rest are counted in a note, since every finding is in All findings.
  const PHASE_MAX = 5;
  const phaseOf = (sevs, title) => {
    const fixes = fixesAll.filter((u) => sevs.includes(u.severity)).sort((a, b) => SEV_RANK[a.severity] - SEV_RANK[b.severity] || b.logs - a.logs);
    return { title, items: fixes.map(fixLabel), logs: fixes.reduce((n, u) => n + u.logs, 0) };
  };
  // Hand-written phases are deduped too: an item appears once, in the first phase that lists it.
  const seenItems = new Set();
  const phases = (data.phases ?? [
    phaseOf(['critical'], 'Remove blockers'),
    phaseOf(['high'], 'Fix high-impact barriers'),
    phaseOf(['medium', 'low'], 'Polish and harden'),
  ]).map((p) => ({
    ...p,
    items: (p.items ?? []).filter((t) => {
      const k = String(t).trim().toLowerCase();
      return seenItems.has(k) ? false : seenItems.add(k);
    }),
  })).filter((p) => p.items.length);
  const phaseCard = (p, i) => `
    <section class="card phase">
      <p class="eyebrow mono">Phase ${i + 1}${p.duration ? ` · ${esc(p.duration)}` : ''}</p>
      <h3>${esc(p.title)}</h3>
      ${p.logs ? `<p class="phase-n">${plural(p.items.length, 'fix').replace('fixs', 'fixes')} · clears ${plural(p.logs, 'finding')}</p>` : ''}
      <ul>${p.items.slice(0, PHASE_MAX).map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
      ${p.items.length > PHASE_MAX ? `<p class="more">+ ${p.items.length - PHASE_MAX} more in All findings (details PDF)</p>` : ''}
    </section>`;

  const topGroups = groupFindings(findings).slice(0, data.topPriorityCount ?? 5);

  const levels = level === 'A' ? ['A'] : ['A', 'AA'];
  // Called from the template, after `criteria` below is built.
  // The only statuses the report uses: passed under stated conditions, failed, untested, blocked,
  // and not applicable (always with the reason).
  const results = data.criteriaResults;
  const RESULT_TEXT = { pass: '✓ Passed under stated conditions', fail: 'Failed', na: 'Not applicable', 'platform-na': 'Not applicable', 'not-verified': 'Untested', blocked: 'Blocked' };
  const resultCell = (id, c) => {
    const r = results?.[id];
    if (c) return `<span class="result-tags"><span class="result result-fail">Failed</span>${badge(c.severity)}<span class="ref-n">${plural(c.n, 'finding')}${r?.note ? ` · ${esc(r.note)}` : ''}</span></span>`;
    if (!r || r.result === 'fail') return '<span class="muted">—</span>';
    const why = r.result === 'platform-na' ? "Doesn't apply to native apps" : r.result === 'na' ? (r.reason || 'Testers marked it not applicable').replace(/ in the app$/, '') : r.result === 'blocked' ? (r.reason ?? '').replace(/^Blocked: /, 'On ') : r.note;
    return `<span class="result-tags"><span class="result result-${r.result}">${RESULT_TEXT[r.result]}</span>${why ? `<span class="ref-n">${esc(why)}</span>` : ''}</span>`;
  };
  const conf = data.conformance;
  // Every criterion at the target level and below (55 for AA), from the per-level results.
  const levelTotal = (data.levelResults ?? []).reduce((n, l) => n + l.total, 0);
  // With criteria results, conformance means every applicable criterion passed, not just "no findings".
  // Never a bare conformance claim: it conforms only under the stated conditions, and automated checks alone can't show that.
  const confLabel = conf?.conformant ? `Conforms to Level ${esc(conf.level)} under the stated conditions` : conf || total ? "Doesn't conform yet" : 'No issues found by automated checks';
  // "Web only" marks criteria that don't apply to native apps, so a website-only audit never has any.
  const webOnlyAudit = noun === 'page';
  const LEVEL_COLS = [['pass', 'Passed under stated conditions'], ['fail', 'Failed'], ['not-verified', 'Untested'], ['blocked', 'Blocked'], ['na', 'Not applicable'], ...(webOnlyAudit ? [] : [['platform-na', 'Not applicable (web only)']])];
  const STATUS_GUIDE = `<strong>Passed under stated conditions</strong>: every check for the criterion was tested under the conditions in Table 2 and none failed. <strong>Failed</strong>: at least one finding. <strong>Untested</strong>: not every check has been done (a clean automated scan alone counts as untested). <strong>Blocked</strong>: the only checks left are on ${noun}s testers couldn't reach. <strong>Not applicable</strong>, with the reason: the ${webOnlyAudit ? 'site' : 'app'} has none of the content the criterion covers (ex: no audio or video)${webOnlyAudit ? '' : ', or the criterion applies only to websites'}.`;
  const levelTable = data.levelResults?.length ? `
    <section class="card wide">
      <h3>Results by WCAG level</h3>
      ${conf ? `<p class="conf-callout">${esc(conf.text)}</p>` : ''}
      <table><thead><tr><th scope="col">Level</th>${LEVEL_COLS.map(([, l]) => `<th scope="col" class="num">${l}</th>`).join('')}<th scope="col" class="num">Criteria</th></tr></thead>
      <tbody>${data.levelResults.map((l) => `<tr><td>Level ${esc(l.level)}</td>${LEVEL_COLS.map(([k]) => `<td class="num">${l.counts[k] ?? 0}</td>`).join('')}<td class="num">${l.total}</td></tr>`).join('')}</tbody></table>
      <p class="fine">${STATUS_GUIDE}</p>
    </section>` : '';

  const reference = () => PRINCIPLES.map((p, pi) => {
    const rows = Object.entries(WCAG).filter(([id, [, lv]]) => id.startsWith(`${pi + 1}.`) && levels.includes(lv));
    return `
    <section class="card wide ref">
      <h3><span class="letter sm" aria-hidden="true">${p.key}</span> ${p.name} <span class="muted">(${rows.length})</span></h3>
      <table><thead><tr><th scope="col">Criterion</th><th scope="col">Level</th><th scope="col">What it means</th><th scope="col">Result</th></tr></thead>
      <tbody>${rows.map(([id, [name, lv, desc]]) => {
        const c = criteria.get(id);
        return `<tr><td><code>${id}</code>${c?.inferred ? '*' : ''} ${esc(name)}</td><td>${lv}</td><td>${esc(desc)}</td>
          <td>${resultCell(id, c)}</td></tr>`;
      }).join('')}</tbody></table>
    </section>`;
  }).join('');

  // ----- detail pages -----

  // Pass rates only for the target level and the levels below it: an AA audit doesn't report AAA.
  const ORDER = ['A', 'AA', 'AAA'];
  const passRates = Object.entries(data.levelPassing ?? {}).filter(([lv]) => ORDER.indexOf(lv) <= ORDER.indexOf(level));
  const levelPassing = passRates.length ? `
    <div class="card">
      <h3>WCAG level pass rate</h3>
      ${passRates.map(([lv, pct]) => `
        <div class="meter-row"><span class="bar-name">Level ${esc(lv)}</span>
          <span class="track"><span class="seg meter" style="width:${pct}%"></span></span><span class="bar-n">${pct}%</span></div>`).join('')}
      <p class="fine">${esc(data.levelNote ?? 'Share of automatically testable success criteria at each level with no failing checks.')}</p>
    </div>` : '';

  const deduction = SEVERITIES.map((s) => ({ ...s, n: totals[s.key], d: totals[s.key] * s.weight }));
  const deducted = deduction.reduce((a, s) => a + s.d, 0);
  // "100 − (10×2 + 5×3 + 2×4 + 0.5×1) = 56.5": the score worked out from the counts beside it.
  const equation = `100 − (${deduction.map((s) => `${s.weight}×${s.n}`).join(' + ')}) = ${num(formulaScore(totals))}${deducted > 100 ? ' (floored at 0)' : ''}`;
  const scoreTable = data.overallScore != null ? `
    <div class="card">
      <h3>How the score of ${esc(num(data.overallScore))} is calculated</h3>
      <table><thead><tr><th scope="col">Severity</th><th scope="col" class="num">Unique issues</th><th scope="col" class="num">Points each</th><th scope="col" class="num">Deduction</th></tr></thead>
      <tbody>${deduction.map((s) => `<tr><td>${badge(s.key)}</td><td class="num">${s.n}</td><td class="num">${s.weight}</td><td class="num">−${num(s.d)}</td></tr>`).join('')}
      <tr class="total"><td>Total</td><td class="num">${total}</td><td class="num muted">—</td><td class="num">−${num(deducted)}</td></tr>
      <tr class="total"><td>Score</td><td class="num muted" colspan="2">100 − ${num(deducted)}${deducted > 100 ? ', floored at 0' : ''}</td><td class="num">${num(formulaScore(totals))}</td></tr></tbody></table>
      ${data.scoreFormula ? `<p class="fine">${esc(data.scoreFormula)}</p>` : ''}
    </div>` : '';

  const loggedBySev = countBy(findings);
  const uniqueCard = total ? `
    <div class="card wide keep">
      <h3>Unique issues</h3>
      <p class="fine">${plural(logged, 'logged finding')} come down to <strong>${plural(total, 'unique issue')}</strong>, each with its own ID. An issue counts once, at its worst severity, however many ${noun}s or tools reported it; its record lists every ${noun} and cross-references any duplicate merged into it. The score and every total in this report count unique issues.</p>
      <table><thead><tr><th scope="col">Severity</th><th scope="col" class="num">Findings logged</th><th scope="col" class="num">Unique issues (counted)</th></tr></thead>
      <tbody>${SEVERITIES.map((s) => `<tr><td>${badge(s.key)}</td><td class="num">${loggedBySev[s.key]}</td><td class="num">${totals[s.key]}</td></tr>`).join('')}
      <tr class="total"><td>Total</td><td class="num">${logged}</td><td class="num">${total}</td></tr></tbody></table>
    </div>` : '';

  const sg = data.severityGuide;
  const severityCard = sg ? `
    <div class="card wide keep">
      <h3>How severity is decided</h3>
      <p class="fine">${esc(sg.note)}</p>
      <div class="grid sev-guide">
        <table><thead><tr><th scope="col">Severity</th><th scope="col">Means</th></tr></thead>
        <tbody>${SEVERITIES.filter((s) => sg.levels?.[s.key]).map((s) => `<tr><td>${badge(s.key)}</td><td>${esc(sg.levels[s.key])}</td></tr>`).join('')}</tbody></table>
        <table><thead><tr><th scope="col">Finding from</th><th scope="col">How its severity is set</th></tr></thead>
        <tbody>${(sg.sources ?? []).map((x) => `<tr><th scope="row">${esc(x.source)}</th><td>${esc(x.how)}</td></tr>`).join('')}</tbody></table>
      </div>
    </div>` : '';

  const criteria = new Map();
  for (const f of findings) for (const w of f.wcag) {
    const c = criteria.get(w.id) ?? { ...w, severity: f.severity, n: 0, pages: new Set(), inferred: false };
    c.n++; f.pages.forEach((p) => c.pages.add(p));
    if (SEV_RANK[f.severity] < SEV_RANK[c.severity]) c.severity = f.severity;
    if (f.wcagInferred) c.inferred = true;
    criteria.set(w.id, c);
  }
  const criteriaRows = [...criteria.values()].sort((a, b) => SEV_RANK[a.severity] - SEV_RANK[b.severity] || a.id.localeCompare(b.id, undefined, { numeric: true }));
  const criteriaTable = `
    <section class="card wide crit">
      <h3>Failing WCAG success criteria and where it fails</h3>
      <table><thead><tr><th scope="col">Criterion</th><th scope="col">Level</th><th scope="col">Worst severity</th><th scope="col" class="num">Findings</th><th scope="col">Fails on</th></tr></thead>
      <tbody>${criteriaRows.map((c) => `<tr><td><code>${esc(c.id)}</code>${c.inferred ? '*' : ''} ${esc(c.name)}</td><td>${esc(c.level)}</td><td>${badge(c.severity)}</td><td class="num">${c.n}</td>
        <td class="pages">${[...c.pages].map((p) => esc(pageLabel(p))).join('<br>')}</td></tr>`).join('')}</tbody></table>
    </section>`;

  const pc = data.platformComparison;
  const platformSection = pc ? `
  <section class="keep">
    <h2>${pc.names.map(esc).join(' vs ')}</h2>
    <p class="ref-intro">Each platform is tested separately: the screen reader, voice control, keyboard and text-size settings all differ. ${esc(pc.summary)}</p>
    <div class="grid">
      <section class="card">
        <h3>Side by side</h3>
        <table><thead><tr><th scope="col">Measure</th>${pc.names.map((n) => `<th scope="col" class="num">${esc(n)}</th>`).join('')}</tr></thead>
        <tbody>${pc.rows.map((r) => `<tr><th scope="row">${esc(r.label)}</th>${r.values.map((v) => `<td class="num">${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>
      </section>
      ${pc.only.map((o) => `
      <section class="card">
        <h3>Only on ${esc(o.platform)}</h3>
        ${o.issues.length ? `<ul class="issues">${o.issues.map((i) => `<li>${badge(i.severity)}<span class="issue-title">${esc(i.title)} <span class="muted">(${plural(i.screens, noun)})</span></span></li>`).join('')}</ul>
        ${o.more ? `<p class="more">+ ${plural(o.more, 'more issue type')} in All findings (details PDF)</p>` : ''}` : '<p class="muted">Nothing found only on this platform.</p>'}
      </section>`).join('')}
    </div>
    ${pc.differ.length ? `
    <section class="card wide">
      <h3>WCAG criteria that differ by platform</h3>
      <table><thead><tr><th scope="col">Criterion</th>${pc.names.map((n) => `<th scope="col">${esc(n)}</th>`).join('')}</tr></thead>
      <tbody>${pc.differ.map((d) => `<tr><td><code>${esc(d.id)}</code> ${esc(d.name)}</td>${d.statuses.map((st) => `<td>${st === 'Fail' ? badge('high', 'Fail') : esc(st)}</td>`).join('')}</tr>`).join('')}</tbody></table>
    </section>` : ''}
    ${pc.note ? `<p class="fine">${esc(pc.note)}</p>` : ''}
  </section>` : '';

  const wins = data.quickWins ?? [];
  const quickWins = wins.length ? `
  <section class="keep">
    <h2>Fix these <em>first</em></h2>
    <p class="ref-intro">The changes that clear the most failures for the least code, worked out by removing each one's findings and recounting. Cleared checks still need a quick re-test after the fix.</p>
    <section class="card wide">
      <table><thead><tr><th scope="col">#</th><th scope="col">Fix</th><th scope="col">Effort</th><th scope="col" class="num">${Noun}s</th><th scope="col">Payoff</th></tr></thead>
      <tbody>${wins.map((w, i) => `<tr><td class="num">${i + 1}</td><td><strong>${esc(w.title)}</strong>${w.quick ? ' <span class="result result-pass">Quick win</span>' : ''}<br><span class="ref-n">${esc(w.issues)}</span></td>
        <td>${esc(w.effort)}</td><td class="num">${w.screens}</td><td>${esc(w.impact)}</td></tr>`).join('')}</tbody></table>
    </section>
  </section>` : '';

  const shared = data.sharedComponents ?? [];
  const sharedTable = shared.length ? `
    <section class="card wide">
      <h3>Shared component issues</h3>
      <p class="fine">Components used on several ${noun}s. Fixing one fixes it everywhere it's used.</p>
      <table><thead><tr><th scope="col">Component</th><th scope="col" class="num">${Noun}s</th><th scope="col">Issues</th></tr></thead>
      <tbody>${shared.map((c) => `<tr><td><strong>${esc(c.name)}</strong><br><code class="ref-n">${esc(c.file)}</code></td><td class="num">${c.screens}</td><td>${c.issues.map(esc).join('<br>')}</td></tr>`).join('')}</tbody></table>
      ${data.sharedComponentsMore ? `<p class="fine">+ ${plural(data.sharedComponentsMore, 'more component')} in the full report.</p>` : ''}
    </section>` : '';

  const blockedTable = blocked.length ? `
    <section class="card wide">
      <h3>Blocked ${noun}s <span class="muted">· ${blocked.length}</span></h3>
      <p class="fine">Testers couldn't reach or test these ${noun}s, so their manual results are incomplete and any problems on them aren't in this report yet.</p>
      <table><thead><tr><th scope="col">${Noun}</th><th scope="col">Reason</th></tr></thead>
      <tbody>${blocked.map((b) => `<tr><td>${esc(b.screen)}</td><td>${esc(b.reason || '—')}</td></tr>`).join('')}</tbody></table>
    </section>` : '';

  // Every finding's record, in this order: ID; URL, build and workflow step; role; WCAG criterion and
  // version; setup; observed barrier and affected task; expected behavior; evidence location; severity
  // rationale; recommended fix; owner; retest status/date. A group lists each distinct value of its findings.
  const NOT_RECORDED = 'Not recorded';
  const distinct = (values) => [...new Set(values.map((v) => String(v ?? '').trim()).filter(Boolean))];
  const lines = (values, empty = NOT_RECORDED) => (values.length ? values.map(esc).join('<br>') : `<span class="muted">${esc(empty)}</span>`);
  const detailOf = (g, key) => distinct(g.items.map((f) => f.details?.[key]));
  const version = data.wcagVersion ?? '2.2';
  const record = (g) => {
    const where = distinct(g.items.flatMap((f) => f.pages.map((pg) => `${pageLabel(pg)}${f.details?.step ? ` · step: ${f.details.step}` : ''}`)));
    const barrier = g.component && g.count > 1
      ? `<ul>${g.items.map((f) => `<li>${badge(f.severity)} ${esc(f.description)} <span class="muted">(${esc(f.pages.map(pageLabel).join(', '))})</span></li>`).join('')}</ul>`
      : esc(g.description);
    const tasks = detailOf(g, 'task');
    const expected = detailOf(g, 'expected');
    const rationale = distinct(g.items.map((f) => f.severityFrom));
    const fix = g.remediation ? (isUrl(g.remediation) ? `See <a href="${esc(g.remediation)}">rule documentation</a>.` : esc(g.remediation)) : `<span class="muted">${NOT_RECORDED}</span>`;
    return `
      <article class="finding">
        <header>${g.id ? `<code class="fid">${esc(g.id)}</code>` : ''}${badge(g.severity)}<h4>${esc(g.component ? groupLabel(g) : g.title)}</h4></header>
        <dl>
          <dt>${Noun}, build and step</dt><dd>${lines(where)}<br><span class="muted">Build:</span> ${esc(data.build ?? NOT_RECORDED)}</dd>
          <dt>Role</dt><dd>${lines(detailOf(g, 'role'))}</dd>
          <dt>WCAG</dt><dd>${g.wcag.map((w) => `<code>${esc(w.id)}</code>${g.wcagInferred ? '*' : ''} ${esc(w.name)} (WCAG ${esc(version)}, Level ${esc(w.level)})`).join('<br>') || '<span class="muted">No criterion mapped</span>'}</dd>
          <dt>Setup</dt><dd>${lines(detailOf(g, 'setup'))}</dd>
          <dt>Observed barrier</dt><dd>${barrier}<br><span class="muted">Affected task:</span> ${tasks.length ? tasks.map(esc).join('; ') : `<span class="muted">${NOT_RECORDED}</span>`}</dd>
          <dt>Expected</dt><dd>${expected.length ? expected.map(esc).join('<br>') : g.wcag.length ? g.wcag.map((w) => `WCAG ${esc(w.id)} requires: ${esc(WCAG[w.id]?.[2] ?? w.name)}`).join('<br>') : `<span class="muted">${NOT_RECORDED}</span>`}</dd>
          <dt>Evidence</dt><dd>${lines(detailOf(g, 'evidence'))}</dd>
          <dt>Severity</dt><dd>${esc(sevLabel(g.severity))}: ${rationale.map(esc).join(' ') || `<span class="muted">${NOT_RECORDED}</span>`}</dd>
          <dt>Fix</dt><dd>${fix}</dd>
          <dt>Owner</dt><dd>${lines(detailOf(g, 'owner'), 'Not assigned')}</dd>
          <dt>Retest</dt><dd>${lines(distinct(g.items.map((f) => f.retest)), 'Not retested')}</dd>
          ${(() => { const dup = distinct(g.items.map((f) => f.mergedFrom)); return dup.length ? `<dt>Cross-reference</dt><dd>Also logged as ${dup.map((id) => `<code class="fid">${esc(id)}</code>`).join(', ')}; counted once, under ${esc(g.id ?? 'this issue')}.</dd>` : ''; })()}
          <dt>Source</dt><dd class="muted">${esc(g.reportedBy ?? '')}${g.rule ? ` · <code>${esc(g.rule)}</code>` : ''}${g.count > 1 ? ` · ${plural(g.count, 'log')}` : ''}</dd>
        </dl>
      </article>`;
  };
  const detail = PRINCIPLES.filter((p) => byP[p.key].length).map((p) => `
    <h3 class="detail-h">${p.name} <span class="muted">· ${plural(byP[p.key].length, 'finding')}</span></h3>
    ${groupFindings(byP[p.key]).map(record).join('')}`).join('');

  // ----- cover: critical barriers beside the score -----
  const criticalGroups = groupFindings(findings.filter((f) => f.severity === 'critical'));
  const CRIT_MAX = 4;
  const whereText = (g) => (g.pages.length > 2 ? `${g.pages.slice(0, 2).map(pageLabel).join(', ')} + ${g.pages.length - 2} more` : g.pages.map(pageLabel).join(', '));
  const priorityItem = (g) => `
        <li>${badge(g.severity)}<div><p class="p-title">${esc(groupLabel(g))}</p>
          <p class="p-meta">${esc(whereText(g))} · WCAG ${esc(g.wcag.map((w) => w.id).join(', '))}</p></div></li>`;
  const barriersCard = `
    <section class="card featured priorities">
      <h2>Critical <em>barriers</em></h2>
      ${criticalGroups.length
        ? `<p class="fine lead">Tasks people can't complete under the stated conditions.</p>
      <ol>${criticalGroups.slice(0, CRIT_MAX).map(priorityItem).join('')}</ol>
      ${criticalGroups.length > CRIT_MAX ? `<p class="more">+ ${plural(criticalGroups.length - CRIT_MAX, 'more critical issue')} in All findings (details PDF)</p>` : ''}`
        : `<p class="fine lead">None observed under the stated conditions.${topGroups.length ? ' Highest-severity issues:' : ''}</p>
      ${topGroups.length ? `<ol>${topGroups.slice(0, 3).map(priorityItem).join('')}</ol>` : ''}`}
    </section>`;

  // ----- cover: what the score counts, and what it leaves out -----
  const countOf = (k) => (data.levelResults ?? []).reduce((n, l) => n + (l.counts[k] ?? 0), 0);
  const untestedCriteria = countOf('not-verified');
  const blockedCriteria = countOf('blocked');
  const excludedItems = (st?.exclusions ?? []).length;
  const untestedParts = [
    blocked.length && plural(blocked.length, `blocked ${noun}`),
    excludedItems > 0 && plural(excludedItems, 'excluded item'),
  ].filter(Boolean);
  const failedCriteria = countOf('fail');
  const criteriaParts = conf ? [failedCriteria && `${failedCriteria} failed`, untestedCriteria && `${untestedCriteria} untested`, blockedCriteria && `${blockedCriteria} blocked`].filter(Boolean) : [];
  const scoreNotes = [
    // The raw counts are in the equation and the tiles beside it.
    `${equation}: unique issues, each counted once (${plural(logged, 'finding')} logged).`,
    conf ? `Level ${esc(conf.level)} needs every applicable criterion to pass: <strong>${conf.pass} of ${conf.applicable}</strong> passed under stated conditions${criteriaParts.length ? `; ${listText(criteriaParts)}` : ''}${levelTotal > conf.applicable ? `; ${levelTotal - conf.applicable} of ${levelTotal} not applicable` : ''}.` : '',
    untestedParts.length ? `${esc(listText(untestedParts))}: untested, so not scored (Table 2).` : st ? 'Nothing excluded or blocked.' : '',
  ].filter(Boolean);

  // ----- page 2: Tables 1 and 2 and the sign-off, cited by the cover statement -----
  const cellList = (items) => (items.length > 1 ? `<ul>${items.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : esc(items[0] ?? '—'));
  const infoRows = (rows) => rows.map(([label, items]) => `<tr><th scope="row">${esc(label)}</th><td>${cellList(items)}</td></tr>`).join('');
  const scopePage = st ? `
  <section class="page-break scope-page">
    <h2>Scope and <em>conditions</em></h2>
    <table class="info"><caption>Table 1. Scope: pages and screens, roles, languages and workflows tested end to end</caption>
      <tbody>${infoRows(st.scope.map((r) => [r.label, r.items]))}</tbody></table>
    <table class="info"><caption>Table 2. Conditions: browser and screen-reader combinations, methods, test data and exclusions</caption>
      <tbody>${infoRows([
        ['Browser and screen-reader combinations (with versions)', st.setups.map((x) => `${x.browser} + ${x.assistiveTech} on ${x.platform}`)],
        ['Automated tools and run dates', st.methods.automated.length ? st.methods.automated : ['None']],
        ['Manual methods', st.methods.manual],
        ['Test data', [st.testData]],
        ['Exclusions (untested)', st.exclusions.length ? st.exclusions.map((x) => `${x.item} (${x.type}): ${x.reason.replace(/\.\s*$/, "")}. Effect on tested workflows: ${x.effect.replace(/\.?\s*$/, ".")}`) : ['None']],
        [`Blocked (in scope, but couldn't be reached; untested)`, (st.blocked ?? []).length ? st.blocked.map((b) => `${b.item}: ${b.reason.replace(/\.?\s*$/, ".")}`) : ['None']],
      ])}</tbody></table>
    <p class="fine">Excluded items were left out of scope; blocked ${noun}s were in scope but couldn't be reached. Neither was tested. They add no issues, so they don't change the score, and nothing here should be read as a result for them.</p>
    <p class="prepared">Prepared by ${esc(st.organization)}.</p>
    <table class="info signoff"><caption>Sign-off</caption>
      <thead><tr><th scope="col"></th><th scope="col">Name</th><th scope="col">Role</th><th scope="col">Date</th></tr></thead>
      <tbody>${st.signoff.map((x) => `<tr><th scope="row">${esc(x.label)}</th><td>${esc(x.name)}</td><td>${esc(x.role)}</td><td>${esc(fmtDate(x.date))}</td></tr>`).join('')}</tbody></table>
  </section>` : '';

  // ----- optional retest: the approved sentence, then each finding's result -----
  const rt = data.retest;
  const retestPage = rt ? `
  <section class="retest">
    <h2>Retest</h2>
    <p class="retest-text">${esc(rt.text)}</p>
    <table class="info"><caption>Retest results</caption>
      <thead><tr><th scope="col">ID</th><th scope="col">Finding</th><th scope="col">Result</th></tr></thead>
      <tbody>${rt.rows.map((r) => `<tr><td><code class="fid">${esc(r.id)}</code></td><td>${badge(r.severity)} ${esc(r.title)}</td><td>${esc(r.result)}${r.note ? `<br><span class="muted">${esc(r.note)}</span>` : ''}</td></tr>`).join('')}</tbody></table>
    <p class="fine">${'before' in rt.comparison
      ? `Score before the retest: ${esc(num(rt.comparison.before))}; after: ${esc(num(rt.comparison.after))}. Compared only because the scope and the scoring formula are identical.`
      : esc(rt.comparison.omitted)}</p>
  </section>` : '';

  const pourList = `<dl class="pour">${PRINCIPLES.map((p) => `<div><dt><span class="letter sm" aria-hidden="true">${p.key}</span>${p.name}</dt><dd>${data.pourDescriptions?.[p.key] ? esc(data.pourDescriptions[p.key]) : `${esc(p.plain)}<span class="pour-ex">${esc(p.example)}</span>`}</dd></div>`).join('')}</dl>`;

  const findingsIntro = `<p class="fine">Issues reported on several ${noun}s by the same rule are merged into one entry.${inferredUsed ? ' * marks a criterion assigned by the reviewer.' : ''}</p>`;
  const h2 = (html) => html.replace(/<h3>(.*?)<\/h3>/, '<h2>$1</h2>');
  if (part === 'details') return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${esc(appName)} · ${docTitle} Details</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,400;0,9..144,600;0,9..144,800;1,9..144,400;1,9..144,600&amp;family=Atkinson+Hyperlegible:ital,wght@0,400;0,700;1,400&amp;family=JetBrains+Mono:wght@400;500;700&amp;display=swap">
<style>${CSS}</style>
</head>
<body>
<main>
  <header class="masthead">
    <div>
      <p class="eyebrow">${docKind} · Details</p>
      <h1>${esc(appName)}</h1>
      <p class="lede">The full detail behind the executive summary: ${listText([`the WCAG 2.2 Level ${level} reference`, blocked.length && `the ${noun}s testers couldn't test`, criteriaRows.length && `the failing criteria and the ${noun}s where each fails`, total && 'every finding'].filter(Boolean))}. The summary has the scores, priorities and remediation plan.</p>
    </div>
    <dl class="meta">${meta.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
  </header>
  <h2>WCAG 2.2 Level ${level} reference</h2>
  <p class="ref-intro">Every success criterion required for Level ${level}, in plain language, with what this assessment found.${data.targetLevel === 'AAA' ? ' Level AAA criteria are not listed.' : ''} ${results ? STATUS_GUIDE : "A blank result means nothing surfaced in this assessment's testing under the stated conditions."}</p>
  ${reference()}
  ${h2(blockedTable)}
  ${criteriaRows.length ? h2(criteriaTable) : ''}
  ${criteriaRows.length && inferredUsed ? '<p class="fine">* Criterion not mapped by the source tool; assigned by the reviewer.</p>' : ''}
  ${total ? `<h2>All <em>findings</em></h2>
  ${findingsIntro}
  ${detail}` : ''}
</main>
</body>
</html>`;


  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${esc(appName)} · ${docTitle} Summary</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,400;0,9..144,600;0,9..144,800;1,9..144,400;1,9..144,600&amp;family=Atkinson+Hyperlegible:ital,wght@0,400;0,700;1,400&amp;family=JetBrains+Mono:wght@400;500;700&amp;display=swap">
<style>${CSS}</style>
</head>
<body>
<main>
  <header class="masthead">
    <div>
      <p class="eyebrow">${docKind} · Executive summary</p>
      <h1>${esc(appName)}</h1>
      <p class="lede">${esc(data.subtitle ?? `Technical findings against WCAG 2.2 Level ${level}, for the scope and conditions in Tables 1 and 2.`)}</p>
    </div>
    <dl class="meta">${meta.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
    ${st ? `<section class="statement" aria-label="Scope of this report">
      ${st.disclosure ? `<p class="disclosure">${esc(st.disclosure)}</p>` : ''}
      <p>${esc(st.text)}</p>
    </section>` : pourList}
  </header>

  <section class="tiles" aria-label="Overall results">
    <div class="tile status-tile">
      ${data.overallScore != null ? `
      <p class="eyebrow">Accessibility score</p>
      <p class="score-big"><strong>${esc(data.overallScore)}</strong><span>/100</span><span class="conf-pill">${confLabel}</span></p>
      <span class="score-track" aria-hidden="true"><span style="width:${Math.max(0, Math.min(100, Number(data.overallScore)))}%"></span></span>
      ${scoreNotes.map((n) => `<p class="score-note">${n}</p>`).join('')}` : `
      <p class="eyebrow">Overall status</p>
      <p class="status-big">${confLabel}</p>
      <p>${failing.length} of 4 principles have findings to fix before it can conform to Level ${level} under the stated conditions.</p>`}
    </div>
    ${tiles.map((t) => `<div class="tile"><p class="big">${t.n}</p><p>${t.sev ? `<span class="sev-ink sev-${t.sev}">${shape(t.sev)}</span>` : ''}${t.label}</p></div>`).join('')}
  </section>

  <div class="cover-grid">
    ${barriersCard}
    <section class="card chart">
      <div class="chart-head"><h2>Issues by <em>principle</em></h2></div>
      <div role="list">${bars}</div>
      <ul class="legend" aria-hidden="true">${SEVERITIES.map((s) => `<li><span class="swatch sev-${s.key}"></span>${shape(s.key)}${s.label}</li>`).join('')}</ul>
    </section>
  </div>
  ${scopePage}
  ${retestPage}
  ${st && severityCard ? `<div class="page-break">${severityCard}</div>` : ''}

  <h2${st && !severityCard ? ' class="page-break"' : ''}>Results by <em>principle</em></h2>
  ${st ? `<p class="ref-intro">WCAG groups its criteria under four principles, known as POUR:</p>${pourList}` : ''}
  <div class="grid">${PRINCIPLES.map(principleCard).join('')}</div>
  ${inferredUsed ? '<p class="fine">* Criterion not mapped by the source tool; assigned by the reviewer.</p>' : ''}
  ${st ? '' : severityCard}
  ${platformSection}

  <h2>Detailed results</h2>
  <div class="grid">${levelPassing}${scoreTable}</div>
  ${uniqueCard}
  ${levelTable}
  ${sharedTable}

  ${quickWins}

  <section class="keep">
  <h2>Recommended initial <em>remediation</em> phases</h2>
  <div class="phases">${phases.map(phaseCard).join('')}</div>
  </section>


  <footer class="fine">${esc(data.footer ?? 'Automated scanners cover roughly 30–40% of WCAG success criteria. Findings marked "manual" come from hands-on keyboard and screen reader testing. Full conformance requires manual review of every flow.')}
  ${data.generated ? ` Report generated ${esc(data.generated)}.` : ''}</footer>
</main>
</body>
</html>`;
}

const CSS = `
@page { size: Letter; margin: 0.55in 0.55in 0.6in; }
/* AllScreens design tokens (assets/brand/tokens.css), scaled for print. */
:root {
  --ink: #141414; --page: #F4F7F6; --white: #fff;
  --teal: #00756A; --teal-hover: #005A52; --teal-soft: #E0F2EF; --aqua: #7FD6CB;
  --text-2: #353B3E; --text-3: #555E63; --text-on-dark: #C9D1D4;
  --border: #7F898E; --divider: #D5DCDF; --divider-dashed: #AEB8BC;
  --critical-fg: #9F1D16; --critical-bg: #FBE4E1;
  --high-fg: #6E3B00; --high-bg: #F6E7CC;
  --medium-fg: #574100; --medium-bg: #FFF4CC;
  --low-fg: #2F3A35; --low-bg: #E6ECE9;
  --display: Fraunces, 'Iowan Old Style', Georgia, serif;
  --body: 'Atkinson Hyperlegible', system-ui, -apple-system, 'Segoe UI', sans-serif;
  --mono-font: 'JetBrains Mono', ui-monospace, Menlo, monospace;
  /* Older names, still read by docs that reuse this stylesheet (tool coverage, one-pager). */
  --bg: var(--white); --muted: var(--text-3); --line: var(--divider); --card: var(--white);
  --critical: var(--critical-fg); --high: var(--high-fg); --medium: var(--medium-fg); --low: var(--low-fg);
  --pass-bg: var(--teal-soft); --pass-ink: var(--teal-hover); --fail-bg: var(--critical-bg); --fail-ink: var(--critical-fg);
  --serif: var(--display); --sans: var(--body); --mono: var(--mono-font);
}
* { box-sizing: border-box; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; padding-right: 2px; background: var(--white); color: var(--ink); font: 9.5pt/1.5 var(--body); }
main { max-width: 7.4in; margin: 0 auto; }
h1, h2, h3 { font-family: var(--display); font-weight: 600; margin: 0; letter-spacing: -0.02em; }
h1 { font-size: 32pt; line-height: 0.98; letter-spacing: -0.035em; }
h2 { font-size: 18pt; line-height: 1.05; margin: 24px 0 10px; letter-spacing: -0.03em; }
h3 { font-size: 13pt; line-height: 1.15; }
/* Signature move: one italic word per headline, Fraunces 400. */
h1 em, h2 em, h3 em { font-style: italic; font-weight: 400; }
p { margin: 0; }
code, .mono { font-family: var(--mono-font); font-size: 7.5pt; }
a { color: var(--teal); text-decoration: underline; text-underline-offset: 2px; }
.eyebrow { font: 500 7.5pt var(--mono-font); letter-spacing: 0.08em; text-transform: uppercase; color: var(--teal); margin-bottom: 6px; }
.muted { color: var(--text-3); font-weight: 400; }
tbody th[scope="row"] { text-align: left; font-weight: 700; }
.fine { font-size: 8pt; color: var(--text-3); margin-top: 6px; }

.masthead { display: grid; grid-template-columns: 1.7fr 1fr; gap: 12px 24px; padding-bottom: 16px; border-bottom: 2px solid var(--ink); }
.lede { color: var(--text-2); margin-top: 10px; max-width: 3.9in; font-size: 10pt; }
.pour { grid-column: 1 / -1; display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; margin: 4px 0 0; }
.pour dt { font-weight: 700; font-size: 9pt; display: flex; align-items: center; gap: 6px; margin-bottom: 3px; }
.pour dd { margin: 0; font-size: 8pt; color: var(--text-2); line-height: 1.4; }
.pour-ex { display: block; margin-top: 3px; font-style: italic; color: var(--text-3); }
.letter.sm { width: 18px; height: 18px; font-size: 8.5pt; }
.meta { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 16px; margin: 6px 0 0; align-content: start; }
.meta dt { font: 500 6.5pt var(--mono-font); letter-spacing: 0.06em; text-transform: uppercase; color: var(--text-3); margin-bottom: 1px; }
.meta dd { margin: 0; font-weight: 700; font-size: 8.5pt; }

.tiles { display: grid; grid-template-columns: minmax(0, 2.6fr) repeat(5, minmax(0, 1fr)); gap: 10px; margin-top: 16px; break-inside: avoid; }
.tile { min-width: 0; overflow-wrap: anywhere; display: flex; flex-direction: column; justify-content: center; gap: 2px; background: var(--white); border: 1px solid var(--border); border-radius: 14px; padding: 12px; font-size: 8.5pt; }
.tile.status-tile { justify-content: flex-start; }
.tile .big { font-family: var(--display); font-size: 24pt; font-weight: 800; letter-spacing: -0.04em; line-height: 1.1; margin-bottom: 4px; }
.tile.status-tile { background: var(--ink); color: var(--page); border: 0; }
.status-tile .eyebrow { color: var(--aqua); }
.status-big { font-family: var(--display); font-size: 15pt; font-weight: 600; line-height: 1.1; margin-bottom: 4px; white-space: nowrap; }
.score-big { display: flex; align-items: baseline; gap: 0 6px; margin: 0 0 6px; flex-wrap: wrap; }
.score-big strong { font-family: var(--display); font-size: 36pt; font-weight: 800; letter-spacing: -0.04em; line-height: 0.95; }
.score-big > span:not(.conf-pill) { font: 500 10pt var(--mono-font); color: var(--text-on-dark); }
.score-big::after { content: ''; flex-basis: 100%; order: 1; }
.conf-pill { order: 2; align-self: flex-start; margin-top: 6px; font: 700 7pt var(--mono-font); background: var(--aqua); color: var(--ink); border-radius: 999px; padding: 3px 9px; }
.score-track { display: block; height: 7px; background: #3A4044; border-radius: 999px; overflow: hidden; margin-bottom: 7px; }
.score-track span { display: block; height: 100%; background: var(--aqua); }
.score-note { font-size: 8pt; color: var(--text-on-dark); line-height: 1.4; }
.score-note strong { color: var(--page); }
.shape { font-family: system-ui, -apple-system, sans-serif; font-size: 0.85em; margin-right: 4px; }
.sev-ink { background: none !important; }
.sev-ink.sev-critical { color: var(--critical-fg); } .sev-ink.sev-high { color: var(--high-fg); }
.sev-ink.sev-medium { color: var(--medium-fg); } .sev-ink.sev-low { color: var(--low-fg); }
.swatch { display: inline-block; width: 14px; height: 9px; border-radius: 4px; margin-right: 4px; vertical-align: 0; }

.grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.card { background: var(--white); border: 1px solid var(--border); border-radius: 14px; padding: 16px; break-inside: avoid; }
.card.featured { border: 2px solid var(--ink); box-shadow: 5px 5px 0 var(--teal); margin-right: 5px; }
.card.wide { margin-top: 10px; break-inside: auto; }
.card h3 + * { margin-top: 10px; }
.principle header { display: grid; grid-template-columns: 28px 1fr auto; grid-template-areas: 'letter title status' '. question question'; gap: 2px 10px; align-items: center; margin-bottom: 10px; }
.principle header > div { display: contents; }
.principle header .letter { grid-area: letter; }
.principle header h3 { grid-area: title; }
.principle header .status { grid-area: status; }
.principle header .question { grid-area: question; }
.letter { width: 28px; height: 28px; border-radius: 50%; background: var(--teal); color: var(--white); display: grid; place-items: center; font-family: var(--display); font-weight: 600; font-size: 12pt; }
.question { font-size: 8pt; color: var(--text-3); }
.status { font: 700 7pt var(--mono-font); border-radius: 6px; padding: 3px 8px; white-space: nowrap; }
.status.pass { background: var(--teal-soft); color: var(--teal-hover); }
.status.pass::before { content: '✓ '; }
.status.fail { background: var(--critical-bg); color: var(--critical-fg); }
.summary { margin-bottom: 6px; }
.summary-n { margin-bottom: 6px; font: 500 7.5pt var(--mono-font); color: var(--text-3); }
.issues, .checks, .phase ul { list-style: none; margin: 0; padding: 0; }
.issues li { display: grid; grid-template-columns: 64px 1fr auto; gap: 10px; align-items: start; padding: 6px 0; border-top: 1px solid var(--divider); font-size: 8.5pt; line-height: 13pt; }
.issues code { line-height: 13pt; }
.issues code { color: var(--text-3); }
.checks li { padding: 3px 0 3px 18px; position: relative; font-size: 8.5pt; }
.checks li::before { content: '✓'; position: absolute; left: 0; color: var(--teal); font-weight: 700; }
.more { font-size: 8pt; color: var(--text-3); margin-top: 8px; }

.badge { display: inline-flex; align-items: center; justify-content: center; gap: 4px; height: 13pt; min-width: 64px; padding: 0.75px 7px 0; font-size: 7pt; font-weight: 700; line-height: 1; border-radius: 6px; white-space: nowrap; vertical-align: middle; }
.badge .shape { margin: 0; line-height: 1; }
.sev-critical { background: var(--critical-bg); color: var(--critical-fg); }
.sev-high { background: var(--high-bg); color: var(--high-fg); }
.sev-medium { background: var(--medium-bg); color: var(--medium-fg); }
.sev-low { background: var(--low-bg); color: var(--low-fg); }

.chart { margin-top: 18px; }
.chart h2 { margin: 0; }
.chart-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; }
.legend { list-style: none; display: flex; gap: 12px; margin: 0; padding: 0; font-size: 8pt; }
.legend li { display: flex; align-items: center; }
.bar-row, .meter-row { display: grid; grid-template-columns: 1.1in 1fr 28px; gap: 10px; align-items: center; padding: 6px 0; }
.bar-name { font-weight: 700; font-size: 8.5pt; }
.bar-n { text-align: right; font: 700 9pt var(--mono-font); }
/* Rounded throughout: the track's corner radius is the segments' radius plus its 2px padding, so the curves nest. */
.track { display: flex; gap: 2px; height: 20px; padding: 2px; background: var(--page); border: 1px solid var(--divider); border-radius: 7px; overflow: hidden; }
/* Pale severity fill with a dark edge in the matching foreground color. */
.seg, .swatch { box-shadow: inset 0 0 0 1.5px currentColor; }
.seg { height: 100%; border-radius: 5px; display: grid; place-items: center; overflow: hidden; font: 7pt system-ui, -apple-system, sans-serif; }
.bar-desc { grid-column: 2 / -1; margin-top: -7px; font-size: 7.5pt; color: var(--text-3); }
.bar-desc .shape { margin-right: 2px; }
.seg.meter { background: var(--teal); box-shadow: none; }
.none { font-size: 7.5pt; color: var(--teal); padding: 2px 8px; align-self: center; }

.phases { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
.phase h3 { font-size: 11.5pt; margin-bottom: 8px; }
.phase-n { font: 500 7pt var(--mono-font); color: var(--text-3); margin: -4px 0 6px; }
.phase li { font-size: 8pt; padding: 3px 0 3px 12px; position: relative; border-top: 1px solid var(--divider); }
.phase li::before { content: '–'; position: absolute; left: 0; color: var(--teal); }

.page-break { break-before: page; }
.ref-intro { font-size: 8.5pt; color: var(--text-2); margin: -4px 0 8px; }
.ref { padding: 12px 16px; }
.ref h3 { display: flex; align-items: center; gap: 6px; font-size: 11.5pt; }
.ref table { font-size: 8pt; table-layout: fixed; }
.ref th:nth-child(1) { width: 34%; } .ref th:nth-child(2) { width: 7%; } .ref th:nth-child(4) { width: 18%; }
.ref td { padding: 4px 6px; }
/* Result and severity cells sit centered in the row, not at the top of a wrapped row. */
.ref td:nth-child(4), td:has(> .badge) { vertical-align: middle; }
.ref .badge { min-width: 0; margin-right: 4px; }
.ref-n { font-size: 7.5pt; color: var(--text-3); white-space: nowrap; }
.result { display: inline-block; font-size: 7pt; font-weight: 700; border-radius: 6px; padding: 1px 6px; margin-right: 4px; border: 1px solid transparent; }
.result-pass { background: var(--teal-soft); color: var(--teal-hover); border-color: var(--teal); }
.result-na { color: var(--ink); border-color: var(--border); }
.result-platform-na { color: var(--ink); border: 1px dashed var(--border); }
.result-not-verified { color: var(--text-3); font-weight: 400; padding-left: 0; }
.result-blocked { color: var(--ink); border: 1px dashed var(--ink); }
.result-fail { color: var(--critical-fg); border-color: var(--critical-fg); }
.ref .ref-n { white-space: normal; }
/* Result tags wrap in a narrow column: keep space between them across and down. */
.result-tags { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 6px; }
.result-tags .result, .result-tags .badge { margin: 0; }
/* .card.keep outranks .card.wide's break-inside: auto, so a wide card marked keep never splits. */
.keep, .card.keep { break-inside: avoid; }
h2 { break-after: avoid; }
.takeaway { margin-top: 12px; padding: 10px 16px; border-left: 4px solid var(--teal); background: var(--teal-soft); border-radius: 0 10px 10px 0; font-family: var(--display); font-size: 12pt; line-height: 1.35; }
.takeaway .eyebrow { display: block; color: var(--teal-hover); }
.cover-grid { display: grid; grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr); align-items: start; gap: 10px; margin-top: 16px; }
.cover-grid h2 { font-size: 14pt; margin: 0 0 10px; }
.cover-grid .chart { margin-top: 0; display: flex; flex-direction: column; }
.cover-grid .chart .legend { margin-top: auto; padding-top: 10px; }
.cover-grid .chart-head { margin-bottom: 4px; }
.cover-grid .bar-row { grid-template-columns: 0.95in 1fr 22px; }
.cover-grid .legend { flex-wrap: wrap; }
.priorities ol { list-style: none; margin: 0; padding: 0; counter-reset: pri; }
.priorities li { display: grid; grid-template-columns: 64px 1fr; gap: 10px; padding: 6px 0; border-top: 1px solid var(--divider); align-items: start; }
.priorities li:first-child, .issues li:first-child { border-top: 0; padding-top: 0; }
.p-title { font-weight: 700; font-size: 8.5pt; line-height: 13pt; }
.p-meta { font: 400 6.5pt var(--mono-font); color: var(--text-3); margin-top: 2px; }
table { width: 100%; border-collapse: collapse; font-size: 8.5pt; }
th { text-align: left; font: 500 6.5pt var(--mono-font); text-transform: uppercase; letter-spacing: 0.06em; color: var(--text-3); background: var(--page); padding: 5px 6px; border-bottom: 1.5px solid var(--ink); }
td { padding: 6px; border-bottom: 1px solid var(--divider); vertical-align: top; }
tr { break-inside: avoid; }
/* A long "Fails on" list may continue on the next page rather than leave a gap. */
.crit tr { break-inside: auto; }
.num { text-align: right; }
td.num { font-family: var(--mono-font); font-size: 8pt; }
tr.total td { font-weight: 700; border-bottom: 0; }
td.pages { font-family: var(--mono-font); font-size: 7pt; color: var(--text-3); }

.detail-h { margin: 18px 0 8px; font-size: 14pt; break-after: avoid; }
.conf-callout { margin: 8px 0 10px; padding: 8px 12px; border-left: 4px solid var(--teal); background: var(--teal-soft); border-radius: 0 8px 8px 0; font-size: 8.5pt; }
.conf-callout + table { margin-top: 0; }
.sev-guide { margin-top: 8px; align-items: start; }
.sev-guide td, .sev-guide th[scope="row"] { font-size: 8pt; }
.sev-guide th[scope="row"] { font-family: var(--body); text-transform: none; letter-spacing: 0; color: var(--ink); background: none; font-weight: 700; white-space: nowrap; padding: 6px 10px 6px 6px; border-bottom: 1px solid var(--divider); vertical-align: top; }
.finding { background: var(--white); border: 1px solid var(--border); border-radius: 14px; padding: 16px; margin-bottom: 8px; break-inside: avoid; }
.finding header { display: flex; gap: 10px; align-items: center; margin-bottom: 10px; }
.finding h4 { margin: 0; font-size: 10pt; font-weight: 700; }
.fid { font-weight: 700; color: var(--ink); white-space: nowrap; }
.finding dl { display: grid; grid-template-columns: 1.05in 1fr; gap: 4px 10px; margin: 0; font-size: 8.5pt; }
.finding dt { font: 500 6.5pt var(--mono-font); color: var(--text-3); text-transform: uppercase; letter-spacing: 0.06em; padding-top: 2px; }
.finding dd { margin: 0; }
.finding dd ul { margin: 0; padding-left: 16px; }
.finding dd li + li { margin-top: 6px; }
.statement { grid-column: 1 / -1; font-size: 8.5pt; line-height: 1.45; color: var(--text-2); border-top: 1px solid var(--divider); padding-top: 10px; }
.statement p + p { margin-top: 6px; }
.disclosure { font-weight: 700; color: var(--ink); }
.score-note + .score-note { margin-top: 4px; }
.priorities .lead { margin: -4px 0 8px; }
main > .pour { margin: 0 0 12px; }
.info { margin-top: 14px; font-size: 8.5pt; }
.info caption { caption-side: top; text-align: left; font-weight: 700; font-size: 9.5pt; padding-bottom: 6px; }
.info th[scope="row"] { width: 1.9in; font-family: var(--body); text-transform: none; letter-spacing: 0; font-size: 8.5pt; color: var(--ink); background: none; border-bottom: 1px solid var(--divider); vertical-align: top; }
.info ul { margin: 0; padding-left: 14px; }
/* A long scope list (dozens of pages) may run onto the next page instead of leaving its caption stranded. */
.info tr { break-inside: auto; }
.info caption { break-after: avoid; }
.info tbody tr:first-child { break-before: avoid; break-inside: avoid; }
.signoff { break-inside: avoid; }
.prepared { margin: 14px 0 4px; font-weight: 700; }
.signoff th[scope="row"] { width: 1.6in; }
.retest { break-inside: avoid; }
.retest-text { font-size: 9.5pt; margin-bottom: 4px; }
.retest td:first-child { width: 0.9in; }
.retest td:last-child { width: 2.2in; }
footer { margin-top: 20px; padding-top: 10px; border-top: 1px solid var(--divider); }
`;

// ---------- PDF ----------

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  ];
  const pw = join(homedir(), 'Library/Caches/ms-playwright');
  if (existsSync(pw)) for (const d of readdirSync(pw).filter((d) => d.startsWith('chromium-')).sort().reverse()) {
    candidates.push(join(pw, d, 'chrome-mac/Chromium.app/Contents/MacOS/Chromium'), join(pw, d, 'chrome-mac-arm64/Chromium.app/Contents/MacOS/Chromium'));
  }
  return candidates.find((c) => c && existsSync(c));
}

// Shared with the other client PDFs (assets/pdf/sprint-plan.mjs): same stylesheet, badges and PDF step.
export { CSS, SEVERITIES, SEV_RANK, esc, badge, shape, plural, fmtDate, listText };

/** A Python that can import pikepdf, for the PDF/UA-1 fix-up, or undefined (with a warning). */
export function findPdfUaPython() {
  const here = fileURLToPath(new URL('.', import.meta.url));
  const python = [process.env.PDFUA_PYTHON, join(here, '../.venv/bin/python'), join(homedir(), '.claude/skills/a11y-report-pdf/.venv/bin/python'), 'python3'].find((p) => {
    if (!p) return false;
    try { execFileSync(p, ['-c', 'import pikepdf'], { stdio: 'ignore' }); return true; } catch { return false; }
  });
  if (!python) {
    console.warn('Warning: pikepdf not found, so the PDF is tagged but NOT PDF/UA conformant.\n' +
      `  Fix: python3 -m venv ${join(here, '../.venv')} && ${join(here, '../.venv/bin/pip')} install pikepdf`);
  }
  return python;
}

/** Write the HTML, print it to `pdf` with headless Chrome, and apply the PDF/UA fix-up. */
export function printPdf(html, pdf, { chrome = findChrome(), python, keepHtml = false } = {}) {
  const here = fileURLToPath(new URL('.', import.meta.url));
  const htmlPath = pdf.replace(/\.pdf$/i, '') + '.html';
  writeFileSync(htmlPath, html);
  if (!chrome) { console.error(`No Chrome/Chromium found. Set CHROME_PATH. HTML written to ${htmlPath}`); process.exit(2); }
  execFileSync(chrome, [
    '--headless=new', '--disable-gpu', '--no-pdf-header-footer', '--export-tagged-pdf', '--generate-pdf-document-outline',
    '--virtual-time-budget=15000', `--print-to-pdf=${pdf}`, pathToFileURL(htmlPath).href,
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  // Chrome's tagged PDF still misses a few PDF/UA-1 requirements; pdfua_fix.py (pikepdf) closes them.
  const links = Object.fromEntries([...html.matchAll(/<a href="([^"]+)">([^<]+)<\/a>/g)].map((m) => [m[1].replace(/&amp;/g, '&'), m[2]]));
  const linksPath = pdf.replace(/\.pdf$/i, '') + '.links.json';
  const decode = (t) => t.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
  const headings = [...html.matchAll(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/g)].map((m) => decode(m[1]));
  writeFileSync(linksPath, JSON.stringify({ links, headings }));
  if (python) console.log(execFileSync(python, [join(here, 'pdfua_fix.py'), pdf, linksPath], { encoding: 'utf8' }).trim());
  unlinkSync(linksPath);
  console.log(`PDF: ${pdf}${keepHtml ? `\nHTML: ${htmlPath}` : ''}`);
  if (!keepHtml) unlinkSync(htmlPath);
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
const args = process.argv.slice(2);
const input = isMain ? args.find((a) => !a.startsWith('--')) : '';
if (isMain) main();

function main() {
if (!input) { console.error('Usage: node render.mjs <report.json> [out.pdf] [--html]'); process.exit(1); }
const out = resolve(args.filter((a) => !a.startsWith('--'))[1] ?? input.replace(/\.json$/i, '') + '.pdf');
const data = JSON.parse(readFileSync(input, 'utf8'));
const detailsOut = detailsPdfPath(out);
const opts = { chrome: findChrome(), python: findPdfUaPython(), keepHtml: args.includes('--html') };
printPdf(render(data, 'summary'), out, opts);
printPdf(render(data, 'details'), detailsOut, opts);
}
