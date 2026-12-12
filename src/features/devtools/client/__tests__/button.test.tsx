import { fireEvent, render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DevConsole } from "../dev-console";
import {
  consoleButton,
  installConsoleEnvironment,
  region,
  releaseCapture,
  seedSettings,
  setCapture,
  storedSettings,
} from "./console-test-kit";

installConsoleEnvironment();

const mount = () => {
  const { container, unmount } = render(
    <DevConsole targetEnv="local" locale="en" />,
  );
  const button = consoleButton(container) as HTMLElement;
  return { container, unmount, button };
};

const drag = (button: HTMLElement, from: number, to: number) => {
  fireEvent.pointerDown(button, { clientY: from, pointerId: 7 });
  fireEvent.pointerMove(button, { clientY: to, pointerId: 7 });
  fireEvent.pointerUp(button, { clientY: to, pointerId: 7 });
};

describe("console button", () => {
  it("is fixed to the viewport and titled like its label", () => {
    const { button } = mount();

    expect(button.style.position).toBe("fixed");
    expect(button.getAttribute("title")).toBe("Open GatoJS dev console");
    expect(button.getAttribute("type")).toBe("button");
  });

  it("moves up with a drag upwards", () => {
    const { button } = mount();

    drag(button, 800, 700);

    expect(button.style.bottom).toBe("116px");
  });

  it("moves down with a drag downwards", () => {
    seedSettings({ buttonOffset: 200 });
    const { button } = mount();

    drag(button, 500, 560);

    expect(button.style.bottom).toBe("140px");
  });

  it("stops 52 px below the top edge", () => {
    const { button } = mount();

    drag(button, 800, -1000);

    expect(button.style.bottom).toBe("848px");
  });

  it("stops 16 px above the bottom edge", () => {
    seedSettings({ buttonOffset: 200 });
    const { button } = mount();

    drag(button, 500, 5000);

    expect(button.style.bottom).toBe("16px");
  });

  it("starts dragging at exactly 4 px of travel", () => {
    const { button } = mount();

    drag(button, 800, 796);

    expect(button.style.bottom).toBe("20px");
  });

  it("does not count 3 px of travel as a drag", () => {
    const { container, button } = mount();

    drag(button, 800, 797);
    fireEvent.click(button);

    expect(button.style.bottom).toBe("16px");
    expect(region()).not.toBeNull();
    expect(container).toBeTruthy();
  });

  it("keeps following the pointer once the drag has started", () => {
    const { button } = mount();

    fireEvent.pointerDown(button, { clientY: 800, pointerId: 7 });
    fireEvent.pointerMove(button, { clientY: 700, pointerId: 7 });
    fireEvent.pointerMove(button, { clientY: 798, pointerId: 7 });

    expect(button.style.bottom).toBe("18px");
  });

  it("does not open the console on the click that ends a drag", () => {
    const { button } = mount();

    drag(button, 800, 700);
    fireEvent.click(button);

    expect(region()).toBeNull();
  });

  it("opens again on the next click after a drag", () => {
    const { button } = mount();

    drag(button, 800, 700);
    fireEvent.click(button);
    fireEvent.click(button);

    expect(region()).not.toBeNull();
  });

  it("ignores pointer moves when no drag started", () => {
    const { button } = mount();

    fireEvent.pointerMove(button, { clientY: 100, pointerId: 7 });

    expect(button.style.bottom).toBe("16px");
  });

  it("ignores pointer moves after the pointer is released", () => {
    const { button } = mount();

    drag(button, 800, 700);
    fireEvent.pointerMove(button, { clientY: 300, pointerId: 7 });

    expect(button.style.bottom).toBe("116px");
  });

  it("captures the pointer on press and releases it on release", () => {
    const { button } = mount();

    fireEvent.pointerDown(button, { clientY: 800, pointerId: 7 });
    expect(setCapture).toHaveBeenCalledWith(7);
    expect(releaseCapture).not.toHaveBeenCalled();

    fireEvent.pointerUp(button, { clientY: 800, pointerId: 7 });
    expect(releaseCapture).toHaveBeenCalledWith(7);
  });

  it("releases the pointer when the gesture is cancelled", () => {
    const { button } = mount();

    fireEvent.pointerDown(button, { clientY: 800, pointerId: 7 });
    fireEvent.pointerCancel(button, { pointerId: 7 });

    expect(releaseCapture).toHaveBeenCalledWith(7);
  });

  it("remembers the dragged position after a remount", () => {
    const first = mount();
    drag(first.button, 800, 700);
    expect(storedSettings()).toMatchObject({ buttonOffset: 116 });
    first.unmount();

    const second = mount();

    expect(second.button.style.bottom).toBe("116px");
  });
});
