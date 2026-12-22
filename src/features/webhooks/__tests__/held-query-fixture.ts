import { Client } from "pg";

interface QueryMatch {
  text: RegExp;
  value?: string;
}

interface Hold extends QueryMatch {
  when: "before" | "after";
  reached: () => void;
  untilReleased: Promise<void>;
}

let waitingHold: Hold | null = null;

function isWanted({ text, value }: Hold, args: unknown[]): boolean {
  const query = args[0] as string | { text?: string; values?: unknown };
  const sql = typeof query === "string" ? query : (query?.text ?? "");
  const values = typeof query === "string" ? args[1] : query?.values;
  const isBound =
    value === undefined ||
    [values, args[1]].some(
      (list) => Array.isArray(list) && list.includes(value),
    );
  return text.test(sql) && isBound;
}

const sendQuery = Client.prototype.query as (...args: unknown[]) => unknown;

async function sendHeld(
  client: Client,
  args: unknown[],
  hold: Hold,
): Promise<unknown> {
  if (hold.when === "before") {
    hold.reached();
    await hold.untilReleased;
    return sendQuery.apply(client, args);
  }
  const result = await (sendQuery.apply(client, args) as Promise<unknown>);
  hold.reached();
  await hold.untilReleased;
  return result;
}

function heldQuery(this: Client, ...args: unknown[]): unknown {
  const hold = waitingHold;
  if (hold === null || !isWanted(hold, args)) {
    return sendQuery.apply(this, args);
  }
  waitingHold = null;
  return sendHeld(this, args, hold);
}

Object.assign(Client.prototype, { query: heldQuery });

export function holdNextQuery(when: Hold["when"], match: QueryMatch) {
  let reached = () => {};
  let release = () => {};
  const isReached = new Promise<void>((resolve) => {
    reached = resolve;
  });
  const untilReleased = new Promise<void>((resolve) => {
    release = resolve;
  });
  waitingHold = { ...match, when, reached, untilReleased };

  async function untilHeld(running: Promise<unknown>): Promise<void> {
    const ended = running.then(() => {
      throw new Error("the work ended without the query to hold");
    });
    await Promise.race([isReached, ended]);
  }

  return { untilHeld, release: () => release() };
}
