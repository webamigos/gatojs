// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { hooksOf } from "@/shared/lib/tenant-scope/__tests__/extension-hooks.fixture";
import { archiveExtension } from "../archive-extension";
import {
  ARCHIVE_RUNTIME_MODELS,
  ARCHIVE_SCHEMA_TEXT,
} from "./archive-data-model.fixture";

function ask(
  model: string,
  operation: string,
  args: unknown,
  schemaText: string = ARCHIVE_SCHEMA_TEXT,
) {
  const query = vi.fn(async (_args: unknown): Promise<unknown> => "rows");
  const { $allOperations } = hooksOf(
    archiveExtension,
    schemaText,
    ARCHIVE_RUNTIME_MODELS,
  ).$allModels;
  const result = (async () =>
    $allOperations({ model, operation, args, query }))();
  return { result, query };
}

describe("the archive extension", () => {
  it("is registered under the name archive", () => {
    const extend = archiveExtension as unknown as (client: unknown) => unknown;
    const extension = extend({
      _engineConfig: { inlineSchema: ARCHIVE_SCHEMA_TEXT },
      _runtimeDataModel: { models: ARCHIVE_RUNTIME_MODELS },
      $extends: (registered: unknown) => registered,
    });

    expect(extension).toHaveProperty("name", "archive");
  });

  it("runs the query with the filter and returns its result", async () => {
    const { result, query } = ask("Customer", "findMany", {
      where: { organizationId: "org-a" },
      include: { contacts: true, deals: true },
    });

    await expect(result).resolves.toBe("rows");
    expect(query.mock.calls).toStrictEqual([
      [
        {
          where: { organizationId: "org-a", archivedAt: null },
          include: { contacts: { where: { archivedAt: null } }, deals: true },
        },
      ],
    ]);
  });

  it("does not run a delete that says nothing about archived rows", async () => {
    const { result, query } = ask("Customer", "deleteMany", {
      where: { organizationId: "org-a" },
    });

    await expect(result).rejects.toMatchObject({
      name: "ArchiveFilterError",
      model: "Customer",
      operation: "deleteMany",
      message:
        "Customer.deleteMany does not say what to do with archived rows. Add archivedAt to its where: null, archivedOnly or anyArchiveState.",
    });
    expect(query).not.toHaveBeenCalled();
  });

  it("runs a delete that means both kinds of rows", async () => {
    const { result, query } = ask("Customer", "deleteMany", {
      where: { organizationId: "org-a", archivedAt: {} },
    });

    await expect(result).resolves.toBe("rows");
    expect(query.mock.calls).toStrictEqual([
      [{ where: { organizationId: "org-a", archivedAt: {} } }],
    ]);
  });

  it("passes on the error of the query", async () => {
    const failure = new Error("the database is gone");
    const { $allOperations } = hooksOf(
      archiveExtension,
      ARCHIVE_SCHEMA_TEXT,
      ARCHIVE_RUNTIME_MODELS,
    ).$allModels;

    await expect(
      $allOperations({
        model: "Customer",
        operation: "findMany",
        args: {},
        query: () => Promise.reject(failure),
      }),
    ).rejects.toBe(failure);
  });

  it("reads from the schema text that archivedAt is required, and leaves such a model alone", async () => {
    const { query, result } = ask(
      "Customer",
      "deleteMany",
      { where: { organizationId: "org-a" } },
      ARCHIVE_SCHEMA_TEXT.replace(
        "  name           String\n  archivedAt     DateTime?",
        "  name           String\n  archivedAt     DateTime ",
      ),
    );

    await expect(result).resolves.toBe("rows");
    expect(query.mock.calls).toStrictEqual([
      [{ where: { organizationId: "org-a" } }],
    ]);
  });

  it("passes the same arguments on unread when no model is archivable", async () => {
    const unread = new Proxy(
      {},
      {
        get: () => {
          throw new Error("the arguments were read");
        },
        has: () => {
          throw new Error("the arguments were read");
        },
        ownKeys: () => {
          throw new Error("the arguments were read");
        },
      },
    );
    const { $allOperations } = hooksOf(
      archiveExtension,
      "model Deal {\n  id String @id\n  organizationId String\n}",
      {
        Deal: {
          fields: [
            { name: "id", kind: "scalar", type: "String" },
            { name: "organizationId", kind: "scalar", type: "String" },
          ],
        },
      },
    ).$allModels;
    const received: { args: unknown }[] = [];

    const result = $allOperations({
      model: "Deal",
      operation: "findMany",
      args: unread,
      query: (args) => {
        received.push({ args });
        return Promise.resolve("rows");
      },
    });

    expect(await result).toBe("rows");
    expect(received).toHaveLength(1);
    expect(received[0]!.args === unread).toBe(true);
  });

  it.each([
    [
      "the data model",
      { _engineConfig: { inlineSchema: ARCHIVE_SCHEMA_TEXT } },
      "the Prisma runtime data model",
    ],
    [
      "the schema text",
      { _runtimeDataModel: { models: ARCHIVE_RUNTIME_MODELS } },
      "the schema text of the Prisma client",
    ],
  ])("stops the start when the client has lost %s", (_label, client, text) => {
    const extend = archiveExtension as unknown as (client: unknown) => unknown;

    expect(() =>
      extend({ ...client, $extends: (extension: unknown) => extension }),
    ).toThrow(text);
  });
});
