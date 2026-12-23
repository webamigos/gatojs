import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { correlationIdOf } from "../correlation-id";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const API_KEY = "gato_project_live_abc123";

function idOf(value: string): string {
  return correlationIdOf(new Headers({ "x-correlation-id": value }));
}

describe("correlationIdOf", () => {
  it.each([
    "0190a000-0000-7000-8000-000000000001",
    "4bf92f3577b34da6a3ce929d0e0e4736",
  ])("keeps %s", (value) => {
    expect(idOf(value)).toBe(value);
  });

  it("makes a new UUID for each call without the header", () => {
    const first = correlationIdOf(new Headers());
    const second = correlationIdOf(new Headers());

    expect(first).toMatch(UUID);
    expect(second).toMatch(UUID);
    expect(second).not.toBe(first);
  });

  it("does not read another header", () => {
    const value = "0190a000-0000-7000-8000-000000000001";

    expect(correlationIdOf(new Headers({ "x-request-id": value }))).not.toBe(
      value,
    );
  });

  it.each([
    ["text with a space", "a b"],
    ["an order number", "order-123"],
    ["31 hexadecimal characters", "4bf92f3577b34da6a3ce929d0e0e473"],
    ["33 hexadecimal characters", "4bf92f3577b34da6a3ce929d0e0e47361"],
    [
      "32 characters with one that is not a digit",
      "4bf92f3577b34da6a3ce929d0e0e473g",
    ],
    ["an API key", API_KEY],
    ["a key after a UUID", `0190a000-0000-7000-8000-000000000001${API_KEY}`],
    ["a key before a UUID", `${API_KEY}0190a000-0000-7000-8000-000000000001`],
    [
      "a key after 32 characters",
      `4bf92f3577b34da6a3ce929d0e0e4736-${API_KEY}`,
    ],
    [
      "a key before 32 characters",
      `${API_KEY}-4bf92f3577b34da6a3ce929d0e0e4736`,
    ],
    ["a UUID with a hyphen moved", "0190a0000-000-7000-8000-000000000001"],
    [
      "a UUID with a letter outside a to f",
      "0190a000-0000-7000-8000-00000000000z",
    ],
  ])("replaces %s with a new UUID", (_label, value) => {
    const id = idOf(value);

    expect(id).toMatch(UUID);
    expect(id).not.toContain(value);
  });

  it("replaces two ids sent in two headers", () => {
    const headers = new Headers();
    headers.append("x-correlation-id", "0190a000-0000-7000-8000-000000000001");
    headers.append("x-correlation-id", "0190a000-0000-7000-8000-000000000002");
    const id = correlationIdOf(headers);

    expect(id).toMatch(UUID);
    expect(id).not.toBe("0190a000-0000-7000-8000-000000000001");
    expect(id).not.toBe("0190a000-0000-7000-8000-000000000002");
  });

  test.prop([fc.uuid({ version: [4, 7] })])("keeps every UUID", (value) => {
    expect(idOf(value)).toBe(value);
  });

  test.prop([fc.stringMatching(/^[0-9a-f]{32}$/)])(
    "keeps every 32 hexadecimal characters",
    (value) => {
      expect(idOf(value)).toBe(value);
    },
  );

  test.prop([fc.stringMatching(/^[a-z]{1,12}_live_[A-Za-z0-9_-]{1,64}$/)])(
    "never lets a text shaped like a key through",
    (key) => {
      const id = idOf(key);
      expect(id).toMatch(UUID);
      expect(id).not.toContain(key);
    },
  );
});
