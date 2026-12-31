import { isCalendarDay } from "@/shared/lib/timezone";

type FlagEnd =
  | { removeBy: string; permanent?: undefined }
  | { permanent: string; removeBy?: undefined };

export type FlagDefinition<Key extends string = string> = {
  key: Key;
  label: Record<string, string>;
  default: boolean;
} & FlagEnd;

export type Flag<Key extends string = string> = Readonly<FlagDefinition<Key>>;

const FLAG_KEY =
  /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*\.[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

export class FeatureFlagError extends Error {
  name = "FeatureFlagError";
}

export function defineFlag<const Key extends string>(
  flag: FlagDefinition<Key>,
): Flag<Key> {
  const { key, removeBy, permanent } = flag;
  if (!FLAG_KEY.test(key)) {
    throw new FeatureFlagError(
      `a flag key must be "<feature>.<name>" in kebab-case: ${key}`,
    );
  }
  if (removeBy !== undefined && !isCalendarDay(removeBy)) {
    throw new FeatureFlagError(
      `removeBy of the flag ${key} must be a day such as 2027-06-30`,
    );
  }
  if (removeBy === undefined && !permanent?.trim()) {
    throw new FeatureFlagError(
      `the flag ${key} needs removeBy, or the reason why it stays in permanent`,
    );
  }
  return Object.freeze({ ...flag });
}
