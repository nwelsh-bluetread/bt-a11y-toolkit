# @bluetread/accessibility-toolkit

BlueTread's internal, repeatable accessibility testing toolkit. Every audit uses
this as a baseline: a guided audit (a few questions, then automated scans and a per-screen checklist), reusable automated a11y checks,
a manual testing checklist, WCAG-mapped scoring, a report generator, and Jira
ticket creation — for **websites** and **mobile apps (iOS / Android)**.

```bash
# Private package — install from GitHub into the repo you're auditing:
npm install -D github:nwelsh-bluetread/bt-a11y-toolkit
npx bt-a11y
```

> This repo backs all work for the Accessibility Product: unit tests, scripts,
> and the shared toolkit. See [`docs/DEVELOPMENT_CHECKLISTS.md`](docs/DEVELOPMENT_CHECKLISTS.md)
> for the full Phase 1–4 engagement checklists, and
> [`docs/MANUAL_TESTING.md`](docs/MANUAL_TESTING.md) for what to test by hand
> (by WCAG level) after the automated scans run.

## How to run an audit (step by step)

A plain-language walkthrough from start to finish. For more technical detail,
see [Guided audit](#guided-audit) below.

### Before you start

You'll need:
- **The app's code** on your computer (for example, a cloned GitHub repo).
- **Node.js** version 18 or newer. To check, run `node --version` in Terminal.
- **Real phones** for screen-reader testing: an iPhone (VoiceOver) and/or an
  Android phone (TalkBack). Simulators aren't good enough for this part.
- **Test builds and logins** from the client (TestFlight / APK, test accounts).
- **Google Chrome** installed, to create the summary PDF at the end.
- **Python 3**, so the PDF passes accessibility (PDF/UA) checks. Macs with
  Xcode already have it; otherwise run `xcode-select --install`.
- **veraPDF** (optional, recommended), to check every PDF automatically:
  `brew install verapdf`.

To check all of this in one go, run `npx bt-a11y pdf-setup` after Step 1.
Every item should show ✓.

### Step 1: Install the toolkit (one time per project)

In Terminal, go to the app's folder and install:

```bash
cd path/to/the-app
npm install -D github:nwelsh-bluetread/bt-a11y-toolkit
```

**Updating later:** run `npx bt-a11y update` in the same folder. You don't
need to repeat the install command. `npx bt-a11y` also tells you when a newer
version is available.

### Step 2: Start the audit and answer the questions

```bash
npx bt-a11y
```

You'll be asked:
1. **Context docs (optional, but recommended).** If you have a document that
   describes the app, such as a navigation map, a list of screens, or flow
   notes, give its path here (several paths separated by commas). If there's a
   file like `navigation-map.md` in the project, it's suggested for you. Press
   Enter to accept it, or clear the answer to skip. See
   [What a context doc adds](#what-a-context-doc-adds) below.
2. **Project name.** Press Enter to accept the suggestion.
3. **What you're auditing:** a mobile app, a website, or both.
4. **The conformance level.** Choose **AA** unless told otherwise; it's the
   usual target.
5. **Screens.** The toolkit finds the app's screens in its code (and in your
   context doc) and lists them in the app's navigation order (the root stack
   first, then each tab in the order it's declared, with each tab's screens
   together), grouped by section. With a context doc, the doc's order is used. If the app has several
   sections, tick the ones in scope (all are ticked to start). Then check the
   list looks right and press Enter. If something's missing, say No and edit
   the list.
   - For a website, you're asked for page addresses instead (or a sitemap
     link).
6. **Whether to add the audit folder to `.gitignore`.** Say Yes so client
   findings never get committed to their code.
7. **BrowserStack CSV (optional, mobile apps).** If you've run a BrowserStack
   App Accessibility scan, give the path to its CSV export. Press Enter to
   skip; you can add it later. See
   [Optional: add a BrowserStack App Accessibility scan](#optional-add-a-browserstack-app-accessibility-scan).

That's all the questions.

#### What a context doc adds

Don't have one? An AI coding assistant can write one from the code. `npx bt-a11y context
prompt` prints a prompt to paste into it (also in
[docs/client/ai-context-prompt.md](docs/client/ai-context-prompt.md), written so you can
send it to a client). It writes an `a11y-context/` folder with a navigation map, `urls.txt`,
key workflows and open questions. `npx bt-a11y` then offers that folder automatically.
Check it first with `npx bt-a11y context check`.

A navigation map, a document listing every screen with its route name, screen
component, and deep link (plus a flow diagram, if you have one), makes the
whole audit more accurate:

- **Complete screen list.** Screens the code scan missed are added from the
  doc. Screens found only in code are kept too, in an "Other screens" group.
- **Grouped by section** (e.g. *Root stack*, *Main bottom tabs › BillingTab*),
  so you can audit one part of a large app at a time.
- **Easier testing.** Each screen in the checklist shows its group, its **deep
  link** (open it directly instead of tapping through the app), and **where
  it's reached from** (from the flow diagram).
- **Modals to test on each screen.** Each screen in the checklist lists the
  dialogs and popups that open from it, as boxes to tick once tested.
- **Kept with the audit.** The doc is copied into `a11y-audit/context/` and
  linked at the top of the checklist.

The toolkit reads Markdown tables whose headings include something like
*Route*, *Component*, and *Deep link*. Rows starting with `↳` belong to the
tab or stack above them. It also reads Mermaid `flowchart` arrows. Other text
is kept for people to read but isn't interpreted.

Modals come from the same tables:

- A row whose first cell is tagged `(dialog)`, `(modal)`, `(popup)` or
  `(sheet)` is a modal. The first sentence of its *Notes* column says how to
  open it.
- A `↳` modal row opens from the page row above it. Under another modal row,
  it's nested inside that modal.
- A top-level modal row belongs to the page its section is named after
  (*Scheduler dialogs* → the scheduler page). If the section says *every
  page*, or matches no page, the modal is listed under App-wide.
- A page row's notes can also name modals: `Modals: create user, edit user`.
- Workflow notes add more: each `## Workflow:` lists the modals in its
  **Interactive parts** line, placed on the page in its **Starts at** line. If
  the navigation map already lists a modal, it isn't added again.

To add a doc like `workflows.md` to an audit you've already started, run
`npx bt-a11y context add path/to/workflows.md`. It refreshes the checklist
and keeps your answers, without re-running the scans.

Modals on pages that aren't in the audit are left out. Testers can add,
tick, or remove modals in the checklist. Ticks and additions are kept when
the checklist is regenerated, but a removed modal that's still in the
navigation map comes back.

### Step 3: Let the automated checks run

You don't need to do anything here. The toolkit:
- **reads the app's code** and flags problems it can see, such as buttons with
  no label, text that can't be enlarged, low-contrast colors, and locked
  screen rotation;
- **links each problem to the screens it affects**;
- **prints a checklist for each screen**, and saves it as a file you'll fill
  in: `a11y-audit/checklist.md`.

The automated checks catch only part of the problems. The manual testing in
the next step finds the rest.

### Step 4: Test each screen by hand

**The easy way: the checklist app.** Run:

```bash
npx bt-a11y checklist
```

This opens `a11y-audit/checklist.html` in your browser. Click **Open
checklist.md…** and pick `a11y-audit/checklist.md`. Pick a screen on the left
(each screen is listed once), choose its **iOS** or **Android** tab, and mark
each check **Pass**, **Fail**, or **N/A**. The tab you choose stays selected as
you move from screen to screen. Each screen has a **How to get there** box with
the route from an entry point (e.g. *Tab bar → Billing → InvoiceHistory →
InvoiceDetail*), worked out from your navigation map, plus its deep link if it
has one.
On a fail, type what went wrong and pick a severity. Each check shows the scan's
⚑ findings and a **How to test** note, and the sidebar shows which screens are
done, failed, or still to go. Keyboard shortcuts: `P` pass, `F` fail, `N` N/A,
`J`/`K` next/previous check, `]`/`[` next/previous screen, `?` for help.

- **Use Chrome or Edge.** They save every mark straight back to
  `checklist.md` as you go. In other browsers, your work is kept in the
  browser until you click **Download .md** and replace the file.
- **It writes the normal checklist format**, so everything below still
  applies: you can switch between the app and a text editor at any time, and
  `npx bt-a11y report` reads the result as usual. If the file changes while
  the app has it open (for example, you re-run `npx bt-a11y`), the app stops
  saving and asks whether to reload or overwrite.
- **Scan pre-fills:** a check the scan already failed shows *Scan found issues
  · not reviewed yet*. Test the screen, then click **Fail** to confirm it
  (adding anything else you found), or change the mark if the scan is wrong.
- **Other issues** you add on a screen go under *Other findings* at the end of
  the file.
- **Can't reach a screen?** Tick **Blocked** under its name and say why (no
  test account, feature turned off, crashes).

**Or edit the file by hand.** Open `a11y-audit/checklist.md` in any text editor (VS Code works well). It has
**one section per platform**: iOS, then Android. Within each, you go **screen
by screen**, and on each screen do every check, grouped by tool in this order:

1. **Screen reader** (VoiceOver / TalkBack)
2. **Voice & switch control**
3. **Visual, text size & orientation**
4. **Touch & gestures**
5. **Cognitive: content, forms & behavior** (wording, forms and errors, consistency, sign-in)
6. **Media, motion & timing** (only on screens with audio, video, or animation)
7. **Keyboard**

The **Setup** line at the top of each platform has you pair a keyboard once
and set the triple-click shortcut, so VoiceOver, Voice Control, and Full
Keyboard Access (or TalkBack and Voice Access on Android) switch on and off in
a second. Next comes the list of checks, each labeled with the **WCAG success
criteria** it covers (e.g. **3.3.2**, or **1.3.2, 2.4.3** when a check covers
two), their names and levels, and **how to test** it.
Under each screen's heading are the checks to do on that screen, grouped by
tool.

Screens only get the checks that apply to them. Form checks appear only on
screens with forms, and gesture checks only on screens with swipe actions.
Whole-app checks, like screen rotation and language, are listed once under
**App-wide** at the end of each platform. The **Screens in scope** list at the top shows each screen's
deep link, how it's reached, and what the scan found there.

For each screen in a pass:
1. **Open the screen** (its deep link and how it's reached are shown under its
   heading).
2. **Do each listed check**, on a real phone. The pass's check list at the top
   has the "how to test" steps.
3. **Look at any ⚑ lines** under a screen. They show what the automated checks
   already found there, one line per issue with its severity and where it is,
   e.g. `⚑ Medium · Touchable has no accessibility role — HeaderBackButton.js:29, LiveChatButton.js:10 +3 more`.
   Every file, why it matters, and how to fix it are in
   **`a11y-audit/scan-details.md`**, organized by screen:
   - **Lines the scan already failed start as
     `[!] **Login** — scan found issues · not reviewed yet`.** The scan's
     finding is already in the report, so don't write it up again. But **the
     screen still needs testing**: the scan only sees what's literally in the
     code, not labels built at runtime, misleading wording, or custom
     components. Test the rest of the screen and add anything else you find
     after a colon (`- [!] **Login**: Date picker reads "button 4" (high)`),
     then **delete "— scan found issues · not reviewed yet"**. Until you do,
     the report counts the line as *not reviewed*: the coverage table shows
     e.g. "❌ Fail (3) · 2 not reviewed", and `npx bt-a11y report` prints how
     many are left. Untouched pre-filled lines are rebuilt from the latest
     scan on each re-run, so they disappear once the client fixes the code.
   - **`⚑ Verify:` lines** point at code worth checking by hand (gestures,
     video, modals). The result is up to you.
   - If you mark a line `[x]` but the scan found an issue there,
     `npx bt-a11y report` warns you. The scan finding still counts, so change
     it to `[!]` unless you've confirmed the scan is wrong.
4. **Mark each check:**

| You type | Meaning |
| --- | --- |
| `- [x] **3.3.2** Every input has a label… · `input-labels`` | Passed on this screen |
| `- [!] **3.3.2** … · `input-labels`: what went wrong (high)` | Failed. Describe what happened after a colon; severity is optional (Low if left out) |
| `- [-] **3.3.2** …` | Not applicable (e.g. no videos on this screen) |
| `- [ ] **3.3.2** …` | Not tested yet (leave as is) |

**Example:**
```
### Signup

*deep link `signup` · reached from Login*

- [x] **4.1.2** Screen reader announces the name, role, and state of every control · `sr-name-role-value`
- [x] **1.3.2, 2.4.3** Reading and focus order is logical and matches the visual layout · `focus-order`
- [!] **3.3.2** Every input has a label or instructions (not just placeholder text) · `input-labels`: Email field is read out as "edit box" with no label (high)
  - Password field has no label either (medium)
- [ ] **2.4.4** Link and button purpose is clear from its text or context · `link-purpose`
```

**Severity guide:**
- **critical:** someone can't complete the task at all
- **high:** a major barrier that's hard to work around
- **medium:** annoying, but there's a workaround
- **low:** minor

**Where the scan's severities come from.** The ⚑ High / Medium / Low on scan
findings isn't judged screen by screen. WCAG has no severity scale; it only
says pass or fail. Severity is the toolkit's estimate of how much a problem
gets in the way:

- **Code scan:** each rule has one fixed severity (e.g. "Touchable has no
  accessible name" is always High).
- **axe:** uses axe's own impact rating.
- **Lighthouse:** a fixed severity for each audit, set by the toolkit.
- **On-device measurement:** touch targets under 24×24 are Medium.
- **BrowserStack:** uses BrowserStack's own rating (Critical → Critical,
  Serious → High, Moderate → Medium, Minor → Low).
- **Manual testing:** testers pick their own. An issue written without one is
  **Low**. A check marked `[!]` with no description uses the check's default.

A criterion fails if it has any finding, whatever the severity. Severity only
sets the fix order and how much each finding lowers the score. `report.md` and
the PDF both include this as "How severity is decided".

**Issues and notes under a check.** Indented lines under a check are read
like this:

- **Counted as issues:** `  - Password field has no label (medium)`, and
  also `  High - Header doesn't work` without the dash.
- **Kept as notes, not counted:** lines starting with `Note:` or `N/A -`, and
  lines saying a check couldn't be tested ("Can't test without zoom").
- **Under a `[x]` or `[-]` check:** any text is kept as a note.
- **Check marked `[!]` but couldn't be tested:** the report warns about it.
  Leave the check `[ ]` until it's tested.

Re-running `npx bt-a11y` rewrites these lines in the standard form
(`  - … (high)`, `  Note: …`) and doesn't drop any of them.

**Report fields for each issue.** The details PDF prints a record for every
finding: ID; page, build and workflow step; role; WCAG criterion and version;
setup (browser and assistive technology); observed barrier and affected task;
expected behavior; evidence location; severity rationale; recommended fix;
owner; and retest status. The ID, page, build, criterion and fix come from the
audit. Testers add the rest on lines indented four spaces under the issue
(or open *Report details* under the issue in the checklist app):

```
- [!] **2.1.1, 2.1.2** Everything works with a keyboard, and there are no keyboard traps · `keyboard-operable`: Time slots can't be chosen with a keyboard (critical)
    Step: Book an appointment › 3. Choose a time
    Role: Patient
    Setup: Chrome 131 + NVDA 2024.4 on Windows 11
    Task: Choosing an appointment time
    Expected: Each time slot can be reached with Tab and chosen with Enter
    Evidence: evidence/book-time-keyboard.mp4
    Why: Keyboard and screen reader users can't book at all
    Owner: Web team
```

Every field is optional, and the same lines work under **Other findings**. A
field left out prints as *Not recorded* (*Not assigned* for Owner), never as a
guess. Automated findings fill in Setup (the tool) and Evidence (the file and
line, or the element) themselves. Without *Why*, Severity says which tool rating
set it, or "Tester's judgement; no reason recorded". Without *Expected*, it
quotes the WCAG requirement. IDs (`F-3A9C1E`) are hashed from the issue, so
they stay the same from one run to the next.

**Can't reach or test a screen?** Add a Blocked line under its heading,
with the reason if you know it. Blocked screens are listed in `report.md`,
in the terminal, and in the PDF (with how many checks are still open), so the
client can see what wasn't covered:
```
### PaymentDetail

> **Blocked:** Test account has no open invoices
```
For any other note about a whole screen, add `> **Note:** …` the same way.
**Don't rename the heading:** answers are matched to screens by it. (Headings
that were already renamed, like `PaymentDetail - BLOCKED` or
`PAPQuestions (step 1)`, are recognized and converted to these lines on the
next run.)

**Found something that doesn't fit any check?** Add it under **Other
findings** at the bottom of the file:
```
- [!] iOS, Android · Welcome · 1.4.3 · Subtitle text is light grey on white (medium)
```

**Splitting the work?** iOS and Android are separate parts of the file, so one
person can do the iOS part and another the Android part at the same time.

Save the file as you go. You can stop and come back any time.

### Optional: measure touch targets automatically (Android)

The 2.5.8 target-size check (24×24) doesn't need to be done by hand on
Android. Connect a phone with USB debugging on (or start an emulator),
open the app, sign in, and run:

```bash
npx bt-a11y target-size
```

The first time, it asks you to confirm the app's package and deep link scheme.
It finds both itself and remembers them. Then choose which screens to measure:

- **Screens with a deep link** open one after another on their own.
- **All screens**: deep links open on their own, and for the rest it asks you to
  open the screen on the phone and press Enter (`s` skips, `q` stops).
- **Just the screen on the device now**, for a single screen.

It reads the real size of every tappable control in dp. Controls under
24×24 dp pass only if they're far enough from other controls (WCAG's spacing
exception). Each measured screen's target-size line on the Android part of
`checklist.md` is filled in as pass or fail, ending in *— measured on device*,
with the too-small controls listed under it. Run it again after fixes and the
lines update. If you edit a line yourself, it's yours, and the command leaves it
alone. Blocked screens are skipped. iOS is still checked by hand.

A few things it can't see: `hitSlop` (an extra tap area outside the view)
doesn't show in the measurement, so re-check flagged controls that use it.
If a deep link doesn't change the screen, that screen is skipped. Use
`--wait 4000` if screens load slowly.

### Optional: add a BrowserStack App Accessibility scan

If you scanned the app with
[BrowserStack App Accessibility](https://app-accessibility.browserstack.com),
you can add its results to the audit. In the BrowserStack report, export it as
CSV, then run:

```bash
npx bt-a11y browserstack path/to/AppA11y_export.csv
```

(Or answer the BrowserStack question when you start a new audit. If you
re-run `npx bt-a11y` with a new export in the project folder, it asks then
too.)

BrowserStack numbers its scans but doesn't name the screens, so for each scan
you're asked **which screen it was**. To help, the question lists a few of the
elements it found there, such as *Current balance, Home*. Pick **App-wide / not
sure** if you can't tell. After that:

- **The checklist is pre-filled.** On that screen and platform, every check
  BrowserStack found a problem for starts as `[!] … — scan found issues · not
  reviewed yet`, with a ⚑ line for each issue (for example
  `⚑ High · Text Element Color Contrast (Minimum) — Current balance`). Confirm
  each one on the device, like any other scan finding.
- **It goes into `report.md` and the PDF**, marked as *BrowserStack*. Each
  finding includes what was measured (e.g. *#657483 on #EFF0F2 is 4.21:1*,
  or *measures 16×16*), BrowserStack's fix advice, and a link to its rule.
- **Duplicates are skipped.** When BrowserStack marks an issue as a duplicate
  (the same issue already reported in an earlier scan), it's left out, so your
  totals match BrowserStack's issue summary.
- **Flagged for review:** issues BrowserStack marks *Needs Review* are
  included, with a note to check them on the device.
- **Platform:** the toolkit works out iOS or Android from the device name. An
  iOS scan only fills in the iOS part of the checklist.

The CSV is copied into `a11y-audit/browserstack/`. You can import several
exports, for example one per user flow, or one for iOS and one for Android.
Re-importing the same report replaces its earlier results and offers your
earlier screen choices as the defaults.

### Step 5: Build the report

When you're done (or any time you want to see progress), run:

```bash
npx bt-a11y report
```

This creates:

- **`a11y-audit/a11y-audit-summary-<date>.pdf`**: the client-ready executive
  summary. It has a one-page cover (the scope statement, score, issue counts,
  critical barriers), Tables 1 and 2 (scope and test conditions) with the
  sign-off, results by WCAG principle, iOS vs Android, a plain-language
  WCAG reference table, what to fix first, the remediation path, and every
  finding with its screens and fix.
- **`a11y-audit/report.md`**: the working report, with an overall score, a
  summary of problems by severity, every finding (automated and yours) with
  the screen and platform it was found on, and a **WCAG coverage table**
  showing the status of every requirement: passed, failed, not applicable, or
  not yet tested, plus a **Blocked screens** table if any screens were marked
  blocked.

**iOS vs Android.** When the audit covers both, the report and the PDF compare
them side by side: issues by severity, checklist progress, WCAG criteria
passing, failing, and not tested yet, and blocked screens. Then they list what's
**only on iOS** and **only on Android** (problems are matched by check and
screen; code-scan findings come from shared code, so they count for both), and
which **WCAG criteria differ by platform**, with real differences (passes on
one, fails on the other) first. Every finding's heading in `report.md` ends in
*· iOS only*, *· Android only*, or *· iOS + Android*.

**Fix these first.** The report (and the PDF, and the terminal) ranks the
fixes that clear the most failures for the least code, three ways:

- **Components:** one shared file, e.g. *QuantityStepper*, which renders on 39 screens.
- **Component families:** every component of one kind, e.g. *all modals* or
  *all dropdowns & pickers*, recognized by name (`…Modal`, `…Picker`, `…Button`).
- **Issue types:** one pattern everywhere, e.g. *text inputs with no label*,
  or *font scaling turned off or capped*.

Each one is worked out by removing its scan findings and recounting. It shows
how many **failing checks** it clears (checklist lines, per screen and
platform, that fail only because of it), which **WCAG criteria stop failing**,
and the **score** change. Effort is the number of code locations to change; ⚡
*quick win* marks 5 or fewer. Lines a tester failed with their own notes don't
count as cleared, because that problem isn't in the scan.

**Shared component issues.** Components rendered on two or more screens
(a text component, a checkbox, a modal) that the code scan found problems in
are listed once, with every issue, its line numbers and WCAG criteria, and how
many screens use the component. The list is in `report.md`, in the PDF (top 12),
and at the top of `checklist.md` (the **Shared components** button in the
checklist app). Testers log a shared component's problem once, naming the
component, instead of failing it on every screen.

**How each WCAG criterion is reported** (in `report.md` and the PDF's WCAG
reference table, with its level, plus a "Results by WCAG level" table):

| Result | Meaning |
| --- | --- |
| **Pass** | Tested on every platform it applies to, with no failures |
| **Fail** | A scan or a tester found a problem (with severity and how many findings) |
| **N/A** | Testers marked it `[-]` because the app has none of that content, e.g. "No audio/video". The reason comes from the check (captions → audio/video, error messages → form inputs) |
| **Web only** | Doesn't apply to native apps (Bypass Blocks, Multiple Ways, Text Spacing), so it isn't tested on iOS/Android |
| **Not yet verified** | Testing isn't finished on every platform |

**Conformance is all or nothing.** To meet Level AA, every applicable Level A
and AA criterion has to pass. There's no partial pass, and N/A and Web only
count as met. `report.md`, the terminal and the PDF all show this as "WCAG AA
conformance: 8 of 45 applicable criteria pass" (for example).

The 0–100 accessibility score is **not** a pass mark. It starts at 100 and
subtracts 10 for each critical **unique issue**, 5 for each high, 2 for each
medium and 0.5 for each low, never going below 0. A unique issue is one F-ID:
the same rule on 40 pages, or a duplicate merged with `duplicateOf`, counts once,
at its worst severity. The severity totals in report.md, the terminal and the PDF
count unique issues too, and the PDF prints the raw counts and the number of
findings logged beside the score. It isn't rounded, so anyone can recompute it
from the severity counts. Excluded items and blocked screens weren't tested, so
they add no issues and don't change it. Every report
(guided audit, axe, Lighthouse, quick scan) uses this formula; Lighthouse's own
score is never used. The wording is `SCORE_FORMULA` in `src/audit.ts`, and the
website must say the same thing. Because it counts issues, the score can be 0
when a few shared fixes would clear most failures, or in the 90s while one
failure still blocks conformance. Use the conformance count to judge how close
the app is to passing. The PDF won't build if its score doesn't match the
formula for the findings it lists.

N/A and Web only don't count for or against the score. Mark a check `[-]`
only when the content doesn't exist; if it exists but you couldn't test it,
leave it `[ ]` or mark the screen Blocked.

#### Report info (required for the PDF)

The PDF's cover carries a fixed scope statement (approved legal wording) that
cites **Table 1** (pages and screens, roles, languages, workflows tested end to
end) and **Table 2** (browser and screen-reader combinations with versions,
automated tools and run dates, manual methods, test data, exclusions, blocked
pages). Page 2 ends "Prepared by AllScreens Accessibility." with the preparer and
second reviewer, named and dated. Those facts live in
`a11y-audit/report-info.json`. You don't have to write it by hand: when
`npx bt-a11y report` runs in a terminal and a field is blank or invalid, it asks
for just those fields, with suggested answers where the toolkit knows them
(testing dates from the scan runs, the site's address, which assistive
technology was used, this Mac's macOS and Chrome versions, your git name).
Answers are saved as you go. To fill them in earlier, or change them, choose
**Report details for the PDF** from the `npx bt-a11y` menu. The PDF isn't built
until every field is filled in, so a blank never prints. The markdown reports
are still written.

```json
{
  "organization": "AllScreens Accessibility",
  "internal": { "product": "BScheduler", "developer": "BLUE TREAD L.L.C." },
  "dates": { "start": "2026-12-01", "end": "2026-12-09" },
  "build": "BScheduler 4.12.0 (build 2291)",
  "environment": "staging, https://staging.example.com",
  "roles": ["Patient", "Front-desk staff"],
  "languages": ["English (US)"],
  "workflows": ["Book an appointment", "Cancel an appointment"],
  "setups": [{ "platform": "Windows 11", "browser": "Chrome 131", "assistiveTech": "NVDA 2024.4" }],
  "manualMethods": [],
  "testData": { "generatedOnly": true, "accounts": ["patient1@example.com", "frontdesk1@example.com"], "allow": [] },
  "exclusions": [
    {
      "item": "Visit-summary PDFs",
      "type": "pdf",
      "reason": "Generated by a third-party service",
      "effect": "Book an appointment: the confirmation PDF (step 5) wasn't tested"
    },
    {
      "item": "Legacy admin pages",
      "type": "legacy",
      "reason": "Being retired; not reachable from the current navigation",
      "effect": "None: not part of any tested workflow",
      "screens": ["/app/grid", "/app/main/dashboard"]
    }
  ],
  "preparedBy": { "name": "…", "role": "…", "date": "2026-12-09" },
  "reviewedBy": { "name": "…", "role": "…", "date": "2026-12-10" }
}
```

- **`internal`**: `{ "product", "developer" }` when the product is built by a
  company that also operates AllScreens Accessibility (BScheduler, built by
  BLUE TREAD L.L.C.); `false` for a client's product. It must be set either way.
  An internal report is titled **Internal validation** (it never says "audit"),
  and page 1 carries the approved disclosure: "Internal validation: BScheduler
  is developed by BLUE TREAD L.L.C., which also operates AllScreens
  Accessibility."
- **`reviewedBy`**: required on every report: a second reviewer, different from
  `preparedBy`, signing on or after `dates.end`.
- **`setups`**: every browser and screen reader with its version ("Chrome 131",
  "NVDA 2024.4"). VoiceOver, TalkBack and Narrator are versioned by the OS, so
  give the OS version in `platform` ("macOS 15.2").
- **`exclusions`**: everything left out of scope on purpose (PDFs, videos,
  third-party widgets, native mobile apps, Legacy pages, pages behind a feature
  flag that's off), listed in Table 2 as untested. `type` is one of `pdf`,
  `video`, `third-party`, `native-app`, `legacy`, `feature-flag` or `other`.
  `effect` says what leaving it out means for the workflows that were tested, or
  `"None: not part of any tested workflow"`. Use `[]` only when nothing was
  excluded. `screens` (optional) lists the checklist screens it covers, by their
  heading in checklist.md: they're dropped from Table 1, their checks and scan
  findings aren't counted, and they don't need a Blocked line. In the checklist,
  leave the checks for other excluded content unchecked (`[ ]`), so they count
  as untested; never mark them `[-]` (not applicable) or passed.
- **Blocked vs. excluded**: `> **Blocked:**` is only for in-scope pages testers
  tried to test but couldn't reach. They're listed in their own Table 2 row. A
  Blocked line whose reason says Legacy or feature flag stops the PDF: list the
  page under `exclusions` instead.
- **`testData`**: audits use generated test records only, never real patient
  or customer data. `generatedOnly` must be `true`, and `accounts` lists the test
  accounts used (Table 2 prints both). Before building the PDF, the report
  searches everything testers and tools saved in `a11y-audit/` (checklist notes,
  screen reader transcripts, keyboard results, scan findings, retest notes) for
  email addresses, phone numbers, Social Security numbers, card numbers, dates
  of birth and medical record numbers. A match stops the PDF and lists the file
  and line, with the value masked. Values on reserved test domains
  (`example.com`, `.test`) and 555-01xx phone numbers are accepted; add other
  generated values to `accounts` or `allow` (an exact value, or `"@domain"` for a
  whole email domain). It only catches obvious slips; screenshots aren't read, so
  take them with test accounts only. Playwright's raw output from
  `bt-a11y sr test` (which holds page snapshots) is deleted after each run; set
  `BT_SR_KEEP_TEST_RESULTS=1` to keep it for debugging.
- **`manualMethods`**: extra manual methods. The checklist review and scripted
  screen reader runs are listed automatically, as are the automated tools.
- Dates are `YYYY-MM-DD`.

#### Finding records and WCAG mapping (required for the PDF)

Every issue in the PDF is a full record: ID, page, build and workflow step,
role, setup, WCAG criterion, observed barrier and affected task, expected
behavior, evidence, severity rationale, a fix in words, owner and retest status.
The PDF isn't built until every issue has them. Automated findings get the setup,
evidence and severity rationale from their tool; a rule's documentation link
isn't accepted as the fix.

The report also stops on WCAG mapping mistakes: an issue with no criterion, 2.1.2
on something that isn't a keyboard trap (unreachable is 2.1.1), a keyboard
problem filed under 2.5.3, or a modal focus problem outside 2.4.3. A checklist
issue still titled with the check's generic wording ("Not everything works with
a keyboard…") needs a real title. A failed keyboard check is now mapped to 2.1.1,
or to 2.1.2 only when its text describes a trap.

When anything is missing, `bt-a11y report` lists it (most severe first) and
writes `a11y-audit/finding-edits.json` with a fill-in entry per issue, keyed by
F-ID, with an `_about` note saying what it is and what it needs:

```json
{
  "F-3A9C1E": {
    "title": "Time slots on Book step 3 can't be reached with Tab",
    "wcag": ["2.1.1"],
    "step": "Book an appointment › 3. Choose a time",
    "role": "Patient",
    "setup": "Chrome 131 + NVDA 2024.4 on Windows 11",
    "task": "Choosing a time",
    "expected": "Each time slot can be reached with Tab and chosen with Enter",
    "evidence": "evidence/book-time.mp4",
    "why": "Keyboard users can't book at all",
    "fix": "Render each slot as a <button>.",
    "owner": "Web team"
  },
  "F-17D618": { "duplicateOf": "F-3A9C1E" },
  "F-431D4A": { "backlog": "Functional bug: the button does nothing for anyone" }
}
```

- An edit applies to the whole issue (every page it was logged on). Blank values
  are ignored. Setting `wcag` replaces the mapping and confirms it.
- **`duplicateOf`** counts the issue once, under another F-ID: its findings join
  that record, which cross-references the old ID ("Also logged as F-17D618").
- **`backlog`** moves something that isn't an accessibility failure (a
  functional bug) out of the report. It's listed in `a11y-audit/backlog.md` and
  isn't counted.
- If the checklist text of an issue changes, its F-ID changes too; the report
  lists edits whose F-ID no longer matches anything.

#### Retest after fixes (optional)

Once fixes are deployed, run `npx bt-a11y` and choose **Retest findings after
fixes**. It asks for the build retested, the date and the conditions (browsers,
assistive technology, environment; the default comes from `report-info.json`),
lets you pick which findings to retest, then asks for each one: **Resolved**,
**Persisted**, or **Could not be tested** (untested or blocked), with an optional
note. Each prompt says whether the finding is still in the current results.
Answers are saved to `a11y-audit/retest.json` as you go; choose **Finish later**
to stop, and the same menu item to continue, start over, or remove the retest.

Starting a retest saves a snapshot of the findings and their IDs as they are
then, so later edits to the checklist don't change what was retested. The PDF
then gets a **Retest** section with this sentence and a table of results:

> We retested F-036FF1, F-C7DFBC and F-17D618 on BScheduler 4.12.1 (build 2310),
> December 15, 2026, under Chrome 131 + NVDA 2024.4 on Windows 11, staging. Of 3
> findings, 2 resolved, 1 persisted and 0 could not be tested.

Each finding's *Retest* field shows its result and date. The PDF waits until
every finding chosen for the retest has a result. A before/after score is
printed only when the scope (level, pages, roles, languages, workflows, setups,
exclusions, environment) and the scoring formula are exactly the same as when the
snapshot was taken; otherwise the section says why it's left out.

#### Remediation sprint plan (optional)

Once the report is built, run `npx bt-a11y` and choose **Plan remediation
sprints**. It asks for the sprint length, how many people work on remediation,
then for each person a name or role (printed in the PDF) and the hours *they* can
put into remediation per sprint, so one person can give 20h and another 80h. A
sprint's capacity is the sum. Last, it asks for an optional start date. Answers
are remembered in `a11y-audit/sprint-settings.json`. It then writes `a11y-audit/a11y-sprint-plan.json` and a
client PDF, `a11y-sprint-plan-YYYY-MM-DD.pdf`, with:

- the estimated effort: the planned hours (the middle of the range) as the headline, in
  weeks of your team's time (everyone's hours per sprint added up, ÷ the sprint
  length; 40h + 10h a week is 50h a week), with the full low–high range below it (QA
  and retest included), and the number of sprints
- right after it, every unique issue, under its main WCAG criterion, with the screens it
  was found on ("3 screens: Login, Billing, Orders", "+ N more" past 3; web pages by
  their path), with places, repeats, points, hours and sprint. The F-IDs from the audit PDF
  are kept in `a11y-sprint-plan.json` (`plan.items[].id`) but not printed
- a roadmap: the unique issues in each sprint with their points and hours, its load against capacity, and the
  WCAG criteria expected to stop failing by the end of it
- every failing criterion, with its findings, unique issues, hours, and the sprint it clears in

**Hours come from story points, and repeats are counted once.** Each unique issue
(one F-ID) is sized in points by the kind of change, and the points become the hours
for its *first fix*, retest included. On top go a smaller cost for *each other place*
to change (another code line, element, or page) and a short check for each *repeat*:
another screen the same fix already covers, such as a shared component used on 30
screens, or the same selector on every page.

| Kind of change | When | Points | First fix | Each other place |
|---|---|---|---|---|
| Disabled feature | orientation lock (1.3.4), font scaling or zoom turned off; the whole app needs retesting | 8–13 | 40–80h, once for the app | — |
| Color contrast | 1.4.3, 1.4.6, 1.4.11: change the colors once, then retest everything | 5 | 8–16h, once for the app | — |
| Blocked for keyboard or screen reader | a manual 2.1.1 or 2.1.2 finding, or a manual focus problem in a modal, dialog, pop-up, sheet, drawer or overlay | 3 | 4h | 0.5–1h |
| Specific fix | everything else, from a missing focus indicator (1 point) to a focus order across several elements (3 points) | 1–3 | 0.5–4h | 0.5–1h |
| Screen reader label | a missing name, label or alt text | 1 | 0.5–1h | 0.25–0.5h |
| Incorrect reading | the wrong role, state, heading or announcement | 1 | 0.5–1h | 0.25–0.5h |
| Touch target size | a control that's too small | 1 | 0.5–1h | 0.25–0.5h |
| Needs investigation | no fix type could be worked out | 1–3 | 0.5–4h | 0.5–1h |

Points become hours as: 1 point = 0.5–1h, 2–3 points = 4h, 5 points = 8–16h,
8 points = 40h. 13 points isn't on that scale, so it's taken as 80h. A disabled
feature or the color pass is fixed once, so its hours are counted once and split
across the issues it fixes: three contrast issues share one 8–16h color pass, and
every font-scaling issue shares one 40–80h fix. A repeat check is 0.02–0.08h (1–5
minutes) per screen. Points include retesting, so there's no extra QA share unless
you set `qaPercent`.
Severity sets the order of work, not the hours. Sprints are **themed**: critical
blockers come first, then the issues of each fix type are planned together, the
type with the most severe issue (then the most findings) first. Within a type, a
component's issues sit side by side. Leftover room in a sprint is only filled with
more of the same type of work, so a sprint covers one or two kinds of fix rather than a
mix. Each sprint in the PDF gets a short title from its fix types ("Contrast,
layout and touch targets"). Its issues, and the PDF's per-issue table, are grouped
under a heading per WCAG criterion ("4.1.2 Name, Role, Value"), so the criterion
title is printed once. In a sprint, the criterion with the most severe issue comes
first, then by number; the per-issue table goes by number. Each issue is named by
the tester's comment when there is one, otherwise by the check or rule title ("App
orientation lock"). Next to it is the component to change: one a tester named, the
code-scan files, or the web element. When none of those was recorded (most manual checklist
failures), it shows the screen the issue was found on, by the screen's own source
file from the audit (in grey, "screen: LiveChat"): where to start, though the fix
may belong in a shared component. Sprints are packed with the middle of
each range, and an issue bigger than a sprint runs on into the next one.

To adjust the estimates, create `a11y-audit/estimate-overrides.json` and run it
again. Every key is optional:

```json
{
  "qaPercent": 10,
  "sizes": { "disabled": { "points": [8, 8] }, "label": { "each": [0.1, 0.25] } },
  "sized": { "rn-target-size": "specific", "F-9B2D40": "blocked" },
  "rules": { "rn-contrast": "layout" },
  "issues": { "F-3A9C1E": 16, "F-17D618": [4, 8] }
}
```

`sizes` changes a kind of change's `points` (1, 2, 3, 5, 8 or 13) or its hours
(`first`, `each`). The kinds are `disabled`, `contrast`, `blocked`, `specific`,
`label`, `reading`, `target` and `investigate`. `sized` gives a rule, or one issue
by F-ID, another kind; use it for a finding that's bigger or smaller than it looks. `rules`
moves a rule to another fix type, which only changes the sprint it's grouped into.
The fix types are `names`, `semantics`, `contrast`, `layout`, `keyboard`, `pointer`,
`target`, `announce`, `forms`, `media`, `motion`, `content`, `navigation` and
`investigate`. The default hours are in `src/wizard/sprint-plan.ts`. `issues`
sets one issue's hours before QA. The plan covers only what the audit found.
Untested, blocked and excluded criteria can add work once they're tested.

The PDF's "key takeaway" and principle summaries are written automatically
from the findings. To use your own wording, create
`a11y-audit/summary-overrides.json` and run the report again:

```json
{
  "keyTakeaway": "Screen reader users can't sign in. Fix the login form labels first.",
  "title": "Acme Mobile App"
}
```

Any field in `a11y-audit/a11y-audit-summary.json` (the data the PDF is built
from) can be overridden this way, including `principleSummaries` and `phases`, except
the cover statement, its tables and the score formula (those come only from
`report-info.json` and the findings). Add `--no-pdf` to skip the PDF.

**Making sure the PDF passes accessibility checks.** The PDF itself has to be
accessible (the PDF/UA-1 standard). The first time you build one, the toolkit
installs what it needs automatically (about 20 seconds, once per computer).
If veraPDF is installed, every report then ends with:

```
✓ PDF/UA-1: PASS (veraPDF)
```

If you see **✗ FAIL** or a ⚠ warning instead, run `npx bt-a11y pdf-setup` and
fix whatever it marks with ✗. Don't send a PDF to a client until it shows
PASS.

If you made a typo in the checklist (for example `[y]` instead of `[x]`), it
tells you which line to fix.

To also create Jira tickets for the serious issues:
```bash
npx bt-a11y report --jira --min-severity high
```
This needs your Jira login details set up first. See the Jira step in
[Team setup](#team-setup).

### Step 6: After the client fixes things

Run `npx bt-a11y` again and choose **"Re-run the scans and refresh the
checklist."** The automated checks run again on the updated code, and
**everything you already marked is kept**. Re-test the items that failed,
update their marks, and run `npx bt-a11y report` for the updated report.

### Quick scan of one page (automated only)

Need a fast read on a single web page, for example for a prospect, before a
full audit? Run:

```bash
npx bt-a11y quick https://example.com/pricing
```

Or run `npx bt-a11y` and choose **Quick scan of one web page**. It asks for the
URL and WCAG level. Or, from this toolkit's own repo, run `npm run quick -- <url>`.

It runs **axe-core and Lighthouse** on that page (and offers to install them if
they're missing), then writes three files to `a11y-quick-scan/`, named after the
page and date:

- **`.pdf`**: the same executive-summary design as the full audit, labeled as a
  quick automated scan with no manual testing
- **`.md`**: the findings, with fixes
- **`.json`**: the data the PDF is built from

There's no checklist and no manual testing, so no WCAG criterion can *pass*.
Criteria the scanners checked and found clean show as *Not yet verified ·
needs a manual check*. Automated scanners catch roughly 30–40% of WCAG, so treat
the result as a starting point, not a conformance verdict. A quick scan never
touches `a11y-audit/`, so it's safe to run in a folder that has a full audit.
Add `--level A|AA|AAA` (default AA) or `--no-pdf` if needed.

If `npx playwright install chromium` can't download its browser (common on
locked-down networks), axe uses your installed Google Chrome instead.

### Quick reference

| I want to… | Run |
| --- | --- |
| Start an audit or re-run the scans | `npx bt-a11y` |
| Quick automated scan of one page + PDF | `npx bt-a11y quick <url>` |
| See which tool checks which WCAG criterion | [`docs/tool-coverage.pdf`](docs/tool-coverage.pdf) (rebuild in this repo: `npm run docs:tool-coverage`) |
| Build or refresh the report | `npx bt-a11y report` |
| Check the PDF tools are set up | `npx bt-a11y pdf-setup` |
| Get the latest version of the toolkit | `npx bt-a11y update` |
| Fill in the checklist in the browser | `npx bt-a11y checklist` |
| Measure touch targets on Android | `npx bt-a11y target-size` |
| Add a BrowserStack App Accessibility CSV | `npx bt-a11y browserstack <file.csv>` |
| Find the checklist to fill in | `a11y-audit/checklist.md` |
| See every scan finding for a screen | `a11y-audit/scan-details.md` |
| Find the client PDF | `a11y-audit/a11y-audit-summary-<date>.pdf` |
| Find the working report | `a11y-audit/report.md` |

## Guided audit

The fastest way to run an audit: install the toolkit into the repo you're
auditing and let it walk you through everything.

```bash
cd path/to/client-repo
npm install -D github:nwelsh-bluetread/bt-a11y-toolkit
npx bt-a11y
```

> No repo to audit (e.g. a native app you only have a TestFlight build of)?
> Run it from any empty folder: `mkdir acme-audit && cd acme-audit && npm init -y`,
> then the two commands above.

`npx bt-a11y` (same as `npx bt-a11y start`) works in three parts:

**1. A few questions** — the only interactive part:

- Context docs (optional): a navigation map, screen list, or flow notes. See
  [What a context doc adds](#what-a-context-doc-adds).
- Project / client name
- **Mobile app (iOS + Android)**, **website**, or **both**
- Target **WCAG level** (A / AA / AAA)
- **Screens** — for a React Native repo, it finds them in the navigation code
  (`<Stack.Screen>`, static navigator configs, or expo-router's `app/` folder)
  and shows what each one contains (form inputs, images, gestures…). With a
  context doc, the list is merged with the doc, grouped by section, and you
  tick which sections are in scope. Confirm the list or edit it. For other
  mobile apps, the context doc supplies the list, or you type the screen names.
- **Pages** (websites) — URLs, a sitemap URL, or a URL list file. If the axe /
  Lighthouse packages aren't installed, it offers to install them.

**2. Automated checks run on their own** — the React Native
[code scan](#react-native-code-scan) (iOS + Android) and/or axe + Lighthouse
on each page. Code findings are mapped to every screen that renders the
affected file.

**3. The manual checklist** — printed in the terminal and written to
`a11y-audit/checklist.md`, organized to minimize switching tools:
**platform → screen → checks**. Each platform (iOS, Android, Website) is one
section that goes screen by screen in navigation order. On each screen, the
checks are grouped by tool: screen reader; voice & switch control; visual, text
size & orientation; touch & gestures; cognitive; media, motion & timing; and
keyboard last. The section opens with a one-time setup (keyboard paired,
shortcuts for toggling assistive tech) and a numbered list of its checks
(criteria + how to test). Each screen lists only the checks that apply to it: every screen gets the basics, screens with inputs get the form checks,
screens with swipes get the gesture checks, and whole-app checks go under
"App-wide" at the end. ⚑ lines under a check show what the scans
found or flagged there. A "Screens in scope" index at the top gives each
screen's deep link, how it's reached, its file, and its contents.

Testers fill in `checklist.md`, marking each check under each screen:

```markdown
# iOS

## All checks, screen by screen

> **Setup:** Pair a Bluetooth keyboard and leave it connected. Set the Accessibility Shortcut to VoiceOver, Voice Control, and Full Keyboard Access …

**Checks in this pass — how to test each:**

*Screen reader*

- **4.1.2** Screen reader announces the name, role, and state of every control — *Name, Role, Value (A).* Swipe right through every control…
- **3.3.2** Every input has a label or instructions (not just placeholder text) — *Labels or Instructions (A).* Focus each field…

### Signup

*deep link `signup` · reached from Login*

#### Screen reader

- [x] **4.1.2** Screen reader announces the name, role, and state of every control · `sr-name-role-value`
- [!] **3.3.2** Every input has a label or instructions (not just placeholder text) · `input-labels`: Email field is announced as "edit box" (high)
  - Password field has no label either (medium)
  ⚑ High · Text input has no accessible label — Signup.tsx:12

#### Visual, text size & orientation

- [ ] **1.4.3, 1.4.11** Text contrast is 4.5:1 (3:1 large text); icons and UI borders 3:1 · `contrast`

#### Keyboard

- [ ] **2.1.1, 2.1.2** Everything works with a keyboard, and there are no keyboard traps · `keyboard-operable`
```

`[x]` pass · `[!]` fail (describe the issue after the check, following a
colon, with optional `(severity)` and `[criterion]`) · `[-]` not applicable ·
`[ ]` not checked yet. Issues that don't fit a check go under **Other
findings** at the bottom. Checklists in earlier layouts are converted, with
their answers, the next time `npx bt-a11y` runs.

Then **`npx bt-a11y report`** reads the scans + checklist and writes
`a11y-audit/report.md` and `report.json` (score, findings with screen and
platform, and the [WCAG 2.2 coverage matrix](#wcag-22-coverage-all-86-criteria)),
plus the executive-summary PDF `a11y-audit/a11y-audit-summary-<date>.pdf`.
It warns about lines it can't read (with line numbers). Run it as often as you
like; add `--jira --min-severity high` to file tickets, or `--no-pdf` to skip
the PDF.

**About the PDF.** It's rendered by `assets/pdf/render.mjs` (vendored from the
`a11y-report-pdf` Claude skill) with headless Chrome; set `CHROME_PATH` if
Chrome isn't in a standard location. Chrome's output is then post-processed by
`assets/pdf/pdfua_fix.py` to pass **PDF/UA-1**. That needs Python's `pikepdf`,
which the toolkit installs into its own environment at `~/.bt-a11y/pdf-venv`
the first time it's needed (or use an existing one via `PDFUA_PYTHON`). If
`verapdf` is on the PATH, each PDF is validated and `report` prints PASS, or
FAIL with the failed rules and a non-zero exit code. `npx bt-a11y pdf-setup`
installs and checks everything up front. Code findings are
merged per rule, listing every screen and file they appear in; manual
findings stay separate per issue.

Running `npx bt-a11y` again offers to re-run the scans (e.g. after the client
ships fixes) and regenerates the checklist **keeping every answer already
filled in**.

## React Native code scan

`bt-a11y code [folder]` (or step 1 of the guided audit) statically reads a
React Native project — JS/TS/JSX source plus `app.json` / `app.config.*`,
`ios/*/Info.plist`, and `android/.../AndroidManifest.xml`. Nothing is run or
built; it doesn't need a device, simulator, or the app's dependencies
installed. A ~100-file app scans in well under a second.

| Rule | Checks | WCAG |
| --- | --- | --- |
| `rn-control-name` | Pressable/Touchable with no text and no `accessibilityLabel` (icon-only buttons) | 4.1.2, 1.1.1 |
| `rn-control-role` | Pressable/Touchable with no `accessibilityRole` / `role` | 4.1.2 |
| `rn-control-state` | `checkbox` / `switch` / `radio` / `tab` role with no `accessibilityState` | 4.1.2 |
| `rn-label-in-name` | `accessibilityLabel` that doesn't contain the visible text | 2.5.3 |
| `rn-hidden-control` | Touchable inside `aria-hidden` / `accessibilityElementsHidden` / `no-hide-descendants` | 4.1.2 |
| `rn-image-alt` | `Image` with no label and not explicitly marked decorative | 1.1.1 |
| `rn-input-label` | `TextInput` with no label (placeholder only) | 3.3.2, 4.1.2, 1.3.1 |
| `rn-input-purpose` | Email/phone/name/password field with no `autoComplete` / `textContentType` | 1.3.5 |
| `rn-paste-blocked` | Password field with `contextMenuHidden` (blocks password managers) | 3.3.8 |
| `rn-font-scaling` / `-cap` / `-global` | `allowFontScaling={false}`, `maxFontSizeMultiplier` < 2, or app-wide `defaultProps` overrides | 1.4.4 |
| `rn-target-size` | Touchable styled smaller than 24×24 (44×44 at AAA) with no `hitSlop` | 2.5.8 / 2.5.5 |
| `rn-contrast` | Text color vs. container background (from inline styles / `StyleSheet.create`) below 4.5:1 / 3:1 | 1.4.3 / 1.4.6 |
| `rn-heading-role` | Text styled as a title/heading without `accessibilityRole="header"` | 1.3.1 |
| `rn-orientation-lock` | Portrait/landscape lock in Expo config, Info.plist, AndroidManifest, or code | 1.3.4 |
| `rn-reduce-motion` *(AAA)* | Animations with no Reduce Motion check anywhere | 2.3.3 |

It also raises **"verify by hand" signals** for code that a person must check:
gesture handlers and long-press (2.5.1 / 2.5.7), video players (1.2.x / 1.4.2),
looping Lottie animations (2.2.2), modals (2.4.3), WebViews, long timers
(2.2.1), and an app with no live regions or announcements at all (4.1.3). In
the guided audit these appear on the matching manual checks.

**How to read the results.** Findings are grouped per rule per file, with line
numbers, so one finding ≈ one fix ≈ one ticket. The scan only reports what's
written literally in code: when text comes from a variable, or props are
spread (`{...props}`) into a component, it skips rather than guesses. That
keeps false positives low, and it means **no findings ≠ passing** — those
criteria show as "Scan clear — verify" until the manual checklist confirms
them.

```bash
npx bt-a11y code                          # scan the current folder
npx bt-a11y code ./mobile --format markdown --out code-scan.md
npx bt-a11y code --level AAA --jira --min-severity high
```

## WCAG 2.2 coverage (all 86 criteria)

WCAG 2.2 has **86 success criteria** (31 A, 24 AA, 31 AAA). No tool can test
all of them automatically — automation reliably covers roughly a quarter to a
third — so the guided audit combines three sources and tracks every criterion:

| Source | Covers |
| --- | --- |
| React Native code scan | 11 criteria at AA (14 at AAA) — see rules above |
| axe / Lighthouse (websites) | ~22 criteria |
| Manual checklist (`src/checklist.ts`) | **All 86** — 70 checks, grouped where criteria are tested together; filtered by level and platform, and tailored per screen |

The report's coverage matrix lists each in-scope criterion (55 at AA) per
platform with one status:

Reports use only these five statuses:

| Status | Meaning |
| --- | --- |
| ✅ Passed under stated conditions | Every checklist line covering it (on every screen) is answered and none failed it |
| ❌ Failed (n) | n findings map to it (from any source) |
| ⬜ Untested | Not every line is answered yet. *Scan found nothing* means an automated check covers it and found nothing; that still needs manual confirmation, so it isn't a pass |
| ⊘ Blocked | The only lines left are on screens marked Blocked |
| ➖ Not applicable, with the reason | *No such content*: testers marked it not applicable (e.g. no video). *Web only*: it doesn't apply to the platform (Bypass Blocks, Multiple Ways, and Text Spacing on native apps) |

`report.json` includes the same matrix under `coverage`.

## Why

Manual audits are slow and inconsistent. This toolkit turns the repeatable parts
of an assessment into pure, testable functions that run anywhere (CI, Metro, a
browser), so every engagement starts from the same baseline and produces the same
report shape.

## Time estimates (running on a real client site)

Rough per-engagement effort once the toolkit is wired up. "Tool time" is mostly
unattended machine time; "analyst time" is the human work of reviewing,
validating, and de-duplicating. Estimates assume a **medium site/app (~15–30 key
screens)** and scale roughly linearly with screen count.

### Step 1 — Web tool auditing (issue list + severity + combined score)

Automated scanners run per page; a crawler batches them across the site.

| Tool | Setup | Run time (per page) | Analyst review | Notes |
| --- | --- | --- | --- | --- |
| **Lighthouse** | ~15 min | ~30–60 sec | — | Headless, fully automated |
| **axe DevTools** (axe-core) | ~30 min | ~5–15 sec | — | Injected via Puppeteer/Playwright |
| **WAVE** (API) | ~15 min | ~5–10 sec | — | Optional; needs paid API key |
| **Consolidate + dedupe + score** | — | seconds | ~2–4 hrs | Merge tools, validate severity, map WCAG |

**Step 1 total:** ~**3–5 hours** for a medium site (mostly analyst validation;
the scans themselves finish in minutes even across 30 pages).

### Step 2 — Test suites for code (interaction/state, e.g. `aria-expanded`)

Writing behavioral tests scanners can't do (focus traps, live regions, toggles).

| Activity | Estimate |
| --- | --- |
| Wire the shared matchers into the client repo | ~1–2 hrs |
| Author component interaction tests (per key component) | ~20–40 min each |
| Typical component set (10–20 components) | ~**6–12 hours** |

This is the most variable step — it depends on how many custom interactive
components the client has. Reusable components pay off fastest.

### Step 3 — Full report (automated, manual entered first)

| Activity | Estimate |
| --- | --- |
| Enter manual findings (screen reader, keyboard, gestures) | logged during manual testing |
| Generate consolidated report (automated) | ~**seconds** |
| Executive summary write-up / polish | ~2–4 hrs |

Once manual findings are entered as `Finding[]`, the scored report + scorecard +
Jira tickets generate near-instantly. The human time is the manual testing
itself (see [`docs/MANUAL_TESTING.md`](docs/MANUAL_TESTING.md)) and the exec
summary, not the report generation.

### Filtering (adds negligible time)

Filtering is a config/flag concern, not extra work:

| Filter | Cost |
| --- | --- |
| **Web vs Mobile** (`platforms` tag) | instant — same data, filtered view |
| **AA vs AAA** (`targetLevel`) | instant — re-scores from the same findings |
| **Run parts at a time** (individual `scan:*` / test scripts) | instant — each step is independent |

### Ballpark for a full medium-site engagement

| Phase | Effort |
| --- | --- |
| Step 1 — Web tool auditing | ~3–5 hrs |
| Step 2 — Code test suites | ~6–12 hrs |
| Step 3 — Manual testing + report | ~10–18 hrs (mostly manual AT testing) |
| **Total (Phase 1 assessment)** | **~20–35 hrs** |

> These are automation-inclusive estimates. They align with the ~34–40 hr Phase 1
> figure in [`docs/DEVELOPMENT_CHECKLISTS.md`](docs/DEVELOPMENT_CHECKLISTS.md) —
> the toolkit shifts hours away from repetitive scanning toward analysis and
> manual testing. Large or complex apps scale up; small apps scale down.

## Core concepts

Everything operates on a platform-agnostic `A11yNode` tree. Platform **adapters**
(you provide/serialize these) convert a React Native element tree or a web DOM
into `A11yNode`s, then the shared rules evaluate them identically.

```
A11yNode tree ──► rules ──► findings ──► scoring ──► report / Jira tickets
```

## Mobile app auditing (iOS & Android)

WAVE, Lighthouse, and axe DevTools all require a **web DOM**, so they do **not**
apply to native mobile apps. For a mobile-only project, ignore those tools and
use the mobile toolchain below. The audit is inherently **more manual** than web
— there is no DOM-style automated scanner for native mobile — so budget extra
time for VoiceOver/TalkBack testing.

> **What this repo does for a mobile audit today:** for **React Native** apps,
> an automated [source-code scan](#react-native-code-scan); for every app, the
> full manual checklist (all 86 WCAG 2.2 criteria), scoring, a
> [criteria coverage matrix](#wcag-22-coverage-all-86-criteria), reports, and
> Jira tickets. Screen-reader testing still happens on real devices. Code
> scanners for native Swift/Kotlin and Flutter, and imports for XCUITest /
> Espresso results, are on the [roadmap](#roadmap).

### Team setup

1. **Install and run the [guided audit](#guided-audit)** (Node 18+)
   in the client repo, or in an empty folder if you only have app builds.
   Choose **Mobile app**. For a React Native repo it finds the screens and
   scans the code; then it writes the per-screen checklist for testers to fill
   in.
2. **Skip the browser drivers.** Playwright, Chrome, and Lighthouse only matter
   if the app also has web surfaces (marketing site, web views, account
   portal). The guided audit only asks for them when you scan a website.
3. **Jira (optional)** — each person puts their own credentials in a `.env`
   file in the folder they run `bt-a11y` from. The CLI loads it automatically
   on Node 20.12+; on older Node, `export` the variables instead. Make sure
   `.env` is gitignored and never commit tokens.

   ```bash
   JIRA_BASE_URL=https://bluetread.atlassian.net
   JIRA_EMAIL=you@bluetread.com
   JIRA_API_TOKEN=...
   JIRA_PROJECT_KEY=ACME
   ```

   The guided audit asks for a minimum severity before filing; on the command
   line, always pass `--min-severity` so you don't file a ticket for every
   low-severity finding.

### Devices & tools per tester

| Platform | Required | Helpful |
| --- | --- | --- |
| **iOS** | Mac with Xcode (Accessibility Inspector → Audit), a **physical iPhone** for VoiceOver | XCUITest `performAccessibilityAudit()` if you have source access |
| **Android** | **Physical Android device** with TalkBack and the [Accessibility Scanner](https://play.google.com/store/apps/details?id=com.google.android.apps.accessibility.auditor) app | Android Studio Layout Inspector; Espresso `AccessibilityChecks.enable()` with source access |

Simulators/emulators are fine for Inspector audits, but **screen-reader testing
must be done on real hardware** — gestures, rotor, and announcement timing
differ.

### Before testing starts (get these from the client early)

- **Stack** — React Native, native Swift/Kotlin, or Flutter? This decides the
  toolchain (see the table below).
- **Builds** — TestFlight invites (iOS) and an APK or Play internal-testing
  track (Android). These usually take the longest to arrange.
- **Test accounts** for every role/state you need to reach (new user, paid
  user, empty state, error state).
- **Source access** (optional but valuable) — enables static linting and
  XCUITest/Espresso checks.
- **Screen/flow inventory** — one shared list with the **same screen names on
  both platforms** so iOS and Android findings line up in the report.

### Running the audit as a team

- **Split by platform, not by screen.** One person owns iOS + VoiceOver,
  another owns Android + TalkBack. Behavior diverges enough that per-platform
  ownership keeps findings consistent. `checklist.md` has a separate **iOS**
  part and **Android** part, so each tester fills in only their own part —
  share the one file (shared drive, or a branch; edits in different parts
  merge cleanly) and run `npx bt-a11y report` once both are done.
- **Work one testing pass at a time** through `checklist.md`: set up the tool
  once (e.g. VoiceOver on), test every listed screen, then move to the next
  pass. Optionally run Accessibility Inspector / Accessibility Scanner on each
  screen first and log real issues under the matching check.
- **Follow [`docs/MANUAL_TESTING.md`](docs/MANUAL_TESTING.md)** for what to
  test at each WCAG level, and
  [`docs/DEVELOPMENT_CHECKLISTS.md`](docs/DEVELOPMENT_CHECKLISTS.md) for the
  engagement phases.
- **Capture evidence** as you go — a screenshot or screen recording (with
  VoiceOver/TalkBack captions on) for every finding.

### Logging findings

The guided audit turns `checklist.md` into findings in this shape for you. If
you log findings some other way (a script, a spreadsheet import), record every finding in the
toolkit's `Finding` shape from day one — this is
what makes consolidation, scoring, and Jira tickets near-instant later. Tag the
platform so one report can be filtered to iOS, Android, or both:

```json
{
  "ruleId": "manual-focus-order",
  "title": "Checkout: focus jumps from 'Card number' to 'Place order'",
  "description": "With VoiceOver, swiping right from the card number field skips expiry and CVV.",
  "severity": "high",
  "wcag": [{ "id": "2.4.3", "name": "Focus Order", "level": "A" }],
  "nodeId": "Checkout > Payment",
  "platforms": ["ios"],
  "category": "Screen Reader",
  "source": "manual-voiceover",
  "remediation": "Group the expiry/CVV fields in reading order after card number.",
  "evidence": { "screenshot": "evidence/ios/checkout-focus.mov" }
}
```

Use `source` to record where it came from (`manual-voiceover`,
`manual-talkback`, `ios-inspector`, `android-scanner`, …). `category` is the
scorecard row the finding rolls up into. Reuse the guided audit's categories
(`Screen Reader`, `Keyboard & Focus`, `Forms`, `Images/Icons`, `Contrast`,
`Visual`, `Touch Targets`, `Gestures & Touch`, `Layout & Zoom`, `Content`,
`Media & Motion`, `Semantics`) so rows line up. In code, the
[`wcag()`](src/wcag.ts) helper looks up criteria by id and throws on ids that
aren't in `WCAG` in `src/wcag.ts`; add any missing criterion there. Keep evidence
and generated reports **outside the repo** or under `reports/` (gitignored) so
client data is never committed.

### Pick the toolchain by stack

| Stack | Static / source | On-device automated | Manual (required) |
| --- | --- | --- | --- |
| **React Native** | **`bt-a11y code`** (this toolkit's [code scan](#react-native-code-scan)) | iOS Accessibility Inspector, Android Accessibility Scanner | VoiceOver + TalkBack |
| **Native iOS** (Swift/UIKit/SwiftUI) | — | Xcode Accessibility Inspector Audit, XCUITest `performAccessibilityAudit()` | VoiceOver |
| **Native Android** (Kotlin/Java/Compose) | — | Accessibility Scanner, Espresso `AccessibilityChecks.enable()` | TalkBack |
| **Flutter** | Flutter a11y lints | Semantics debugger + native tools | VoiceOver + TalkBack |

### Three-layer workflow

1. **Static / source analysis** (automated, no device) — for React Native,
   `bt-a11y code` flags missing labels, roles, and states, disabled font
   scaling, locked orientation, low-contrast styles, small targets, and more
   (see [React Native code scan](#react-native-code-scan)).
2. **On-device automated scans** — Xcode Accessibility Inspector / XCUITest on
   iOS; Accessibility Scanner / Espresso on Android. These catch labels,
   contrast, touch-target size, and traits per screen.
3. **Manual assistive-tech testing** (catches what automation can't) — walk every
   primary flow with **VoiceOver** (iOS) and **TalkBack** (Android): focus order,
   announcements, form errors, modal focus, dynamic content.

### Example: React Native app, no web access

```
Discovery ─► confirm RN version, screens, flows, test accounts

Phase 1 Assessment (all inside `npx bt-a11y`):
  1. Code     → bt-a11y code: RN source + native config → Finding[] + signals
  2. iOS      → Accessibility Inspector Audit (optional, logged in the wizard)
  3. Android  → Accessibility Scanner (optional, logged in the wizard)
  4. Manual   → VoiceOver + TalkBack checklist, per platform, all in-scope criteria
  5. Report   → scorecard + findings + WCAG 2.2 coverage matrix + Jira
```

Every layer normalizes into the same `Finding` model, so a mobile-only
engagement still produces one unified scorecard, WCAG rollup, coverage matrix,
and Jira tickets — no web tooling involved.

## Quick start (library)

```ts
import { runAudit, formatConsole, formatMarkdown } from "@bluetread/accessibility-toolkit";

const tree = /* A11yNode from your adapter */;

const assessment = runAudit(tree, { platform: "react-native", targetLevel: "AA" });

console.log(formatConsole(assessment));
// Accessibility Assessment
// ────────────────────────────
// Overall Score: 62%
// Critical: 8
// ...
```

Findings from anywhere else (manual testing, native scanners, a spreadsheet)
can be scored the same way, and the manual checklist is available as data:

```ts
import {
  findingsToAssessment,
  checklistFor,
  howToFor,
  formatMarkdown,
} from "@bluetread/accessibility-toolkit";

const assessment = findingsToAssessment(findings, {
  platforms: ["ios", "android"],
  targetLevel: "AA",
});
console.log(formatMarkdown(assessment));

for (const item of checklistFor("ios", "AA")) {
  console.log(item.title, item.wcag, howToFor(item, "ios"));
}
```

## Quick start (CLI)

Run `bt-a11y` with no arguments for the
[guided audit](#guided-audit). The scripted commands below are for
CI and one-off scans: `audit` (audits an `A11yNode` tree JSON), `lighthouse`
and `axe` (scan live pages or convert a saved result), `code` (scans React
Native source), and `report` (rebuilds the guided audit's report).

```bash
# Audit an exported node tree:
bt-a11y audit ./examples/login-screen.json --platform react-native
bt-a11y audit ./tree.json --format markdown --out a11y-report.md

# Lighthouse — one page, many pages, a URL list, or a whole sitemap:
bt-a11y lighthouse https://example.com
bt-a11y lighthouse https://example.com https://example.com/about
bt-a11y lighthouse --urls ./urls.txt
bt-a11y lighthouse --sitemap https://example.com/sitemap.xml --format markdown --out a11y.md

# Convert a saved Lighthouse result — no Chrome needed:
bt-a11y lighthouse --lhr ./lighthouse-result.json

# axe-core (via Playwright) — same page/URL-list/sitemap options:
bt-a11y axe https://example.com
bt-a11y axe --sitemap https://example.com/sitemap.xml
bt-a11y axe --axe ./axe-result.json      # convert a saved axe result, no browser
```

> **Why `bt-a11y lighthouse` / `bt-a11y axe`?** When you install this package
> into another repo, only the compiled `dist/` ships — the `scripts/` folder does
> not. So the `bt-a11y` binary is how consumers run scans. Live scans need
> optional deps:
> - Lighthouse: `npm install -D lighthouse chrome-launcher`
> - axe: `npm install -D playwright @axe-core/playwright && npx playwright install chromium`

> **Getting only a few URLs from a sitemap?** Many sites publish a *sitemap
> index* (a sitemap of sitemaps). `--sitemap` automatically detects a
> `<sitemapindex>` and follows every child sitemap, so you get all the real page
> URLs instead of just the handful of child-sitemap links.

Options:

| Flag | Description | Default |
| --- | --- | --- |
| `--platform` | `web` \| `ios` \| `android` \| `react-native` (audit) | `web` |
| `--urls` | URL list file, one per line (`lighthouse`/`axe`) | — |
| `--sitemap` | Scan every page in a sitemap or sitemap index (`lighthouse`/`axe`) | — |
| `--lhr` | Read a saved Lighthouse result JSON (`lighthouse`) | — |
| `--axe` | Read a saved axe result JSON (`axe`) | — |
| `--level` | Target WCAG level `A` \| `AA` \| `AAA` | `AA` |
| `--format` | `console` \| `json` \| `markdown` | `console` |
| `--out` | Write report to a file | stdout |
| `--min-target` | Minimum touch target size (px/dp, audit) | `24` (AA) / `44` (AAA) |
| `--jira` | Create Jira tickets from findings | off |
| `--min-severity` | Only ticket findings at/above this severity | all |

## Baseline automated rules

Each rule maps to WCAG success criteria and is a pure function over the node tree.

| Rule id | Check | WCAG |
| --- | --- | --- |
| `interactive-accessible-name` | Interactive elements have an accessible name | 4.1.2 |
| `button-role` | Buttons expose `role="button"` | 4.1.2 |
| `image-accessibility` | Images/icons have alt text or are hidden | 1.1.1 |
| `touch-target-size` | Touch targets meet minimum size (24px AA / 44px AAA) | 2.5.8 / 2.5.5 |
| `input-label` | Inputs have labels | 3.3.2, 1.3.1 |
| `required-state` | Required fields expose their state | 3.3.2 |
| `disabled-state` | Disabled controls expose disabled state | 4.1.2 |
| `selected-state` | Selected controls expose selected state | 4.1.2 |
| `expanded-state` | Expandable controls expose expanded state | 4.1.2 |
| `status-announcement` | Important status changes are announced | 4.1.3 |
| `decorative-hidden` | Decorative elements are hidden from AT | 1.1.1 |
| `custom-component-props` | Custom components forward a11y props | 4.1.2 |
| `text-contrast` | Text meets minimum contrast | 1.4.3 / 1.4.6 |

## Test matchers

Assert accessibility on individual nodes inside unit tests:

```ts
import { expect } from "vitest";
import { a11yMatchers } from "@bluetread/accessibility-toolkit/matchers";

expect.extend(a11yMatchers);

expect(buttonNode).toHaveAccessibleName();
expect(buttonNode).toHaveRole("button");
expect(iconNode).toBeHiddenFromAccessibility();
expect(touchNode).toMeetTouchTargetSize(44);
```

## What unit tests catch that scanners can't

axe and WAVE are **snapshot scanners**: they inspect one rendered DOM state, at
one moment, and check static attributes. They are blind to anything requiring
**interaction, state changes, time, or knowledge of intent**. The unit-test
suite exists to cover exactly that gap.

> **axe / WAVE** — "Is the accessibility attribute present in this DOM snapshot?"
> **Unit tests** — "Does the component behave accessibly when state changes, time passes, or the user interacts?"

### 1. State that only exists after interaction

A scanner sees the page as it loads and can't click anything.

- **Accordion / disclosure** — does `aria-expanded` actually flip `false`→`true`
  when toggled?
- **Modal focus trap** — open a dialog, tab to the last element, tab again → does
  focus wrap back inside?
- **Menu / dropdown** — after opening, is focus moved to the first item? On `Esc`,
  does it close and return focus to the trigger?

```ts
fireEvent.click(getByRole("button", { name: "Details" }));
expect(getByRole("button", { name: "Details" })).toHaveAttribute("aria-expanded", "true");
```

### 2. Dynamic announcements

axe can confirm a `role="alert"` **exists**, but not that your code **puts the
error text into it at the right time**.

- Submit an invalid form → does the error message land in the live region so it's
  announced?
- A "Saved" toast — does it appear in an `aria-live` region *when the save
  completes*, not just exist empty in the DOM?

### 3. Focus management across flows

- After deleting a row, does focus move somewhere sensible (not to `<body>`,
  which strands screen-reader users)?
- After a route change in an SPA, is focus moved to the new page's heading?

### 4. Correct dynamic labels / values

axe checks a label **exists**; it can't verify it's the **right** label as data
changes.

- A "Like" button that toggles to "Unlike" — does the accessible name update with
  state?
- A slider whose `aria-valuenow` must track the actual value as you drag.
- A count badge — is "3 unread messages" announced, or just a bare "3"?

### 5. Conditional / edge-state rendering

Scanners test whatever state happens to be on screen.

- The **error state** of an input (only rendered after validation fails) — assert
  `aria-invalid` + `aria-describedby` point to the error.
- Loading / empty / disabled variants a page scan would never happen to catch.

### 6. Intent / meaning

- axe **can't tell** if an image is decorative or meaningful — it just warns
  "alt missing." A test for your `Avatar` component encodes the rule: *avatars
  must have the user's name as alt*.
- Whether a heading level is *correct* for the hierarchy vs. just *present*.

This is why the [baseline rules](#baseline-automated-rules) include behavioral
checks like `expanded-state`, `selected-state`, `status-announcement`, and
`custom-component-props` — the state/behavior checks a scanner structurally
cannot perform.

## Jira ticket creation

Turn findings into Jira Cloud issues (Atlassian Document Format descriptions,
priority mapped from severity, WCAG references included):

```ts
import { runAudit, createJiraTickets } from "@bluetread/accessibility-toolkit";

const assessment = runAudit(tree, { platform: "web" });

await createJiraTickets(assessment, {
  baseUrl: process.env.JIRA_BASE_URL!,
  email: process.env.JIRA_EMAIL!,
  apiToken: process.env.JIRA_API_TOKEN!,
  projectKey: "A11Y",
}, { minSeverity: "high" });
```

Or from the CLI with `--jira` (reads `JIRA_*` env vars).

## Scripts & tests reference

Everything you can run, what it does, and how. All arguments after `--` are
passed through to the underlying script.

### npm scripts

| Script | What it does | Run |
| --- | --- | --- |
| `build` | Compiles `src/` to `dist/` (JS + type declarations) via `tsc`. | `npm run build` |
| `dev` | Same as `build` but in watch mode — rebuilds on save. Useful with `npm link`. | `npm run dev` |
| `clean` | Deletes the `dist/` output folder. | `npm run clean` |
| `typecheck` | Type-checks `src` + `scripts` + `tests` with no emit. Fast correctness gate. | `npm run typecheck` |
| `lint` | Runs ESLint across the repo. | `npm run lint` |
| `lint:fix` | Runs ESLint and auto-fixes what it can. | `npm run lint:fix` |
| `test` | Runs **all** unit tests once (Vitest). | `npm test` |
| `test:watch` | Runs all tests in watch mode, re-running on change. | `npm run test:watch` |
| `test:coverage` | Runs all tests and produces a coverage report (`text` + `html`). | `npm run test:coverage` |
| `test:lighthouse` | Runs **only** the Lighthouse integration tests. | `npm run test:lighthouse` |
| `scan:lighthouse` | Standalone Lighthouse runner — one or many pages (see below). | `npm run scan:lighthouse -- <url> [<url> ...]` |
| `scan:axe` | Standalone axe-core runner (Playwright) — one or many pages. | `npm run scan:axe -- <url> [<url> ...]` |
| `prepublishOnly` | Cleans + builds before `npm publish`. Runs automatically on publish. | (automatic) |

### CLI (`bt-a11y`)

Available after `npm run build` as `node dist/cli.js` or, once installed, `bt-a11y`.
Reads `./.env` automatically on Node 20.12+ (for `JIRA_*` variables).

```bash
# Guided audit (same as plain `bt-a11y`): questions → scans → per-screen checklist:
node dist/cli.js start

# Build the audit from the scans + filled-in a11y-audit/checklist.md:
node dist/cli.js report
node dist/cli.js report --jira --min-severity high
node dist/cli.js report --no-pdf          # skip the summary PDF

# Install/check what the summary PDF needs (Chrome, pikepdf, veraPDF):
node dist/cli.js pdf-setup

# Update the toolkit in the current project to the latest commit on GitHub
# (respects a pinned version like #v0.4.0). `bt-a11y start` prints a notice
# when an update is available; set BT_A11Y_NO_UPDATE_CHECK=1 to turn it off.
node dist/cli.js update

# Keyboard tests (any OS, headless, seconds per page): every audit page + saved
# workflows; findings go on the checklist for review. 'bt-a11y kb --help' for options:
npx bt-a11y kb

# VoiceOver screen reader testing, from the repo you're auditing
# (workflows + transcripts in a11y-audit/screen-reader/; see screen-reader/README.md):
npx bt-a11y sr test
npx bt-a11y sr findings

# Scan a React Native project's source code:
node dist/cli.js code ./path/to/rn-app --format markdown --out code-scan.md

# Audit a node tree, print the console report:
node dist/cli.js audit ./examples/login-screen.json --platform react-native

# Write a Markdown report to a file:
node dist/cli.js audit ./tree.json --format markdown --out a11y-report.md

# Create Jira tickets from findings (reads JIRA_* env vars):
node dist/cli.js audit ./tree.json --jira --min-severity high
```

See [CLI options](#quick-start-cli) above for the full flag list.

### Standalone tool runners (`scripts/`)

These run independently of each other so you only run the tool you need.

#### `scripts/lighthouse.ts` — `npm run scan:lighthouse`

Runs a Lighthouse accessibility scan (or reads a saved result), converts it
through the toolkit, and prints/writes a report. Can also file Jira tickets.
Pass **multiple URLs** (or a URL list / sitemap) to scan every page and get one
combined report.

```bash
# Live scan (needs Chrome + optional deps):
npm install -D lighthouse chrome-launcher
npm run scan:lighthouse -- https://example.com

# Scan MANY pages -> one combined score/report:
npm run scan:lighthouse -- https://example.com https://example.com/about https://example.com/contact

# Scan every URL listed in a file (one URL per line, `#` comments allowed):
npm run scan:lighthouse -- --urls ./urls.txt

# Scan every page in a sitemap.xml:
npm run scan:lighthouse -- --sitemap https://example.com/sitemap.xml

# Convert a saved Lighthouse result — no Chrome needed:
npm run scan:lighthouse -- --lhr ./examples/sample-lighthouse-result.json

# Choose a format and write to a file:
npm run scan:lighthouse -- https://example.com --format markdown --out lh.md

# Save the raw Lighthouse result for offline/later runs:
npm run scan:lighthouse -- https://example.com --save-lhr ./lhr.json

# File Jira tickets from the findings:
npm run scan:lighthouse -- https://example.com --jira --min-severity high
```

When scanning multiple pages, every finding is tagged with the page it came
from (`evidence.page`), the overall score is the published formula (100 − 10/5/2/0.5
per critical/high/medium/low finding) over every page's findings, and the WCAG rollups aggregate every audit across all
pages. A page that fails to load is skipped with a warning rather than aborting
the whole run.

| Flag | Description | Default |
| --- | --- | --- |
| `<url> [<url> ...]` | One or more URLs to scan live (requires `lighthouse` + `chrome-launcher`). | — |
| `--urls <file>` | Read URLs to scan from a file (one per line, `#` comments ignored). | — |
| `--sitemap <url>` | Fetch a `sitemap.xml` and scan every `<loc>` URL in it. | — |
| `--lhr <file>` | Read a saved Lighthouse Result JSON instead of scanning. No Chrome needed. | — |
| `--level <A\|AA\|AAA>` | Target WCAG level. | `AA` |
| `--format <console\|json\|markdown>` | Report format. | `console` |
| `--out <file>` | Write the report to a file. | stdout |
| `--save-lhr <file>` | Save the raw Lighthouse result(s). | — |
| `--jira` | Create Jira tickets from findings (needs `JIRA_*` env vars). | off |
| `--min-severity <critical\|high\|medium\|low>` | Only ticket findings at/above this severity. | all |

### Test files (`tests/`)

Each file can be run on its own with `npx vitest run tests/<file>`.

| Test file | Covers | Run just this |
| --- | --- | --- |
| `tests/rules.test.ts` | The baseline automated rules (accessible name, roles, images, touch targets, labels, contrast, etc.). | `npx vitest run tests/rules.test.ts` |
| `tests/contrast.test.ts` | WCAG contrast math (`parseHex`, `contrastRatio`, large-text + threshold helpers). | `npx vitest run tests/contrast.test.ts` |
| `tests/audit.test.ts` | The audit runner, scoring, WCAG rollups, scorecard, and report formatters. | `npx vitest run tests/audit.test.ts` |
| `tests/jira.test.ts` | Jira payload building, severity filtering, and ticket creation (mocked fetch). | `npx vitest run tests/jira.test.ts` |
| `tests/lighthouse.test.ts` | Lighthouse → `Finding`/`Assessment` conversion and mappings. | `npm run test:lighthouse` |
| `tests/lighthouse-runner.test.ts` | URL discovery: URL list files, sitemaps, and sitemap indexes. | `npx vitest run tests/lighthouse-runner.test.ts` |
| `tests/axe.test.ts` | axe-core → `Finding`/`Assessment` conversion, WCAG tag mapping, multi-page merge. | `npx vitest run tests/axe.test.ts` |
| `tests/checklist.test.ts` | Manual checklist data (covers all 86 criteria, valid WCAG ids, level stacking, platform filtering) and `findingsToAssessment`. | `npx vitest run tests/checklist.test.ts` |
| `tests/rn-code-scan.test.ts` | The React Native code scanner against a generated mini-app: every rule, native config, signals, and no-guess cases (dynamic text, spread props). | `npx vitest run tests/rn-code-scan.test.ts` |
| `tests/update.test.ts` | Reading the installed commit from the project's lockfile, and pinned versions, for `bt-a11y update`. | `npx vitest run tests/update.test.ts` |
| `tests/context.test.ts` | Context docs: navigation-map tables (groups, nested stacks, deep links, "opens on"), Mermaid flows, and merging with screens found in code. | `npx vitest run tests/context.test.ts` |
| `tests/screens.test.ts` | Screen discovery: React Navigation (barrels, path aliases, `getComponent`, nested navigators skipped), static configs, expo-router, folder fallback, feature detection. | `npx vitest run tests/screens.test.ts` |
| `tests/checklist-md.test.ts` | The checklist file: planning (feature-tailored checks), the platform → testing pass → screen → checks layout, ⚑ findings under the right check, parsing marks/issues/Other findings, and carrying answers over (including from earlier layouts). | `npx vitest run tests/checklist-md.test.ts` |
| `tests/summary-pdf.test.ts` | Summary PDF data (cover fields, severity totals match the report, findings named by screen + platform, overrides) and reading veraPDF PASS/FAIL results. | `npx vitest run tests/summary-pdf.test.ts` |
| `tests/coverage.test.ts` | The WCAG 2.2 coverage matrix: level scoping and every status. | `npx vitest run tests/coverage.test.ts` |
| `tests/wizard.test.ts` | The guided audit end to end with scripted answers: React Native, non-RN mobile, and web flows; only setup prompts; checklist written and displayed; filled-in checklist → report; re-run keeps answers. | `npx vitest run tests/wizard.test.ts` |
| `tests/fixtures.ts` | Shared sample `A11yNode` tree used by rule/audit tests (not a test itself). | — |
| `tests/fixtures.lighthouse.ts` | Shared sample Lighthouse Result used by the Lighthouse test (not a test itself). | — |
| `tests/fixtures.axe.ts` | Shared sample axe result used by the axe test (not a test itself). | — |

### Common workflows

```bash
# Fast pre-commit gate:
npm run typecheck && npm run lint && npm test

# Iterate on a single area:
npm run test:watch            # everything, re-run on change
npx vitest tests/rules.test.ts  # just the rules, watch mode

# Try the toolkit against sample data (no external tools required):
node dist/cli.js audit ./examples/login-screen.json --platform react-native
npm run scan:lighthouse -- --lhr ./examples/sample-lighthouse-result.json

# Try the guided audit locally (run it from a scratch folder so the
# a11y-audit/ output doesn't land in this repo):
mkdir -p /tmp/demo-audit && cd /tmp/demo-audit && node ~/path/to/bt-a11y-toolkit/dist/cli.js
```

## Adding a new tool integration

The toolkit is the shared **core**. Each external tool (Lighthouse, axe, WAVE, …)
gets its own thin, independently-runnable script plus its own test — so you run
only what you need, not everything at once. To add one, follow this pattern:

1. `src/integrations/<tool>.ts` — a **pure** function converting the tool's
   output into the toolkit's `Finding`/`Assessment` model. No heavy deps, fully
   unit-testable.
2. `scripts/<tool>.ts` — a standalone runner; add a `"scan:<tool>"` npm script.
3. `tests/<tool>.test.ts` — its own test; add a `"test:<tool>"` npm script.
4. *(Optional)* Offer it in the guided audit: add it to `SCANNERS` (web) or
   `MOBILE_SCANNER` (mobile) in `src/wizard/index.ts`, wire its runner into
   `runStartCommand` in `src/cli.ts`, and extend `tests/wizard.test.ts`.

To add a **code-scan rule**, add it to `RN_RULES` and the checks in
`checkElement` in `src/code-scan/react-native.ts`, plus a case in the
`PROJECT` fixture in `tests/rn-code-scan.test.ts`. Its WCAG ids automatically
count toward the coverage matrix.

To add or change a **manual check**, edit `MANUAL_CHECKLIST` in
`src/checklist.ts` *and* the matching table in
[`docs/MANUAL_TESTING.md`](docs/MANUAL_TESTING.md). Any new WCAG criterion must
also be added to `src/wcag.ts` (the checklist test enforces this).

Because every tool normalizes into the same `Finding` model, results from
multiple sources can later be consolidated and deduplicated into one report.

Programmatic use (Lighthouse example):

```ts
import { lighthouseToAssessment, formatConsole } from "@bluetread/accessibility-toolkit";

const assessment = lighthouseToAssessment(lhr); // lhr = a Lighthouse Result
console.log(formatConsole(assessment));
```

## Project structure

```
src/
  types.ts           A11yNode, Finding, Rule, Assessment types
  wcag.ts            All 86 WCAG 2.2 success criteria
  utils.ts           Tree traversal + node predicates
  contrast.ts        WCAG contrast math (no deps)
  rules.ts           The 13 baseline automated rules
  audit.ts           Audit runner, scoring, scorecard, WCAG rollups
  report.ts          console / json / markdown formatters
  checklist.ts       Manual testing checklist as data — covers all 86 criteria
  context.ts         Context docs: parse navigation maps (tables + Mermaid flows), merge with code screens
  code-scan/
    react-native.ts  React Native source-code scanner (bt-a11y code)
    screens.ts       Screen discovery from navigation code + what each screen contains
  wizard/            Guided audit (bt-a11y start)
    index.ts         The flow: setup questions → automated checks → per-screen checklist
    checklist-md.ts  Plan, render, and parse a11y-audit/checklist.md
    session.ts       Setup + scan results (a11y-audit/session.json) + report output
    coverage.ts      WCAG 2.2 coverage matrix (status per criterion per platform)
    prompts.ts       Prompt interface (inquirer in the CLI, scripted in tests)
  integrations/
    jira.ts          Jira ticket creation
    lighthouse.ts    Lighthouse LHR -> Finding/Assessment (pure)
    lighthouse-runner.ts  Live Lighthouse scans + URL/sitemap discovery
    axe.ts           axe-core results -> Finding/Assessment (pure)
    axe-runner.ts    Live axe scans via Playwright
  pdf/
    summary.ts       Audit → executive-summary PDF data, and running the renderer
    pdfua.ts         PDF/UA-1: auto-installs pikepdf (~/.bt-a11y/pdf-venv), validates with veraPDF
  matchers/
    index.ts         Vitest/Jest assertion matchers
  update.ts          Update check (installed commit vs. GitHub) for bt-a11y update
  cli.ts             bt-a11y command line
assets/pdf/          PDF renderer (render.mjs, headless Chrome) + PDF/UA post-processor (pdfua_fix.py)
scripts/             Standalone, per-tool runners
  lighthouse.ts      npm run scan:lighthouse
  axe.ts             npm run scan:axe
tests/               Unit tests + fixtures
examples/            Sample A11yNode trees + Lighthouse/axe results
docs/                Engagement checklists + manual testing guide
```

## Tooling ecosystem (beyond this repo)

This toolkit is the **consolidation + reporting core**. It doesn't try to be a
device lab or replace commercial platforms — it ingests their output into one
branded, WCAG-scored, Jira-integrated report. Here's what a full engagement
stack looks like around it.

### What BrowserStack Accessibility premium would add

BrowserStack Accessibility is built on **axe-core** and adds a real-device cloud
and dashboards on top. Useful additions:

- **Real-device screen readers** — VoiceOver / TalkBack / JAWS on real hardware,
  no physical lab required for the bulk of testing.
- **Website Scanner** — scheduled, recurring axe scans across many URLs.
- **Workflow Analyzer** — record a journey (login → checkout) and scan each step,
  reaching **authenticated / multi-step** pages a plain URL scan can't.
- **Assisted / guided manual tests** — structured pass/fail capture for the
  manual bucket.
- **Real-device / browser matrix** — thousands of device/OS/browser combos for
  cross-platform coverage.
- **Dashboards & trends** — historical tracking and WCAG mapping.
- **CI/CD SDK** — Cypress / Playwright / Selenium / Jest integration.

**Cost:** paid SaaS, contact-sales/enterprise pricing (no free tier for the
accessibility product). Roughly **~$100+/user/month** billed annually at the low
end, scaling up by seats and device-cloud usage — get a current quote from
BrowserStack for exact numbers.

**Caveats:** it's axe-core underneath (same ~30–40% automated ceiling), it's
strongest on web (native app automation is still limited), and its reports live
in **its** dashboard — the branded, consolidated, multi-source report is still
this toolkit's job. It reduces but doesn't fully retire the need for **1–2
physical devices** for nuanced screen-reader gestures and final sign-off.

### What else you'd likely need (outside this repo + BrowserStack)

| Need | Option(s) | Notes |
| --- | --- | --- |
| **1–2 physical devices** | One modern iPhone + one Android | For fluid SR gestures, haptics, and final conformance sign-off — the "last mile" the cloud can't fully replicate |
| **Desktop screen readers** | NVDA (free), JAWS (paid), VoiceOver (macOS built-in) | For web SR testing not run through a cloud |
| **WAVE API** | WebAIM WAVE API | Optional; credit-based (~$0.01–0.04/credit). Only if a client wants WAVE specifically |
| **axe DevTools Pro** | Deque | Optional; adds guided tests + extra rules beyond free axe-core |
| **Color/contrast tooling** | TPGi Colour Contrast Analyser, Stark | For designer-side and edge-state contrast checks |
| **Jira (or tracker)** | Jira Cloud | Already integrated in this toolkit for ticket creation |
| **Design review** | Figma + a contrast/a11y plugin | Catch issues pre-build during Discovery |
| **CI runner** | GitHub Actions / GitLab CI | To run scans + unit tests automatically per PR |
| **Native test infra** | Xcode + XCUITest, Android Studio + Espresso, Maestro/Detox | For scripted on-device audits on mobile projects |
| **Human expertise** | Trained a11y tester(s) | The screen-reader *experience* and cognitive/usability judgment can't be automated |

### How it fits together

```
BrowserStack (real-device scans, SR on real HW, auth flows) ─┐
axe-core / Lighthouse / WAVE (scans) ───────────────────────┤
Unit-test suites (interaction/state) ───────────────────────┼─► Finding[] ─► THIS TOOLKIT
Physical-device + manual SR findings ───────────────────────┘        consolidate → score →
                                                                     scorecard + WCAG + Jira report
```

## Roadmap

- Code scanners for native iOS (Swift/SwiftUI/UIKit), Android (Kotlin/Compose/XML), and Flutter (React Native is done)
- Platform adapters (`@bluetread/accessibility-toolkit/adapters/react-native`, `/web`)
- Native mobile result imports (XCUITest `performAccessibilityAudit`, Android Espresso/ATF)
- WAVE result import (axe and Lighthouse are done)
- Merge guided-audit sessions from multiple testers (e.g. iOS + Android on separate machines) into one report
- PDF / executive-summary export from the guided audit
- BrowserStack result import (`integrations/browserstack.ts`)
- CI reporter (GitHub Actions annotations)
- Before/after comparison for Phase 3 verification

## License

UNLICENSED — internal BlueTread use only.
