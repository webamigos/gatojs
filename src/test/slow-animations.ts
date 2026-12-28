// WHY: jsdom has no animations, so a closed dialog leaves at once. In a browser it stays on the
// page, with a form that works, until its closing animation ends. Here that animation never ends.
export function neverFinishAnimations(): () => void {
  const running = { finished: new Promise<never>(() => {}) };
  Object.defineProperty(Element.prototype, "getAnimations", {
    configurable: true,
    value: () => [running],
  });
  return () => {
    Reflect.deleteProperty(Element.prototype, "getAnimations");
  };
}
