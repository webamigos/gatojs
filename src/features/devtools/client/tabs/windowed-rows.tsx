import {
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";

const ROWS_PER_STEP = 200;

type WindowedRowsProps<Row extends { seq: number }> = {
  rows: Row[];
  chosenSeq: number | null;
  onMove?: (seq: number) => void;
  className: string;
  children: (row: Row) => ReactNode;
};

function rowButtons(list: HTMLElement): HTMLButtonElement[] {
  return [...list.querySelectorAll("button")];
}

function indexOfTarget(
  buttons: HTMLButtonElement[],
  target: EventTarget,
): number {
  return buttons.findIndex((button) => button === target);
}

function targetIndex(key: string, index: number, last: number): number | null {
  switch (key) {
    case "ArrowDown":
      return Math.min(index + 1, last);
    case "ArrowUp":
      return Math.max(index - 1, 0);
    case "Home":
      return 0;
    case "End":
      return last;
  }
  return null;
}

function hasModifier(event: KeyboardEvent): boolean {
  return event.altKey || event.ctrlKey || event.metaKey || event.shiftKey;
}

export function WindowedRows<Row extends { seq: number }>({
  rows,
  chosenSeq,
  onMove,
  className,
  children,
}: WindowedRowsProps<Row>) {
  const t = useTranslations("entries");
  const list = useRef<HTMLUListElement>(null);
  const [limit, setLimit] = useState(ROWS_PER_STEP);
  const [focusedSeq, setFocusedSeq] = useState<number | null>(null);

  const rowsWithin = (size: number) =>
    rows.filter(
      (row, index) =>
        index < size || row.seq === chosenSeq || row.seq === focusedSeq,
    );
  const shown = rowsWithin(limit);
  const shownNext = rowsWithin(limit + ROWS_PER_STEP);

  const rememberFocus = (event: FocusEvent<HTMLUListElement>) => {
    const index = indexOfTarget(rowButtons(event.currentTarget), event.target);
    setFocusedSeq(shown[index]?.seq ?? null);
  };

  const moveByKey = (event: KeyboardEvent<HTMLUListElement>) => {
    const buttons = rowButtons(event.currentTarget);
    const index = indexOfTarget(buttons, event.target);
    const target = targetIndex(event.key, index, buttons.length - 1);
    if (index === -1 || target === null || hasModifier(event)) {
      return;
    }
    event.preventDefault();
    const { seq } = shown[target];
    buttons[target].focus();
    onMove?.(seq);
  };

  const showMore = () => {
    const firstAdded = shownNext.findIndex(
      (row, index) => row !== shown[index],
    );
    flushSync(() => setLimit(limit + ROWS_PER_STEP));
    if (shownNext.length === rows.length && list.current !== null) {
      rowButtons(list.current)[firstAdded]?.focus();
    }
  };

  return (
    <>
      <ul
        ref={list}
        onFocus={rememberFocus}
        onKeyDown={moveByKey}
        className={className}
      >
        {shown.map(children)}
      </ul>
      {shown.length === rows.length ? null : (
        <div className="flex shrink-0 items-center gap-2 py-1 text-xs text-muted-foreground">
          <span className="tabular-nums">
            {t("shown", { shown: shown.length, total: rows.length })}
          </span>
          <Button variant="outline" size="sm" onClick={showMore}>
            {t("showMore", { count: shownNext.length - shown.length })}
          </Button>
        </div>
      )}
    </>
  );
}
