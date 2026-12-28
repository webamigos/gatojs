import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { removeTempDirs, snapshotDir } from "../../__tests__/helpers.js";
import { readState } from "../../manifest/state.js";
import {
  ARCHIVABLE_ORDER_BLOCK,
  ARCHIVABLE_ORDER_ITEM_BLOCK,
  makeArchiveProject,
  ORDER_BLOCK,
  ORDER_WITH_REASON_BLOCK,
} from "./archive-project.js";
import {
  expectNothingWritten,
  expectRefusal,
  read,
  runGenerate,
  runOk,
} from "./archive-runner.js";

const SCHEMA = "prisma/schema/shop.prisma";
const NEW_ORDER = ["model", "shop", "Order"];

let projectDir: string;

beforeEach(async () => {
  runGenerate.mockClear();
  projectDir = await makeArchiveProject({ prisma: null });
});

afterAll(async () => {
  await removeTempDirs();
});

describe("gato new model --archivable", () => {
  it("adds the two archive columns, aligned with the other fields", async () => {
    await runOk(projectDir, [...NEW_ORDER, "--archivable"]);

    expect(await read(projectDir, SCHEMA)).toBe(ARCHIVABLE_ORDER_BLOCK);
  });

  it("without the flag writes the model without archive columns", async () => {
    await runOk(projectDir, NEW_ORDER);

    expect(await read(projectDir, SCHEMA)).toBe(ORDER_BLOCK);
  });

  it("with --archive-reason adds the reason column too", async () => {
    await runOk(projectDir, [...NEW_ORDER, "--archivable", "--archive-reason"]);

    expect(await read(projectDir, SCHEMA)).toBe(ORDER_WITH_REASON_BLOCK);
  });

  it.each([
    [["model", "--archive-reason", "--archivable", "shop", "Order"]],
    [["model", "shop", "--archive-reason", "Order", "--archivable"]],
    [["model", "--archivable", "shop", "Order", "--archive-reason"]],
  ])("takes the flags in any order: %j", async (argv) => {
    await runOk(projectDir, argv);

    expect(await read(projectDir, SCHEMA)).toBe(ORDER_WITH_REASON_BLOCK);
  });

  it("maps a model of two words given with its own table", async () => {
    await runOk(projectDir, [
      "model",
      "shop",
      "OrderItem",
      "--archivable",
      "--table",
      "order_items",
    ]);

    expect(await read(projectDir, SCHEMA)).toBe(ARCHIVABLE_ORDER_ITEM_BLOCK);
  });

  it("adds an archivable model after a plain one and keeps the plain one", async () => {
    await runOk(projectDir, NEW_ORDER);
    await runOk(projectDir, ["model", "shop", "OrderItem", "--archivable"]);

    expect(await read(projectDir, SCHEMA)).toBe(
      `${ORDER_BLOCK}\n${ARCHIVABLE_ORDER_ITEM_BLOCK}`,
    );
  });

  it("registers the file and the relation and names the migration like for a plain model", async () => {
    const report = await runOk(projectDir, [...NEW_ORDER, "--archivable"]);

    expect(report.created).toEqual([SCHEMA]);
    expect(report.updated).toEqual([".gato/state.json"]);
    expect(report.nextSteps).toEqual([
      "npx prisma migrate dev --name add-order",
      "npm run db:generate",
    ]);
    const state = await readState(projectDir);
    expect(state.projectModules.shop?.manifest).toMatchObject({
      files: ["src/features/shop/**", SCHEMA],
      schemaRelations: [{ model: "Organization", field: "orders Order[]" }],
    });
  });

  it("with --dry-run lists the schema file and writes nothing", async () => {
    const before = await snapshotDir(projectDir, []);
    const report = await runOk(projectDir, [
      ...NEW_ORDER,
      "--archivable",
      "--archive-reason",
      "--dry-run",
    ]);

    expect(report).toMatchObject({ dryRun: true, created: [SCHEMA] });
    expect(await snapshotDir(projectDir, [])).toEqual(before);
    expect(runGenerate).not.toHaveBeenCalled();
  });
});

describe("gato new model: refused archive flags", () => {
  it("refuses --archive-reason alone", async () => {
    await expectRefusal(
      projectDir,
      [...NEW_ORDER, "--archive-reason"],
      "--archive-reason needs --archivable",
    );
  });

  it("refuses --archive-reason alone in a dry run", async () => {
    await expectRefusal(
      projectDir,
      [...NEW_ORDER, "--archive-reason", "--dry-run"],
      "--archive-reason needs --archivable",
    );
  });

  it.each(["--archivable", "--archive-reason"])(
    "refuses a value for %s",
    async (flag) => {
      await expectNothingWritten(
        projectDir,
        [...NEW_ORDER, `${flag}=true`],
        `Option ${flag} takes no value\n`,
      );
    },
  );
});
