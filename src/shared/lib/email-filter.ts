const LIKE_SPECIAL_CHARACTERS = /[\\%_]/g;

// WHY: on Postgres Prisma compares with ILIKE in insensitive mode, where these characters are a pattern.
export function sameEmail(email: string): {
  equals: string;
  mode: "insensitive";
} {
  return {
    equals: email.replace(LIKE_SPECIAL_CHARACTERS, "\\$&"),
    mode: "insensitive",
  };
}
