import { describe, expect, it } from "vitest";
import { oncePerKey } from "../services/once-per-key";

function counted<V>(value: V) {
  const computed: object[] = [];
  const get = oncePerKey((key: object) => {
    computed.push(key);
    return value;
  });
  return { computed, get };
}

describe("a value computed once for a key", () => {
  it("is given again without a second computation", () => {
    const key = { name: "first" };
    const { computed, get } = counted("value");

    expect([get(key), get(key)]).toEqual(["value", "value"]);
    expect(computed).toEqual([{ name: "first" }]);
  });

  it.each([undefined, null, 0, ""])(
    "is remembered also when it is %j",
    (value) => {
      const key = {};
      const { computed, get } = counted(value);

      expect([get(key), get(key)]).toEqual([value, value]);
      expect(computed).toHaveLength(1);
    },
  );

  it("is computed for another key that looks the same", () => {
    const { computed, get } = counted("value");

    get({ name: "same" });
    get({ name: "same" });

    expect(computed).toHaveLength(2);
  });
});
