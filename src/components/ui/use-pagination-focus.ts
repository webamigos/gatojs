"use client";

import { useLayoutEffect, useRef } from "react";

function moveFocus(
  from: HTMLButtonElement | null,
  to: HTMLButtonElement | null,
) {
  if (from?.disabled && from === document.activeElement) {
    to?.focus();
  }
}

export function usePaginationFocus(page: number) {
  const previousRef = useRef<HTMLButtonElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);

  // WHY: the browser drops the focus of a button that becomes disabled on the first or last page.
  useLayoutEffect(() => {
    moveFocus(nextRef.current, previousRef.current);
    moveFocus(previousRef.current, nextRef.current);
  }, [page]);

  return { previousRef, nextRef };
}
