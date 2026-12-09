"use client";

import { useEffect, useRef } from "react";
import { devtoolsProbe } from "./probe";

export function useDevtoolsRecordOnce(
  kind: string,
  build: () => unknown,
): void {
  const alreadyRecorded = useRef(false);
  useEffect(() => {
    if (alreadyRecorded.current) {
      return;
    }
    alreadyRecorded.current = true;
    devtoolsProbe.record(kind, build);
  });
}
