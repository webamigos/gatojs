import { describe, expectTypeOf, it } from "vitest";
import type { prisma } from "@/shared/lib/prisma";
import type * as numberingApi from "../api";
import type { Numbering } from "../define-numbering";

type Root = typeof prisma;
type Transaction = Parameters<Parameters<Root["$transaction"]>[0]>[0];
type Api = typeof numberingApi;
type Context = numberingApi.NumberingContext;

const raise = { day: "2027-01-05", value: 9 };

describe("the client the numbering accepts at compile time", () => {
  it("is the transaction of prisma.$transaction", () => {
    expectTypeOf(
      (api: Api, tx: Transaction, context: Context, numbering: Numbering) => [
        api.nextNumber(tx, context, numbering),
        api.claimNumber(tx, context, numbering, "REQ/9/01/2027"),
        api.raiseSequence(tx, context, numbering, raise),
      ],
    ).toBeFunction();
    expectTypeOf(
      (api: Api, root: Root, context: Context, numbering: Numbering) =>
        root.$transaction((tx) => api.nextNumber(tx, context, numbering)),
    ).toBeFunction();
  });

  it("is not the root client for nextNumber", () => {
    expectTypeOf(
      (api: Api, root: Root, context: Context, numbering: Numbering) =>
        // @ts-expect-error the root client gives a number that no rollback takes back
        api.nextNumber(root, context, numbering),
    ).toBeFunction();
  });

  it("is not the root client for claimNumber", () => {
    expectTypeOf(
      (api: Api, root: Root, context: Context, numbering: Numbering) =>
        // @ts-expect-error the root client releases the lock after each statement
        api.claimNumber(root, context, numbering, "REQ/9/01/2027"),
    ).toBeFunction();
  });

  it("is not the root client for raiseSequence", () => {
    expectTypeOf(
      (api: Api, root: Root, context: Context, numbering: Numbering) =>
        // @ts-expect-error the root client releases the lock after each statement
        api.raiseSequence(root, context, numbering, raise),
    ).toBeFunction();
  });

  it("is not needed for previewNextNumber, which only reads", () => {
    expectTypeOf<Parameters<Api["previewNextNumber"]>[0]>().toEqualTypeOf<
      Pick<Context, "organizationId" | "timezone">
    >();
  });
});
