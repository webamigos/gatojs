import { afterEach, describe, expect, it } from "vitest";
import { outlineSlot } from "../outline";

function mountSlot(id: string): HTMLElement {
  const element = document.createElement("div");
  element.setAttribute("data-gato-slot", id);
  document.body.append(element);
  return element;
}

afterEach(() => {
  document.body.replaceChildren();
});

describe("outlineSlot", () => {
  it("draws a dashed outline on the slot element and removes it", () => {
    const element = mountSlot("app.root");

    const remove = outlineSlot("app.root");

    expect(element.style.outline).toContain("dashed");
    remove();
    expect(element.style.outline).toBe("");
  });

  it("does not touch another slot", () => {
    const other = mountSlot("app.header");
    mountSlot("app.root");

    const remove = outlineSlot("app.root");

    expect(other.style.outline).toBe("");
    remove();
  });

  it("restores the outline the element had before", () => {
    const element = mountSlot("app.root");
    element.style.outline = "1px solid red";

    const remove = outlineSlot("app.root");
    remove();

    expect(element.style.outline).toBe("1px solid red");
  });

  it("is a no-op for a slot with no element", () => {
    const remove = outlineSlot("nothing.here");

    expect(() => remove()).not.toThrow();
  });

  it("does not throw for an id with quotes", () => {
    const remove = outlineSlot('a"]b');

    expect(() => remove()).not.toThrow();
  });

  it("removes the outline only once however often it is called", () => {
    const element = mountSlot("app.root");
    const first = outlineSlot("app.root");
    first();
    element.style.outline = "2px solid blue";

    first();

    expect(element.style.outline).toBe("2px solid blue");
  });
});
