"use client";

import type { FunctionComponent } from "react";

export type DevConsoleProps = { targetEnv: string; locale: string };

const renderOpenButton: FunctionComponent<DevConsoleProps> = () => (
  <button data-gato-devtools-button aria-label="Open GatoJS dev console" />
);

// WHY: Object.assign is a call the bundler keeps, so the marker survives
// even where NODE_ENV folding removes every use of the component.
export const DevConsole = Object.assign(renderOpenButton, {
  displayName: "__GATO_DEVTOOLS_CLIENT__",
});
