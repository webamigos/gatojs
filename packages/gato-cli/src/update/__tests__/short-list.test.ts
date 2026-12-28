import { describe, expect, it } from "vitest";
import { shortList } from "../short-list.js";

const TEN = ["k1", "k2", "k3", "k4", "k5", "k6", "k7", "k8", "k9", "k10"];

describe("shortList", () => {
  it("names one item", () => {
    expect(shortList(["title"])).toBe("title");
  });

  it("names all of ten items", () => {
    expect(shortList(TEN)).toBe("k1, k2, k3, k4, k5, k6, k7, k8, k9, k10");
  });

  it("names ten of eleven items and counts the rest", () => {
    expect(shortList([...TEN, "k11"])).toBe(
      "k1, k2, k3, k4, k5, k6, k7, k8, k9, k10 and 1 more",
    );
  });

  it("names ten of twelve items and counts the rest", () => {
    expect(shortList([...TEN, "k11", "k12"])).toBe(
      "k1, k2, k3, k4, k5, k6, k7, k8, k9, k10 and 2 more",
    );
  });
});
