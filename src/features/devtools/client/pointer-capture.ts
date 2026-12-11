export function releaseCapture(element: Element, pointerId: number) {
  if (element.hasPointerCapture?.(pointerId) ?? true) {
    element.releasePointerCapture(pointerId);
  }
}
