// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import {
  IMPERSONATION_ALLOWED_PATHS,
  IMPERSONATION_BLOCKED_PATHS,
  IMPERSONATION_BLOCKED_PREFIXES,
} from "@/shared/lib/auth/impersonation-block";

const ROOT = process.cwd();
const SRC = join(ROOT, "src");
const BETTER_AUTH_DIST = join(ROOT, "node_modules/better-auth/dist");

const BLOCKED_PATHS = [
  "/change-password",
  "/set-password",
  "/change-email",
  "/delete-user",
  "/delete-user/callback",
  "/link-social",
  "/unlink-account",
  "/revoke-session",
  "/revoke-sessions",
  "/revoke-other-sessions",
  "/list-sessions",
  "/get-access-token",
  "/refresh-token",
  "/organization/delete",
  "/organization/leave",
  "/organization/update-member-role",
  "/organization/remove-member",
  "/organization/cancel-invitation",
  "/organization/invite-member",
  "/organization/create-role",
  "/organization/update-role",
  "/organization/delete-role",
  "/verify-password",
  "/organization/accept-invitation",
  "/organization/create",
  "/sign-in/social",
  "/account-info",
  "/sign-in/magic-link",
  "/magic-link/verify",
  "/oauth2/consent",
  "/oauth2/continue",
];

const BLOCKED_PREFIXES = ["/admin/", "/callback/", "/passkey/", "/two-factor/"];

const ALLOWED_PATHS = ["/admin/stop-impersonating"];

const CONDITIONALLY_BLOCKED_PATHS = ["/update-user"];

const REVIEWED_ALLOWED_PATHS = [
  "/error",
  "/get-session",
  "/list-accounts",
  "/ok",
  "/organization/add-team-member",
  "/organization/check-slug",
  "/organization/create-team",
  "/organization/get-active-member",
  "/organization/get-active-member-role",
  "/organization/get-full-organization",
  "/organization/get-invitation",
  "/organization/get-organization",
  "/organization/get-role",
  "/organization/list",
  "/organization/list-invitations",
  "/organization/list-members",
  "/organization/list-roles",
  "/organization/list-team-members",
  "/organization/list-teams",
  "/organization/list-user-invitations",
  "/organization/list-user-teams",
  "/organization/reject-invitation",
  "/organization/remove-team",
  "/organization/remove-team-member",
  "/organization/set-active",
  "/organization/set-active-team",
  "/organization/update",
  "/organization/update-team",
  "/request-password-reset",
  "/reset-password",
  "/reset-password/:token",
  "/send-verification-email",
  "/sign-in/email",
  "/sign-out",
  "/sign-up/email",
  "/update-session",
  "/verify-email",
];

const FLAGGED_COMMANDS = [
  "api-keys.create",
  "api-keys.delete",
  "api-keys.revoke",
  "contacts.erase-person",
  "feature-flags.remove-flag-values",
  "feature-flags.set-app-value",
  "feature-flags.set-organization-value",
  "mcp.disconnect",
  "organizations.resend-invitation",
  "users.ban",
  "users.invite",
  "users.remove",
  "users.reset-two-factor",
  "users.revoke-sessions",
  "users.send-password-reset",
  "users.set-organization-role",
  "users.set-role",
  "users.start-impersonation",
  "users.unban",
  "webhooks.create-endpoint",
  "webhooks.rotate-secret",
];

const UNFLAGGED_COMMANDS = new Map([
  [
    "account.update-name",
    "fixing a misspelt name is a support task; the event and audit row name the administrator",
  ],
  [
    "organizations.update-timezone",
    "business data of the organization, not account or access control",
  ],
  ["uploads.delete", "business data of the organization, not account control"],
  ["jobs.retry", "operational action on the job queue, not account control"],
  ["jobs.run-now", "operational action on the job queue, not account control"],
  [
    "webhooks.update-endpoint",
    "business data of the organization; reveals no signing secret",
  ],
  [
    "webhooks.set-endpoint-enabled",
    "business data of the organization; reveals no signing secret",
  ],
  [
    "webhooks.delete-endpoint",
    "business data of the organization; reveals no signing secret",
  ],
  [
    "webhooks.resend-delivery",
    "repeats an event to an address the organization chose; reveals no signing secret",
  ],
  [
    "webhooks.send-test",
    "sends a fixed text to an address the organization chose; reveals no signing secret",
  ],
  [
    "workflows.set-waiting-mail",
    "a personal setting, like account.update-name; the event names the administrator",
  ],
  [
    "contacts.archive-company",
    "business data of the organization, not account control",
  ],
  [
    "contacts.archive-person",
    "business data of the organization, not account control",
  ],
  [
    "contacts.create-company",
    "business data of the organization, not account control",
  ],
  [
    "contacts.create-person",
    "business data of the organization, not account control",
  ],
  [
    "contacts.delete-group",
    "business data of the organization, not account control",
  ],
  [
    "contacts.add-entry",
    "business data; the event and the log of changes name the person",
  ],
  [
    "contacts.update-entry",
    "business data; the event and the log of changes name the person",
  ],
  [
    "contacts.delete-entry",
    "business data; the event and the log of changes name the person",
  ],
  [
    "contacts.add-follow-up",
    "business data; the event and the log of changes name the person",
  ],
  [
    "contacts.update-follow-up",
    "business data; the event and the log of changes name the person",
  ],
  [
    "contacts.close-follow-up",
    "business data; the event and the log of changes name the person",
  ],
  [
    "contacts.save-follow-up-reason",
    "business data of the organization, not account control",
  ],
  [
    "contacts.add-follow-up-reasons",
    "business data of the organization, not account control",
  ],
  [
    "contacts.delete-follow-up-reason",
    "business data of the organization, not account control",
  ],
  [
    "contacts.link-person",
    "business data of the organization, not account control",
  ],
  [
    "contacts.restore-company",
    "business data of the organization, not account control",
  ],
  [
    "contacts.restore-person",
    "business data of the organization, not account control",
  ],
  [
    "contacts.save-group",
    "business data of the organization, not account control",
  ],
  [
    "contacts.set-primary-person",
    "business data of the organization, not account control",
  ],
  [
    "contacts.unlink-person",
    "business data of the organization, not account control",
  ],
  [
    "contacts.update-company",
    "business data of the organization, not account control",
  ],
  [
    "contacts.update-person",
    "business data of the organization, not account control",
  ],
  [
    "share-links.revoke",
    "business data of the organization, not account control",
  ],
  [
    "catalog.archive-product",
    "business data of the organization, not account control",
  ],
  [
    "catalog.archive-tax-rate",
    "business data of the organization, not account control",
  ],
  [
    "catalog.archive-variant",
    "business data of the organization, not account control",
  ],
  [
    "catalog.create-product",
    "business data of the organization, not account control",
  ],
  [
    "catalog.delete-unit",
    "business data of the organization, not account control",
  ],
  [
    "catalog.restore-product",
    "business data of the organization, not account control",
  ],
  [
    "catalog.restore-variant",
    "business data of the organization, not account control",
  ],
  [
    "catalog.save-tax-rate",
    "business data of the organization, not account control",
  ],
  [
    "catalog.save-unit",
    "business data of the organization, not account control",
  ],
  [
    "catalog.update-product",
    "business data of the organization, not account control",
  ],
  [
    "catalog.update-settings",
    "business data of the organization, not account control",
  ],
  [
    "catalog.save-price-list",
    "business data of the organization, not account control",
  ],
  [
    "catalog.set-prices",
    "business data of the organization, not account control",
  ],
  [
    "catalog.archive-price-list",
    "business data of the organization, not account control",
  ],
  [
    "catalog.restore-price-list",
    "business data of the organization, not account control",
  ],
  [
    "catalog.set-costs",
    "business data of the organization, not account control",
  ],
  [
    "inquiries.create-form",
    "business data of the organization, not account control",
  ],
  [
    "inquiries.update-form",
    "business data of the organization, not account control",
  ],
  [
    "inquiries.change-form-address",
    "business data; the event names the person who gave the form a new address",
  ],
  [
    "inquiries.close-form",
    "business data of the organization, not account control",
  ],
  [
    "inquiries.open-form",
    "business data of the organization, not account control",
  ],
  [
    "inquiries.change-status",
    "business data; the history of workflows names who really changed it",
  ],
  [
    "inquiries.assign",
    "business data; the log of changes names who really chose the person",
  ],
  [
    "inquiries.save-note",
    "business data; the log of changes names who really wrote it",
  ],
  [
    "inquiries.link-contact",
    "business data; the log of changes names who really linked the person",
  ],
  [
    "inquiries.create-contact",
    "business data; the log of changes names who really added the person",
  ],
  [
    "inquiries.update-settings",
    "business data; the log of changes names who really changed the time of keeping",
  ],
  ["quotes.close-links", "business data; it only takes access away"],
  [
    "quotes.create-link",
    "business data; the event names the person who made the link",
  ],
  [
    "quotes.create-version",
    "business data of the organization, not account control",
  ],
  [
    "quotes.record-answer",
    "business data; the event and the log of changes name who really wrote it down",
  ],
  [
    "quotes.send",
    "business data; the approval before it is blocked by the engine of workflows",
  ],
  [
    "quotes.change-status",
    "business data; approving a version is blocked by the engine of workflows",
  ],
  [
    "quotes.create-quote",
    "business data of the organization, not account control",
  ],
  [
    "quotes.update-draft",
    "business data of the organization, not account control",
  ],
  [
    "quotes.archive-quote",
    "business data of the organization, not account control",
  ],
  [
    "quotes.restore-quote",
    "business data of the organization, not account control",
  ],
  [
    "quotes.update-settings",
    "business data of the organization, not account control",
  ],
]);

interface FoundCommand {
  key: string;
  file: string;
  flagged: boolean;
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      return ["__tests__", "generated", "node_modules"].includes(entry.name)
        ? []
        : sourceFiles(path);
    }
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)
      ? [path]
      : [];
  });
}

function propertyNamed(
  literal: ts.ObjectLiteralExpression,
  name: string,
): ts.ObjectLiteralElementLike | undefined {
  return literal.properties.find(
    (property) =>
      property.name !== undefined &&
      ts.isIdentifier(property.name) &&
      property.name.text === name,
  );
}

function commandsIn(file: string): FoundCommand[] {
  const source = ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true,
  );
  const found: FoundCommand[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "defineCommand"
    ) {
      const [definition] = node.arguments;
      if (
        definition !== undefined &&
        ts.isObjectLiteralExpression(definition)
      ) {
        const key = propertyNamed(definition, "key");
        const flag = propertyNamed(definition, "blockedWhenImpersonating");
        if (
          key !== undefined &&
          ts.isPropertyAssignment(key) &&
          ts.isStringLiteral(key.initializer)
        ) {
          found.push({
            key: key.initializer.text,
            file,
            flagged:
              flag !== undefined &&
              ts.isPropertyAssignment(flag) &&
              flag.initializer.kind === ts.SyntaxKind.TrueKeyword,
          });
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

interface GatoState {
  modules: Record<string, { manifest: { files: string[] } }>;
  projectModules?: Record<string, { manifest: { files: string[] } }>;
}

function globToRegExp(glob: string): RegExp {
  const pattern = glob
    .split("**")
    .map((part) =>
      part
        .split("*")
        .map((piece) => piece.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
        .join("[^/]*"),
    )
    .join(".*");
  return new RegExp(`^${pattern}$`);
}

function matchesAnyGlob(path: string, globs: string[]): boolean {
  return globs.some((glob) => globToRegExp(glob).test(path));
}

function manifestGlobs(modules: GatoState["modules"] | undefined): string[] {
  return Object.values(modules ?? {}).flatMap((entry) => entry.manifest.files);
}

function isGatoOwned(path: string, state: GatoState): boolean {
  return (
    !matchesAnyGlob(path, manifestGlobs(state.projectModules)) &&
    matchesAnyGlob(path, manifestGlobs(state.modules))
  );
}

const GATO_STATE = JSON.parse(
  readFileSync(join(ROOT, ".gato/state.json"), "utf8"),
) as GatoState;

const FOUND_COMMANDS = sourceFiles(SRC)
  .filter((file) => isGatoOwned(relative(ROOT, file), GATO_STATE))
  .flatMap(commandsIn);

function installedEndpointPaths(): string[] {
  const files = [
    ...readdirSync(join(BETTER_AUTH_DIST, "api/routes"))
      .filter((name) => name.endsWith(".mjs"))
      .map((name) => join(BETTER_AUTH_DIST, "api/routes", name)),
    join(BETTER_AUTH_DIST, "plugins/admin/routes.mjs"),
    ...readdirSync(join(BETTER_AUTH_DIST, "plugins/organization/routes"))
      .filter((name) => name.endsWith(".mjs"))
      .map((name) =>
        join(BETTER_AUTH_DIST, "plugins/organization/routes", name),
      ),
  ];
  const paths = files.flatMap((file) =>
    [
      ...readFileSync(file, "utf8").matchAll(
        /createAuthEndpoint\(\s*"([^"]+)"/g,
      ),
    ].map((match) => match[1] ?? ""),
  );
  return [...new Set(paths)].sort();
}

function isClassified(path: string): boolean {
  if (ALLOWED_PATHS.includes(path)) {
    return true;
  }
  if (BLOCKED_PATHS.includes(path)) {
    return true;
  }
  if (BLOCKED_PREFIXES.some((prefix) => path.startsWith(prefix))) {
    return true;
  }
  if (CONDITIONALLY_BLOCKED_PATHS.includes(path)) {
    return true;
  }
  return REVIEWED_ALLOWED_PATHS.includes(path);
}

describe("the blocked surface equals the reviewed literal lists", () => {
  it("blocks exactly the reviewed exact paths", () => {
    expect([...IMPERSONATION_BLOCKED_PATHS].sort()).toEqual(
      [...BLOCKED_PATHS].sort(),
    );
  });

  it("blocks exactly the reviewed prefixes", () => {
    expect([...IMPERSONATION_BLOCKED_PREFIXES].sort()).toEqual(
      [...BLOCKED_PREFIXES].sort(),
    );
  });

  it("exempts exactly the reviewed paths", () => {
    expect([...IMPERSONATION_ALLOWED_PATHS].sort()).toEqual(
      [...ALLOWED_PATHS].sort(),
    );
  });

  it("never lists a path as both blocked and reviewed-allowed", () => {
    const overlap = REVIEWED_ALLOWED_PATHS.filter(
      (path) =>
        BLOCKED_PATHS.includes(path) ||
        BLOCKED_PREFIXES.some((prefix) => path.startsWith(prefix)),
    );

    expect(overlap).toEqual([]);
  });
});

describe("every installed better-auth endpoint is classified", () => {
  it("finds the endpoint list of the installed better-auth", () => {
    expect(existsSync(BETTER_AUTH_DIST)).toBe(true);
    expect(installedEndpointPaths().length).toBeGreaterThan(40);
    expect(installedEndpointPaths()).toContain("/change-password");
    expect(installedEndpointPaths()).toContain("/admin/stop-impersonating");
    expect(installedEndpointPaths()).toContain("/organization/invite-member");
  });

  it("leaves no endpoint neither blocked, allowed nor reviewed", () => {
    const unclassified = installedEndpointPaths().filter(
      (path) => !isClassified(path),
    );

    expect(unclassified).toEqual([]);
  });
});

describe("every command is classified for impersonation", () => {
  it("finds the commands of the project", () => {
    expect(FOUND_COMMANDS.length).toBeGreaterThan(5);
  });

  it("leaves no defineCommand key unclassified, naming the key", () => {
    const unclassified = FOUND_COMMANDS.map(({ key }) => key).filter(
      (key) => !FLAGGED_COMMANDS.includes(key) && !UNFLAGGED_COMMANDS.has(key),
    );

    expect(unclassified).toEqual([]);
  });

  it("ignores commands that live in a project module", () => {
    const state: GatoState = {
      modules: {
        core: { manifest: { files: ["src/features/users/**"] } },
      },
      projectModules: {
        invoices: { manifest: { files: ["src/features/invoices/**"] } },
      },
    };

    expect(
      isGatoOwned("src/features/invoices/services/commands/issue.ts", state),
    ).toBe(false);
    expect(
      isGatoOwned("src/features/users/services/commands/ban.ts", state),
    ).toBe(true);
    expect(isGatoOwned("src/features/unknown/x.ts", state)).toBe(false);
  });

  it("lists no key as both flagged and unflagged", () => {
    expect(
      FLAGGED_COMMANDS.filter((key) => UNFLAGGED_COMMANDS.has(key)),
    ).toEqual([]);
  });

  it("sets blockedWhenImpersonating: true on every flagged command", () => {
    const unflagged = FOUND_COMMANDS.filter(
      ({ key, flagged }) => FLAGGED_COMMANDS.includes(key) && !flagged,
    ).map(({ key }) => key);

    expect(unflagged).toEqual([]);
  });

  it("sets the flag on no unflagged command", () => {
    const flaggedByMistake = FOUND_COMMANDS.filter(
      ({ key, flagged }) => UNFLAGGED_COMMANDS.has(key) && flagged,
    ).map(({ key }) => key);

    expect(flaggedByMistake).toEqual([]);
  });

  it("gives every unflagged command a reason", () => {
    for (const [key, reason] of UNFLAGGED_COMMANDS) {
      expect(reason.length, key).toBeGreaterThan(10);
    }
  });
});
