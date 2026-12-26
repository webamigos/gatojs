import { fc, test } from "@fast-check/vitest";
import { describe, expect, it, vi } from "vitest";
import { schemaPlan } from "../schema";

const NOTE_NEW =
  "Created the first migration in prisma/migrations. Commit this folder: other people and the deployment need it.";

const NOTE_PUSHED = `This database was made without migrations. Before your first "prisma migrate dev", record its current state, or Prisma will ask to delete the data:
  npx prisma migrate diff --from-empty --to-schema prisma/schema --script -o prisma/migrations/0_init/migration.sql
  npx prisma migrate resolve --applied 0_init
Then commit prisma/migrations.`;

const answers = (empty: boolean) => vi.fn(async () => empty);

describe("schemaPlan", () => {
  it("creates the first migration of a project with an empty database", async () => {
    expect(
      await schemaPlan({
        migrations: [],
        isGatoRepository: false,
        databaseIsEmpty: answers(true),
      }),
    ).toEqual({
      command: ["prisma", "migrate", "dev", "--name", "init"],
      note: NOTE_NEW,
    });
  });

  it("pushes to a database with tables and explains how to record its state", async () => {
    expect(
      await schemaPlan({
        migrations: [],
        isGatoRepository: false,
        databaseIsEmpty: answers(false),
      }),
    ).toEqual({ command: ["prisma", "db", "push"], note: NOTE_PUSHED });
  });

  it.each([
    { where: "a project", isGatoRepository: false },
    { where: "the GatoJS repository", isGatoRepository: true },
  ])(
    "deploys the migrations of $where without asking the database",
    async ({ isGatoRepository }) => {
      const databaseIsEmpty = answers(true);
      expect(
        await schemaPlan({
          migrations: ["20270104000000_init"],
          isGatoRepository,
          databaseIsEmpty,
        }),
      ).toEqual({ command: ["prisma", "migrate", "deploy"], note: null });
      expect(databaseIsEmpty).not.toHaveBeenCalled();
    },
  );

  it("pushes in the GatoJS repository without asking the database", async () => {
    const databaseIsEmpty = answers(true);
    expect(
      await schemaPlan({
        migrations: [],
        isGatoRepository: true,
        databaseIsEmpty,
      }),
    ).toEqual({ command: ["prisma", "db", "push"], note: null });
    expect(databaseIsEmpty).not.toHaveBeenCalled();
  });

  it("passes on the failure of the check instead of guessing", async () => {
    await expect(
      schemaPlan({
        migrations: [],
        isGatoRepository: false,
        databaseIsEmpty: async () => {
          throw new Error("Cannot read the database");
        },
      }),
    ).rejects.toThrow("Cannot read the database");
  });

  test.prop([fc.array(fc.string({ minLength: 1 })), fc.boolean()])(
    "never develops, resets or forces anything on a database with tables",
    async (migrations, isGatoRepository) => {
      const { command } = await schemaPlan({
        migrations,
        isGatoRepository,
        databaseIsEmpty: async () => false,
      });
      expect([
        ["prisma", "db", "push"],
        ["prisma", "migrate", "deploy"],
      ]).toContainEqual(command);
    },
  );
});
