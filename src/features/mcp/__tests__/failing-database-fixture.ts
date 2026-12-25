type PrismaModule = typeof import("@/shared/lib/prisma");

export const failingDatabase: { model: string | null; code?: string } = {
  model: null,
};

const FAILURE = "connection to db.internal.example refused";

interface HeldQuery {
  model: string;
  markReached(): void;
  released: Promise<void>;
}

let heldQuery: HeldQuery | null = null;

export function holdNextQueryOf(model: string) {
  const reached = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  heldQuery = {
    model,
    markReached: reached.resolve,
    released: released.promise,
  };
  return { reached: reached.promise, release: released.resolve };
}

function failOnRequest<T>(model: string | undefined, run: () => T): T {
  if (model !== undefined && failingDatabase.model === model) {
    const { code } = failingDatabase;
    throw Object.assign(new Error(FAILURE), code === undefined ? {} : { code });
  }
  return run();
}

function holdOrFailOnRequest<T>(
  model: string | undefined,
  run: () => Promise<T>,
): Promise<T> {
  if (heldQuery === null || heldQuery.model !== model) {
    return failOnRequest(model, run);
  }
  const { markReached, released } = heldQuery;
  heldQuery = null;
  markReached();
  return released.then(() => failOnRequest(model, run));
}

export function withFailures(original: PrismaModule) {
  return {
    ...original,
    prisma: original.prisma.$extends({
      query: {
        $allOperations: ({ model, args, query }) =>
          holdOrFailOnRequest(model, () => query(args)),
      },
    }),
    authPrisma: original.authPrisma.$extends({
      query: {
        $allOperations: ({ model, args, query }) =>
          holdOrFailOnRequest(model, () => query(args)),
      },
    }),
  };
}
