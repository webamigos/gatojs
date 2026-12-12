import { StrictMode } from "react";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DevConsole } from "../dev-console";
import {
  installConsoleEnvironment,
  openByClick,
  pressShortcut,
} from "./console-test-kit";

const STYLE_ID = "gato-devtools-next-indicator";

const styleElements = () =>
  document.querySelectorAll<HTMLStyleElement>(`style#${STYLE_ID}`);

installConsoleEnvironment();

beforeEach(() => {
  document.head.querySelectorAll(`#${STYLE_ID}`).forEach((el) => el.remove());
});

afterEach(cleanup);

describe("Next dev indicator offset", () => {
  it("adds no style element before the panel is opened", () => {
    render(<DevConsole targetEnv="local" locale="en" />);

    expect(styleElements()).toHaveLength(0);
  });

  it("adds exactly one style element lifting nextjs-portal by the panel height variable on open", () => {
    const { container } = render(<DevConsole targetEnv="local" locale="en" />);

    openByClick(container);

    const styles = styleElements();
    expect(styles).toHaveLength(1);
    const css = styles[0]?.textContent ?? "";
    expect(css).toContain("nextjs-portal");
    expect(css).toContain("var(--gato-devtools-height)");
    expect(css).not.toMatch(/\d+px/);
  });

  it("removes the style element when the panel closes", () => {
    const { container } = render(<DevConsole targetEnv="local" locale="en" />);

    openByClick(container);
    act(() => pressShortcut());

    expect(styleElements()).toHaveLength(0);
  });

  it("never adds a second style element when the panel opens twice", () => {
    const { container } = render(<DevConsole targetEnv="local" locale="en" />);

    openByClick(container);
    act(() => pressShortcut());
    act(() => pressShortcut());

    expect(styleElements()).toHaveLength(1);
  });

  it("keeps one style element while the panel stays open across re-renders", () => {
    const { container, rerender } = render(
      <DevConsole targetEnv="local" locale="en" />,
    );

    openByClick(container);
    rerender(<DevConsole targetEnv="local" locale="pl" />);

    expect(styleElements()).toHaveLength(1);
  });

  it("removes the style element when the console unmounts while open", () => {
    const { container, unmount } = render(
      <DevConsole targetEnv="local" locale="en" />,
    );
    openByClick(container);

    unmount();

    expect(styleElements()).toHaveLength(0);
  });

  it("adds one style element under StrictMode double effects", () => {
    const { container } = render(
      <StrictMode>
        <DevConsole targetEnv="local" locale="en" />
      </StrictMode>,
    );

    openByClick(container);

    expect(styleElements()).toHaveLength(1);
  });
});
