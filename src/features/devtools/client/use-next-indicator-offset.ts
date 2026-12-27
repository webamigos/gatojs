import { useEffect } from "react";

export const PANEL_HEIGHT_VARIABLE = "--gato-devtools-height";

const STYLE_ID = "gato-devtools-next-indicator";
const INDICATOR = '#devtools-indicator[style*="bottom"]';
const CSS_OPEN = `${INDICATOR} { translate: 0 calc(-1 * var(${PANEL_HEIGHT_VARIABLE})); }`;

// WHY: the indicator of Next would cover the user menu at the bottom of the sidebar.
const CSS_CLOSED = `@media (min-width: 48rem) { ${INDICATOR} { translate: 0 -112px; } }`;

export function useNextIndicatorOffset(open: boolean) {
  useEffect(() => {
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = open ? CSS_OPEN : CSS_CLOSED;

    // WHY: a transform on the portal itself would shrink the error overlay, which is fixed inside it.
    const placeInPortal = () => {
      const root = document.querySelector("nextjs-portal")?.shadowRoot;
      if (root && style.parentNode !== root) {
        root.append(style);
      }
    };
    placeInPortal();

    // WHY: Next can mount its portal after the console, nested in a <script> of the body.
    const observer = new MutationObserver(placeInPortal);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      style.remove();
    };
  }, [open]);
}
