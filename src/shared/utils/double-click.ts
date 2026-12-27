import type { MouseEvent } from "react";

// WHY: a dialog may open under the pointer in the middle of a double click, and the second
// click must not answer it.
export function belongsToDoubleClick(event: MouseEvent): boolean {
  return event.detail > 1;
}
