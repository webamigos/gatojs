import { AsyncLocalStorage } from "node:async_hooks";
import { pause } from "@/test/integration/pause";

type PrismaModule = typeof import("@/shared/lib/prisma");

interface Steps {
  left: number;
  change: () => Promise<void>;
}

const LOCK_WAIT_MS = 300;
const BACKGROUND_WAIT_MS = 50;

const watched = new AsyncLocalStorage<Steps>();

async function changeBeforeQuery(steps: Steps): Promise<void> {
  steps.left -= 1;
  if (steps.left === 0) {
    await watched.exit(steps.change);
  }
}

export function withWatchedSteps(original: PrismaModule) {
  return {
    ...original,
    prisma: original.prisma.$extends({
      query: {
        $allOperations: ({ args, query }) => {
          const steps = watched.getStore();
          return steps === undefined
            ? query(args)
            : changeBeforeQuery(steps).then(() => query(args));
        },
      },
    }),
  };
}

// WHY: a write that holds a lock makes the change wait for it, so the write goes on after a short
// time and the change ends when the lock is gone.
export async function changeBeforeStep(
  step: number,
  write: () => unknown,
  change: () => Promise<unknown>,
): Promise<{ reached: boolean }> {
  let changing: Promise<unknown> | undefined;
  const steps: Steps = {
    left: step,
    change: async () => {
      changing = change();
      await Promise.race([changing, pause(LOCK_WAIT_MS)]);
    },
  };
  await watched.run(steps, async () => write());
  await pause(BACKGROUND_WAIT_MS);
  await changing;
  return { reached: changing !== undefined };
}
