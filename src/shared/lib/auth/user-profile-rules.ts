import { z } from "zod";

export const USER_NAME_MAX_LENGTH = 100;
export const USER_IMAGE_MAX_LENGTH = 2048;

// WHY: the zero-width joiners stay allowed: Persian names and emoji sequences need them.
const WITHOUT_CONTROL_OR_FORMAT_CHARACTERS =
  /^(?:[\u200C\u200D]|[^\p{Cc}\p{Cf}])*$/u;
const LINE_OR_PARAGRAPH_SEPARATOR = /[\p{Zl}\p{Zp}]/u;
const BLANK_LOOKING_CHARACTERS =
  /\s|\u200C|\u200D|[\u115F\u1160\u3164\uFFA0\u2800]/gu;
const IMAGE_PROTOCOL = "https:";

export function hasVisibleCharacter(value: string): boolean {
  return value.replace(BLANK_LOOKING_CHARACTERS, "").length > 0;
}

// WHY: trim() strips U+2028 and U+2029, so the separators are checked before it.
function hasNoLineOrParagraphSeparator(value: string): boolean {
  return !LINE_OR_PARAGRAPH_SEPARATOR.test(value);
}

function isSafeImageAddress(value: string): boolean {
  if (!URL.canParse(value)) {
    return false;
  }
  const url = new URL(value);
  return (
    url.protocol === IMAGE_PROTOCOL &&
    url.username === "" &&
    url.password === ""
  );
}

// WHY: zod runs length checks also on a value whose type it refused, and an odd
// `length` makes them throw, so the rules run only after the type check.
export const userNameSchema = z
  .string()
  .pipe(
    z
      .string()
      .refine(hasNoLineOrParagraphSeparator)
      .trim()
      .min(1)
      .max(USER_NAME_MAX_LENGTH)
      .regex(WITHOUT_CONTROL_OR_FORMAT_CHARACTERS)
      .refine(hasVisibleCharacter),
  );

export const userImageSchema = z
  .string()
  .pipe(z.string().max(USER_IMAGE_MAX_LENGTH).refine(isSafeImageAddress))
  .nullable();

export type ProfileProblem = "INVALID_NAME" | "INVALID_IMAGE";

export function profileProblems(values: {
  name?: unknown;
  image?: unknown;
}): ProfileProblem[] {
  const problems: ProfileProblem[] = [];
  if (
    values.name !== undefined &&
    !userNameSchema.safeParse(values.name).success
  ) {
    problems.push("INVALID_NAME");
  }
  if (
    values.image !== undefined &&
    !userImageSchema.safeParse(values.image).success
  ) {
    problems.push("INVALID_IMAGE");
  }
  return problems;
}
