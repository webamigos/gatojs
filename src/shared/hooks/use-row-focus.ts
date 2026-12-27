"use client";

import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
  type RefObject,
} from "react";

export type RowControl =
  "role" | "remove" | "menu" | "cancel-invitation" | "archive";

export type RowMayLeave = (rowId: string, control: RowControl) => void;

export interface RowFocus {
  regionRef: RefObject<HTMLDivElement | null>;
  rowMayLeave: RowMayLeave;
}

interface LeavingRow {
  rowId: string;
  control: RowControl;
  rowIds: readonly string[];
}

const RowMayLeaveContext = createContext<RowMayLeave>(() => {});

export const RowMayLeaveProvider = RowMayLeaveContext.Provider;

export function useRowMayLeave(): RowMayLeave {
  return useContext(RowMayLeaveContext);
}

export function rowControlProps(control: RowControl, rowId: string) {
  return { "data-row-control": control, "data-row-id": rowId };
}

export function isFocusLost(): boolean {
  return (
    document.activeElement === null || document.activeElement === document.body
  );
}

function closestControl(
  region: HTMLElement,
  { rowId, control, rowIds }: LeavingRow,
): HTMLElement | undefined {
  const controls = new Map(
    [
      ...region.querySelectorAll<HTMLElement>(
        `[data-row-control="${control}"]:not([disabled])`,
      ),
    ].map((element) => [element.dataset.rowId, element]),
  );
  const index = rowIds.indexOf(rowId);
  const closestFirst = [
    ...rowIds.slice(index + 1),
    ...rowIds.slice(0, index).reverse(),
  ];
  const target = closestFirst.find((id) => controls.has(id));
  return controls.get(target);
}

export function useRowFocus(
  rowIds: readonly string[],
  emptyRef?: RefObject<HTMLElement | null>,
): RowFocus {
  const regionRef = useRef<HTMLDivElement>(null);
  const leavingRow = useRef<LeavingRow | null>(null);

  const rowMayLeave = useCallback<RowMayLeave>(
    (rowId, control) => {
      leavingRow.current = { rowId, control, rowIds };
    },
    [rowIds],
  );

  useLayoutEffect(() => {
    const leaving = leavingRow.current;
    leavingRow.current = null;
    if (!leaving || rowIds.includes(leaving.rowId) || !isFocusLost()) {
      return;
    }
    const region = regionRef.current;
    const control = region && closestControl(region, leaving);
    (control ?? emptyRef?.current ?? region)?.focus();
  }, [rowIds, emptyRef]);

  return { regionRef, rowMayLeave };
}

// WHY: the browser drops the focus of a control that becomes disabled while its action runs.
export function useFocusAfterBusy(
  isBusy: boolean,
): RefObject<HTMLButtonElement | null> {
  const controlRef = useRef<HTMLButtonElement>(null);
  const wasBusy = useRef(false);

  useLayoutEffect(() => {
    if (wasBusy.current && !isBusy && isFocusLost()) {
      controlRef.current?.focus({ preventScroll: true });
    }
    wasBusy.current = isBusy;
  }, [isBusy]);

  return controlRef;
}
