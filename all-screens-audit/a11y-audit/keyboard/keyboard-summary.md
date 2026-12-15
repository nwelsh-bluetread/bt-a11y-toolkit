# Keyboard test results — AllScreens Accessibility

1 page · 0 workflows · last run 2026-12-14 20:27 UTC

**6 passed · 0 failed · 3 not checked**

Automated keyboard checks (headless browser, no screen reader). A **Fail** is a lead to confirm on the checklist: mark the line Fail to keep it in the report, Pass/N/A to dismiss it. A **Pass** means the automated check found nothing; it doesn't replace testing by hand (whether the order makes sense, whether the focus indicator has enough contrast).

## By check

| Check | WCAG | Passed | Failed | Not checked |
| --- | --- | ---: | ---: | ---: |
| Visible focus indicator | 2.4.7 | 1 | 0 | 0 |
| Focus not hidden behind other content | 2.4.11 | 1 | 0 | 0 |
| Tab order follows the reading order | 2.4.3 | 1 | 0 | 0 |
| No keyboard trap | 2.1.2 | 1 | 0 | 0 |
| Every control reachable with Tab | 2.1.1 | 1 | 0 | 0 |
| Skip link or landmark to bypass repeated content | 2.4.1 | 1 | 0 | 0 |
| Enter/Space activate controls | 2.1.1 | 0 | 0 | 1 |
| Dialogs take focus when they open | 2.4.3 | 0 | 0 | 1 |
| Focus returns when a dialog closes | 2.4.3 | 0 | 0 | 1 |

## /

https://allscreensaccessibility.com/ · results: `a11y-audit/keyboard/results/page-allscreensaccessibility-com.json`

| Check | WCAG | Result | Details |
| --- | --- | --- | --- |
| Visible focus indicator | 2.4.7 | ✅ Pass | 3 of 3 stops look different when focused |
| Focus not hidden behind other content | 2.4.11 | ✅ Pass | None of 3 stops fully covered |
| Tab order follows the reading order | 2.4.3 | ✅ Pass | Never jumps back up the page; no positive tabindex |
| No keyboard trap | 2.1.2 | ✅ Pass | Tab left the page |
| Every control reachable with Tab | 2.1.1 | ✅ Pass | All interactive elements reached (3 stops) |
| Skip link or landmark to bypass repeated content | 2.4.1 | ✅ Pass | No skip link or main landmark, but only 3 controls on the page |
| Enter/Space activate controls | 2.1.1 | – Not checked | Only checked in workflows (the page run doesn't activate anything) |
| Dialogs take focus when they open | 2.4.3 | – Not checked | Only checked in workflows (the page run doesn't activate anything) |
| Focus returns when a dialog closes | 2.4.3 | – Not checked | Only checked in workflows (the page run doesn't activate anything) |
