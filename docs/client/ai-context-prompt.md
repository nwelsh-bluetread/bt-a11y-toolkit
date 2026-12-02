# Preparing for your accessibility audit: map your app with AI

Before we test, we need a map of your app: every page or screen, how to reach it, the
dialogs that open from each one, and the main tasks people do. Your AI coding assistant
can write this from your code in about half an hour.

## What to do

1. Open your app's code in an AI coding assistant that can read the whole repository
   (for example Claude Code, Cursor, or GitHub Copilot in agent mode).
2. Fill in the three lines at the top of the prompt below, then paste the whole prompt in.
3. It creates a folder called `a11y-context` with four files. It doesn't change any code.
4. Skim `open-questions.md` and answer what you can.
5. Check that the files contain no passwords, API keys, or customer data, then send us
   the `a11y-context` folder.

If your app is split across several repositories (for example a web app and a separate
booking site), run it once in each.

## The prompt

```text
App name: [APP NAME]
Type: [website / web app]  or  [mobile app: iOS and Android]
Test environment: [BASE URL we'll test on, e.g. https://uat.example.com, or "app store test build"]

You are helping prepare an accessibility audit of this app. Read the code (routes,
navigation, menus, page and screen components, dialogs) and create a folder named
a11y-context/ in the repository root with the four files described below. Do not change
any other file. Work from the code, not guesses: if something can't be found in the code,
write "unknown" or add it to open-questions.md. Never include passwords, API keys,
tokens, or personal data.

1. a11y-context/navigation-map.md: every page (web) or screen (mobile) a user can reach.
   - Start with a "Sources" line listing the routing and navigation files you read, and a
     short legend for the Auth column.
   - Group pages under "## " section headings by area (e.g. "## Sign in", "## Settings").
   - In each section, one Markdown table with exactly these columns:
     | Route | Component | Deep link | Auth | Notes |
     * Route: the route name in backticks, e.g. `login`.
     * Component: the page/screen component file path in backticks.
     * Deep link: for a website, the URL path (e.g. `/app/settings`, with `:id` for
       parameters); for a mobile app, the deep link path, or — if there is none.
     * Auth: public, signed in, or the role/permission needed.
     * Notes: how a user gets there (which menu, button, or link), and anything that
       changes what's shown (feature flags, roles, empty states).
   - A layout, tab bar, or nested navigator that groups pages gets a bold row, e.g.
     | **`settings`** (opens on `profile`) | — | `/settings` | signed in | … |
     and the pages inside it are listed right below it with "↳ " before the route.
   - Dialogs, modals, popups, and bottom sheets have no URL, but list every one:
     * Put it right below the page that opens it, with "↳ (dialog) " before its name, e.g.
       | ↳ (dialog) `EditUserModal` | `src/users/edit-user-modal.tsx` | — | signed in | Row **Edit** button. |
       Use (dialog), (modal), (popup), or (sheet). Start Notes with how to open it.
     * A dialog opened from inside another dialog goes right below that dialog's row, also
       with "↳ (dialog) ".
     * Dialogs that can open on every page (e.g. account settings from the user menu,
       session timeout) go in their own section titled "## Shared dialogs (every page)".
     * Dialogs that belong to one page but are too many to nest go in a section named after
       that page, e.g. "## Scheduler dialogs".
     * If you only list them in a page's Notes, write them as "Modals: create user, edit user".
     * Panels and drawers that aren't modal: mark them "(panel)".
   - End with a Mermaid flowchart (```mermaid / flowchart TD) of how the main pages link to
     each other, using the route names as node ids, e.g. login --> dashboard.

2. a11y-context/urls.txt (websites only): the full URL of every page on the test
   environment, one per line, in the same order as the navigation map. Comments go on their
   own lines starting with "#", never after a URL. For URLs that need an id, use a
   placeholder and add a "# TODO" comment line above it saying what real id is needed.

3. a11y-context/workflows.md: the 5–10 most important tasks, most important first (sign
   in, the main thing people come to do, anything involving money or personal data).
   For each:
     ## Workflow: <name>
     - **Starts at:** <route> — <URL or deep link>
     - **Needs:** the account, role, data, or feature flag required
     - **Steps:** numbered, naming each control by its visible text in **bold**
     - **Success looks like:** what the user sees or hears when it worked
     - **Error paths:** what happens on bad input or failure, with the message text
     - **Interactive parts:** custom dropdowns, date pickers, dialogs, tabs, drag and drop,
       live updates, with their component files

4. a11y-context/open-questions.md: what the code can't tell us, as a numbered list: test
   accounts and roles needed, feature flags or settings that hide pages, real ids for URLs
   with parameters, pages reached only from emails or other apps, anything you weren't sure
   about.

When you're done, reply with how many pages, dialogs, and workflows you listed.
```

## What happens next

We load the folder into our audit toolkit. Each page becomes a section of the test
checklist, with how to reach it and the dialogs to open on it, and the workflows tell us
which tasks to test end to end.
