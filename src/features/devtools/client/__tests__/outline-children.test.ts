import { afterEach, describe, expect, it } from "vitest";
import { outlineSlot } from "../outline";

afterEach(() => {
  document.body.replaceChildren();
});

describe("outlineSlot children", () => {
  it("outlines element children and skips text nodes without throwing", () => {
    const wrapper = document.createElement("div");
    wrapper.setAttribute("data-gato-slot", "app.root");
    const child = document.createElement("section");
    wrapper.append("loose text", child);
    document.body.append(wrapper);

    let remove: () => void = () => undefined;
    expect(() => {
      remove = outlineSlot("app.root");
    }).not.toThrow();

    expect(child.style.outline).toContain("dashed");
    expect(wrapper.childNodes[0].textContent).toBe("loose text");
    remove();
    expect(child.style.outline).toBe("");
  });

  it("restores each child's own previous outline", () => {
    const wrapper = document.createElement("div");
    wrapper.setAttribute("data-gato-slot", "app.root");
    const child = document.createElement("section");
    child.style.outline = "1px solid red";
    wrapper.append(child);
    document.body.append(wrapper);

    outlineSlot("app.root")();

    expect(child.style.outline).toBe("1px solid red");
  });

  it("outlines an HTML child but not an SVG child", () => {
    const wrapper = document.createElement("div");
    wrapper.setAttribute("data-gato-slot", "app.root");
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    const child = document.createElement("section");
    wrapper.append(svg, child);
    document.body.append(wrapper);

    const remove = outlineSlot("app.root");

    expect(child.style.outline).toContain("dashed");
    expect(svg.style.outline).toBe("");
    remove();
    expect(svg.style.outline).toBe("");
  });
});
