import { afterAll, describe, expect, it } from "vitest";
import { removeTempDirs } from "../../__tests__/helpers.js";
import {
  ARCHIVABLE_ORDER_BLOCK,
  makeArchiveProject,
} from "./archive-project.js";
import { read, runOk } from "./archive-runner.js";

const LONG_FEATURE = "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrst";
const LONG_MODEL = "AbcdefghijKlmnopqrstUvwxyzabcdEfghijklmnOpqrstuvwx";
const LONG_MODEL_KEBAB =
  "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrstuvwx";
const LONG_ARCHIVE = "archive-abcdefghij-klmnopqrst-uvwxyzabcd-efghijkl";
const LONG_DELETE = "delete-abcdefghij-klmnopqrst-uvwxyzabcd-efghijkl";

const LONG_DEFINITION = `import { defineArchive } from "@/shared/lib/archive/define-archive";

export const abcdefghijKlmnopqrstUvwxyzabcdEfghijklmnOpqrstuvwxArchive =
  defineArchive({
    key: "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrst.abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrstuvwx",
    model: "AbcdefghijKlmnopqrstUvwxyzabcdEfghijklmnOpqrstuvwx",
  });
`;

const LONG_COMMAND = `"use server";

import {
  archiveInputSchema,
  type ArchivedRecord,
} from "@/shared/lib/archive/archive.schemas";
import { runArchive } from "@/shared/lib/archive/run-archive";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import type { OperationResult } from "@/shared/types/common";
import { abcdefghijKlmnopqrstUvwxyzabcdEfghijklmnOpqrstuvwxArchive } from "../../abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrstuvwx-archive";

const archiveAbcdefghijKlmnopqrstUvwxyzabcdEfghijkl = defineCommand({
  key: "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrst.archive-abcdefghij-klmnopqrst-uvwxyzabcd-efghijkl",
  module: "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrst",
  access: "module",
  input: archiveInputSchema,
  failureCode:
    "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrst.archive-abcdefghij-klmnopqrst-uvwxyzabcd-efghijkl-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: [
    "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrst.abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrstuvwx-archived",
  ],
  run: (input, context, emit) =>
    runArchive(
      abcdefghijKlmnopqrstUvwxyzabcdEfghijklmnOpqrstuvwxArchive,
      context,
      input,
      (tx, { recordId }) =>
        emit(
          "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrst.abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrstuvwx-archived",
          { recordId },
          { tx },
        ),
    ),
});

export async function archiveAbcdefghijKlmnopqrstUvwxyzabcdEfghijklCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<ArchivedRecord>> {
  return runCommand(
    archiveAbcdefghijKlmnopqrstUvwxyzabcdEfghijkl,
    input,
    confirmation,
  );
}
`;

const LONG_EVENTS = `import { archiveEvent } from "@/shared/lib/archive/archive.schemas";
import { defineEvents } from "@/shared/lib/events/define-events";

export const events = defineEvents({
  "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrst.abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqrstuvwx-archived":
    archiveEvent,
});
`;

const LONG_DELETE_CALL = `    const { count } =
      await prisma.abcdefghijKlmnopqrstUvwxyzabcdEfghijklmnOpqrstuvwx.deleteMany(
        {
          where: {
            id,
            organizationId: context.organizationId,
            archivedAt: anyArchiveState,
          },
        },
      );
    if (count === 0) {
`;

const RUN_LAYOUTS: [string, string, string][] = [
  [
    "PurchaseOrderRecord",
    "shop.ab-archived",
    `  run: (input, context, emit) =>
    runArchive(purchaseOrderRecordArchive, context, input, (tx, { recordId }) =>
      emit("shop.ab-archived", { recordId }, { tx }),
    ),
`,
  ],
  [
    "PurchaseOrderRecord",
    "shop.abcdefghijklmnopqrstuvwxyzabc-archived",
    `  run: (input, context, emit) =>
    runArchive(purchaseOrderRecordArchive, context, input, (tx, { recordId }) =>
      emit("shop.abcdefghijklmnopqrstuvwxyzabc-archived", { recordId }, { tx }),
    ),
`,
  ],
  [
    "PurchaseOrderRecord",
    "shop.abcdefghijklmnopqrstuvwxyzabcd-archived",
    `  run: (input, context, emit) =>
    runArchive(purchaseOrderRecordArchive, context, input, (tx, { recordId }) =>
      emit(
        "shop.abcdefghijklmnopqrstuvwxyzabcd-archived",
        { recordId },
        { tx },
      ),
    ),
`,
  ],
  [
    "PurchaseOrderRequest",
    "shop.abcdefg-archived",
    `  run: (input, context, emit) =>
    runArchive(
      purchaseOrderRequestArchive,
      context,
      input,
      (tx, { recordId }) => emit("shop.abcdefg-archived", { recordId }, { tx }),
    ),
`,
  ],
  [
    "PurchaseOrderRequest",
    "shop.abcdefgh-archived",
    `  run: (input, context, emit) =>
    runArchive(
      purchaseOrderRequestArchive,
      context,
      input,
      (tx, { recordId }) =>
        emit("shop.abcdefgh-archived", { recordId }, { tx }),
    ),
`,
  ],
  [
    "PurchaseOrderRequest",
    "shop.abcdefghijklmnopqrstuvwxyza-archived",
    `  run: (input, context, emit) =>
    runArchive(
      purchaseOrderRequestArchive,
      context,
      input,
      (tx, { recordId }) =>
        emit("shop.abcdefghijklmnopqrstuvwxyza-archived", { recordId }, { tx }),
    ),
`,
  ],
  [
    "PurchaseOrderRequest",
    "shop.abcdefghijklmnopqrstuvwxyzab-archived",
    `  run: (input, context, emit) =>
    runArchive(
      purchaseOrderRequestArchive,
      context,
      input,
      (tx, { recordId }) =>
        emit(
          "shop.abcdefghijklmnopqrstuvwxyzab-archived",
          { recordId },
          { tx },
        ),
    ),
`,
  ],
  [
    "PurchaseOrderRequestRecord",
    "shop.purchase-order-request-record-moved-to-the-archive-archived",
    `  run: (input, context, emit) =>
    runArchive(
      purchaseOrderRequestRecordArchive,
      context,
      input,
      (tx, { recordId }) =>
        emit(
          "shop.purchase-order-request-record-moved-to-the-archive-archived",
          { recordId },
          { tx },
        ),
    ),
`,
  ],
];

const EVENT_LAYOUTS: [string, string][] = [
  [
    "shop.abcdefghijklmnopqrstuvwxyz-abcdefghijklmnopqrst-archived",
    '  "shop.abcdefghijklmnopqrstuvwxyz-abcdefghijklmnopqrst-archived": archiveEvent,\n',
  ],
  [
    "shop.abcdefghijklmnopqrstuvwxyz-abcdefghijklmnopqrstu-archived",
    '  "shop.abcdefghijklmnopqrstuvwxyz-abcdefghijklmnopqrstu-archived":\n    archiveEvent,\n',
  ],
];

const DEFINITION_LAYOUTS: [string, string, string][] = [
  [
    "AbcdefghijKlmnopqrstUvwxyzabcdEfghijklmnOp",
    "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-op-archive.ts",
    "export const abcdefghijKlmnopqrstUvwxyzabcdEfghijklmnOpArchive = defineArchive({\n  key:",
  ],
  [
    "AbcdefghijKlmnopqrstUvwxyzabcdEfghijklmnOpq",
    "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opq-archive.ts",
    'export const abcdefghijKlmnopqrstUvwxyzabcdEfghijklmnOpqArchive = defineArchive(\n  {\n    key: "shop.abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opq",\n    model: "AbcdefghijKlmnopqrstUvwxyzabcdEfghijklmnOpq",\n  },\n);\n',
  ],
  [
    "AbcdefghijKlmnopqrstUvwxyzabcdEfghijklmnOpqr",
    "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmn-opqr-archive.ts",
    "export const abcdefghijKlmnopqrstUvwxyzabcdEfghijklmnOpqrArchive =\n  defineArchive({\n    key:",
  ],
];

afterAll(async () => {
  await removeTempDirs();
});

function projectWith(model: string, feature = "shop"): Promise<string> {
  return makeArchiveProject({
    feature,
    prisma: ARCHIVABLE_ORDER_BLOCK.replace("model Order {", `model ${model} {`),
  });
}

describe("archive commands with the longest names print what Prettier prints", () => {
  it("in the definition, the command and the events file", async () => {
    const dir = await projectWith(LONG_MODEL, LONG_FEATURE);
    const folder = `src/features/${LONG_FEATURE}`;
    await runOk(dir, [
      "command",
      LONG_FEATURE,
      LONG_ARCHIVE,
      "--kind",
      "archive",
    ]);

    expect(await read(dir, `${folder}/${LONG_MODEL_KEBAB}-archive.ts`)).toBe(
      LONG_DEFINITION,
    );
    expect(
      await read(dir, `${folder}/services/commands/${LONG_ARCHIVE}-command.ts`),
    ).toBe(LONG_COMMAND);
    expect(await read(dir, `${folder}/events.ts`)).toBe(LONG_EVENTS);
  });

  it("in the delete call of an archivable model", async () => {
    const dir = await projectWith(LONG_MODEL);
    await runOk(dir, ["command", "shop", LONG_DELETE, "--kind", "delete"]);

    expect(
      await read(
        dir,
        `src/features/shop/services/commands/${LONG_DELETE}-command.ts`,
      ),
    ).toContain(LONG_DELETE_CALL);
  });
});

describe("archive commands at the print width print what Prettier prints", () => {
  it.each(RUN_LAYOUTS)(
    "the run of model %s with event %s",
    async (model, event, expected) => {
      const dir = await projectWith(model);
      await runOk(dir, [
        "command",
        "shop",
        "put-away",
        "--kind",
        "archive",
        "--event",
        event,
      ]);

      expect(
        await read(
          dir,
          "src/features/shop/services/commands/put-away-command.ts",
        ),
      ).toContain(expected);
    },
  );

  it.each(EVENT_LAYOUTS)("the events entry %s", async (event, expected) => {
    const dir = await projectWith("Order");
    await runOk(dir, [
      "command",
      "shop",
      "put-away",
      "--kind",
      "archive",
      "--event",
      event,
    ]);

    expect(await read(dir, "src/features/shop/events.ts")).toContain(expected);
  });

  it.each(DEFINITION_LAYOUTS)(
    "the definition of model %s",
    async (model, file, expected) => {
      const dir = await projectWith(model);
      await runOk(dir, ["command", "shop", "put-away", "--kind", "archive"]);

      expect(await read(dir, `src/features/shop/${file}`)).toContain(expected);
    },
  );
});
