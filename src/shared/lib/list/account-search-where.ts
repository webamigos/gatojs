import type { Prisma } from "@/generated/prisma/client";
import { containsText } from "./search-text";

export function accountSearchWhere(search: string): Prisma.UserWhereInput {
  const text = containsText(search);
  return { OR: [{ name: text }, { email: text }] };
}
