import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  serializeToolResult,
  ToolResultTooLargeError,
} from "../services/serialize-tool-result";

describe("a tool result that fits", () => {
  it("is sent whole, without a mark", () => {
    expect(serializeToolResult({ items: ["a"], hasMore: false })).toEqual({
      text: '{"items":["a"],"hasMore":false}',
      value: { items: ["a"], hasMore: false },
    });
  });

  it("may have exactly 50,000 characters", () => {
    const { text, value } = serializeToolResult({
      items: ["b", "a".repeat(49_982)],
    });

    expect(text).toHaveLength(50_000);
    expect(value).toEqual({ items: ["b", "a".repeat(49_982)] });
  });

  it("has dates in ISO 8601, in the text and in the value", () => {
    expect(
      serializeToolResult({ at: new Date("2026-12-24T10:00:00.000Z") }),
    ).toEqual({
      text: '{"at":"2026-12-24T10:00:00.000Z"}',
      value: { at: "2026-12-24T10:00:00.000Z" },
    });
  });
});

describe("a tool result over the limit", () => {
  it("is cut and marked from 50,001 characters", () => {
    expect(serializeToolResult({ items: ["b", "a".repeat(49_983)] })).toEqual({
      text: '{"items":["b"],"truncated":true}',
      value: { items: ["b"], truncated: true },
    });
  });

  it("is still within the limit with the mark", () => {
    const { value } = serializeToolResult({
      items: ["a", "b".repeat(49_972), "c".repeat(100), "d"],
    });

    expect(value).toEqual({ items: ["a"], truncated: true });
  });

  it("keeps the first half of the list, rounded down, and every other field", () => {
    const { value } = serializeToolResult({
      items: ["1", "2", "3", "4", "5"].map((mark) => mark.repeat(12_000)),
      total: 5,
    });

    expect(value).toEqual({
      items: ["1".repeat(12_000), "2".repeat(12_000)],
      total: 5,
      truncated: true,
    });
  });

  it("loses entries of the list with the most characters, not the most entries", () => {
    const { value } = serializeToolResult({
      small: new Array<number>(200).fill(1),
      large: ["a".repeat(30_000), "b".repeat(30_000)],
    });

    expect(value).toEqual({
      small: new Array<number>(200).fill(1),
      large: ["a".repeat(30_000)],
      truncated: true,
    });
  });

  it.each([false, true])(
    "says that there is more when the tool said %s, because the rest was not sent",
    (hasMore) => {
      const { text, value } = serializeToolResult({
        items: ["a".repeat(30_000), "b".repeat(30_000)],
        hasMore,
      });

      expect(value).toEqual({
        items: ["a".repeat(30_000)],
        hasMore: true,
        truncated: true,
      });
      expect(JSON.parse(text)).toEqual(value);
    },
  );

  it.each<[string, object]>([
    ["is the only one", { items: ["secret".repeat(10_000)], hasMore: false }],
    [
      "is the first of several",
      { items: ["secret".repeat(10_000), "b", "c"], hasMore: false },
    ],
    [
      "stands next to a list that is kept",
      { small: ["a", "b"], items: ["secret".repeat(10_000)] },
    ],
  ])(
    "is refused, not sent without entries, when an entry over the limit %s",
    (_name, result) => {
      expect(() => serializeToolResult(result)).toThrow(
        ToolResultTooLargeError,
      );
      expect(() => serializeToolResult(result)).not.toThrow(/secret/);
    },
  );

  it.each([
    [
      "the largest comes first",
      { items: ["a".repeat(30_000), "b".repeat(30_000)], small: [1, 2] },
      { items: ["a".repeat(30_000)], small: [1, 2], truncated: true },
    ],
    [
      "two are equally large",
      {
        first: ["a".repeat(15_000), "b".repeat(15_000)],
        second: ["c".repeat(15_000), "d".repeat(15_000)],
      },
      {
        first: ["a".repeat(15_000)],
        second: ["c".repeat(15_000), "d".repeat(15_000)],
        truncated: true,
      },
    ],
  ])("cuts the first of the largest lists when %s", (_name, result, cut) => {
    expect(serializeToolResult(result).value).toEqual(cut);
  });

  it("names the reason when it is refused", () => {
    const error = new ToolResultTooLargeError();

    expect(error.name).toBe("ToolResultTooLargeError");
    expect(error.message).toBe(
      "The result has more than 50000 characters and could not be shortened to fit",
    );
  });

  it("leaves the result of the tool as it was", () => {
    const items = ["b", "a".repeat(50_000)];
    const result = Object.freeze({ items: Object.freeze(items) });

    serializeToolResult(result);

    expect(result).toEqual({ items: ["b", "a".repeat(50_000)] });
  });

  it.each([
    ["one long text", { items: ["a"], text: "secret".repeat(10_000) }],
    ["an empty list", { items: [], text: "secret".repeat(10_000) }],
    ["a list deeper inside", { page: { items: ["secret".repeat(10_000)] } }],
  ])("without a list to cut, for example %s, is refused", (_name, result) => {
    expect(() => serializeToolResult(result)).toThrow(ToolResultTooLargeError);
    expect(() => serializeToolResult(result)).not.toThrow(/secret/);
  });
});

const longText = fc
  .tuple(fc.constantFrom("x", '"', "ż", "😀", "\n", "\\"), fc.nat(3000))
  .map(([mark, count]) => mark.repeat(count));
const list = fc.array(
  fc.oneof(longText, fc.integer(), fc.record({ name: longText })),
  { maxLength: 40 },
);

describe("every tool result with lists", () => {
  test.prop([fc.record({ first: list, second: list, hasMore: fc.boolean() })])(
    "is valid JSON of at most 50,000 characters, marked only when it was cut",
    (result) => {
      const { text, value } = serializeToolResult(result);
      const { first, second } = value as typeof result;
      const isWhole =
        first.length === result.first.length &&
        second.length === result.second.length;

      expect(text.length).toBeLessThanOrEqual(50_000);
      expect(JSON.parse(text)).toEqual(value);
      expect(value.truncated).toBe(isWhole ? undefined : true);
      expect(isWhole).toBe(JSON.stringify(result).length <= 50_000);
      expect(value.hasMore).toBe(isWhole ? result.hasMore : true);
      expect(result.first.slice(0, first.length)).toEqual(first);
      expect(result.second.slice(0, second.length)).toEqual(second);
    },
  );
});
