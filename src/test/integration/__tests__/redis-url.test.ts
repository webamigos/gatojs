import { describe, expect, it } from "vitest";
import { redisClientListFilter, redisDatabaseIndex } from "../redis-url";

describe("redisDatabaseIndex", () => {
  it("defaults to database 0 without a path", () => {
    expect(redisDatabaseIndex("redis://localhost:6379")).toBe(0);
    expect(redisDatabaseIndex("redis://localhost:6379/")).toBe(0);
  });

  it("reads the database number from the path", () => {
    expect(redisDatabaseIndex("redis://localhost:6379/12")).toBe(12);
    expect(redisDatabaseIndex("rediss://:pw@host:6380/3")).toBe(3);
  });
});

describe("redisClientListFilter", () => {
  it("matches the db field of a CLIENT LIST line", () => {
    expect(redisClientListFilter("redis://localhost:6379/12")).toBe(" db=12 ");
    expect(redisClientListFilter("redis://localhost:6379")).toBe(" db=0 ");
  });
});
