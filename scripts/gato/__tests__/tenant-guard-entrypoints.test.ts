// @vitest-environment node
import path from "node:path";
import { describe, expect, it } from "vitest";
import { readSourceMap } from "../../../src/__tests__/architecture/source-map.fixture";
import { findUnscopedEntrypoints } from "../../lib/architecture/organization-entrypoints";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const sources = readSourceMap(repoRoot, ["src"]);

function withoutWrapperAfter(file: string, anchor: string) {
  const source = sources.get(file) ?? "";
  const call = source.indexOf(
    "runInRequestOrganization(",
    source.indexOf(anchor),
  );
  if (!source.includes(anchor) || call === -1) {
    throw new Error(`${file} has no wrapper after "${anchor}"`);
  }
  return new Map([
    ...sources,
    [
      file,
      `${source.slice(0, call)}runWithoutScope(${source.slice(call + "runInRequestOrganization(".length)}`,
    ],
  ]);
}

describe("the hand-written entry points of GatoJS", () => {
  it("are exactly these once the wrappers are taken out of the sources", () => {
    const files = new Map(
      [...sources].map(([file, source]) => [
        file,
        source.replaceAll("runInRequestOrganization", "runWithoutScope"),
      ]),
    );

    const reported = findUnscopedEntrypoints({ files, exceptions: new Map() });

    expect(reported.toSorted()).toEqual([
      "src/app/[locale]/(app)/api-keys/[id]/page.tsx#loadOlder takes an organization context but runs outside its scope. Wrap the work in runInRequestOrganization(context, fn), or use a command. If it needs no scope, add it with a reason to entrypoints in tenant-guard.project.json.",
      "src/app/[locale]/(app)/webhooks/[id]/page.tsx#loadDelivery takes an organization context but runs outside its scope. Wrap the work in runInRequestOrganization(context, fn), or use a command. If it needs no scope, add it with a reason to entrypoints in tenant-guard.project.json.",
      "src/app/[locale]/(app)/webhooks/[id]/page.tsx#loadOlder takes an organization context but runs outside its scope. Wrap the work in runInRequestOrganization(context, fn), or use a command. If it needs no scope, add it with a reason to entrypoints in tenant-guard.project.json.",
      "src/app/api/audit-logs/actors/route.ts#GET takes an organization context but runs outside its scope. Wrap the work in runInRequestOrganization(context, fn), or use a command. If it needs no scope, add it with a reason to entrypoints in tenant-guard.project.json.",
      "src/app/api/catalog/price/route.ts#GET takes an organization context but runs outside its scope. Wrap the work in runInRequestOrganization(context, fn), or use a command. If it needs no scope, add it with a reason to entrypoints in tenant-guard.project.json.",
      "src/app/api/catalog/variants/options/route.ts#GET takes an organization context but runs outside its scope. Wrap the work in runInRequestOrganization(context, fn), or use a command. If it needs no scope, add it with a reason to entrypoints in tenant-guard.project.json.",
      "src/app/api/contacts/companies/options/route.ts#GET takes an organization context but runs outside its scope. Wrap the work in runInRequestOrganization(context, fn), or use a command. If it needs no scope, add it with a reason to entrypoints in tenant-guard.project.json.",
      "src/app/api/contacts/entries/route.ts#GET takes an organization context but runs outside its scope. Wrap the work in runInRequestOrganization(context, fn), or use a command. If it needs no scope, add it with a reason to entrypoints in tenant-guard.project.json.",
      "src/app/api/contacts/people/options/route.ts#GET takes an organization context but runs outside its scope. Wrap the work in runInRequestOrganization(context, fn), or use a command. If it needs no scope, add it with a reason to entrypoints in tenant-guard.project.json.",
      "src/app/api/list-exports/[key]/route.ts#GET takes an organization context but runs outside its scope. Wrap the work in runInRequestOrganization(context, fn), or use a command. If it needs no scope, add it with a reason to entrypoints in tenant-guard.project.json.",
      "src/app/api/quotes/preview/route.ts#POST takes an organization context but runs outside its scope. Wrap the work in runInRequestOrganization(context, fn), or use a command. If it needs no scope, add it with a reason to entrypoints in tenant-guard.project.json.",
      "src/app/api/uploads/[id]/route.ts#GET takes an organization context but runs outside its scope. Wrap the work in runInRequestOrganization(context, fn), or use a command. If it needs no scope, add it with a reason to entrypoints in tenant-guard.project.json.",
      "src/app/api/uploads/raw/route.ts#POST takes an organization context but runs outside its scope. Wrap the work in runInRequestOrganization(context, fn), or use a command. If it needs no scope, add it with a reason to entrypoints in tenant-guard.project.json.",
      "src/app/api/uploads/route.ts#POST takes an organization context but runs outside its scope. Wrap the work in runInRequestOrganization(context, fn), or use a command. If it needs no scope, add it with a reason to entrypoints in tenant-guard.project.json.",
      "src/features/devtools/services/guard-state.ts#devtoolsGuardState takes an organization context but runs outside its scope. Wrap the work in runInRequestOrganization(context, fn), or use a command. If it needs no scope, add it with a reason to entrypoints in tenant-guard.project.json.",
      "src/features/feature-flags/services/commands/devtools-flags.ts#devtoolsFlags takes an organization context but runs outside its scope. Wrap the work in runInRequestOrganization(context, fn), or use a command. If it needs no scope, add it with a reason to entrypoints in tenant-guard.project.json.",
      "src/features/jobs/services/commands/devtools-overview.ts#devtoolsJobsOverview takes an organization context but runs outside its scope. Wrap the work in runInRequestOrganization(context, fn), or use a command. If it needs no scope, add it with a reason to entrypoints in tenant-guard.project.json.",
    ]);
  });

  it.each([
    [
      "src/app/api/audit-logs/actors/route.ts",
      "export async function GET(",
      "src/app/api/audit-logs/actors/route.ts#GET takes an organization context but runs outside its scope. Wrap the work in runInRequestOrganization(context, fn), or use a command. If it needs no scope, add it with a reason to entrypoints in tenant-guard.project.json.",
    ],
    [
      "src/features/api-keys/services/queries/call-log-queries.ts",
      "export async function listApiKeyCallsQuery(",
      "src/app/[locale]/(app)/api-keys/[id]/page.tsx#loadOlder takes an organization context but runs outside its scope. Wrap the work in runInRequestOrganization(context, fn), or use a command. If it needs no scope, add it with a reason to entrypoints in tenant-guard.project.json.",
    ],
    [
      "src/app/[locale]/(app)/webhooks/[id]/page.tsx",
      "async function loadOlder(",
      "src/app/[locale]/(app)/webhooks/[id]/page.tsx#loadOlder takes an organization context but runs outside its scope. Wrap the work in runInRequestOrganization(context, fn), or use a command. If it needs no scope, add it with a reason to entrypoints in tenant-guard.project.json.",
    ],
    [
      "src/app/[locale]/(app)/webhooks/[id]/page.tsx",
      "async function loadDelivery(",
      "src/app/[locale]/(app)/webhooks/[id]/page.tsx#loadDelivery takes an organization context but runs outside its scope. Wrap the work in runInRequestOrganization(context, fn), or use a command. If it needs no scope, add it with a reason to entrypoints in tenant-guard.project.json.",
    ],
    [
      "src/features/uploads/services/commands/create-upload.ts",
      "export async function createUpload(",
      "src/app/api/uploads/route.ts#POST takes an organization context but runs outside its scope. Wrap the work in runInRequestOrganization(context, fn), or use a command. If it needs no scope, add it with a reason to entrypoints in tenant-guard.project.json.",
    ],
    [
      "src/features/uploads/services/read-upload.ts",
      "runInRequestOrganization(",
      "src/app/api/uploads/[id]/route.ts#GET takes an organization context but runs outside its scope. Wrap the work in runInRequestOrganization(context, fn), or use a command. If it needs no scope, add it with a reason to entrypoints in tenant-guard.project.json.",
    ],
    [
      "src/features/devtools/services/guard-state.ts",
      "export async function devtoolsGuardState(",
      "src/features/devtools/services/guard-state.ts#devtoolsGuardState takes an organization context but runs outside its scope. Wrap the work in runInRequestOrganization(context, fn), or use a command. If it needs no scope, add it with a reason to entrypoints in tenant-guard.project.json.",
    ],
    [
      "src/features/jobs/services/commands/devtools-overview.ts",
      "export async function devtoolsJobsOverview(",
      "src/features/jobs/services/commands/devtools-overview.ts#devtoolsJobsOverview takes an organization context but runs outside its scope. Wrap the work in runInRequestOrganization(context, fn), or use a command. If it needs no scope, add it with a reason to entrypoints in tenant-guard.project.json.",
    ],
  ])(
    "without the wrapper of %s after %s are reported by that one alone",
    (file, anchor, message) => {
      expect(
        findUnscopedEntrypoints({
          files: withoutWrapperAfter(file, anchor),
          exceptions: new Map(),
        }),
      ).toEqual([message]);
    },
  );
});
