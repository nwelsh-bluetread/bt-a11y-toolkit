---
name: context-docs
description: Prepare an audit's context docs - the navigation map (every page or screen, how to reach it, and the dialogs on each), urls.txt, key workflows, and open questions - in the a11y-context/ format the toolkit reads. Either write them from the client's code, or produce the prompt the client pastes into their own AI. Use when the user asks for a sitemap, navigation map, nav map, page list, workflows or flows for an audit, what to tell a client to prompt their AI with, or to check an a11y-context folder.
---

# Context docs for an audit

The toolkit reads an `a11y-context/` folder before an audit (`npx bt-a11y` offers it as the context docs):

| File | Used for |
|---|---|
| `navigation-map.md` | Page/screen list and groups, "how to get there", modals on each page (checklist) |
| `urls.txt` | The pages a website audit scans (one URL per line) |
| `workflows.md` | The tasks to test end to end (sr-test-plan builds VoiceOver workflows from it) |
| `open-questions.md` | What to ask the client: accounts, flags, ids |

**The spec is the client prompt in `docs/client/ai-context-prompt.md`.** Read it first: in the toolkit repo, or from any folder with `npx bt-a11y context prompt`. Never restate the format from memory: that file is what the client gets, and what the parsers (`src/context.ts`) read.

## 1. Who writes them?

- **We have the code** (the client repo is open, or the user gives a path): write them yourself, step 2.
- **The client writes them** (no code access, or the user asks "what should the client prompt"): step 3.

If it's unclear, ask that one question.

## 2. Writing them from the code

Follow that prompt as if it were given to you, in the client repo:

1. Fill the three header lines from what you know: app name, website or mobile app, test environment URL (from the user, `a11y-audit/session.json` → `project.urls`, or `.env.example`/config). Ask for the test URL if it's nowhere.
2. Read the routing and navigation files and menus first, then each area's pages.
3. **Find every dialog in the code, not just the ones you notice on the way.** Search the whole repo for the app's dialog mechanisms, for example `MatDialog`, `bsModal`, `NgbModal`, `kendo-dialog`, `kendo-window`, `ejs-dialog`, `message.confirm`, `Swal.fire`, `<dialog`, `role="dialog"`, `react-modal`, Radix/Headless UI `Dialog`, `Modal` (React Native), bottom sheets, and `*modal*` / `*dialog*` component files. Every one should appear in `navigation-map.md`: as a `(dialog)` row under the page that opens it, or in a page's `Modals: …` note. List any you can't place in `open-questions.md`.
4. Write the four files into `a11y-context/` in the client repo. Change nothing else.
5. Check them (step 4).

## 3. The prompt for the client

1. Read the prompt (above).
2. Fill in the three header lines with what you know about this client (ask the user for anything missing: website or mobile, test URL). If the client has several repos (e.g. a web app and a separate booking site), give one filled-in prompt per repo.
3. Reply with:
   - the instructions from "What to do" in that file, reworded only as needed for this client;
   - the filled-in prompt in one `text` code block, ready to paste.
   Don't add our internal details (toolkit names, file paths on our machines, other clients).
4. The user can also send the whole `docs/client/ai-context-prompt.md` file as is (it's written for the client's developers).

## 4. Checking the folder

Run from the folder that contains `a11y-context/` (the client repo, or wherever the client's files were saved):

```bash
npx bt-a11y context check            # or: npx bt-a11y context check path/to/a11y-context
```

It prints what the audit will read (pages, groups, modals, flow links, URLs, workflows) and flags problems: no readable page tables, comments after URLs in `urls.txt`, and anything that looks like a password or key. Fix PROBLEM lines; read the notes. If the folder came from a client and has a secret in it, tell the user rather than quietly deleting it, so the client can rotate it.

Then report: the counts, the problems fixed, and the open questions the user needs to send the client. Next step: run `npx bt-a11y` in that folder; it offers the `a11y-context/` files as context docs and `a11y-context/urls.txt` as the page list.
