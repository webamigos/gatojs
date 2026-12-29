import { execFileSync } from "node:child_process";
import { test } from "@fast-check/vitest";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  displayDir,
  nextSteps,
  shellQuote,
  type Outcome,
  type RepositoryOutcome,
} from "../next-steps.js";

const NOTHING_DONE: Outcome = {
  dir: "my-app",
  git: true,
  installed: false,
  committed: false,
  dockerUp: false,
  profiles: [],
  migrated: false,
  adminCreated: false,
  adminEmail: null,
  ownDatabase: "none",
  adminPasswordFromEnv: false,
  appUrl: "http://localhost:3000",
  mailpitUrl: null,
  hasJobs: false,
  repository: null,
};

const EVERYTHING_DONE: Outcome = {
  dir: "my-app",
  git: true,
  installed: true,
  committed: true,
  dockerUp: true,
  profiles: [],
  migrated: true,
  adminCreated: true,
  adminEmail: "a@b.co",
  ownDatabase: "none",
  adminPasswordFromEnv: false,
  appUrl: "http://localhost:3000",
  mailpitUrl: "http://localhost:8025",
  hasJobs: false,
  repository: null,
};

const OPEN_APP = "Open http://localhost:3000";
const OPEN_AND_SIGN_IN =
  "Open http://localhost:3000 and sign in as a@b.co (the password is printed above)";
const MAILPIT = "Emails: http://localhost:8025 (mailpit)";

const OWN_POSTGRES_INSTEAD =
  "Your own PostgreSQL instead: set DATABASE_URL in .env, and leave out docker compose.";
const OWN_POSTGRES_AND_REDIS_INSTEAD =
  "Your own PostgreSQL and Redis instead: set DATABASE_URL and REDIS_URL in .env, and leave out docker compose.";
const WORKER = "The jobs worker, in a second terminal: npm run worker:dev";

const COMMIT_LINE = 'git add -A && git commit -m "chore: initial commit"';

describe("shellQuote", () => {
  it.each([
    ["my-app", "my-app"],
    ["my app", "'my app'"],
    ["it's", "'it'\\''s'"],
    ["", "''"],
    ["a@b.co", "a@b.co"],
    ["/x/app", "/x/app"],
    ["$HOME", "'$HOME'"],
  ])("%j daje %j", (value, expected) => {
    expect(shellQuote(value)).toBe(expected);
  });

  it.each([
    ["my-app", "my-app"],
    ["my app", "'my app'"],
    ["it's", "'it''s'"],
    ["", "''"],
    ["a@b.co", "a@b.co"],
    ["C:\\my-app", "C:\\my-app"],
    ["C:\\my app", "'C:\\my app'"],
    ["$HOME", "'$HOME'"],
    ["%HOME%", "'%HOME%'"],
    ["a,b", "'a,b'"],
    ["it\u2019s", "'it\u2019\u2019s'"],
    ["\u2018x\u201a\u201b", "'\u2018\u2018x\u201a\u201a\u201b\u201b'"],
    ["@acme", "'@acme'"],
    ["@", "'@'"],
    ["@acme/my-app", "'@acme/my-app'"],
  ])("win32: %j gives %j", (value, expected) => {
    expect(shellQuote(value, "win32")).toBe(expected);
  });

  it.each([
    ["@acme", "@acme"],
    ["a@b.co", "a@b.co"],
  ])("linux: %j gives %j", (value, expected) => {
    expect(shellQuote(value, "linux")).toBe(expected);
  });

  test.prop(
    [fc.string({ maxLength: 20 }).filter((value) => !value.includes("\u0000"))],
    { numRuns: 40, examples: [["@acme"], ["a@b.co"]] },
  )(
    "win32: output is a safe word or a quoted string with every quote doubled",
    (value) => {
      const quoted = shellQuote(value, "win32");
      if (!quoted.startsWith("'")) {
        expect(quoted).toBe(value);
        expect(quoted).toMatch(/^(?!@)[A-Za-z0-9_./\\@+=:-]+$/);
        return;
      }
      expect(quoted.endsWith("'")).toBe(true);
      const inner = quoted.slice(1, -1);
      const undoubled = inner.replace(/(['\u2018\u2019\u201a\u201b])\1/g, "");
      expect(undoubled).not.toMatch(/['\u2018\u2019\u201a\u201b]/);
      expect(inner.replace(/(['\u2018\u2019\u201a\u201b])\1/g, "$1")).toBe(
        value,
      );
    },
  );

  test.prop(
    [fc.string({ maxLength: 20 }).filter((value) => !value.includes("\u0000"))],
    { numRuns: 40 },
  )("powłoka odczytuje zacytowaną wartość jako tę samą wartość", (value) => {
    expect(
      execFileSync("sh", ["-c", `printf %s ${shellQuote(value)}`], {
        encoding: "utf8",
      }),
    ).toBe(value);
  });
});

describe("displayDir", () => {
  it.each([
    ["/w", "/w/my-app", "my-app"],
    ["/w", "/w", "."],
    ["/w", "/x/app", "/x/app"],
    ["/w", "/w/a b", "a b"],
    ["/w", "/w/nested/my-app", "nested/my-app"],
  ])("cwd %s i projekt %s dają %j", (cwd, projectDir, expected) => {
    expect(displayDir(cwd, projectDir)).toBe(expected);
  });
});

describe("nextSteps", () => {
  it("nic nie zrobiono: pełna lista kroków w kolejności", () => {
    expect(nextSteps(NOTHING_DONE)).toEqual([
      "cd my-app",
      "npm install",
      "docker compose up -d --wait",
      "npx prisma migrate dev --name init",
      COMMIT_LINE,
      "npm run admin:create -- --email you@example.com",
      "npm run dev",
      OPEN_APP,
    ]);
  });

  it("wszystko zrobiono: zostaje cd, npm run dev, adres aplikacji z logowaniem i mailpit", () => {
    expect(nextSteps(EVERYTHING_DONE)).toEqual([
      "cd my-app",
      "npm run dev",
      OPEN_AND_SIGN_IN,
      MAILPIT,
    ]);
  });

  it("katalog . nie ma kroku cd", () => {
    expect(nextSteps({ ...EVERYTHING_DONE, dir: "." })).toEqual([
      "npm run dev",
      OPEN_AND_SIGN_IN,
      MAILPIT,
    ]);
  });

  it("katalog ze spacją jest cytowany", () => {
    expect(nextSteps({ ...EVERYTHING_DONE, dir: "a b" })).toEqual([
      "cd 'a b'",
      "npm run dev",
      OPEN_AND_SIGN_IN,
      MAILPIT,
    ]);
  });

  it("profil s3 trafia do docker compose up", () => {
    expect(nextSteps({ ...NOTHING_DONE, profiles: ["s3"] })).toContain(
      "docker compose up -d --wait && docker compose --profile s3 up -d",
    );
    expect(nextSteps({ ...NOTHING_DONE, profiles: ["s3"] })).not.toContain(
      "docker compose up -d --wait",
    );
  });

  it("kilka profili trafia do docker compose up w podanej kolejności", () => {
    expect(nextSteps({ ...NOTHING_DONE, profiles: ["s3", "dev"] })).toContain(
      "docker compose up -d --wait && docker compose --profile s3 --profile dev up -d",
    );
  });

  it("bez git nie ma kroku commita", () => {
    expect(nextSteps({ ...NOTHING_DONE, git: false })).toEqual([
      "cd my-app",
      "npm install",
      "docker compose up -d --wait",
      "npx prisma migrate dev --name init",
      "npm run admin:create -- --email you@example.com",
      "npm run dev",
      OPEN_APP,
    ]);
  });

  it("podany e-mail administratora trafia do admin:create", () => {
    expect(nextSteps({ ...NOTHING_DONE, adminEmail: "a@b.co" })).toContain(
      "npm run admin:create -- --email a@b.co",
    );
    expect(nextSteps({ ...NOTHING_DONE, adminEmail: "a@b.co" })).not.toContain(
      "npm run admin:create -- --email you@example.com",
    );
  });

  it("po instalacji i commicie bez Dockera zostają Docker, migracja, admin i dev", () => {
    expect(
      nextSteps({ ...NOTHING_DONE, installed: true, committed: true }),
    ).toEqual([
      "cd my-app",
      "docker compose up -d --wait",
      "npx prisma migrate dev --name init",
      "npm run admin:create -- --email you@example.com",
      "npm run dev",
      OPEN_APP,
    ]);
  });

  it("po instalacji, Dockerze i migracji bez commita zostaje commit, admin i dev", () => {
    expect(
      nextSteps({
        ...NOTHING_DONE,
        installed: true,
        dockerUp: true,
        migrated: true,
      }),
    ).toEqual([
      "cd my-app",
      COMMIT_LINE,
      "npm run admin:create -- --email you@example.com",
      "npm run dev",
      OPEN_APP,
    ]);
  });

  it("po migracji bez administratora zostaje admin:create, a adres aplikacji jest bez logowania", () => {
    expect(
      nextSteps({ ...EVERYTHING_DONE, adminCreated: false, adminEmail: null }),
    ).toEqual([
      "cd my-app",
      "npm run admin:create -- --email you@example.com",
      "npm run dev",
      OPEN_APP,
      MAILPIT,
    ]);
  });

  it("the app address comes from appUrl", () => {
    expect(
      nextSteps({ ...EVERYTHING_DONE, appUrl: "http://localhost:3100" }),
    ).toContain(
      "Open http://localhost:3100 and sign in as a@b.co (the password is printed above)",
    );
  });

  it("an admin password from ADMIN_PASSWORD is not said to be printed above", () => {
    expect(
      nextSteps({ ...EVERYTHING_DONE, adminPasswordFromEnv: true }),
    ).toEqual([
      "cd my-app",
      "npm run dev",
      "Open http://localhost:3000 and sign in as a@b.co with the ADMIN_PASSWORD you set.",
      MAILPIT,
    ]);
  });

  it("ADMIN_PASSWORD without a created admin keeps the plain Open step", () => {
    expect(
      nextSteps({
        ...EVERYTHING_DONE,
        adminCreated: false,
        adminPasswordFromEnv: true,
      }),
    ).toContain(OPEN_APP);
  });

  it("the mailpit line names the mailpit URL it is given", () => {
    expect(
      nextSteps({ ...EVERYTHING_DONE, mailpitUrl: "http://localhost:8026" }),
    ).toContain("Emails: http://localhost:8026 (mailpit)");
  });

  it("without a mailpit URL there is no Emails line", () => {
    expect(
      nextSteps({ ...EVERYTHING_DONE, mailpitUrl: null }).some((step) =>
        step.startsWith("Emails:"),
      ),
    ).toBe(false);
  });

  it("Docker left for later: docker compose, then the way without it, then migrate", () => {
    expect(
      nextSteps({
        ...NOTHING_DONE,
        installed: true,
        committed: true,
        ownDatabase: "unconfigured",
      }),
    ).toEqual([
      "cd my-app",
      "docker compose up -d --wait",
      OWN_POSTGRES_INSTEAD,
      "npx prisma migrate dev --name init",
      "npm run admin:create -- --email you@example.com",
      "npm run dev",
      OPEN_APP,
    ]);
  });

  it("Docker left for later with jobs: the way without Docker names Redis, and the worker follows npm run dev", () => {
    expect(
      nextSteps({
        ...NOTHING_DONE,
        dir: "first-day",
        installed: true,
        committed: true,
        ownDatabase: "unconfigured",
        hasJobs: true,
      }),
    ).toEqual([
      "cd first-day",
      "docker compose up -d --wait",
      OWN_POSTGRES_AND_REDIS_INSTEAD,
      "npx prisma migrate dev --name init",
      "npm run admin:create -- --email you@example.com",
      "npm run dev",
      WORKER,
      OPEN_APP,
    ]);
  });

  it("Docker left for later with the s3 profile starts that profile", () => {
    const steps = nextSteps({
      ...NOTHING_DONE,
      ownDatabase: "unconfigured",
      profiles: ["s3"],
    });
    expect(steps).toContain(
      "docker compose up -d --wait && docker compose --profile s3 up -d",
    );
    expect(steps).not.toContain("docker compose up -d --wait");
    expect(steps).toContain(OWN_POSTGRES_INSTEAD);
  });

  it("everything done with jobs: the worker stands between npm run dev and the address", () => {
    expect(nextSteps({ ...EVERYTHING_DONE, hasJobs: true })).toEqual([
      "cd my-app",
      "npm run dev",
      WORKER,
      OPEN_AND_SIGN_IN,
      MAILPIT,
    ]);
  });

  it("a configured own database with jobs keeps its step and gets the worker", () => {
    expect(
      nextSteps({
        ...NOTHING_DONE,
        installed: true,
        committed: true,
        ownDatabase: "configured",
        hasJobs: true,
      }),
    ).toEqual([
      "cd my-app",
      "Start your PostgreSQL (DATABASE_URL in .env), then:",
      "npx prisma migrate dev --name init",
      "npm run admin:create -- --email you@example.com",
      "npm run dev",
      WORKER,
      OPEN_APP,
    ]);
  });

  it("a configured own database says to start PostgreSQL before migrate", () => {
    expect(
      nextSteps({
        ...NOTHING_DONE,
        installed: true,
        committed: true,
        ownDatabase: "configured",
      }),
    ).toEqual([
      "cd my-app",
      "Start your PostgreSQL (DATABASE_URL in .env), then:",
      "npx prisma migrate dev --name init",
      "npm run admin:create -- --email you@example.com",
      "npm run dev",
      OPEN_APP,
    ]);
  });

  it("a configured own database never prints a docker compose step nor the way without Docker", () => {
    const steps = nextSteps({
      ...NOTHING_DONE,
      ownDatabase: "configured",
      profiles: ["s3"],
    });
    expect(steps.some((step) => step.startsWith("docker compose"))).toBe(false);
    expect(steps).not.toContain(OWN_POSTGRES_INSTEAD);
  });

  it("a migrated configured own database has no database step", () => {
    expect(
      nextSteps({
        ...NOTHING_DONE,
        installed: true,
        committed: true,
        migrated: true,
        adminCreated: true,
        adminEmail: "a@b.co",
        ownDatabase: "configured",
      }),
    ).toEqual(["cd my-app", "npm run dev", OPEN_AND_SIGN_IN]);
  });

  it("no own database keeps docker compose up -d --wait and no own-database step", () => {
    const steps = nextSteps({ ...NOTHING_DONE, ownDatabase: "none" });
    expect(steps).toContain("docker compose up -d --wait");
    expect(steps).not.toContain(
      "Start your PostgreSQL (DATABASE_URL in .env), then:",
    );
    expect(steps).not.toContain(OWN_POSTGRES_INSTEAD);
  });

  it("win32: PowerShell quoting and a commit step without &&", () => {
    expect(
      nextSteps(
        {
          ...NOTHING_DONE,
          dir: "it's my app",
          profiles: ["my profile"],
          adminEmail: "o'brien@example.com",
        },
        "win32",
      ),
    ).toEqual([
      "cd 'it''s my app'",
      "npm install",
      "docker compose up -d --wait; docker compose --profile 'my profile' up -d",
      "npx prisma migrate dev --name init",
      'git add -A; git commit -m "chore: initial commit"',
      "npm run admin:create -- --email 'o''brien@example.com'",
      "npm run dev",
      OPEN_APP,
    ]);
  });

  it("win32: a plain directory and profile stay unquoted, and the two docker commands are joined without &&", () => {
    expect(nextSteps({ ...NOTHING_DONE, profiles: ["s3"] }, "win32")).toContain(
      "docker compose up -d --wait; docker compose --profile s3 up -d",
    );
    expect(nextSteps(NOTHING_DONE, "win32")[0]).toBe("cd my-app");
  });

  it("win32: a directory that starts with @ is quoted, because PowerShell reads a bare @name as splatting", () => {
    expect(nextSteps({ ...EVERYTHING_DONE, dir: "@acme" }, "win32")).toEqual([
      "cd '@acme'",
      "npm run dev",
      OPEN_AND_SIGN_IN,
      MAILPIT,
    ]);
  });

  it("linux: a directory that starts with @ stays unquoted", () => {
    expect(nextSteps({ ...EVERYTHING_DONE, dir: "@acme" }, "linux")[0]).toBe(
      "cd @acme",
    );
  });

  it("win32: an admin e-mail with @ inside stays unquoted", () => {
    expect(
      nextSteps({ ...NOTHING_DONE, adminEmail: "a@b.co" }, "win32"),
    ).toContain("npm run admin:create -- --email a@b.co");
  });
});

describe("nextSteps: a project inside a repository", () => {
  const IN_ACME: RepositoryOutcome = {
    root: "/w/acme",
    prefix: "frontend",
    subfolder: "done",
    gitHooks: false,
    ignored: null,
  };
  const IN_REPOSITORY: Outcome = {
    ...EVERYTHING_DONE,
    dir: "frontend",
    committed: false,
    repository: IN_ACME,
  };
  const REVIEW =
    "The project is in frontend/ of the repository at /w/acme. Review and commit it there.";
  const AGENTS =
    "Agent sessions started in /w/acme need the hooks of the project: npx gato subfolder prints them for /w/acme/.claude/settings.json.";

  it("names the repository and the hooks of agent sessions before npm run dev, and leaves the other steps", () => {
    const steps = nextSteps(IN_REPOSITORY);
    const dev = steps.indexOf("npm run dev");
    expect(steps.filter((step) => step === REVIEW)).toHaveLength(1);
    expect(steps.filter((step) => step === AGENTS)).toHaveLength(1);
    expect(steps.indexOf(REVIEW)).toBeLessThan(dev);
    expect(steps.indexOf(AGENTS)).toBeLessThan(dev);
    expect(steps.filter((step) => step !== REVIEW && step !== AGENTS)).toEqual([
      "cd frontend",
      "npm run dev",
      OPEN_AND_SIGN_IN,
      MAILPIT,
    ]);
  });

  it("names the whole path of a deeper project", () => {
    const steps = nextSteps({
      ...IN_REPOSITORY,
      repository: { ...IN_ACME, prefix: "apps/web" },
    });
    expect(steps).toContain(
      "The project is in apps/web/ of the repository at /w/acme. Review and commit it there.",
    );
    expect(steps).toContain(AGENTS);
  });

  it("a failed gato subfolder gives npx gato subfolder as a step and no step about agent sessions", () => {
    const steps = nextSteps({
      ...IN_REPOSITORY,
      repository: { ...IN_ACME, subfolder: "failed" },
    });
    expect(steps.filter((step) => step === REVIEW)).toHaveLength(1);
    expect(steps.indexOf(REVIEW)).toBeLessThan(steps.indexOf("npm run dev"));
    expect(steps).toContain("npx gato subfolder");
    expect(steps.indexOf("npx gato subfolder")).toBeLessThan(
      steps.indexOf("npm run dev"),
    );
    expect(steps.some((step) => step.includes("Agent sessions"))).toBe(false);
  });

  it("an unsupported GatoJS names the repository, without npx gato subfolder or agent sessions", () => {
    const steps = nextSteps({
      ...IN_REPOSITORY,
      repository: { ...IN_ACME, subfolder: "unsupported" },
    });
    expect(steps.filter((step) => step === REVIEW)).toHaveLength(1);
    expect(steps.indexOf(REVIEW)).toBeLessThan(steps.indexOf("npm run dev"));
    expect(steps.some((step) => step.includes("gato subfolder"))).toBe(false);
    expect(steps.some((step) => step.includes("Agent sessions"))).toBe(false);
  });

  it.each(["done", "failed", "unsupported"] as const)(
    "%s never proposes git add -A, installed or not",
    (subfolder) => {
      const repository = { ...IN_ACME, subfolder };
      for (const installed of [true, false]) {
        for (const platform of ["darwin", "win32"] as const) {
          const steps = nextSteps(
            { ...NOTHING_DONE, installed, repository },
            platform,
          );
          expect(steps.some((step) => step.includes("git add"))).toBe(false);
          expect(steps).toContain("npm run dev");
        }
      }
    },
  );

  it("says after the agent sessions that the hooks run for the whole repository", () => {
    const steps = nextSteps({
      ...IN_REPOSITORY,
      repository: { ...IN_ACME, gitHooks: true },
    });
    const hooks = steps.indexOf(
      "The git hooks of the project now run for every commit in /w/acme. To turn them off: git config --unset core.hooksPath.",
    );
    expect(steps).toContain(AGENTS);
    expect(hooks).toBeGreaterThan(steps.indexOf(AGENTS));
  });

  it("names no git hooks when the project did not install them", () => {
    expect(nextSteps(IN_REPOSITORY).join("\n")).not.toContain("git hooks");
  });

  it.each(["done", "failed", "unsupported"] as const)(
    "%s names the files ignored by a rule of the repository right before the review",
    (subfolder) => {
      const steps = nextSteps({
        ...IN_REPOSITORY,
        repository: {
          ...IN_ACME,
          subfolder,
          ignored: {
            count: 12,
            path: "frontend/src/shared/lib/audit.ts",
            rule: ".gitignore:1: lib/",
          },
        },
      });
      expect(steps).toContain(REVIEW);
      expect(steps[steps.indexOf(REVIEW) - 1]).toBe(
        "12 files of the project are ignored by git, for example frontend/src/shared/lib/audit.ts (.gitignore:1: lib/). Change that rule before you commit, or the project is incomplete for everybody else.",
      );
    },
  );

  it("writes one ignored file in the singular", () => {
    const steps = nextSteps({
      ...IN_REPOSITORY,
      repository: {
        ...IN_ACME,
        ignored: {
          count: 1,
          path: "frontend/notes.md",
          rule: ".git/info/exclude:3: *.md",
        },
      },
    });
    expect(steps).toContain(
      "1 file of the project is ignored by git, for example frontend/notes.md (.git/info/exclude:3: *.md). Change that rule before you commit, or the project is incomplete for everybody else.",
    );
  });

  it("without ignored files has no line about them", () => {
    expect(nextSteps(IN_REPOSITORY).join("\n")).not.toContain("ignored by git");
  });

  it("without a repository names neither a repository nor gato subfolder", () => {
    const steps = nextSteps(NOTHING_DONE);
    expect(steps).toContain(COMMIT_LINE);
    expect(steps.join("\n")).not.toContain("repository");
    expect(steps.join("\n")).not.toContain("subfolder");
  });
});
