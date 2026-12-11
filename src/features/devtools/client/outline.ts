const OUTLINE = "2px dashed #d97706";

function areaOf(slotId: string): HTMLElement[] {
  const wrappers = Array.from(
    document.querySelectorAll<HTMLElement>("[data-gato-slot]"),
  ).filter((element) => element.getAttribute("data-gato-slot") === slotId);
  return wrappers.flatMap((wrapper) => [
    wrapper,
    ...Array.from(wrapper.children).filter(
      (child): child is HTMLElement => child instanceof HTMLElement,
    ),
  ]);
}

export function outlineSlot(slotId: string): () => void {
  const outlined = areaOf(slotId).map((element) => ({
    element,
    previous: element.style.outline,
  }));
  outlined.forEach(({ element }) => {
    element.style.outline = OUTLINE;
  });
  let removed = false;
  return () => {
    if (removed) {
      return;
    }
    removed = true;
    outlined.forEach(({ element, previous }) => {
      element.style.outline = previous;
    });
  };
}
