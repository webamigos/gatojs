import type { DevConsoleProps } from "./dev-console";

// WHY: Object.assign is a call the bundler keeps, so the marker survives
// even where NODE_ENV folding removes every use of the component.
export const DevConsole = Object.assign(
  function DevConsole(_props: DevConsoleProps) {
    return null;
  },
  { displayName: "__GATO_DEVTOOLS_STUB__" },
);
