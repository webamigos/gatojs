import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/shared/lib/prisma";
import { resetDatabase } from "@/test/integration/database";
import { containsText } from "../search-text";

async function seedNames(names: string[]): Promise<void> {
  await prisma.user.createMany({
    data: names.map((name, index) => ({
      name,
      email: `person-${index}@acme.test`,
      emailVerified: true,
    })),
  });
}

async function namesFoundBy(search: string): Promise<string[]> {
  const users = await prisma.user.findMany({
    where: { name: containsText(search) },
    select: { name: true },
  });
  return users.map((user) => user.name).toSorted();
}

beforeEach(async () => {
  await resetDatabase();
});

describe("containsText on Postgres", () => {
  it("treats _ as a plain character", async () => {
    await seedNames(["jan_k", "janxk"]);

    expect(await namesFoundBy("jan_k")).toEqual(["jan_k"]);
  });

  it("treats % as a plain character", async () => {
    await seedNames(["50% off", "Ann", "jan_k"]);

    expect(await namesFoundBy("%")).toEqual(["50% off"]);
  });

  it("treats \\ as a plain character", async () => {
    await seedNames(["ann\\kowal", "Ann", "50% off"]);

    expect(await namesFoundBy("\\")).toEqual(["ann\\kowal"]);
    expect(await namesFoundBy("n\\k")).toEqual(["ann\\kowal"]);
  });

  it("does not let a typed \\ turn the next character into a wildcard", async () => {
    await seedNames(["a\\_b", "a_b", "a\\xb"]);

    expect(await namesFoundBy("a\\_b")).toEqual(["a\\_b"]);
  });

  it("ignores case, also for Polish letters, but not the diacritic", async () => {
    await seedNames(["Łukasz", "lukasz"]);

    expect(await namesFoundBy("łuk")).toEqual(["Łukasz"]);
  });

  it("finds the text in the middle of a name", async () => {
    await seedNames(["Jan Nowak", "Ann Kowal"]);

    expect(await namesFoundBy("NOW")).toEqual(["Jan Nowak"]);
  });
});
