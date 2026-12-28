import { Client } from "pg";

type QueryCallback = (error: Error) => void;

interface LostCommit {
  committed: boolean;
  meanwhile?: () => Promise<unknown>;
  databaseStaysDown?: boolean;
}

export interface DatabaseOutage {
  commitsLost(): number;
  queriesRefused(): number;
  end(): void;
}

const realQuery = Client.prototype.query;

function connectionLost(): Error {
  return Object.assign(new Error("Connection terminated unexpectedly"), {
    code: "ECONNRESET",
  });
}

function statementOf(query: unknown): string {
  const text =
    typeof query === "object" && query !== null && "text" in query
      ? query.text
      : query;
  return String(text).trim().toUpperCase();
}

function refuse(args: readonly unknown[]): Promise<never> | undefined {
  const callback = args.at(-1);
  if (typeof callback === "function") {
    setImmediate(() => (callback as QueryCallback)(connectionLost()));
    return undefined;
  }
  return Promise.reject(connectionLost());
}

export function endDatabaseOutage(): void {
  Client.prototype.query = realQuery;
}

// WHY: the driver is the I/O boundary, so the test does not depend on how the code looks for the row.
export function loseNextCommit({
  committed,
  meanwhile,
  databaseStaysDown = false,
}: LostCommit): DatabaseOutage {
  let commits = 0;
  let refusals = 0;

  async function loseCommit(client: Client): Promise<never> {
    await Reflect.apply(realQuery, client, [committed ? "COMMIT" : "ROLLBACK"]);
    await meanwhile?.();
    throw connectionLost();
  }

  function query(this: Client, ...args: unknown[]): unknown {
    if (commits === 0 && statementOf(args[0]) === "COMMIT") {
      commits += 1;
      return loseCommit(this);
    }
    if (commits > 0 && databaseStaysDown) {
      refusals += 1;
      return refuse(args);
    }
    return Reflect.apply(realQuery, this, args);
  }

  Client.prototype.query = query as typeof realQuery;
  return {
    commitsLost: () => commits,
    queriesRefused: () => refusals,
    end: endDatabaseOutage,
  };
}
