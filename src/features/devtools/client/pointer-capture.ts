export function releaseCapture(element: Element, pointerId: number) {
  if (!(element.hasPointerCapture?.(pointerId) ?? true)) {
    return;
  }
  try {
    element.releasePointerCapture(pointerId);
  } catch {
    // WHY: the browser already dropped the capture (for example when the
    // element was removed mid-drag), so there is nothing left to release.
    return;
  }
}
