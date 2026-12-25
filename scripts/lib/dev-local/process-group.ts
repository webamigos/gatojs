import { setTimeout as sleep } from "node:timers/promises";

const POLL_MS = 20;

function signalGroup(leader: number, signal: NodeJS.Signals | 0): boolean {
  try {
    process.kill(-leader, signal);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== "ESRCH";
  }
}

export class ProcessGroups {
  private readonly leaders = new Set<number>();

  add(leader: number): void {
    this.leaders.add(leader);
  }

  signal(signal: NodeJS.Signals | 0): void {
    for (const leader of this.leaders) {
      if (!signalGroup(leader, signal)) {
        this.leaders.delete(leader);
      }
    }
  }

  async waitUntilGone(timeoutMs: number, abort: AbortSignal): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    this.signal(0);
    while (this.leaders.size > 0 && Date.now() < deadline && !abort.aborted) {
      await sleep(POLL_MS);
      this.signal(0);
    }
  }
}
