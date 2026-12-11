export function releaseCapture(element: Element, pointerId: number): boolean {
  if (!(element.hasPointerCapture?.(pointerId) ?? true)) {
    return false;
  }
  try {
    element.releasePointerCapture(pointerId);
    return true;
  } catch {
    // WHY: the browser already dropped the capture (for example when the
    // element was removed mid-drag), so there is nothing left to release.
    return false;
  }
}
