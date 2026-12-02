import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkContext } from "../src/context-check.js";

const folder = (files: Record<string, string>) => {
  const dir = mkdtempSync(join(tmpdir(), "a11y-context-"));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  return dir;
};

const navMap = `## Sign in

| Route | Component | Deep link | Auth | Notes |
|---|---|---|---|---|
| \`login\` | \`src/login.tsx\` | \`/login\` | public | First page. |
| ↳ (dialog) \`ForgotModal\` | \`src/forgot.tsx\` | — | public | **Forgot password?** link. |
`;

describe("bt-a11y context check", () => {
  it("counts pages, modals and workflows the way the audit reads them", () => {
    const { lines, ok } = checkContext(
      folder({
        "navigation-map.md": navMap,
        "urls.txt": "# Test environment\nhttps://uat.example.com/login\n",
        "workflows.md": "## Workflow: Sign in\n- **Starts at:** `login`\n- **Steps:**\n  1. Type.\n",
      }),
    );
    expect(ok).toBe(true);
    expect(lines[0]).toBe("navigation-map.md: 1 pages in 1 groups, 1 with a deep link / URL path, 1 modals, 0 flow links");
    expect(lines).toContain("urls.txt: 1 URLs, 0 TODO notes");
    expect(lines).toContain("workflows.md: 1 workflows");
  });

  it("flags what would break the audit: no map, comments after URLs, secrets", () => {
    const { lines, ok } = checkContext(
      folder({
        "notes.md": "Some notes. password: hunter2hunter2",
        "urls.txt": "https://uat.example.com/login  # sign in\n",
      }),
    );
    expect(ok).toBe(false);
    const problems = lines.filter((l) => l.includes("PROBLEM"));
    expect(problems.join("\n")).toMatch(/No navigation map/);
    expect(problems.join("\n")).toMatch(/aren't a bare URL/);
    expect(problems.join("\n")).toMatch(/notes\.md: looks like it contains a secret/);
  });
});
