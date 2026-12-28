import { Prisma } from "@/generated/prisma/client";
import { withRelationCardinality } from "@/shared/lib/tenant-scope/relation-cardinality";
import {
  readInlineSchema,
  readScopeDataModel,
} from "@/shared/lib/tenant-scope/tenant-scope-extension";
import { createArchiveFilter } from "./archive-filter";

export const archiveExtension = Prisma.defineExtension((client) => {
  const filter = createArchiveFilter(
    withRelationCardinality(
      readScopeDataModel(client),
      readInlineSchema(client),
    ),
  );
  return client.$extends({
    name: "archive",
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          return query(filter.apply(model, operation, args) as typeof args);
        },
      },
    },
  });
});
