// @vitest-environment node
import path from "node:path";
import { describe, expect, it } from "vitest";
import { readSourceMap } from "../../../src/__tests__/architecture/source-map.fixture";
import { findUnscopedEntrypoints } from "../../lib/architecture/organization-entrypoints";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

describe("the hand-written entry points of GatoJS", () => {
  it("are exactly seven once the wrappers are taken out of the sources", () => {
    const files = new Map(
      [...readSourceMap(repoRoot, ["src"])].map(([file, source]) => [
        file,
        source.replaceAll("runInRequestOrganization", "runWithoutScope"),
      ]),
    );

    const reported = findUnscopedEntrypoints({ files, exceptions: new Map() });

    expect(reported.toSorted()).toEqual([
      "src/app/[locale]/(app)/webhooks/[id]/page.tsx#loadDelivery takes an organization context but runs outside its scope. Wrap the work in runInRequestOrganization(context, fn), or use a command. If it needs no scope, add it with a reason to entrypoints in tenant-guard.project.json.",
      "src/app/[locale]/(app)/webhooks/[id]/page.tsx#loadOlder takes an organization context but runs outside its scope. Wrap the work in runInRequestOrganization(context, fn), or use a command. If it needs no scope, add it with a reason to entrypoints in tenant-guard.project.json.",
      "src/app/api/uploads/[id]/route.ts#GET takes an organization context but runs outside its scope. Wrap the work in runInRequestOrganization(context, fn), or use a command. If it needs no scope, add it with a reason to entrypoints in tenant-guard.project.json.",
      "src/app/api/uploads/route.ts#POST takes an organization context but runs outside its scope. Wrap the work in runInRequestOrganization(context, fn), or use a command. If it needs no scope, add it with a reason to entrypoints in tenant-guard.project.json.",
      "src/app/api/v1/organization/route.ts#GET takes an organization context but runs outside its scope. Wrap the work in runInRequestOrganization(context, fn), or use a command. If it needs no scope, add it with a reason to entrypoints in tenant-guard.project.json.",
      "src/features/devtools/services/guard-state.ts#devtoolsGuardState takes an organization context but runs outside its scope. Wrap the work in runInRequestOrganization(context, fn), or use a command. If it needs no scope, add it with a reason to entrypoints in tenant-guard.project.json.",
      "src/features/jobs/services/commands/devtools-overview.ts#devtoolsJobsOverview takes an organization context but runs outside its scope. Wrap the work in runInRequestOrganization(context, fn), or use a command. If it needs no scope, add it with a reason to entrypoints in tenant-guard.project.json.",
    ]);
  });
});
