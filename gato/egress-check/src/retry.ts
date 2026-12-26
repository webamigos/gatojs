import { setTimeout as sleep } from "node:timers/promises";

type RetryOptions = {
  attempts?: number;
  delayMs?: number;
  wait?: (ms: number) => Promise<void>;
};

export async function retried<T>(
  label: string,
  action: () => Promise<T>,
  { attempts = 3, delayMs = 15_000, wait = sleep }: RetryOptions = {},
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await action();
    } catch (error) {
      if (attempt >= attempts) {
        throw error;
      }
      console.log(
        `${label} failed, trying again (${attempt + 1} of ${attempts})`,
      );
      await wait(delayMs);
    }
  }
}
