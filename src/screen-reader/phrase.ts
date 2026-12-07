/**
 * Draft an issue from one thing VoiceOver said, for `bt-a11y sr capture`.
 *
 * VoiceOver speaks a control as name, role and state in some order ("Wi-Fi, on, switch"),
 * so what's missing from the phrase usually says what's wrong: "switch" alone has no
 * name, "Notifications, switch" has no state. The draft is a starting point for the
 * auditor, who captured the phrase because something sounded wrong; phrases that
 * don't match a known pattern get no draft.
 */
import { GENERIC_LINK, IMAGE_FILE, UNLABELED_IMAGE } from "./analyze.js";

export interface PhraseDraft {
  /** WCAG criterion, e.g. "4.1.2". */
  criterion: string;
  /** Checklist check it belongs under, e.g. "sr-name-role-value". */
  check: string;
  /** Issue text, quoting what VoiceOver said. */
  text: string;
}

type Kind = "button" | "link" | "switch" | "checkbox" | "radio" | "field" | "image" | "control";

/** VoiceOver's spoken role names (Safari and Chrome on macOS), longest first so "radio button" beats "button". */
const ROLES: Array<[string, Kind, string]> = [
  ["secure edit text", "field", "Password field"],
  ["search text field", "field", "Search field"],
  ["text entry area", "field", "Text area"],
  ["pop up button", "button", "Pop-up button"],
  ["toggle button", "button", "Toggle button"],
  ["menu button", "button", "Menu button"],
  ["radio button", "radio", "Radio button"],
  ["visited link", "link", "Link"],
  ["text field", "field", "Text field"],
  ["edit text", "field", "Text field"],
  ["combo box", "field", "Combo box"],
  ["check box", "checkbox", "Checkbox"],
  ["checkbox", "checkbox", "Checkbox"],
  ["menu item", "control", "Menu item"],
  ["button", "button", "Button"],
  ["switch", "switch", "Switch"],
  ["toggle", "switch", "Toggle"],
  ["slider", "control", "Slider"],
  ["stepper", "control", "Stepper"],
  ["link", "link", "Link"],
  ["tab", "control", "Tab"],
  ["image", "image", "Image"],
  ["graphic", "image", "Image"],
];

/** Parts of a phrase that are state, position or structure, not the control's name. */
const STATE = /^(on|off|checked|unchecked|not checked|selected|not selected|mixed|pressed|not pressed|dimmed|expanded|collapsed|required|invalid data|visited|current page|has keyboard focus|clickable|group|web content|\d+ of \d+|heading level \d|list \d+ items?|selected \d+ of \d+)$/i;
/** A state word at the end or start of what's left once the role is peeled off ("on" in "on switch"). */
const STATE_WORD = "(not checked|not selected|invalid data|on|off|checked|unchecked|selected|mixed|pressed|dimmed|expanded|collapsed|required|visited|clickable)";
const STATE_AT_END = new RegExp(`(?:^|\\s)${STATE_WORD}$`, "i");
const STATE_AT_START = new RegExp(`^${STATE_WORD}(?:\\s|$)`, "i");
const STATE_OF: Partial<Record<Kind, RegExp>> = {
  switch: /^(on|off)$/i,
  checkbox: /^(checked|unchecked|not checked|mixed)$/i,
  radio: /^(selected|not selected|checked|unchecked|\d+ of \d+)$/i,
};
const STATE_NAMES: Partial<Record<Kind, string>> = { switch: "whether it's on or off", checkbox: "whether it's checked", radio: "whether it's selected" };
/** Names that are a symbol VoiceOver reads out, not what the control does. */
const SYMBOL = /^(times|x|multiplication sign|plus|minus|hyphen|dash|bullet|dot|ellipsis|horizontal ellipsis|vertical ellipsis|greater than|less than|right arrow|left arrow|up arrow|down arrow|chevron|hamburger|menu icon|[^\p{L}\p{N}\s])$/iu;
/** VoiceOver's usage hints ("You are currently on a button…"), when hints are on. */
const HINT = /\s*(You are currently on|To (click|select|press|activate|interact|exit|enter)|Press Control-Option)\b[\s\S]*$/i;

const quote = (s: string) => `“${s}”`;

export function draftFromPhrase(phrase: string): PhraseDraft | undefined {
  const said = phrase.replace(HINT, "").replace(/\s+/g, " ").trim().replace(/[.,]$/, "");
  if (!said) return undefined;
  const says = quote(said);

  if (UNLABELED_IMAGE.test(said)) {
    return { criterion: "1.1.1", check: "alt-text-meaningful", text: `Image has no text alternative: VoiceOver says ${says}, so users don't know what it shows.` };
  }
  if (IMAGE_FILE.test(said)) {
    return { criterion: "1.1.1", check: "alt-text-meaningful", text: `Image is named by its file name: VoiceOver says ${says} instead of what the image shows.` };
  }

  // Commas aren't reliable: VoiceOver's captured phrase often runs the parts together ("on switch").
  const parts = said.split(/\s*,\s*/).filter(Boolean);
  let role: [string, Kind, string] | undefined;
  const states: string[] = [];
  const nameParts: string[] = [];
  for (const part of parts) {
    const lower = part.toLowerCase();
    if (!role) {
      const r = ROLES.find(([spoken]) => lower === spoken);
      if (r) { role = r; continue; }
    }
    if (STATE.test(lower)) { states.push(lower); continue; }
    // A role at the end or start of the part ("Sign in button", "link Learn more"), then state words beside it.
    const r = !role ? ROLES.find(([spoken]) => lower.endsWith(` ${spoken}`) || lower.startsWith(`${spoken} `)) : undefined;
    if (!r) { nameParts.push(part); continue; }
    role = r;
    let rest = lower.endsWith(` ${r[0]}`) ? part.slice(0, -r[0].length - 1) : part.slice(r[0].length + 1);
    for (let m; (m = STATE_AT_END.exec(rest) ?? STATE_AT_START.exec(rest)); ) {
      states.push(m[1]!.toLowerCase());
      rest = (rest.slice(0, m.index) + rest.slice(m.index + m[0].length)).trim();
    }
    if (rest.trim()) nameParts.push(rest.trim());
  }
  const name = nameParts.join(", ");

  if (role) {
    const [, kind, label] = role;
    if (!name) {
      if (kind === "field") return { criterion: "3.3.2", check: "input-labels", text: `${label} has no label: VoiceOver says only ${says}, so users don't know what to enter.` };
      if (kind === "image") return { criterion: "1.1.1", check: "alt-text-meaningful", text: `Image has no text alternative: VoiceOver says only ${says}.` };
      return { criterion: "4.1.2", check: "sr-name-role-value", text: `${label} has no accessible name: VoiceOver says only ${says}, so users can't tell what it ${kind === "link" ? "leads to" : "does"}.` };
    }
    if (SYMBOL.test(name)) {
      return { criterion: "4.1.2", check: "sr-name-role-value", text: `${label}'s name is a symbol, not its purpose: VoiceOver says ${says}.` };
    }
    if (kind === "link" && GENERIC_LINK.test(name)) {
      return { criterion: "2.4.4", check: "link-purpose", text: `Link text ${quote(name)} doesn't say where it goes: VoiceOver says ${says}.` };
    }
    const stateOf = STATE_OF[kind];
    if (stateOf && !states.some((s) => stateOf.test(s))) {
      return { criterion: "4.1.2", check: "sr-name-role-value", text: `${label} doesn't announce ${STATE_NAMES[kind]}: VoiceOver says ${says}.` };
    }
    return undefined;
  }

  // No role: something that acts like a control but isn't exposed as one.
  if (name && (states.includes("clickable") || (states.includes("group") && name.split(" ").length <= 4))) {
    return { criterion: "4.1.2", check: "sr-name-role-value", text: `${quote(name)} has no role: VoiceOver says ${says} without saying it's a button or link, so users may not know they can activate it.` };
  }
  return undefined;
}

/** The captured line's draft suffix: ` → 4.1.2 `sr-name-role-value`: text`. The checklist page reads it back. */
export function draftSuffix(draft: PhraseDraft | undefined): string {
  return draft ? ` → ${draft.criterion} \`${draft.check}\`: ${draft.text}` : "";
}
