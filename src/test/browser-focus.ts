import { act, waitFor } from "@testing-library/react";
import { expect } from "vitest";

const LATE_FOCUS_MS = 50;

const UNFOCUSABLE = "[disabled], [hidden], [hidden] *";

// WHY: a browser never keeps the focus on a disabled control or in a hidden part; jsdom leaves
// it there and lets focus() put it there. blur() of jsdom ignores a disabled control.
export function focusLikeABrowser(): () => void {
  const focus = HTMLElement.prototype.focus;
  HTMLElement.prototype.focus = function focusWhenPossible(options) {
    if (!this.matches(UNFOCUSABLE)) {
      focus.call(this, options);
    }
  };
  const observer = new MutationObserver(() => {
    const focused = document.activeElement;
    if (!(focused instanceof HTMLElement) || !focused.matches(UNFOCUSABLE)) {
      return;
    }
    const isDisabled = focused.hasAttribute("disabled");
    // WHY: act renders when its callback ends, and that render may enable the control again.
    act(() => {
      focused.removeAttribute("disabled");
      focused.blur();
      focused.toggleAttribute("disabled", isDisabled);
    });
  });
  observer.observe(document.documentElement, {
    subtree: true,
    attributeFilter: ["disabled", "hidden"],
  });
  return () => {
    observer.disconnect();
    HTMLElement.prototype.focus = focus;
  };
}

// WHY: a closing dialog can move the focus after a while, so the element has to keep it.
export async function expectFocusToSettleOn(
  element: () => HTMLElement,
): Promise<void> {
  await waitFor(() => expect(element()).toHaveFocus());
  await act(
    () => new Promise<void>((resolve) => setTimeout(resolve, LATE_FOCUS_MS)),
  );
  expect(element()).toHaveFocus();
}
