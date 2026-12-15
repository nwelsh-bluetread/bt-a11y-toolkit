# Automated scan details — AllScreens Accessibility

Everything the automated scans found, by screen. The checklist shows a one-line summary of each; the full list is also in report.md.

## /

### Critical · Images must have alternative text

- **WCAG:** 1.1.1 Non-text Content (A)
- **Where:**
  - .org-logo > img
- **Why it matters:** Ensure <img> elements have alternative text or a role of none or presentation
- **Fix:** https://dequeuniversity.com/rules/axe/4.14/image-alt?application=playwright
- **Source:** axe · `axe:image-alt`

### High · Elements must meet minimum color contrast ratio thresholds

- **WCAG:** 1.4.3 Contrast (Minimum) (AA)
- **Where:**
  - .eun-marker-container-value > a
- **Why it matters:** Ensure the contrast between foreground and background colors meets WCAG 2 AA minimum contrast ratio thresholds
- **Fix:** https://dequeuniversity.com/rules/axe/4.14/color-contrast?application=playwright
- **Source:** axe · `axe:color-contrast`

### High · <html> element must have a lang attribute

- **WCAG:** 3.1.1 Language of Page (A)
- **Where:**
  - html
- **Why it matters:** Ensure every HTML document has a lang attribute
- **Fix:** https://dequeuniversity.com/rules/axe/4.14/html-has-lang?application=playwright
- **Source:** axe · `axe:html-has-lang`

### Medium · Document should have one main landmark

- **WCAG:** —
- **Where:**
  - html
- **Why it matters:** Ensure the document has a main landmark
- **Fix:** https://dequeuniversity.com/rules/axe/4.14/landmark-one-main?application=playwright
- **Source:** axe · `axe:landmark-one-main`

### Medium · Page should contain a level-one heading

- **WCAG:** —
- **Where:**
  - html
- **Why it matters:** Ensure that the page, or at least one of its frames contains a level-one heading
- **Fix:** https://dequeuniversity.com/rules/axe/4.14/page-has-heading-one?application=playwright
- **Source:** axe · `axe:page-has-heading-one`

### Medium · All page content should be contained by landmarks

- **WCAG:** —
- **Where:**
  - .container
- **Why it matters:** Ensure all page content is contained by landmarks
- **Fix:** https://dequeuniversity.com/rules/axe/4.14/region?application=playwright
- **Source:** axe · `axe:region`

