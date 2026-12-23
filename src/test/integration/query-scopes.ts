import { currentRequestOrganization } from "@/shared/lib/tenant-scope/request-organization";

interface SeenQuery {
  query: string;
  organizationId: string | null;
}

type PrismaModule = typeof import("@/shared/lib/prisma");

export const seenQueries: SeenQuery[] = [];

export function scopesOf(query: string): (string | null)[] {
  return seenQueries
    .filter((seen) => seen.query === query)
    .map(({ organizationId }) => organizationId);
}

// WHY: an extra layer over the real client; the tenant guard below it still checks every query.
export function withSeenQueries(original: PrismaModule) {
  return {
    ...original,
    prisma: original.prisma.$extends({
      query: {
        $allOperations({ model, operation, args, query }) {
          seenQueries.push({
            query: model === undefined ? operation : `${model}.${operation}`,
            organizationId: currentRequestOrganization() ?? null,
          });
          return query(args);
        },
      },
    }),
  };
}
