import type { FunctionComponent } from "react";
import type { DevConsoleProps } from "./dev-console";

const renderNothing: FunctionComponent<DevConsoleProps> = () => null;

// WHY: Object.assign is a call the bundler keeps, so the marker survives
// even where NODE_ENV folding removes every use of the component.
export const DevConsole = Object.assign(renderNothing, {
  displayName: "__GATO_DEVTOOLS_STUB__",
});

export const DevConsolePopout = Object.assign(renderNothing, {
  displayName: "__GATO_DEVTOOLS_STUB__",
});
