// @vitest-environment node
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { rootWorkflow } from "../../../packages/gato-cli/src/generate/root-workflows";
import { globToRegExp } from "../../lib/architecture/glob";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const CANONICAL_CLASSIFIER = `docs_only=false
if [ "$EVENT_NAME" = "pull_request" ]; then
  changed_file="$RUNNER_TEMP/changed-paths"
  if git diff -z --name-only --no-renames "origin/$BASE_REF"...HEAD > "$changed_file" \\
    && [ -s "$changed_file" ] \\
    && ! grep -zqv '^docs/' "$changed_file"; then
    docs_only=true
  fi
fi
echo "docs_only=$docs_only" >> "$GITHUB_OUTPUT"
`;

const SIMPLE_IF =
  "${{ !cancelled() && needs.changes.outputs.docs_only != 'true' }}";
const VERIFY_IF = "${{ !cancelled() }}";
const ASSEMBLE_IF =
  "${{ !cancelled() && needs.cli.result == 'success' && needs.changes.outputs.docs_only != 'true' }}";

interface Step {
  id?: string;
  name?: string;
  env?: Record<string, string>;
  run?: string;
}

interface Job {
  needs?: string | string[];
  if?: string;
  steps?: Step[];
}

interface Workflow {
  defaults?: { run?: { "working-directory"?: string } };
  jobs: Record<string, Job>;
}

const GATED: Record<string, Record<string, string>> = {
  "gatojs.yml": {
    assemble: ASSEMBLE_IF,
    "storage-presets": SIMPLE_IF,
    "update-from-previous-release": SIMPLE_IF,
  },
  "packages.yml": { smoke: SIMPLE_IF },
  "ci.yml": { integration: SIMPLE_IF, verify: VERIFY_IF },
};

const UNGATED: Record<string, string[]> = {
  "gatojs.yml": ["cli", "release-scripts", "cli-package"],
  "packages.yml": ["create-gato-app"],
  "ci.yml": [],
};

const KIT_ONLY_PATH = /(?<![\w.-])(?:scripts\/)?gato\/[\w.-]/;

function loadWorkflow(file: string): Workflow {
  return parse(
    readFileSync(path.join(repoRoot, ".github/workflows", file), "utf8"),
  ) as Workflow;
}

function needsOf(job: Job): string[] {
  if (job.needs === undefined) {
    return [];
  }
  return Array.isArray(job.needs) ? job.needs : [job.needs];
}

function findWorkflowProblems(file: string, workflow: Workflow): string[] {
  const problems: string[] = [];
  const changes = workflow.jobs.changes;
  const classify = changes?.steps?.find((step) => step.id === "classify");
  if (!changes || !classify) {
    problems.push(`${file}: missing job changes with step classify`);
  } else {
    if (file !== "ci.yml" && classify.run !== CANONICAL_CLASSIFIER) {
      problems.push(`${file}: classify run differs from the canonical text`);
    }
    if (classify.env?.EVENT_NAME !== "${{ github.event_name }}") {
      problems.push(`${file}: EVENT_NAME is not taken from env`);
    }
    if (classify.env?.BASE_REF !== "${{ github.base_ref }}") {
      problems.push(`${file}: BASE_REF is not taken from env`);
    }
    if ((classify.run ?? "").includes("${{")) {
      problems.push(`${file}: expression inside run`);
    }
  }
  for (const [name, expected] of Object.entries(GATED[file] ?? {})) {
    const job = workflow.jobs[name];
    if (!job) {
      problems.push(`${file}: job ${name} is missing`);
      continue;
    }
    if (!needsOf(job).includes("changes")) {
      problems.push(`${file}: ${name} does not need changes`);
    }
    if (job.if !== expected) {
      problems.push(`${file}: ${name} has the wrong if`);
    }
    if (name === "assemble") {
      if (!needsOf(job).includes("cli")) {
        problems.push(`${file}: assemble does not need cli`);
      }
      if (!(job.if ?? "").includes("needs.cli.result == 'success'")) {
        problems.push(
          `${file}: assemble if lacks needs.cli.result == 'success'`,
        );
      }
    }
    if (!(job.if ?? "").includes("!cancelled()")) {
      problems.push(`${file}: ${name} if lacks !cancelled()`);
    }
  }
  for (const name of UNGATED[file] ?? []) {
    const job = workflow.jobs[name];
    if (!job) {
      problems.push(`${file}: job ${name} is missing`);
      continue;
    }
    if ((job.if ?? "").includes("needs.changes")) {
      problems.push(`${file}: ${name} must not be gated`);
    }
    if (needsOf(job).includes("changes")) {
      problems.push(`${file}: ${name} must not need changes`);
    }
  }
  if (file === "ci.yml") {
    for (const [name, job] of Object.entries(workflow.jobs)) {
      for (const step of job.steps ?? []) {
        if (KIT_ONLY_PATH.test(step.run ?? "")) {
          problems.push(`${file}: ${name} references a kit-only path`);
        }
      }
    }
  }
  return problems;
}

function findGatoOnlyProblems(gatoOnly: string[]): string[] {
  return gatoOnly.includes("docs/**") ? [] : ["gatoOnly lacks docs/**"];
}

function findModuleFileProblems(modules: Record<string, string[]>): string[] {
  const problems: string[] = [];
  for (const [module, files] of Object.entries(modules)) {
    for (const entry of files) {
      if (entry.startsWith("docs/") || globToRegExp(entry).test("docs/a.md")) {
        problems.push(`${module}: files entry ${entry} reaches docs/`);
      }
    }
  }
  return problems;
}

const DOCS_READ =
  /(?:readFile|readFileSync|existsSync|readdir|readdirSync|statSync|createReadStream|join|resolve)\w*\([^)]*["'`][^"'`]*\bdocs(?:\/|["'`])/;

function findCliDocsReads(sources: { file: string; text: string }[]): string[] {
  return sources
    .filter((source) => DOCS_READ.test(source.text))
    .map((source) => source.file);
}

function listCliSources(dir: string): { file: string; text: string }[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return entry.name === "__tests__" ? [] : listCliSources(full);
    }
    if (
      !/\.(ts|tsx|mjs|js)$/.test(entry.name) ||
      /\.(test|spec)\./.test(entry.name)
    ) {
      return [];
    }
    return [
      { file: path.relative(repoRoot, full), text: readFileSync(full, "utf8") },
    ];
  });
}

function loadModuleFiles(): Record<string, string[]> {
  const dir = path.join(repoRoot, "gato/modules");
  return Object.fromEntries(
    readdirSync(dir)
      .filter((name) => name.endsWith(".json"))
      .map((name) => {
        const manifest = JSON.parse(
          readFileSync(path.join(dir, name), "utf8"),
        ) as { files?: string[] };
        return [name, manifest.files ?? []];
      }),
  );
}

const tempRoots: string[] = [];

afterEach(() => {
  for (const root of tempRoots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

interface ClassifierCase {
  workflow?: string;
  project?: string;
  baseFiles?: string[];
  write?: string[];
  remove?: string[];
  move?: [string, string][];
  eventName?: string;
  baseRef?: string;
}

function git(cwd: string, ...args: string[]): void {
  execFileSync(
    "git",
    [
      "-c",
      "user.name=t",
      "-c",
      "user.email=t@example.com",
      "-c",
      "commit.gpgsign=false",
      ...args,
    ],
    { cwd, stdio: "pipe" },
  );
}

function put(root: string, file: string, content: string): void {
  const full = path.join(root, file);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, content);
}

function classifierOf(
  workflowFile: string,
  project: string | undefined,
): { script: string; workingDirectory: string } {
  const source = readFileSync(
    path.join(repoRoot, ".github/workflows", workflowFile),
    "utf8",
  );
  const workflow = parse(
    project === undefined
      ? source
      : rootWorkflow(
          source,
          `${project}/.github/workflows/${workflowFile}`,
          project,
        ),
  ) as Workflow;
  const step = workflow.jobs.changes?.steps?.find(
    (entry) => entry.id === "classify",
  );
  return {
    script: step?.run ?? "exit 1",
    workingDirectory: workflow.defaults?.run?.["working-directory"] ?? ".",
  };
}

function runClassifier(options: ClassifierCase): string {
  const { script, workingDirectory } = classifierOf(
    options.workflow ?? "ci.yml",
    options.project,
  );
  const root = mkdtempSync(path.join(tmpdir(), "docs-only-"));
  tempRoots.push(root);
  const temp = path.join(root, "runner-temp");
  mkdirSync(temp);
  const repo = path.join(root, "repo");
  mkdirSync(repo);
  git(repo, "init", "-q", "-b", "main");
  put(repo, "keep.txt", "keep");
  put(repo, path.join(workingDirectory, "package.json"), "{}");
  for (const file of options.baseFiles ?? []) {
    put(repo, file, `content of ${file}`);
  }
  git(repo, "add", "-A");
  git(repo, "commit", "-q", "-m", "base");
  git(repo, "update-ref", "refs/remotes/origin/main", "HEAD");
  git(repo, "checkout", "-q", "-b", "feature");
  for (const file of options.write ?? []) {
    put(repo, file, `new content of ${file}`);
  }
  for (const file of options.remove ?? []) {
    rmSync(path.join(repo, file));
  }
  for (const [from, to] of options.move ?? []) {
    mkdirSync(path.dirname(path.join(repo, to)), { recursive: true });
    git(repo, "mv", from, to);
  }
  const hasChanges = Boolean(
    (options.write ?? []).length ||
    (options.remove ?? []).length ||
    (options.move ?? []).length,
  );
  if (hasChanges) {
    git(repo, "add", "-A");
    git(repo, "commit", "-q", "-m", "change");
  }
  const output = path.join(root, "github-output");
  writeFileSync(output, "");
  execFileSync("bash", ["-e", "-c", script], {
    cwd: path.join(repo, workingDirectory),
    stdio: "pipe",
    env: {
      NODE_ENV: "test",
      PATH: process.env.PATH ?? "",
      HOME: root,
      EVENT_NAME: options.eventName ?? "pull_request",
      BASE_REF: options.baseRef ?? "main",
      GITHUB_OUTPUT: output,
      RUNNER_TEMP: temp,
    },
  });
  const line = readFileSync(output, "utf8").trim();
  return line.replace(/^docs_only=/, "");
}

describe.each(["ci.yml", "packages.yml"])(
  "docs-only classifier of %s in a project at the root",
  (workflow) => {
    it("is true for a single file under docs/", () => {
      expect(runClassifier({ workflow, write: ["docs/specs/a.md"] })).toBe(
        "true",
      );
    });

    it("is true for files under several docs/ subdirectories", () => {
      expect(
        runClassifier({
          workflow,
          write: ["docs/specs/a.md", "docs/plans/b.md", "docs/adrs/c.md"],
        }),
      ).toBe("true");
    });

    it("is false when a docs file changes together with src/app/page.tsx", () => {
      expect(
        runClassifier({
          workflow,
          write: ["docs/specs/a.md", "src/app/page.tsx"],
        }),
      ).toBe("false");
    });

    it("is false for README.md at the root", () => {
      expect(runClassifier({ workflow, write: ["README.md"] })).toBe("false");
    });

    it("is false for docs-extra/a.md because the prefix is docs/", () => {
      expect(runClassifier({ workflow, write: ["docs-extra/a.md"] })).toBe(
        "false",
      );
    });

    it("is false for a file moved from docs/a.md to src/a.md", () => {
      expect(
        runClassifier({
          workflow,
          baseFiles: ["docs/a.md"],
          move: [["docs/a.md", "src/a.md"]],
        }),
      ).toBe("false");
    });

    it("is false for a file moved from src/a.md into docs/a.md", () => {
      expect(
        runClassifier({
          workflow,
          baseFiles: ["src/a.md"],
          move: [["src/a.md", "docs/a.md"]],
        }),
      ).toBe("false");
    });

    it("is true when docs/a.md is only deleted", () => {
      expect(
        runClassifier({
          workflow,
          baseFiles: ["docs/a.md"],
          remove: ["docs/a.md"],
        }),
      ).toBe("true");
    });

    it("is false for an empty diff", () => {
      expect(runClassifier({ workflow })).toBe("false");
    });

    it("is false for a push event even when only docs/a.md changed", () => {
      expect(
        runClassifier({ workflow, write: ["docs/a.md"], eventName: "push" }),
      ).toBe("false");
    });

    it("is false for a workflow_dispatch event", () => {
      expect(
        runClassifier({
          workflow,
          write: ["docs/a.md"],
          eventName: "workflow_dispatch",
        }),
      ).toBe("false");
    });

    it("is false and does not abort when the base branch does not exist", () => {
      expect(
        runClassifier({
          workflow,
          write: ["docs/a.md"],
          baseRef: "no-such-branch",
        }),
      ).toBe("false");
    });

    it("is true for docs/a b.md with a space", () => {
      expect(runClassifier({ workflow, write: ["docs/a b.md"] })).toBe("true");
    });

    it("is true for the non-ASCII path docs/café.md", () => {
      expect(runClassifier({ workflow, write: ["docs/café.md"] })).toBe("true");
    });

    it("is false for docs/café.md together with src/a.ts", () => {
      expect(
        runClassifier({ workflow, write: ["docs/café.md", "src/a.ts"] }),
      ).toBe("false");
    });

    it("is false for a non-ASCII path outside docs/", () => {
      expect(runClassifier({ workflow, write: ["src/café.ts"] })).toBe("false");
    });
  },
);

describe("docs-only classifier of the root copy of ci.yml", () => {
  it.each<[string, string, string[], string]>([
    ["only its docs/ changed", "frontend", ["frontend/docs/a.md"], "true"],
    [
      "its docs/ and its code changed",
      "frontend",
      ["frontend/docs/a.md", "frontend/src/a.ts"],
      "false",
    ],
    [
      "its docs/ and a file of the backend changed",
      "frontend",
      ["frontend/docs/a.md", "backend/a.py"],
      "false",
    ],
    [
      "its docs/ and the docs/ of the repository changed",
      "frontend",
      ["frontend/docs/a.md", "docs/b.md"],
      "false",
    ],
    [
      "only the docs/ of the repository changed",
      "frontend",
      ["docs/b.md"],
      "false",
    ],
    [
      "only a folder that starts with docs changed",
      "frontend",
      ["frontend/docs-extra/a.md"],
      "false",
    ],
    [
      "only the same path deeper in the repository changed",
      "frontend",
      ["backend/frontend/docs/a.md"],
      "false",
    ],
    [
      "only a file in its docs/ with a space and an accent changed",
      "frontend",
      ["frontend/docs/café menu.md"],
      "true",
    ],
    [
      "only its docs/ changed two levels down",
      "apps/web",
      ["apps/web/docs/a.md"],
      "true",
    ],
    [
      "only its docs/ changed and its name has a dot",
      "app.web",
      ["app.web/docs/a.md"],
      "true",
    ],
    [
      "the changed folder matches its name only as a regular expression",
      "app.web",
      ["appXweb/docs/a.md"],
      "false",
    ],
    [
      "only its docs/ changed and its name has a star",
      "app*web",
      ["app*web/docs/a.md"],
      "true",
    ],
    [
      "the changed folder matches its name only as a glob",
      "app*web",
      ["appXweb/docs/a.md"],
      "false",
    ],
    ["nothing changed", "frontend", [], "false"],
  ])("when %s (project in %s)", (_name, project, write, docsOnly) => {
    expect(runClassifier({ project, write })).toBe(docsOnly);
  });

  it("is false for a file moved from the backend into its docs/", () => {
    expect(
      runClassifier({
        project: "frontend",
        baseFiles: ["backend/a.md"],
        move: [["backend/a.md", "frontend/docs/a.md"]],
      }),
    ).toBe("false");
  });

  it("is false for a push that changed only docs/ of the project", () => {
    expect(
      runClassifier({
        project: "frontend",
        write: ["frontend/docs/a.md"],
        eventName: "push",
      }),
    ).toBe("false");
  });
});

describe("changes job in the kit-only workflows", () => {
  it.each(["gatojs.yml", "packages.yml"])(
    "%s passes the structure checks",
    (file) => {
      expect(findWorkflowProblems(file, loadWorkflow(file))).toEqual([]);
    },
  );

  it.each(["gatojs.yml", "packages.yml"])(
    "%s has the canonical classify step",
    (file) => {
      const step = loadWorkflow(file).jobs.changes?.steps?.find(
        (entry) => entry.id === "classify",
      );
      expect(step?.run).toBe(CANONICAL_CLASSIFIER);
    },
  );

  it("gates assemble with the cli-aware if", () => {
    const job = loadWorkflow("gatojs.yml").jobs.assemble;
    expect(job?.if).toBe(ASSEMBLE_IF);
    expect(needsOf(job as Job).sort()).toEqual(["changes", "cli"]);
  });

  it("gates smoke with the simple if", () => {
    const job = loadWorkflow("packages.yml").jobs.smoke;
    expect(job?.if).toBe(SIMPLE_IF);
    expect(needsOf(job as Job)).toContain("changes");
  });

  it("reports assemble when its if is removed in a fixture", () => {
    const workflow = structuredClone(loadWorkflow("gatojs.yml"));
    delete (workflow.jobs.assemble as Job).if;
    expect(findWorkflowProblems("gatojs.yml", workflow).join("\n")).toContain(
      "assemble",
    );
  });

  it("reports storage-presets when changes is dropped from its needs in a fixture", () => {
    const workflow = structuredClone(loadWorkflow("gatojs.yml"));
    (workflow.jobs["storage-presets"] as Job).needs = [];
    expect(findWorkflowProblems("gatojs.yml", workflow).join("\n")).toContain(
      "storage-presets",
    );
  });

  it("reports smoke when its if is removed in a fixture", () => {
    const workflow = structuredClone(loadWorkflow("packages.yml"));
    delete (workflow.jobs.smoke as Job).if;
    expect(findWorkflowProblems("packages.yml", workflow).join("\n")).toContain(
      "smoke",
    );
  });

  it("reports cli when it is gated in a fixture", () => {
    const workflow = structuredClone(loadWorkflow("gatojs.yml"));
    (workflow.jobs.cli as Job).if = SIMPLE_IF;
    expect(findWorkflowProblems("gatojs.yml", workflow).join("\n")).toContain(
      "cli",
    );
  });

  it("reports create-gato-app when it is gated in a fixture", () => {
    const workflow = structuredClone(loadWorkflow("packages.yml"));
    (workflow.jobs["create-gato-app"] as Job).if = SIMPLE_IF;
    expect(findWorkflowProblems("packages.yml", workflow).join("\n")).toContain(
      "create-gato-app",
    );
  });

  it("reports assemble when its if lacks the cli result term in a fixture", () => {
    const workflow = structuredClone(loadWorkflow("gatojs.yml"));
    (workflow.jobs.assemble as Job).if = SIMPLE_IF;
    expect(findWorkflowProblems("gatojs.yml", workflow).join("\n")).toContain(
      "assemble",
    );
  });

  it("reports smoke when its if drops !cancelled() in a fixture", () => {
    const workflow = structuredClone(loadWorkflow("packages.yml"));
    (workflow.jobs.smoke as Job).if =
      "${{ needs.changes.outputs.docs_only != 'true' }}";
    expect(findWorkflowProblems("packages.yml", workflow).join("\n")).toContain(
      "!cancelled()",
    );
  });

  it("reports an expression inside the classify run in a fixture", () => {
    const workflow = structuredClone(loadWorkflow("packages.yml"));
    const step = workflow.jobs.changes?.steps?.find(
      (entry) => entry.id === "classify",
    ) as Step;
    step.run = CANONICAL_CLASSIFIER.replace(
      '"origin/$BASE_REF"',
      '"origin/${{ github.base_ref }}"',
    );
    expect(findWorkflowProblems("packages.yml", workflow).join("\n")).toContain(
      "expression",
    );
  });
});

describe("docs/ exceptions guard", () => {
  it("has docs/** in gatoOnly of gato/gato.json", () => {
    const config = JSON.parse(
      readFileSync(path.join(repoRoot, "gato/gato.json"), "utf8"),
    ) as {
      gatoOnly: string[];
    };
    expect(findGatoOnlyProblems(config.gatoOnly)).toEqual([]);
    expect(config.gatoOnly).toContain("docs/**");
  });

  it("names docs/** when it is missing from gatoOnly in a fixture", () => {
    expect(findGatoOnlyProblems(["gato/**"]).join("\n")).toContain("docs/**");
  });

  it("has no module files entry that reaches docs/", () => {
    expect(findModuleFileProblems(loadModuleFiles())).toEqual([]);
  });

  it.each(["docs/guide.md", "docs/**", "**/*.md"])(
    "names the files entry %s in a fixture",
    (entry) => {
      expect(
        findModuleFileProblems({ "x.json": ["src/**", entry] }).join("\n"),
      ).toContain(entry);
    },
  );

  it("accepts a files entry that cannot match docs/", () => {
    expect(
      findModuleFileProblems({ "x.json": ["src/**", "docs-extra/a.md"] }),
    ).toEqual([]);
  });

  it("finds no read of a docs/ path in packages/gato-cli/src", () => {
    expect(
      findCliDocsReads(
        listCliSources(path.join(repoRoot, "packages/gato-cli/src")),
      ),
    ).toEqual([]);
  });

  it("names a fixture source that reads docs/x.md", () => {
    const found = findCliDocsReads([
      { file: "packages/gato-cli/src/x.ts", text: 'readFileSync("docs/x.md")' },
      { file: "packages/gato-cli/src/y.ts", text: "const a = 1;" },
    ]);
    expect(found).toEqual(["packages/gato-cli/src/x.ts"]);
  });
});

describe("changes job in the shipped ci.yml", () => {
  it("passes the structure checks", () => {
    expect(findWorkflowProblems("ci.yml", loadWorkflow("ci.yml"))).toEqual([]);
  });

  it("gates integration with the simple if and needs changes", () => {
    const job = loadWorkflow("ci.yml").jobs.integration;
    expect(job?.if).toBe(SIMPLE_IF);
    expect(needsOf(job as Job)).toContain("changes");
  });

  it("runs verify after changes, also when changes failed or only docs/ changed", () => {
    const job = loadWorkflow("ci.yml").jobs.verify;
    expect(job?.if).toBe(VERIFY_IF);
    expect(needsOf(job as Job)).toEqual(["changes"]);
  });

  it("reports integration when its if is removed in a fixture", () => {
    const workflow = structuredClone(loadWorkflow("ci.yml"));
    delete (workflow.jobs.integration as Job).if;
    expect(findWorkflowProblems("ci.yml", workflow).join("\n")).toContain(
      "integration",
    );
  });

  it("reports integration when changes is dropped from its needs in a fixture", () => {
    const workflow = structuredClone(loadWorkflow("ci.yml"));
    (workflow.jobs.integration as Job).needs = [];
    expect(findWorkflowProblems("ci.yml", workflow).join("\n")).toContain(
      "integration",
    );
  });

  it("reports verify when it is gated in a fixture", () => {
    const workflow = structuredClone(loadWorkflow("ci.yml"));
    (workflow.jobs.verify as Job).if = SIMPLE_IF;
    expect(findWorkflowProblems("ci.yml", workflow).join("\n")).toContain(
      "verify",
    );
  });

  it("reports verify when a failed changes job would skip it in a fixture", () => {
    const workflow = structuredClone(loadWorkflow("ci.yml"));
    delete (workflow.jobs.verify as Job).if;
    expect(findWorkflowProblems("ci.yml", workflow).join("\n")).toContain(
      "verify",
    );
  });

  it("references no file under scripts/gato/ or gato/", () => {
    const text = readFileSync(
      path.join(repoRoot, ".github/workflows/ci.yml"),
      "utf8",
    );
    expect(text).not.toMatch(KIT_ONLY_PATH);
  });

  it.each(["node scripts/gato/x.mjs", "cat gato/gato.json"])(
    "reports a fixture step running %s",
    (run) => {
      const workflow = structuredClone(loadWorkflow("ci.yml"));
      (workflow.jobs.verify as Job).steps?.push({ run });
      expect(findWorkflowProblems("ci.yml", workflow).join("\n")).toContain(
        "kit-only",
      );
    },
  );

  it("does not flag npm run gato or .gato/ paths", () => {
    const workflow = structuredClone(loadWorkflow("ci.yml"));
    (workflow.jobs.verify as Job).steps?.push({
      run: "npm run gato -- generate && cat .gato/state.json",
    });
    expect(findWorkflowProblems("ci.yml", workflow).join("\n")).not.toContain(
      "kit-only",
    );
  });
});
