# Accessibility Assessment — AllScreens Accessibility

- **Generated:** 2026-12-15T19:34:18.515Z
- **Platform:** web
- **Target WCAG level:** AA
- **Overall score:** 84/100 (100 − 10 per critical, 5 per high, 2 per medium, 0.5 per low unique issue)

## Summary

| Severity | Unique issues |
| --- | --- |
| 🔴 Critical | 0 |
| 🟠 High | 2 |
| 🟡 Medium | 3 |
| 🟢 Low | 0 |

7 findings logged. The score starts at 100 and subtracts 10 for each critical issue, 5 for each high, 2 for each medium and 0.5 for each low. Each unique issue counts once, at its worst severity, however many pages or tools reported it. It can't go below 0. Excluded items and blocked screens weren't tested, so they add no issues and don't change the score; they're listed as untested.

### How severity is decided

WCAG has no severity scale, it only says pass or fail. A criterion fails if it has any finding, whatever the severity. Severity sets the order to fix things in and how much each finding lowers the score. This is up to the engineer's judgement.

| Severity | Means |
| --- | --- |
| Critical | Blocks the task: someone can't finish it at all (ex: font scaling turned off app-wide). |
| High | A major barrier that's hard to work around (ex: a button with no name, a field with no label). |
| Medium | A real problem with a workaround (ex: a button that doesn't announce its role). |
| Low | Minor friction (ex: header text not marked as a heading). |

| Finding from | How its severity is set |
| --- | --- |
| axe (web) | axe's own impact rating: critical → Critical, serious → High, moderate → Medium, minor → Low. |
| Lighthouse (web) | A fixed severity for each Lighthouse audit, set by the toolkit. |
| Manual testing | The severity the engineer chose. |

| WCAG Level | Passing |
| --- | --- |
| A | 92% |
| AA | 87% |
| AAA | not assessed |

## Accessibility Scorecard

| Category | Score | Priority | Findings |
| --- | --- | --- | --- |
| Semantics | 55% | 🟠 High | 3 |
| Layout & Zoom | 70% | 🟡 Medium | 2 |
| Contrast | 85% | 🟠 High | 1 |
| Content | 85% | 🟠 High | 1 |

## WCAG AA conformance: doesn't conform yet

WCAG conformance is all or nothing. To conform to Level AA, every applicable Level A and AA criterion must pass. There is no partial pass. Criteria that are not applicable count as met. So far 39 of 45 applicable criteria passed under the stated conditions; 6 failed.

The accessibility score is not a pass mark. It measures how many issues remain, weighted by severity, so it can be 0 when a few shared fixes would clear most failures, or in the 90s while one failure still blocks conformance.


## Findings

### 🟠 <html> element must have a lang attribute

- **Rule:** `axe:html-has-lang`
- **Severity:** High
- **WCAG:** 3.1.1 Language of Page (A)
- **Element:** unknown (`html`)
- **Platforms:** Web
- **Source:** axe
- **Description:** Ensure every HTML document has a lang attribute
- **Remediation:** Set the site's language to English (US) in Webflow so every page's <html> element has lang="en-US". Re-check all three pages after publishing.
- **Page:** https://allscreensaccessibility.com/

### 🟠 Hover state on buttons, #005A52 over #00756A

- **Rule:** `manual:contrast`
- **Severity:** High
- **WCAG:** 1.4.3 Contrast (Minimum) (AA), 1.4.11 Non-text Contrast (AA)
- **Element:** unknown (`/`)
- **Platforms:** Web
- **Source:** manual
- **Description:** Hover state on buttons, #005A52 over #00756A
- **Remediation:** Change the hover style so text and background contrast at least 4.5:1, for example white text on #005A52 (8.1:1) or white on #00756A (5.6:1).
- **Page:** /

### 🟠 Language is missing

- **Rule:** `manual:language`
- **Severity:** High
- **WCAG:** 3.1.1 Language of Page (A)
- **Element:** unknown (`App-wide`)
- **Platforms:** Web
- **Source:** manual
- **Description:** Language is missing
- **Remediation:** Set the site's language to English (US) in Webflow so every page's <html> element has lang="en-US". Re-check all three pages after publishing.
- **Page:** App-wide

### 🟡 Skip link doesn't move focus

- **Rule:** `kb-skip-link-broken`
- **Severity:** Medium
- **WCAG:** 2.4.1 Bypass Blocks (A)
- **Platforms:** Web
- **Source:** Keyboard test (automated)
- **Description:** “Skip to main content” is there, but after activating it the next Tab didn't land in its target, so keyboard users still have to Tab through everything before it.
- **Remediation:** Point the link at the main content's id and make the target focusable (tabindex="-1" on <main>), or move focus to it in script.
- **Page:** https://allscreensaccessibility.com/

### 🟡 `<html>` element does not have a `[lang]` attribute

- **Rule:** `lighthouse:html-has-lang`
- **Severity:** Medium
- **WCAG:** 3.1.1 Language of Page (A)
- **Element:** unknown (`html.w-mod-js`)
- **Platforms:** Web
- **Source:** lighthouse
- **Description:** If a page doesn't specify a `lang` attribute, a screen reader assumes that the page is in the default language that the user chose when setting up the screen reader. If the page isn't actually in the default language, then the screen reader might not announce the page's text correctly. [Learn more about the `lang` attribute](https://dequeuniversity.com/rules/axe/4.12/html-has-lang).
- **Remediation:** Set the site's language to English (US) in Webflow so every page's <html> element has lang="en-US". Re-check all three pages after publishing.

### 🟡 'Built for' section overflows

- **Rule:** `manual:resize-text`
- **Severity:** Medium
- **WCAG:** 1.4.4 Resize Text (AA)
- **Element:** unknown (`/`)
- **Platforms:** Web
- **Source:** manual
- **Description:** 'Built for' section overflows
- **Remediation:** Let the 'Built for' section's containers grow with their content: remove fixed heights and overflow: hidden, and use min-height or auto so text wraps instead of clipping.
- **Page:** /

### 🟡 'Built for' section overflows

- **Rule:** `manual:text-spacing`
- **Severity:** Medium
- **WCAG:** 1.4.12 Text Spacing (AA)
- **Element:** unknown (`/`)
- **Platforms:** Web
- **Source:** manual
- **Description:** 'Built for' section overflows
- **Remediation:** Same fix as the 200% zoom issue: remove fixed heights and overflow: hidden on the 'Built for' containers so they grow with the text.
- **Page:** /


## WCAG 2.2 criteria coverage

Target level **AA**: 55 of 86 success criteria in scope (31 higher-level criteria not assessed).

### By level

Each criterion counted once across platforms: it fails if it fails on any platform, and passes once every platform it applies to passes.

| Level | Passed under stated conditions | Failed | Not applicable | Not applicable (web only) | Untested | Blocked | Criteria |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| A | 22 | 2 | 7 | 0 | 0 | 0 | 31 |
| AA | 17 | 4 | 3 | 0 | 0 | 0 | 24 |

WCAG conformance is all or nothing. To conform to Level AA, every applicable Level A and AA criterion must pass. There is no partial pass. Criteria that are not applicable count as met. So far 39 of 45 applicable criteria passed under the stated conditions; 6 failed.

### By platform

| Status | Website |
| --- | --- |
| ❌ Failed | 6 |
| ✅ Passed under stated conditions | 39 |
| ➖ Not applicable: no such content | 10 |
| ➖ Not applicable: app only | 0 |
| ⊘ Blocked | 0 |
| ⬜ Untested (scan found nothing) | 0 |
| ⬜ Untested | 0 |

> Reports use five statuses. **Passed under stated conditions**: every check for the criterion was tested and none failed, under the conditions in the report. **Failed**: a finding maps to it. **Untested**: not every check has been done; *scan found nothing* means an automated check covers it and found nothing, which still needs manual confirmation. **Blocked**: the only checks left are on screens testers couldn't reach. **Not applicable**, with the reason: *no such content* means the app has nothing the criterion covers (ex: no audio or video); *web only* means it doesn't apply to native apps (ex: Bypass Blocks). **Not reviewed** next to a failure counts screens where the scan found the issue but no tester has tested the rest of that screen yet.

### Perceivable

| Criterion | Level | Website | Notes |
| --- | --- | --- | --- |
| 1.1.1 Non-text Content | A | ✅ Passed under stated conditions |  |
| 1.2.1 Audio-only and Video-only (Prerecorded) | A | ➖ Not applicable: no such content (No audio/video) |  |
| 1.2.2 Captions (Prerecorded) | A | ➖ Not applicable: no such content (No audio/video) |  |
| 1.2.3 Audio Description or Media Alternative (Prerecorded) | A | ➖ Not applicable: no such content (No audio/video) |  |
| 1.2.4 Captions (Live) | AA | ➖ Not applicable: no such content (No audio/video) |  |
| 1.2.5 Audio Description (Prerecorded) | AA | ➖ Not applicable: no such content (No audio/video) |  |
| 1.3.1 Info and Relationships | A | ✅ Passed under stated conditions |  |
| 1.3.2 Meaningful Sequence | A | ✅ Passed under stated conditions |  |
| 1.3.3 Sensory Characteristics | A | ✅ Passed under stated conditions |  |
| 1.3.4 Orientation | AA | ✅ Passed under stated conditions |  |
| 1.3.5 Identify Input Purpose | AA | ✅ Passed under stated conditions |  |
| 1.4.1 Use of Color | A | ✅ Passed under stated conditions |  |
| 1.4.2 Audio Control | A | ➖ Not applicable: no such content (No audio/video) |  |
| 1.4.3 Contrast (Minimum) | AA | ❌ Failed (1) |  |
| 1.4.4 Resize Text | AA | ❌ Failed (1) |  |
| 1.4.5 Images of Text | AA | ✅ Passed under stated conditions |  |
| 1.4.10 Reflow | AA | ✅ Passed under stated conditions |  |
| 1.4.11 Non-text Contrast | AA | ❌ Failed (1) |  |
| 1.4.12 Text Spacing | AA | ❌ Failed (1) |  |
| 1.4.13 Content on Hover or Focus | AA | ✅ Passed under stated conditions |  |

### Operable

| Criterion | Level | Website | Notes |
| --- | --- | --- | --- |
| 2.1.1 Keyboard | A | ✅ Passed under stated conditions |  |
| 2.1.2 No Keyboard Trap | A | ✅ Passed under stated conditions |  |
| 2.1.4 Character Key Shortcuts | A | ✅ Passed under stated conditions |  |
| 2.2.1 Timing Adjustable | A | ➖ Not applicable: no such content (Marked not applicable by testers) |  |
| 2.2.2 Pause, Stop, Hide | A | ➖ Not applicable: no such content (No animation) |  |
| 2.3.1 Three Flashes or Below Threshold | A | ✅ Passed under stated conditions |  |
| 2.4.1 Bypass Blocks | A | ❌ Failed (1) |  |
| 2.4.2 Page Titled | A | ✅ Passed under stated conditions |  |
| 2.4.3 Focus Order | A | ✅ Passed under stated conditions |  |
| 2.4.4 Link Purpose (In Context) | A | ✅ Passed under stated conditions |  |
| 2.4.5 Multiple Ways | AA | ✅ Passed under stated conditions |  |
| 2.4.6 Headings and Labels | AA | ✅ Passed under stated conditions |  |
| 2.4.7 Focus Visible | AA | ✅ Passed under stated conditions |  |
| 2.4.11 Focus Not Obscured (Minimum) | AA | ✅ Passed under stated conditions |  |
| 2.5.1 Pointer Gestures | A | ✅ Passed under stated conditions |  |
| 2.5.2 Pointer Cancellation | A | ✅ Passed under stated conditions |  |
| 2.5.3 Label in Name | A | ✅ Passed under stated conditions |  |
| 2.5.4 Motion Actuation | A | ➖ Not applicable: no such content (Marked not applicable by testers) |  |
| 2.5.7 Dragging Movements | AA | ✅ Passed under stated conditions |  |
| 2.5.8 Target Size (Minimum) | AA | ✅ Passed under stated conditions |  |

### Understandable

| Criterion | Level | Website | Notes |
| --- | --- | --- | --- |
| 3.1.1 Language of Page | A | ❌ Failed (3) |  |
| 3.1.2 Language of Parts | AA | ➖ Not applicable: no such content (Marked not applicable by testers) |  |
| 3.2.1 On Focus | A | ✅ Passed under stated conditions |  |
| 3.2.2 On Input | A | ✅ Passed under stated conditions |  |
| 3.2.3 Consistent Navigation | AA | ✅ Passed under stated conditions |  |
| 3.2.4 Consistent Identification | AA | ✅ Passed under stated conditions |  |
| 3.2.6 Consistent Help | A | ✅ Passed under stated conditions |  |
| 3.3.1 Error Identification | A | ✅ Passed under stated conditions |  |
| 3.3.2 Labels or Instructions | A | ✅ Passed under stated conditions |  |
| 3.3.3 Error Suggestion | AA | ✅ Passed under stated conditions |  |
| 3.3.4 Error Prevention (Legal, Financial, Data) | AA | ✅ Passed under stated conditions |  |
| 3.3.7 Redundant Entry | A | ✅ Passed under stated conditions |  |
| 3.3.8 Accessible Authentication (Minimum) | AA | ✅ Passed under stated conditions |  |

### Robust

| Criterion | Level | Website | Notes |
| --- | --- | --- | --- |
| 4.1.2 Name, Role, Value | A | ✅ Passed under stated conditions |  |
| 4.1.3 Status Messages | AA | ✅ Passed under stated conditions |  |
