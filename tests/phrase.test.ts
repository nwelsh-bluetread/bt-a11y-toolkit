import { describe, expect, it } from "vitest";
import { draftFromPhrase, draftSuffix } from "../src/screen-reader/phrase.js";

const check = (phrase: string) => draftFromPhrase(phrase)?.check;
const crit = (phrase: string) => draftFromPhrase(phrase)?.criterion;

describe("draftFromPhrase", () => {
  it("flags a role with no name", () => {
    expect(draftFromPhrase("switch")).toEqual({
      criterion: "4.1.2",
      check: "sr-name-role-value",
      text: "Switch has no accessible name: VoiceOver says only “switch”, so users can't tell what it does.",
    });
    expect(draftFromPhrase("button")?.text).toMatch(/^Button has no accessible name/);
    expect(draftFromPhrase("off, switch")?.text).toMatch(/^Switch has no accessible name/);
    expect(draftFromPhrase("visited, link")?.text).toMatch(/can't tell what it leads to/);
  });

  it("sends unlabelled fields to input labels and images to text alternatives", () => {
    expect(draftFromPhrase("edit text")).toMatchObject({ criterion: "3.3.2", check: "input-labels" });
    expect(draftFromPhrase("secure edit text, required")?.text).toMatch(/^Password field has no label/);
    expect(crit("image")).toBe("1.1.1");
    expect(crit("unlabeled image")).toBe("1.1.1");
    expect(draftFromPhrase("icon-close.svg, image")?.text).toMatch(/file name/);
  });

  it("flags vague link text, symbol names and missing state", () => {
    expect(draftFromPhrase("Learn more, link")).toMatchObject({ criterion: "2.4.4", check: "link-purpose" });
    expect(draftFromPhrase("times, button")?.text).toMatch(/name is a symbol/);
    expect(draftFromPhrase("Notifications, switch")?.text).toBe("Switch doesn't announce whether it's on or off: VoiceOver says “Notifications, switch”.");
    expect(draftFromPhrase("Remember me, check box")?.text).toMatch(/whether it's checked/);
    expect(check("Wi-Fi, on, switch")).toBeUndefined();
    expect(check("Remember me, checked, checkbox")).toBeUndefined();
  });

  it("flags a clickable thing with no role", () => {
    expect(draftFromPhrase("Save, clickable")?.text).toMatch(/^“Save” has no role/);
  });

  it("drafts nothing when the phrase sounds fine or doesn't match", () => {
    for (const p of ["Sign in with microsoft, button", "Close, button", "group", "Welcome back to the scheduler", "heading level 2, Settings", ""]) {
      expect(draftFromPhrase(p), p).toBeUndefined();
    }
  });

  it("reads phrases without commas, as VoiceOver's captured phrase often comes", () => {
    expect(draftFromPhrase("on switch")?.text).toMatch(/^Switch has no accessible name: VoiceOver says only “on switch”/);
    expect(draftFromPhrase("Notifications switch")?.text).toMatch(/^Switch doesn't announce whether it's on or off/);
    expect(crit("Learn more link")).toBe("2.4.4");
    expect(crit("link Learn more")).toBe("2.4.4");
    expect(check("Email edit text")).toBeUndefined();
    expect(check("Sign in button")).toBeUndefined();
    expect(check("Wi-Fi on switch")).toBeUndefined();
    expect(check("Remember me checked checkbox")).toBeUndefined();
  });

  it("ignores VoiceOver's usage hints", () => {
    expect(draftFromPhrase("button. You are currently on a button. To click this button, press Control-Option-Space.")?.text).toMatch(/says only “button”/);
  });

  it("writes the suffix the checklist page reads", () => {
    expect(draftSuffix(draftFromPhrase("switch"))).toBe(" → 4.1.2 `sr-name-role-value`: Switch has no accessible name: VoiceOver says only “switch”, so users can't tell what it does.");
    expect(draftSuffix(undefined)).toBe("");
  });
});
