# Accessibility Assessment — AllScreens Accessibility

- **Generated:** 2026-12-14T20:27:53.914Z
- **Platform:** web
- **Target WCAG level:** AA
- **Overall score:** 74/100 (100 − 10 per critical, 5 per high, 2 per medium, 0.5 per low finding)

## Summary

| Severity | Count |
| --- | --- |
| 🔴 Critical | 1 |
| 🟠 High | 2 |
| 🟡 Medium | 3 |
| 🟢 Low | 0 |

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
| Manual testing | The severity the engineer chose. |

| WCAG Level | Passing |
| --- | --- |
| A | 0% |
| AA | 25% |
| AAA | not assessed |

## Accessibility Scorecard

| Category | Score | Priority | Findings |
| --- | --- | --- | --- |
| Semantics | 70% | 🟠 High | 2 |
| Contrast | 85% | 🟠 High | 1 |
| Images/Icons | 85% | 🔴 Critical | 1 |
| Typography | 85% | 🟡 Medium | 1 |
| Navigation | 85% | 🟡 Medium | 1 |

## WCAG AA conformance: doesn't conform yet

WCAG conformance is all or nothing. To conform to Level AA, every applicable Level A and AA criterion must pass. There is no partial pass. Criteria that are not applicable count as met. So far 1 of 55 applicable criteria passed under the stated conditions; 3 failed and 51 untested.

The accessibility score is not a pass mark. It measures how many issues remain, weighted by severity, so it can be 0 when a few shared fixes would clear most failures, or in the 90s while one failure still blocks conformance.


## Findings

### 🔴 Images must have alternative text

- **Rule:** `axe:image-alt`
- **Severity:** Critical
- **WCAG:** 1.1.1 Non-text Content (A)
- **Element:** unknown (`.org-logo > img`)
- **Platforms:** Web
- **Source:** axe
- **Description:** Ensure <img> elements have alternative text or a role of none or presentation
- **Remediation:** https://dequeuniversity.com/rules/axe/4.14/image-alt?application=playwright
- **Page:** https://allscreensaccessibility.com/

### 🟠 Elements must meet minimum color contrast ratio thresholds

- **Rule:** `axe:color-contrast`
- **Severity:** High
- **WCAG:** 1.4.3 Contrast (Minimum) (AA)
- **Element:** unknown (`.eun-marker-container-value > a`)
- **Platforms:** Web
- **Source:** axe
- **Description:** Ensure the contrast between foreground and background colors meets WCAG 2 AA minimum contrast ratio thresholds
- **Remediation:** https://dequeuniversity.com/rules/axe/4.14/color-contrast?application=playwright
- **Page:** https://allscreensaccessibility.com/

### 🟠 <html> element must have a lang attribute

- **Rule:** `axe:html-has-lang`
- **Severity:** High
- **WCAG:** 3.1.1 Language of Page (A)
- **Element:** unknown (`html`)
- **Platforms:** Web
- **Source:** axe
- **Description:** Ensure every HTML document has a lang attribute
- **Remediation:** https://dequeuniversity.com/rules/axe/4.14/html-has-lang?application=playwright
- **Page:** https://allscreensaccessibility.com/

### 🟡 Document should have one main landmark

- **Rule:** `axe:landmark-one-main`
- **Severity:** Medium
- **WCAG:** 
- **Element:** unknown (`html`)
- **Platforms:** Web
- **Source:** axe
- **Description:** Ensure the document has a main landmark
- **Remediation:** https://dequeuniversity.com/rules/axe/4.14/landmark-one-main?application=playwright
- **Page:** https://allscreensaccessibility.com/

### 🟡 Page should contain a level-one heading

- **Rule:** `axe:page-has-heading-one`
- **Severity:** Medium
- **WCAG:** 
- **Element:** unknown (`html`)
- **Platforms:** Web
- **Source:** axe
- **Description:** Ensure that the page, or at least one of its frames contains a level-one heading
- **Remediation:** https://dequeuniversity.com/rules/axe/4.14/page-has-heading-one?application=playwright
- **Page:** https://allscreensaccessibility.com/

### 🟡 All page content should be contained by landmarks

- **Rule:** `axe:region`
- **Severity:** Medium
- **WCAG:** 
- **Element:** unknown (`.container`)
- **Platforms:** Web
- **Source:** axe
- **Description:** Ensure all page content is contained by landmarks
- **Remediation:** https://dequeuniversity.com/rules/axe/4.14/region?application=playwright
- **Page:** https://allscreensaccessibility.com/


## WCAG 2.2 criteria coverage

Target level **AA**: 55 of 86 success criteria in scope (31 higher-level criteria not assessed).

### By level

Each criterion counted once across platforms: it fails if it fails on any platform, and passes once every platform it applies to passes.

| Level | Passed under stated conditions | Failed | Not applicable | Not applicable (web only) | Untested | Blocked | Criteria |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| A | 0 | 2 | 0 | 0 | 29 | 0 | 31 |
| AA | 1 | 1 | 0 | 0 | 22 | 0 | 24 |

WCAG conformance is all or nothing. To conform to Level AA, every applicable Level A and AA criterion must pass. There is no partial pass. Criteria that are not applicable count as met. So far 1 of 55 applicable criteria passed under the stated conditions; 3 failed and 51 untested.

### By platform

| Status | Website |
| --- | --- |
| ❌ Failed | 3 |
| ✅ Passed under stated conditions | 1 |
| ➖ Not applicable: no such content | 0 |
| ➖ Not applicable: app only | 0 |
| ⊘ Blocked | 0 |
| ⬜ Untested (scan found nothing) | 23 |
| ⬜ Untested | 28 |

> Reports use five statuses. **Passed under stated conditions**: every check for the criterion was tested and none failed, under the conditions in the report. **Failed**: a finding maps to it. **Untested**: not every check has been done; *scan found nothing* means an automated check covers it and found nothing, which still needs manual confirmation. **Blocked**: the only checks left are on screens testers couldn't reach. **Not applicable**, with the reason: *no such content* means the app has nothing the criterion covers (ex: no audio or video); *web only* means it doesn't apply to native apps (ex: Bypass Blocks). **Not reviewed** next to a failure counts screens where the scan found the issue but no tester has tested the rest of that screen yet.

### Perceivable

| Criterion | Level | Website | Notes |
| --- | --- | --- | --- |
| 1.1.1 Non-text Content | A | ❌ Failed (1) |  |
| 1.2.1 Audio-only and Video-only (Prerecorded) | A | ⬜ Untested |  |
| 1.2.2 Captions (Prerecorded) | A | ⬜ Untested (scan found nothing) |  |
| 1.2.3 Audio Description or Media Alternative (Prerecorded) | A | ⬜ Untested |  |
| 1.2.4 Captions (Live) | AA | ⬜ Untested |  |
| 1.2.5 Audio Description (Prerecorded) | AA | ⬜ Untested |  |
| 1.3.1 Info and Relationships | A | ⬜ Untested (scan found nothing) |  |
| 1.3.2 Meaningful Sequence | A | ⬜ Untested |  |
| 1.3.3 Sensory Characteristics | A | ⬜ Untested |  |
| 1.3.4 Orientation | AA | ⬜ Untested (scan found nothing) |  |
| 1.3.5 Identify Input Purpose | AA | ⬜ Untested (scan found nothing) |  |
| 1.4.1 Use of Color | A | ⬜ Untested (scan found nothing) |  |
| 1.4.2 Audio Control | A | ⬜ Untested (scan found nothing) |  |
| 1.4.3 Contrast (Minimum) | AA | ❌ Failed (1) · 1 not reviewed |  |
| 1.4.4 Resize Text | AA | ⬜ Untested (scan found nothing) |  |
| 1.4.5 Images of Text | AA | ⬜ Untested |  |
| 1.4.10 Reflow | AA | ⬜ Untested |  |
| 1.4.11 Non-text Contrast | AA | ✅ Passed under stated conditions |  |
| 1.4.12 Text Spacing | AA | ⬜ Untested (scan found nothing) |  |
| 1.4.13 Content on Hover or Focus | AA | ⬜ Untested |  |

### Operable

| Criterion | Level | Website | Notes |
| --- | --- | --- | --- |
| 2.1.1 Keyboard | A | ⬜ Untested (scan found nothing) |  |
| 2.1.2 No Keyboard Trap | A | ⬜ Untested (scan found nothing) |  |
| 2.1.4 Character Key Shortcuts | A | ⬜ Untested |  |
| 2.2.1 Timing Adjustable | A | ⬜ Untested (scan found nothing) |  |
| 2.2.2 Pause, Stop, Hide | A | ⬜ Untested (scan found nothing) |  |
| 2.3.1 Three Flashes or Below Threshold | A | ⬜ Untested |  |
| 2.4.1 Bypass Blocks | A | ⬜ Untested (scan found nothing) |  |
| 2.4.2 Page Titled | A | ⬜ Untested (scan found nothing) |  |
| 2.4.3 Focus Order | A | ⬜ Untested (scan found nothing) |  |
| 2.4.4 Link Purpose (In Context) | A | ⬜ Untested (scan found nothing) |  |
| 2.4.5 Multiple Ways | AA | ⬜ Untested |  |
| 2.4.6 Headings and Labels | AA | ⬜ Untested |  |
| 2.4.7 Focus Visible | AA | ⬜ Untested (scan found nothing) |  |
| 2.4.11 Focus Not Obscured (Minimum) | AA | ⬜ Untested (scan found nothing) |  |
| 2.5.1 Pointer Gestures | A | ⬜ Untested |  |
| 2.5.2 Pointer Cancellation | A | ⬜ Untested |  |
| 2.5.3 Label in Name | A | ⬜ Untested (scan found nothing) |  |
| 2.5.4 Motion Actuation | A | ⬜ Untested |  |
| 2.5.7 Dragging Movements | AA | ⬜ Untested |  |
| 2.5.8 Target Size (Minimum) | AA | ⬜ Untested (scan found nothing) |  |

### Understandable

| Criterion | Level | Website | Notes |
| --- | --- | --- | --- |
| 3.1.1 Language of Page | A | ❌ Failed (1) |  |
| 3.1.2 Language of Parts | AA | ⬜ Untested (scan found nothing) |  |
| 3.2.1 On Focus | A | ⬜ Untested |  |
| 3.2.2 On Input | A | ⬜ Untested |  |
| 3.2.3 Consistent Navigation | AA | ⬜ Untested |  |
| 3.2.4 Consistent Identification | AA | ⬜ Untested |  |
| 3.2.6 Consistent Help | A | ⬜ Untested |  |
| 3.3.1 Error Identification | A | ⬜ Untested |  |
| 3.3.2 Labels or Instructions | A | ⬜ Untested (scan found nothing) |  |
| 3.3.3 Error Suggestion | AA | ⬜ Untested |  |
| 3.3.4 Error Prevention (Legal, Financial, Data) | AA | ⬜ Untested |  |
| 3.3.7 Redundant Entry | A | ⬜ Untested |  |
| 3.3.8 Accessible Authentication (Minimum) | AA | ⬜ Untested |  |

### Robust

| Criterion | Level | Website | Notes |
| --- | --- | --- | --- |
| 4.1.2 Name, Role, Value | A | ⬜ Untested (scan found nothing) |  |
| 4.1.3 Status Messages | AA | ⬜ Untested |  |
