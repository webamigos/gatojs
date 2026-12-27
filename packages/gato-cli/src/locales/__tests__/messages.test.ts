import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { fillMessages } from "../messages.js";

type Tree = { [key: string]: string | Tree };

const KEYS = ["a", "b", "c", "d"] as const;

function treesOf(text: fc.Arbitrary<string>): fc.Arbitrary<Tree> {
  return fc.letrec<{ tree: Tree }>((tie) => ({
    tree: fc.dictionary(
      fc.constantFrom(...KEYS),
      fc.oneof(
        { depthSize: "small", withCrossShrink: true },
        text,
        tie("tree"),
      ),
      { maxKeys: 4 },
    ),
  })).tree;
}

const treeArbitrary = treesOf(fc.string());
const fewTextsArbitrary = treesOf(fc.constantFrom("Sign in", "Log in"));

function leaves(tree: Tree, prefix: string[] = []): [string[], string][] {
  return Object.entries(tree).flatMap(([key, value]) =>
    typeof value === "string"
      ? [[[...prefix, key], value] as [string[], string]]
      : leaves(value, [...prefix, key]),
  );
}

function at(tree: unknown, path: string[]): unknown {
  return path.reduce<unknown>(
    (node, key) =>
      typeof node === "object" && node !== null && Object.hasOwn(node, key)
        ? (node as Record<string, unknown>)[key]
        : undefined,
    tree,
  );
}

function presentOrUnderLeaf(tree: unknown, path: string[]): boolean {
  return (
    at(tree, path) !== undefined ||
    path.some(
      (_, index) => typeof at(tree, path.slice(0, index + 1)) === "string",
    )
  );
}

describe("fillMessages", () => {
  it("adds a key missing in the target and keeps the nested translated value", () => {
    expect(
      fillMessages({ a: "A", b: { c: "C" } }, { b: { c: "Cde" } }),
    ).toEqual({
      messages: { a: "A", b: { c: "Cde" } },
      filled: ["a"],
      stale: [],
    });
  });

  it("keeps an existing target value and a target-only key, filling nothing", () => {
    expect(fillMessages({ a: "A" }, { a: "Ade", z: "Z" })).toEqual({
      messages: { a: "Ade", z: "Z" },
      filled: [],
      stale: [],
    });
  });

  it("leaves a shape conflict as the target has it", () => {
    expect(fillMessages({ a: { b: "B" } }, { a: "flat" })).toEqual({
      messages: { a: "flat" },
      filled: [],
      stale: [],
    });
  });

  it("orders keys as in the source and puts target-only keys at the end", () => {
    const { messages } = fillMessages(
      { a: "A", b: "B", c: "C" },
      { z: "Z", c: "Cde", a: "Ade" },
    );
    expect(Object.keys(messages)).toEqual(["a", "b", "c", "z"]);
  });

  it("fills every source key into an empty target", () => {
    expect(fillMessages({ a: "A", b: "B" }, {})).toEqual({
      messages: { a: "A", b: "B" },
      filled: ["a", "b"],
      stale: [],
    });
  });

  it("returns the target unchanged when the source has no keys", () => {
    expect(fillMessages({}, { a: "Ade" })).toEqual({
      messages: { a: "Ade" },
      filled: [],
      stale: [],
    });
  });

  it("does not change the target object it was given", () => {
    const target = { b: { c: "Cde" } };
    fillMessages({ a: "A", b: { c: "C", d: "D" } }, target);
    expect(target).toEqual({ b: { c: "Cde" } });
  });

  it("fills a nested key missing inside an existing namespace and reports its dotted path", () => {
    expect(
      fillMessages({ b: { c: "C", d: "D" } }, { b: { c: "Cde" } }),
    ).toEqual({
      messages: { b: { c: "Cde", d: "D" } },
      filled: ["b.d"],
      stale: [],
    });
  });

  it("reports every leaf of a missing namespace by its dotted path", () => {
    expect(fillMessages({ b: { c: "C", d: "D" } }, {})).toEqual({
      messages: { b: { c: "C", d: "D" } },
      filled: ["b.c", "b.d"],
      stale: [],
    });
  });

  it("copies a null source leaf as a missing key", () => {
    expect(fillMessages({ a: null, b: "B" }, { b: "Bde" })).toEqual({
      messages: { a: null, b: "Bde" },
      filled: ["a"],
      stale: [],
    });
  });

  it("keeps a null target value over a source namespace", () => {
    expect(fillMessages({ a: { b: "B" } }, { a: null })).toEqual({
      messages: { a: null },
      filled: [],
      stale: [],
    });
  });

  describe("with the English of before the update", () => {
    const BEFORE = { title: "Sign in", hint: "Your account" };
    const AFTER = { title: "Log in", hint: "Your account", new: "New" };

    it("fills the new key, keeps the old English copy and names it", () => {
      expect(
        fillMessages(AFTER, { title: "Sign in", hint: "Ihr Konto" }, BEFORE),
      ).toEqual({
        messages: { title: "Sign in", hint: "Ihr Konto", new: "New" },
        filled: ["new"],
        stale: ["title"],
      });
    });

    it.each(["Anmelden", "sign in", "Sign in ", " Sign in", "Log in", ""])(
      "keeps %j, which is not exactly the old English, and does not name it",
      (title) => {
        expect(
          fillMessages(AFTER, { title, hint: "Ihr Konto" }, BEFORE),
        ).toEqual({
          messages: { title, hint: "Ihr Konto", new: "New" },
          filled: ["new"],
          stale: [],
        });
      },
    );

    it("does not name a copy of an English text that did not change", () => {
      expect(
        fillMessages(
          AFTER,
          { title: "Anmelden", hint: "Your account", new: "Neu" },
          BEFORE,
        ),
      ).toEqual({
        messages: { title: "Anmelden", hint: "Your account", new: "Neu" },
        filled: [],
        stale: [],
      });
    });

    it("names a nested old copy by its dotted path, and only that one", () => {
      expect(
        fillMessages(
          { form: { title: "Log in", save: "Save" }, title: "Log in" },
          { form: { title: "Sign in", save: "Save" }, title: "Anmelden" },
          { form: { title: "Sign in", save: "Save" }, title: "Sign in" },
        ),
      ).toEqual({
        messages: {
          form: { title: "Sign in", save: "Save" },
          title: "Anmelden",
        },
        filled: [],
        stale: ["form.title"],
      });
    });

    it("names several old copies in the order of the English file", () => {
      expect(
        fillMessages(
          { title: "Log in", form: { title: "Log in now" } },
          { title: "Sign in", form: { title: "Sign in now" } },
          { title: "Sign in", form: { title: "Sign in now" } },
        ).stale,
      ).toEqual(["title", "form.title"]);
    });

    it("keeps and does not name a copy when the English text became an object", () => {
      expect(
        fillMessages(
          { title: { short: "Log in" } },
          { title: "Sign in" },
          { title: "Sign in" },
        ),
      ).toEqual({ messages: { title: "Sign in" }, filled: [], stale: [] });
    });

    it("keeps and does not name an object when the English object became a text", () => {
      expect(
        fillMessages(
          { title: "Log in" },
          { title: { short: "Sign in" } },
          { title: { short: "Sign in" } },
        ),
      ).toEqual({
        messages: { title: { short: "Sign in" } },
        filled: [],
        stale: [],
      });
    });

    it("does not name a copy when the new English is not a text", () => {
      expect(
        fillMessages({ title: null }, { title: "Sign in" }, BEFORE),
      ).toEqual({ messages: { title: "Sign in" }, filled: [], stale: [] });
    });

    it("does not name a value that was not a text in the old English", () => {
      expect(
        fillMessages({ title: "Log in" }, { title: null }, { title: null }),
      ).toEqual({ messages: { title: null }, filled: [], stale: [] });
    });

    it("keeps an old copy of a key that English no longer has, without naming it", () => {
      expect(
        fillMessages(
          { hint: "Your account" },
          { hint: "Ihr Konto", old: "Old" },
          { hint: "Your account", old: "Old" },
        ),
      ).toEqual({
        messages: { hint: "Ihr Konto", old: "Old" },
        filled: [],
        stale: [],
      });
    });

    it("names nothing for a text that is new in English", () => {
      expect(
        fillMessages(AFTER, { title: "Anmelden", hint: "x", new: "New" }, {}),
      ).toEqual({
        messages: { title: "Anmelden", hint: "x", new: "New" },
        filled: [],
        stale: [],
      });
    });

    it.each([[undefined], [null], [[]], ["Sign in"]])(
      "names nothing when the old English is %j",
      (before) => {
        expect(
          fillMessages(AFTER, { title: "Sign in", hint: "Ihr Konto" }, before),
        ).toEqual({
          messages: { title: "Sign in", hint: "Ihr Konto", new: "New" },
          filled: ["new"],
          stale: [],
        });
      },
    );
  });

  test.prop([fewTextsArbitrary, fewTextsArbitrary, fewTextsArbitrary])(
    "with any old English every target leaf keeps its value, and the result is the one without it",
    (source, target, before) => {
      const { messages, filled } = fillMessages(source, target, before);
      for (const [path, value] of leaves(target)) {
        expect(at(messages, path)).toBe(value);
      }
      expect({ messages, filled }).toEqual({
        messages: fillMessages(source, target).messages,
        filled: fillMessages(source, target).filled,
      });
    },
  );

  test.prop([treeArbitrary, treeArbitrary])(
    "every source leaf path is present or under a leaf in the result, and every target leaf keeps its value",
    (source, target) => {
      const { messages } = fillMessages(source, target);
      for (const [path] of leaves(source)) {
        expect(presentOrUnderLeaf(messages, path)).toBe(true);
      }
      for (const [path, value] of leaves(target)) {
        expect(at(messages, path)).toBe(value);
      }
    },
  );
});
