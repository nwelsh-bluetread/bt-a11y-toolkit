/**
 * `bt-a11y sr capture`: while testing a website by hand with VoiceOver, a keyboard shortcut
 * saves what VoiceOver just said under the page you're on in checklist.md, as a
 * "> **Captured:** …" line, with a drafted issue when the phrase shows what's wrong
 * (see phrase.ts). The checklist page shows it on that page, to turn into an issue.
 *
 *   sr capture          capture once (what the shortcut runs)
 *   sr capture --setup  write the shortcut's AppleScript and explain how to bind a key to it
 *
 * Reading VoiceOver needs "Allow VoiceOver to be controlled with AppleScript", which
 * `npx @guidepup/setup` turns on.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ScreenInfo } from "../code-scan/screens.js";
import { checklistPath, loadSession, SESSION_DIR } from "../wizard/session.js";
import { draftFromPhrase, draftSuffix } from "./phrase.js";

export const CAPTURED_PREFIX = "> **Captured:**";

const samePage = (a: string, b: string) => {
  const norm = (u: string) => {
    try {
      const x = new URL(u);
      return `${x.host}${x.pathname.replace(/\/$/, "")}`.toLowerCase();
    } catch {
      return u.toLowerCase();
    }
  };
  return norm(a) === norm(b);
};

/**
 * checklist.md with a Captured line under the page at `url` in the Website part, or under its
 * App-wide section (with the URL) when the page isn't in the audit.
 */
export function insertCapture(md: string, screens: ScreenInfo[], phrase: string, url?: string): { md: string; screen?: string } {
  const screen = url ? screens.find((s) => s.kind === "web" && s.url && samePage(s.url, url)) : undefined;
  const quote = `“${phrase.replace(/\s+/g, " ").trim()}”`;
  // A drafted issue when the phrase shows what's wrong ("switch" alone: no name), for the checklist page to offer.
  const line = `${CAPTURED_PREFIX} ${quote}${!screen && url ? ` on ${url}` : ""}${draftSuffix(draftFromPhrase(phrase))}`;
  const lines = md.split("\n");
  const part = lines.findIndex((l) => /^# Website\b/.test(l));
  if (part < 0) throw new Error("checklist.md has no Website part: capturing works for websites tested in a Mac browser.");
  const end = lines.findIndex((l, i) => i > part && /^# /.test(l));
  const isTarget = (l: string) => (screen ? l === `### ${screen.name}` : /^### App-wide\b/.test(l));
  const heading = lines.findIndex((l, i) => i > part && (end < 0 || i < end) && isTarget(l));
  if (heading < 0) throw new Error(`Couldn't find the ${screen ? `"${screen.name}"` : "App-wide"} heading in checklist.md.`);

  // After the heading's own lines (how to get there, Blocked / Note / Modal / Captured lines).
  let last = heading;
  for (let i = heading + 1; i < lines.length && !/^#/.test(lines[i]!); i++) {
    if (/^\s*$/.test(lines[i]!)) continue;
    if (/^(>|\*[^*])/.test(lines[i]!)) last = i;
    else break;
  }
  const insert = lines[last]!.startsWith(CAPTURED_PREFIX) ? [line] : ["", line];
  lines.splice(last + 1, 0, ...insert);
  return { md: lines.join("\n"), ...(screen ? { screen: screen.name } : {}) };
}

function osa(script: string): string {
  return execFileSync("osascript", ["-e", script], { encoding: "utf8", timeout: 5000 }).trim();
}

const CHROMIUM = ["Google Chrome", "Google Chrome Canary", "Microsoft Edge", "Brave Browser", "Arc", "Chromium", "Vivaldi", "Opera"];

/** The URL in the frontmost browser window, if it's one AppleScript can ask (Safari and Chromium browsers; not Firefox). */
function frontUrl(): string | undefined {
  try {
    const app = osa('tell application "System Events" to return name of first application process whose frontmost is true');
    if (/^Safari/.test(app)) return osa(`tell application "${app}" to return URL of front document`) || undefined;
    if (CHROMIUM.includes(app)) return osa(`tell application "${app}" to return URL of active tab of front window`) || undefined;
  } catch {
    // No browser in front, or no permission to ask it: the capture goes under App-wide.
  }
  return undefined;
}

function voiceOverOn(): boolean {
  try {
    execFileSync("pgrep", ["-x", "VoiceOver"], { encoding: "utf8", timeout: 2000 });
  } catch {
    return false;
  }
  try {
    return osa('tell application "VoiceOver" to return running') !== "false";
  } catch {
    return false;
  }
}

function speak(text: string): void {
  try {
    osa(`tell application "VoiceOver" to output ${JSON.stringify(text)}`);
  } catch {
    // VoiceOver is off; the terminal output is enough.
  }
}

export function runCapture(argv: string[], cwd: string): void {
  if (argv.includes("--setup")) return setupCapture(cwd);
  const session = loadSession(cwd);
  const file = checklistPath(cwd);
  if (!session || !existsSync(file)) {
    process.stderr.write(`No audit checklist in ${join(cwd, SESSION_DIR)}. Run 'npx bt-a11y' there first.\n`);
    process.exitCode = 1;
    return;
  }
  // Checked the way Guidepup does, before asking VoiceOver anything: scripting it when it's off can start it.
  if (!voiceOverOn()) {
    process.stderr.write("VoiceOver is off: nothing to capture.\n");
    process.exitCode = 1;
    return;
  }
  let phrase: string;
  try {
    phrase = osa('tell application "VoiceOver" to return content of last phrase');
  } catch {
    process.stderr.write("Couldn't read VoiceOver. Run 'npx @guidepup/setup' once so scripts may read it.\n");
    process.exitCode = 1;
    return;
  }
  if (!phrase.trim() || phrase === "missing value") {
    speak("Nothing to capture");
    return;
  }
  const url = frontUrl();
  try {
    const { md, screen } = insertCapture(readFileSync(file, "utf8"), session.screens, phrase, url);
    // Write then rename, so the checklist page never reads half a file. The temp name ends in .md
    // like the checklist, so file watchers set to ignore .md files (e.g. Live Server) ignore it too.
    const tmp = file.replace(/checklist\.md$/, ".checklist.capture-tmp.md");
    writeFileSync(tmp, md);
    renameSync(tmp, file);
    const draft = draftFromPhrase(phrase);
    process.stdout.write(`Captured under ${screen ?? "App-wide"}: “${phrase}”${draft ? `\n  Suggested (${draft.criterion}): ${draft.text}` : ""}\n`);
    speak(`Captured${screen ? "" : " under App-wide"}`);
  } catch (err) {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    speak("Capture failed");
    process.exitCode = 1;
  }
}

/** Write an AppleScript that runs this capture for this audit, and say how to bind a key to it. */
function setupCapture(cwd: string): void {
  if (!loadSession(cwd)) {
    process.stderr.write(`No audit in ${join(cwd, SESSION_DIR)}. Run this from the folder you ran 'npx bt-a11y' in.\n`);
    process.exitCode = 1;
    return;
  }
  // The same node, loader flags (tsx in development) and CLI file that are running now.
  const command = [process.execPath, ...process.execArgv, process.argv[1]!, "sr", "capture"].map(shellQuote).join(" ");
  const dir = join(cwd, SESSION_DIR, "screen-reader");
  mkdirSync(dir, { recursive: true });
  const source = join(dir, "capture-shortcut.applescript");
  const compiled = join(dir, "capture-shortcut.scpt");
  writeFileSync(source, `-- Saves what VoiceOver just said under the current page in checklist.md (bt-a11y sr capture).\ndo shell script "cd " & quoted form of ${JSON.stringify(cwd)} & " && " & ${JSON.stringify(command)}\n`);
  try {
    execFileSync("osacompile", ["-o", compiled, source]);
  } catch {
    process.stderr.write(`Couldn't compile ${source}; bind the .applescript file instead.\n`);
  }
  process.stdout.write(`Wrote ${compiled}

Bind a key to it, either way:

  VoiceOver Keyboard Commander
    VoiceOver Utility › Commanders › Keyboard: turn on Keyboard Commander, add a key
    (e.g. Right Option + C), and set its command to Custom Commands › Run AppleScript,
    choosing the file above.

  Shortcuts app (works with VoiceOver on or off)
    New shortcut › add "Run Shell Script" with:  osascript ${shellQuote(compiled)}
    Then Shortcut Details (ⓘ) › Add Keyboard Shortcut.

The first capture asks permission to read VoiceOver, System Events, and your browser: allow them.
Each capture goes under the page open in the front Safari or Chrome/Edge window, and VoiceOver says "Captured".
In the checklist page it shows under "Captured from VoiceOver" on that page, ready to turn into an issue.
`);
}

const shellQuote = (s: string) => (/^[\w./:=@-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`);
