import { stateSync } from "./state-sync.js";

export async function kitSync(kitDir: string): Promise<{ changed: boolean }> {
  return stateSync(kitDir);
}
