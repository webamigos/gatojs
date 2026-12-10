"use client";

export type DevConsoleProps = { targetEnv: string; locale: string };

// WHY: Object.assign is a call the bundler keeps, so the marker survives
// even where NODE_ENV folding removes every use of the component.
export const DevConsole = Object.assign(
  function DevConsole(_props: DevConsoleProps) {
    return (
      <button data-gato-devtools-button aria-label="Open GatoJS dev console" />
    );
  },
  { displayName: "__GATO_DEVTOOLS_CLIENT__" },
);
