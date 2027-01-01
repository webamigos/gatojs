import { describe, expectTypeOf, it } from "vitest";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { ImportTransaction } from "@/shared/lib/import/define-import";
import type { OrganizationJobContext } from "@/shared/lib/jobs";
import type { prisma } from "@/shared/lib/prisma";
import type { StatusHistoryActor, StatusHistoryRow } from "../server";
import type { ImportedChange, importStatusHistory } from "../import";
import type { requestWorkflow } from "./request-workflow-fixture";

type Parameter<Index extends 0 | 1 | 2 | 3 | 4> = Parameters<
  typeof importStatusHistory
>[Index];

describe("the import of a history at compile time", () => {
  it("takes the context of an organization job and not of a person", () => {
    expectTypeOf<Parameter<2>>().toEqualTypeOf<OrganizationJobContext>();
    expectTypeOf<OrgContext>().not.toExtend<Parameter<2>>();
  });

  it("takes the transaction of an import step and not the client", () => {
    expectTypeOf<ImportTransaction>().toExtend<Parameter<0>>();
    expectTypeOf<typeof prisma>().not.toExtend<Parameter<0>>();
  });

  it("takes any workflow, the id of a record and a list that it does not change", () => {
    expectTypeOf<typeof requestWorkflow>().toExtend<Parameter<1>>();
    expectTypeOf<Parameter<3>>().toEqualTypeOf<string>();
    expectTypeOf<Parameter<4>>().toEqualTypeOf<readonly ImportedChange[]>();
    expectTypeOf<ReturnType<typeof importStatusHistory>>().toEqualTypeOf<
      Promise<void>
    >();
  });

  it("knows only the old facts of a change", () => {
    expectTypeOf<ImportedChange>().toEqualTypeOf<{
      from: string | null;
      to: string;
      transition?: string;
      reason?: string;
      at: Date;
      author: string | null;
    }>();
  });

  it("marks a row of the history and adds no kind of actor", () => {
    expectTypeOf<StatusHistoryRow["imported"]>().toEqualTypeOf<
      { author: string | null } | undefined
    >();
    expectTypeOf<StatusHistoryActor["kind"]>().toEqualTypeOf<
      "user" | "deleted" | "system" | "external" | "support"
    >();
  });
});
