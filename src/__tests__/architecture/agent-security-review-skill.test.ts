// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  extractCitedPaths,
  findMissingCitedPaths,
} from "../../../scripts/lib/architecture/cited-paths";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const skillPath = ".agents/skills/gato-security-review/SKILL.md";

const readRepoFile = (relative: string): string => {
  const file = path.join(repoRoot, relative);
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
};

const frontmatterOf = (content: string): string =>
  content.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? "";

const bodyOf = (content: string): string =>
  content.replace(/^---\r?\n[\s\S]*?\r?\n---/, "");

const frontmatterField = (content: string, field: string): string =>
  frontmatterOf(content)
    .match(new RegExp(`^${field}:[ \\t]*(.*)$`, "m"))?.[1]
    ?.trim() ?? "";

const descriptionIsSingleLine = (content: string): boolean => {
  const lines = frontmatterOf(content).split(/\r?\n/);
  const index = lines.findIndex((line) => line.startsWith("description:"));
  if (index === -1) {
    return false;
  }
  const value = lines[index].slice("description:".length).trim();
  if (value === "" || value.startsWith(">") || value.startsWith("|")) {
    return false;
  }
  const next = lines[index + 1];
  return next === undefined || /^[A-Za-z_-]+:/.test(next);
};

const appearsInOrder = (text: string, needles: string[]): boolean => {
  let cursor = 0;
  for (const needle of needles) {
    const index = text.indexOf(needle, cursor);
    if (index === -1) {
      return false;
    }
    cursor = index + needle.length;
  }
  return true;
};

const missingNeedles = (text: string, needles: string[]): string[] =>
  needles.filter((needle) => !text.includes(needle));

const headingLevel = (line: string): number =>
  line.match(/^(#{1,6}) /)?.[1].length ?? 0;

const sectionAfter = (text: string, heading: string): string => {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((line) => line.trim() === heading);
  if (start === -1) {
    return "";
  }
  const level = headingLevel(heading);
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => {
    const found = headingLevel(line);
    return found > 0 && found <= level;
  });
  return (end === -1 ? rest : rest.slice(0, end)).join("\n");
};

const stepOf = (text: string, number: number): string =>
  text
    .split(/^(?=(?:#{1,6} )?\d+\. )/m)
    .find((chunk) => chunk.replace(/^#{1,6} /, "").startsWith(`${number}. `)) ??
  "";

const sentencesOf = (text: string): string[] =>
  text
    .split(/(?<=[.!?])\s+|\r?\n/)
    .filter((sentence) => sentence.trim() !== "");

const keyOf = (script: string): string => script.replace(/^npm run /, "");

const npmScriptsIn = (text: string): string[] =>
  [...text.matchAll(/npm run ([\w:.-]+)/g)].map((match) => match[1]);

const GATO_ONLY_PREFIXES = [
  "docs/",
  "kit/",
  "gato/",
  "packages/gato-cli/",
  "packages/create-gato-app/",
];

const GATO_ONLY_FILES = [
  ".github/workflows/egress-check.yml",
  ".github/dependabot.yml",
  "SECURITY.md",
  "mutation-gate.json",
];

const backticked = (text: string): string[] =>
  [...text.matchAll(/`([^`\s]+)`/g)].map((match) => match[1].split("#")[0]);

const gatoOnlyCitations = (text: string): string[] =>
  backticked(text).filter(
    (cited) =>
      GATO_ONLY_PREFIXES.some((prefix) => cited.startsWith(prefix)) ||
      GATO_ONLY_FILES.includes(cited),
  );

const OPTIONAL_MODULES = [
  "api-keys",
  "audit-logs",
  "encryption",
  "jobs",
  "legal",
  "uploads",
];

const optionalModuleCitations = (text: string): string[] =>
  backticked(text).filter((cited) =>
    OPTIONAL_MODULES.some(
      (module) =>
        cited === `src/features/${module}` ||
        cited.startsWith(`src/features/${module}/`),
    ),
  );

const missingCitations = (text: string): string[] =>
  findMissingCitedPaths(text, (cited) =>
    fs.existsSync(path.join(repoRoot, cited)),
  );

const POLISH_LETTER = /[ąćęłńóśźż]/i;

const ACTION_WORD = /\b(edit|install|fix|auto-fix)\b/i;

const unsafeActionSentences = (text: string): string[] =>
  sentencesOf(text).filter(
    (sentence) =>
      ACTION_WORD.test(sentence) &&
      !/^[\s\-*>]*(\d+\.\s*)?never\b/i.test(sentence) &&
      !/suggest/i.test(sentence),
  );

const SEVERITIES = ["critical", "high", "medium", "low", "info"];

const STEP_TITLES = [
  "1. Scope and baseline",
  "2. Organization data and tenant scope",
  "3. Authentication, sessions and sign-up",
  "4. Service mode",
  "5. Uploads and storage",
  "6. API keys and encryption",
  "7. Environment and secrets",
  "8. Mail links",
  "9. Fetching URLs and files (SSRF)",
  "10. Headers, CSP, cookies",
  "11. Logging and PII",
  "12. Dependencies",
  "13. CI and repository",
  "14. Containers and deploy",
];

describe("frontmatterField", () => {
  it("reads the name field", () => {
    expect(
      frontmatterField("---\nname: a\ndescription: b\n---\n", "name"),
    ).toBe("a");
  });

  it("returns an empty string for a missing field", () => {
    expect(frontmatterField("---\nname: a\n---\n", "description")).toBe("");
  });

  it("tells gato-security-reviews from gato-security-review", () => {
    expect(
      frontmatterField("---\nname: gato-security-reviews\n---\n", "name"),
    ).not.toBe("gato-security-review");
  });
});

describe("descriptionIsSingleLine", () => {
  it("accepts a one-line description", () => {
    expect(
      descriptionIsSingleLine("---\nname: a\ndescription: one line\n---\nbody"),
    ).toBe(true);
  });

  it("rejects a folded description", () => {
    expect(
      descriptionIsSingleLine("---\nname: a\ndescription: >\n  folded\n---\n"),
    ).toBe(false);
  });

  it("rejects a continued description", () => {
    expect(
      descriptionIsSingleLine("---\nname: a\ndescription: x\n  y\n---\n"),
    ).toBe(false);
  });
});

describe("appearsInOrder", () => {
  it("accepts the given order", () => {
    expect(appearsInOrder("## A\n## B", ["## A", "## B"])).toBe(true);
  });

  it("rejects a swapped order", () => {
    expect(appearsInOrder("## B\n## A", ["## A", "## B"])).toBe(false);
  });

  it("rejects a missing needle", () => {
    expect(appearsInOrder("## A", ["## A", "## B"])).toBe(false);
  });
});

describe("missingNeedles", () => {
  it("returns nothing when every needle is present", () => {
    expect(missingNeedles("a $queryRaw b", ["$queryRaw"])).toEqual([]);
  });

  it("names every missing needle", () => {
    expect(
      missingNeedles("a", ["a", "$queryRaw", "withoutTenantScope"]),
    ).toEqual(["$queryRaw", "withoutTenantScope"]);
  });
});

describe("sectionAfter", () => {
  it("returns the text up to the next heading of the same level", () => {
    expect(sectionAfter("## A\none\n### sub\ntwo\n## B\nthree", "## A")).toBe(
      "one\n### sub\ntwo",
    );
  });

  it("returns the rest of the text for the last heading", () => {
    expect(sectionAfter("## A\none\n## B\nthree\nfour", "## B")).toBe(
      "three\nfour",
    );
  });

  it("returns an empty string for a missing heading", () => {
    expect(sectionAfter("## A\ntext", "## Z")).toBe("");
  });
});

describe("stepOf", () => {
  it("returns one numbered step up to the next number", () => {
    expect(stepOf("1. one\n2. two\nmore\n3. three", 2)).toBe("2. two\nmore\n");
  });

  it("returns one heading step up to the next heading", () => {
    expect(stepOf("### 1. one\nx\n### 2. two\ny\n### 3. three", 2)).toBe(
      "### 2. two\ny\n",
    );
  });

  it("returns an empty string for a missing step", () => {
    expect(stepOf("1. one", 7)).toBe("");
  });

  it("does not treat 12. as step 2", () => {
    expect(stepOf("12. twelve", 2)).toBe("");
  });
});

describe("extractCitedPaths", () => {
  it("extracts backticked repository paths only", () => {
    expect(
      extractCitedPaths("see `src/a/b.ts` and `npm run verify` and `x`"),
    ).toEqual(["src/a/b.ts"]);
  });
});

describe("missingCitations", () => {
  it("accepts an existing path", () => {
    expect(missingCitations("`package.json`")).toEqual([]);
  });

  it("names a path that does not exist", () => {
    expect(missingCitations("`src/shared/lib/auth/nope.ts`")).toEqual([
      "src/shared/lib/auth/nope.ts",
    ]);
  });
});

describe("gatoOnlyCitations", () => {
  it("accepts shipped paths", () => {
    expect(
      gatoOnlyCitations("`src/shared/lib/prisma.ts` `package.json`"),
    ).toEqual([]);
  });

  it("names a dependabot config", () => {
    expect(gatoOnlyCitations("see `.github/dependabot.yml`")).toEqual([
      ".github/dependabot.yml",
    ]);
  });

  it("names egress-check, docs, kit, gato and package paths", () => {
    expect(
      gatoOnlyCitations(
        "`.github/workflows/egress-check.yml` `docs/specs/a.md` `kit/modules/core.json` `gato/gato.json` `packages/gato-cli/src/cli.ts` `packages/create-gato-app/package.json` `SECURITY.md` `mutation-gate.json`",
      ),
    ).toEqual([
      ".github/workflows/egress-check.yml",
      "docs/specs/a.md",
      "kit/modules/core.json",
      "gato/gato.json",
      "packages/gato-cli/src/cli.ts",
      "packages/create-gato-app/package.json",
      "SECURITY.md",
      "mutation-gate.json",
    ]);
  });
});

describe("optionalModuleCitations", () => {
  it("accepts core features", () => {
    expect(
      optionalModuleCitations(
        "`src/features/auth/a.ts` `src/features/organizations/b.ts` `src/features/users/c.ts` `src/features/account/d.ts` `src/features/dashboard/e.ts` `src/features/`",
      ),
    ).toEqual([]);
  });

  it("names an optional module path", () => {
    expect(
      optionalModuleCitations(
        "`src/features/api-keys/env.ts` `src/features/uploads/` `src/features/jobs`",
      ),
    ).toEqual([
      "src/features/api-keys/env.ts",
      "src/features/uploads/",
      "src/features/jobs",
    ]);
  });
});

describe("npmScriptsIn", () => {
  it("lists the script names", () => {
    expect(
      npmScriptsIn("run `npm run verify` and `npm run task:guard -- --base x`"),
    ).toEqual(["verify", "task:guard"]);
  });

  it("keeps security-scan out of package.json scripts", () => {
    const scripts = JSON.parse(readRepoFile("package.json")).scripts as Record<
      string,
      string
    >;
    expect(keyOf("npm run security-scan") in scripts).toBe(false);
    expect("verify" in scripts).toBe(true);
  });
});

describe("Polish letters", () => {
  it("are detected in a body line", () => {
    expect(POLISH_LETTER.test("zażółć")).toBe(true);
    expect(POLISH_LETTER.test("Łódź")).toBe(true);
    expect(POLISH_LETTER.test("plain english")).toBe(false);
  });
});

describe("unsafeActionSentences", () => {
  it("accepts never and suggest sentences", () => {
    expect(
      unsafeActionSentences(
        "Never edit, install or fix anything; suggest the fix in words.\n- Never auto-fix a finding.\nSuggest a fix.",
      ),
    ).toEqual([]);
  });

  it("names an imperative fix sentence", () => {
    expect(unsafeActionSentences("Apply the fix to the file.")).toEqual([
      "Apply the fix to the file.",
    ]);
  });

  it("names an install sentence that only contains never later", () => {
    expect(unsafeActionSentences("Install it, never mind.")).toEqual([
      "Install it, never mind.",
    ]);
  });
});

describe("gato-security-review skill", () => {
  const skill = readRepoFile(skillPath);
  const body = bodyOf(skill);
  const whenToRun = sectionAfter(body, "## When to run");
  const rules = sectionAfter(body, "## Rules");
  const steps = sectionAfter(body, "## Steps");
  const report = sectionAfter(body, "## Report");

  it("has frontmatter name gato-security-review equal to its directory", () => {
    expect(skill).not.toBe("");
    expect(frontmatterField(skill, "name")).toBe("gato-security-review");
    expect(path.basename(path.dirname(skillPath))).toBe(
      frontmatterField(skill, "name"),
    );
  });

  it("has a single-line description with English and Polish triggers", () => {
    const description = frontmatterField(skill, "description");
    expect(descriptionIsSingleLine(skill)).toBe(true);
    expect(description.match(/"[^"]+"/g)?.length ?? 0).toBeGreaterThanOrEqual(
      2,
    );
    expect(description).toContain("security review");
    expect(description).toContain("przegląd bezpieczeństwa");
  });

  it("has the H1 title", () => {
    expect(body).toContain("# A security review of a GatoJS project");
  });

  it("has the headings When to run, Rules, Steps, Report in this order", () => {
    expect(
      appearsInOrder(body, [
        "## When to run",
        "## Rules",
        "## Steps",
        "## Report",
      ]),
    ).toBe(true);
  });

  it("lists the fourteen step titles in order", () => {
    expect(appearsInOrder(steps, STEP_TITLES)).toBe(true);
  });

  it("keeps the step titles inside the Steps section", () => {
    expect(missingNeedles(steps, STEP_TITLES)).toEqual([]);
  });

  it("cites only paths that exist in the repository", () => {
    expect(missingCitations(body)).toEqual([]);
  });

  it("cites at least one repository path", () => {
    expect(extractCitedPaths(body).length).toBeGreaterThan(5);
  });

  it("cites no gato-only path and no gatoOnly file", () => {
    expect(gatoOnlyCitations(body)).toEqual([]);
  });

  it("names only npm scripts that exist in package.json", () => {
    const scripts = JSON.parse(readRepoFile("package.json")).scripts as Record<
      string,
      string
    >;
    const names = npmScriptsIn(body);
    expect(names.length).toBeGreaterThan(0);
    expect(names.filter((name) => !(name in scripts))).toEqual([]);
  });

  it("cites no optional module path", () => {
    expect(optionalModuleCitations(body)).toEqual([]);
  });

  it("When to run covers organizationId and the services glob", () => {
    expect(whenToRun).not.toBe("");
    expect(
      missingNeedles(whenToRun, [
        "organizationId",
        "src/features/*/services/**",
      ]),
    ).toEqual([]);
  });

  it("Rules holds the read-only sentence", () => {
    expect(rules).toContain(
      "Never edit, install or fix anything; suggest the fix in words.",
    );
  });

  it("Report lists the severities in order and the required literals", () => {
    expect(report).not.toBe("");
    expect(appearsInOrder(report, SEVERITIES)).toBe(true);
    expect(report).toContain("path:line");
    expect(report).toContain("Not checked");
    expect(report.toLowerCase()).toContain("never paste a working exploit");
  });

  it("When to run holds the trigger paths, keywords and the not-triggered sentence", () => {
    expect(
      missingNeedles(whenToRun, [
        "src/shared/lib/auth/**",
        "src/shared/lib/tenant-scope/**",
        "package-lock.json",
        "$queryRaw",
        "withoutTenantScope",
        "security review: not triggered (no sensitive path or keyword)",
      ]),
    ).toEqual([]);
  });

  it("steps 2 and 4 name gato-code-review", () => {
    expect(stepOf(steps, 2)).toContain("gato-code-review");
    expect(stepOf(steps, 4)).toContain("gato-code-review");
  });

  it("is written in English without Polish letters", () => {
    expect(body).not.toBe("");
    expect(
      body.split(/\r?\n/).filter((line) => POLISH_LETTER.test(line)),
    ).toEqual([]);
  });

  it("states every edit, install or fix as a prohibition or a suggestion", () => {
    expect(body).not.toBe("");
    expect(unsafeActionSentences(body)).toEqual([]);
  });
});
