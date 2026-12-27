import { StrictMode } from "react";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { DevConsole } from "../dev-console";
import {
  installConsoleEnvironment,
  openByClick,
  pressShortcut,
} from "./console-test-kit";

const STYLE = "style#gato-devtools-next-indicator";
const CLOSED_CSS =
  /^@media \(min-width: ?(48rem|768px)\) ?\{ ?#devtools-indicator\[style\*="bottom"\] ?\{ ?translate: ?0 -112px;? ?\} ?\}$/;
const OPEN_CSS =
  /^#devtools-indicator\[style\*="bottom"\] ?\{ ?translate: ?0 calc\(-1 \* var\(--gato-devtools-height\)\);? ?\}$/;

const CONSOLE = <DevConsole targetEnv="local" locale="en" />;

// WHY: Next appends the portal inside a <script> element, so it is not a direct child of the body.
function nextPortal({ wrapped = true, shadow = true } = {}): HTMLElement {
  const portal = document.createElement("nextjs-portal");
  const added = wrapped ? document.createElement("script") : portal;
  if (added !== portal) {
    added.append(portal);
  }
  document.body.append(added);
  if (shadow) {
    portal.attachShadow({ mode: "open" });
  }
  return portal;
}

const stylesIn = (portal: HTMLElement) => [
  ...(portal.shadowRoot?.querySelectorAll<HTMLStyleElement>("style") ?? []),
];

function cssIn(portal: HTMLElement): string {
  const styles = stylesIn(portal);
  expect(styles).toHaveLength(1);
  expect(styles[0]?.matches(STYLE)).toBe(true);
  return (styles[0]?.textContent ?? "").replace(/\s+/g, " ").trim();
}

const observed = () => act(async () => undefined);

installConsoleEnvironment();

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
  document.head.replaceChildren();
});

describe("the indicator of Next", () => {
  it("stands above the user menu while the console is closed, only where the sidebar is shown", () => {
    const portal = nextPortal();

    render(CONSOLE);

    expect(cssIn(portal)).toMatch(CLOSED_CSS);
  });

  it("stands above the panel while the console is open", () => {
    const portal = nextPortal();
    const { container } = render(CONSOLE);

    openByClick(container);

    expect(cssIn(portal)).toMatch(OPEN_CSS);
  });

  it("goes back above the user menu when the panel closes, and up again when it opens", () => {
    const portal = nextPortal();
    const { container } = render(CONSOLE);

    openByClick(container);
    act(() => pressShortcut());
    expect(cssIn(portal)).toMatch(CLOSED_CSS);

    act(() => pressShortcut());
    expect(cssIn(portal)).toMatch(OPEN_CSS);
  });

  it("is found also when its portal is a direct child of the body", () => {
    const portal = nextPortal({ wrapped: false });

    render(CONSOLE);

    expect(cssIn(portal)).toMatch(CLOSED_CSS);
  });

  it.each([true, false])(
    "is moved when Next mounts it after the console (inside a script: %s)",
    async (wrapped) => {
      const { container } = render(CONSOLE);
      await observed();

      const portal = nextPortal({ wrapped });
      await observed();
      expect(cssIn(portal)).toMatch(CLOSED_CSS);

      openByClick(container);
      expect(cssIn(portal)).toMatch(OPEN_CSS);
    },
  );

  it("is moved above the panel when Next mounts it while the console is open", async () => {
    const { container } = render(CONSOLE);
    openByClick(container);

    const portal = nextPortal();
    await observed();

    expect(cssIn(portal)).toMatch(OPEN_CSS);
  });

  it("is still found when something else is added to the body first", async () => {
    render(CONSOLE);
    document.body.append("text", document.createElement("div"));
    await observed();

    const portal = nextPortal();
    await observed();

    expect(cssIn(portal)).toMatch(CLOSED_CSS);
  });

  it.each(["before", "after"])(
    "is moved again when Next replaces a portal mounted %s the console",
    async (order) => {
      if (order === "after") {
        render(CONSOLE);
      }
      const first = nextPortal({ wrapped: false });
      if (order === "before") {
        render(CONSOLE);
      }
      await observed();
      expect(cssIn(first)).toMatch(CLOSED_CSS);

      first.remove();
      const second = nextPortal({ wrapped: false });
      await observed();

      expect(cssIn(second)).toMatch(CLOSED_CSS);
    },
  );

  it("is moved when its portal is added to an element that the body already has", async () => {
    const wrapper = document.createElement("script");
    document.body.append(wrapper);
    render(CONSOLE);

    const portal = document.createElement("nextjs-portal");
    portal.attachShadow({ mode: "open" });
    wrapper.append(portal);
    await observed();

    expect(cssIn(portal)).toMatch(CLOSED_CSS);
  });

  it("has one style under StrictMode and across re-renders", () => {
    const portal = nextPortal();
    const { container, rerender } = render(<StrictMode>{CONSOLE}</StrictMode>);
    openByClick(container);

    rerender(
      <StrictMode>
        <DevConsole targetEnv="local" locale="pl" />
      </StrictMode>,
    );

    expect(cssIn(portal)).toMatch(OPEN_CSS);
  });
});

describe("the page around the indicator", () => {
  it("gets no style: neither the head, nor the body, nor the portal itself, whose overlay is fixed to the window", async () => {
    const portal = nextPortal();
    const { container } = render(CONSOLE);
    const untouched = () => {
      expect(document.querySelectorAll(STYLE)).toHaveLength(0);
      expect(document.head.childNodes).toHaveLength(0);
      expect(portal.getAttributeNames()).toEqual([]);
      expect(cssIn(portal)).not.toMatch(/nextjs-portal|:host|transform/);
    };

    untouched();
    openByClick(container);
    await observed();
    untouched();
  });

  it.each([
    ["without a portal", () => undefined],
    [
      "with a portal without a shadow root",
      () => nextPortal({ shadow: false }),
    ],
  ])("%s gets nothing and no error", async (_name, prepare) => {
    prepare();
    const { container, unmount } = render(CONSOLE);

    openByClick(container);
    await observed();
    act(() => pressShortcut());

    expect(document.querySelectorAll("style")).toHaveLength(0);
    expect(() => unmount()).not.toThrow();
  });
});

describe("a console that goes away", () => {
  it.each(["closed", "open"])("removes its style while %s", (state) => {
    const portal = nextPortal();
    const { container, unmount } = render(CONSOLE);
    if (state === "open") {
      openByClick(container);
    }
    expect(stylesIn(portal)).toHaveLength(1);

    unmount();

    expect(stylesIn(portal)).toEqual([]);
  });

  it("leaves a portal alone that is mounted later", async () => {
    const { unmount } = render(CONSOLE);
    await observed();
    unmount();

    const portal = nextPortal();
    await observed();

    expect(stylesIn(portal)).toEqual([]);
  });

  it("leaves the other styles of the overlay in place", () => {
    const portal = nextPortal();
    const own = document.createElement("style");
    portal.shadowRoot?.append(own);
    const { unmount } = render(CONSOLE);

    unmount();

    expect(stylesIn(portal)).toEqual([own]);
  });
});
