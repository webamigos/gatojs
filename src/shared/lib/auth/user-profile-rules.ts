import { z } from "zod";

export const USER_NAME_MAX_LENGTH = 100;
export const USER_IMAGE_MAX_LENGTH = 2048;

// WHY: the zero-width joiners stay allowed: Persian names and emoji sequences need them.
const WITHOUT_CONTROL_OR_FORMAT_CHARACTERS =
  /^(?:[\u200C\u200D]|[^\p{Cc}\p{Cf}])*$/u;
const IMAGE_PROTOCOL = "https:";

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

export const userNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(USER_NAME_MAX_LENGTH)
  .regex(WITHOUT_CONTROL_OR_FORMAT_CHARACTERS);

export const userImageSchema = z
  .string()
  .max(USER_IMAGE_MAX_LENGTH)
  .refine(isSafeImageAddress)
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
