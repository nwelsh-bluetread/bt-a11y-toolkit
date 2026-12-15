# Automated scan details — AllScreens Accessibility

Everything the automated scans found, by screen. The checklist shows a one-line summary of each; the full list is also in report.md.

## /

### High · <html> element must have a lang attribute

- **WCAG:** 3.1.1 Language of Page (A)
- **Where:**
  - html
- **Why it matters:** Ensure every HTML document has a lang attribute
- **Fix:** https://dequeuniversity.com/rules/axe/4.14/html-has-lang?application=playwright
- **Source:** axe · `axe:html-has-lang`

### Medium · Skip link doesn't move focus

- **WCAG:** 2.4.1 Bypass Blocks (A)
- **Where:**
  - https://allscreensaccessibility.com/
- **Why it matters:** “Skip to main content” is there, but after activating it the next Tab didn't land in its target, so keyboard users still have to Tab through everything before it.
- **Fix:** Point the link at the main content's id and make the target focusable (tabindex="-1" on <main>), or move focus to it in script.
- **Source:** keyboard · `kb-skip-link-broken`

## App-wide

### Medium · `<html>` element does not have a `[lang]` attribute

- **WCAG:** 3.1.1 Language of Page (A)
- **Where:**
  - html.w-mod-js
- **Why it matters:** If a page doesn't specify a `lang` attribute, a screen reader assumes that the page is in the default language that the user chose when setting up the screen reader. If the page isn't actually in the default language, then the screen reader might not announce the page's text correctly. [Learn more about the `lang` attribute](https://dequeuniversity.com/rules/axe/4.12/html-has-lang).
- **Source:** lighthouse · `lighthouse:html-has-lang`

