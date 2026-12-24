export interface TextSearch {
  contains: string;
  mode: "insensitive";
}

export function containsText(search: string): TextSearch {
  // WHY: Prisma passes %, _ and \ to LIKE unescaped, so they would act as wildcards.
  return {
    contains: search.replace(/[\\%_]/g, "\\$&"),
    mode: "insensitive",
  };
}
