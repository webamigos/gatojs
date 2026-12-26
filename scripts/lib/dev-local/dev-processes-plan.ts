import { resolve } from "node:path";
import type { GatoDevProcess } from "../../../src/shared/lib/modules/gato-config-dev";
import { takeFreePort } from "./ports";
import type { Child } from "./run";

const FIRST_PORT = 4100;

type DevProcessesPlan = {
  children: Child[];
  appEnv: Record<string, string>;
  urlByName: Record<string, string>;
};

export async function planDevProcesses({
  root,
  processes,
  usedPorts,
  isFree,
}: {
  root: string;
  processes: readonly GatoDevProcess[];
  usedPorts: number[];
  isFree: (port: number) => Promise<boolean>;
}): Promise<DevProcessesPlan> {
  const used = new Set(usedPorts);
  const plan: DevProcessesPlan = { children: [], appEnv: {}, urlByName: {} };
  for (const { name, command, args, cwd, portEnv, urlEnv } of processes) {
    const port = await takeFreePort(name, FIRST_PORT, used, isFree);
    const url = `http://localhost:${port}`;
    plan.children.push({
      name,
      command,
      args: [...(args ?? [])],
      cwd: resolve(root, cwd ?? "."),
      // WHY: a PORT set in the shell is the app's port, so the service must not inherit it.
      env: { PORT: undefined, [portEnv]: String(port) },
    });
    plan.appEnv[urlEnv] = url;
    plan.urlByName[name] = url;
  }
  return plan;
}
