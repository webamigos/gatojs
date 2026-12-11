"use client";

import { useId, useRef, type PointerEvent } from "react";
import { useTranslations } from "next-intl";
import type { Severity } from "../contracts/entry-store";
import { BUTTON_SIZE, clampButtonOffset } from "../contracts/layout";
import { GatoEye } from "./gato-eye";
import { releaseCapture } from "./pointer-capture";

// WHY: sonner's toast container uses z-index 999999999; staying one below lets
// a toast cover the button for the few seconds it is on screen.
export const BUTTON_Z_INDEX = 999999998;
const DRAG_THRESHOLD = 4;

export type ConsoleButtonProps = {
  bottom: number;
  viewportHeight: number;
  onOpen: () => void;
  onMove: (bottom: number) => void;
  status?: Severity | null;
  narrowPupil?: boolean;
  poppedOut?: boolean;
};

type DragState = { startY: number; startBottom: number; moved: boolean };

export function ConsoleButton({
  bottom,
  viewportHeight,
  onOpen,
  onMove,
  status = null,
  narrowPupil = false,
  poppedOut = false,
}: ConsoleButtonProps) {
  const t = useTranslations("button");
  const label = poppedOut ? t("poppedOut") : t("open");
  const statusText = status === "error" ? t("statusError") : t("statusHint");
  const statusId = useId();
  const drag = useRef<DragState | null>(null);
  const suppressClick = useRef(false);

  const startDrag = (event: PointerEvent<HTMLButtonElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { startY: event.clientY, startBottom: bottom, moved: false };
    suppressClick.current = false;
  };

  const continueDrag = (event: PointerEvent<HTMLButtonElement>) => {
    const state = drag.current;
    if (state === null) {
      return;
    }
    const travelled = event.clientY - state.startY;
    if (!state.moved && Math.abs(travelled) < DRAG_THRESHOLD) {
      return;
    }
    state.moved = true;
    suppressClick.current = true;
    onMove(clampButtonOffset(state.startBottom - travelled, viewportHeight));
  };

  const endDrag = (event: PointerEvent<HTMLButtonElement>) => {
    drag.current = null;
    releaseCapture(event.currentTarget, event.pointerId);
  };

  const open = () => {
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    onOpen();
  };

  return (
    <button
      type="button"
      data-gato-devtools-button
      data-gato-devtools
      aria-describedby={status === null ? undefined : statusId}
      data-pupil={narrowPupil ? "narrow" : "normal"}
      data-popped-out={poppedOut ? "true" : undefined}
      aria-label={label}
      title={label}
      onClick={open}
      onPointerDown={startDrag}
      onPointerMove={continueDrag}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      style={{
        position: "fixed",
        right: "16px",
        bottom: `${bottom}px`,
        width: `${BUTTON_SIZE}px`,
        height: `${BUTTON_SIZE}px`,
        zIndex: BUTTON_Z_INDEX,
      }}
      className="flex cursor-grab touch-none items-center justify-center rounded-full border border-white/15 bg-[#13111C] p-1.5 shadow-lg ring-1 ring-black/10 dark:border-white/40 dark:ring-white/15 transition-transform duration-150 outline-none hover:scale-110 focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing"
    >
      <GatoEye variant="brand" className="size-full" narrow={narrowPupil} />
      {poppedOut ? (
        <span
          role="img"
          aria-label={t("poppedOutMarker")}
          className="absolute -bottom-0.5 -left-0.5 size-3 rounded-full bg-sky-400 ring-2 ring-[#13111C]"
        />
      ) : null}
      {status === null ? null : (
        <span id={statusId} className="sr-only">
          {statusText}
        </span>
      )}
      {status === null ? null : (
        <span
          role="img"
          data-status={status}
          aria-label={statusText}
          className={
            status === "error"
              ? "absolute -top-0.5 -right-0.5 size-3 rounded-full bg-red-500 ring-2 ring-[#13111C]"
              : "absolute -top-0.5 -right-0.5 size-3 rounded-full bg-amber-400 ring-2 ring-[#13111C]"
          }
        />
      )}
    </button>
  );
}
