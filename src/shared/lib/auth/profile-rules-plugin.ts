import type { BetterAuthPlugin } from "better-auth";
import { APIError } from "better-auth/api";
import { profileProblems, type ProfileProblem } from "./user-profile-rules";

const PROFILE_PROBLEM_MESSAGES: Readonly<Record<ProfileProblem, string>> = {
  INVALID_NAME:
    "The name must be 1 to 100 characters long and must not contain control characters.",
  INVALID_IMAGE:
    "The image must be an https:// address of at most 2048 characters.",
};

type ProfileWrite = { name?: unknown; image?: unknown };

function assertProfileAllowed({ name, image }: ProfileWrite): void {
  const [problem] = profileProblems({ name, image });
  if (problem !== undefined) {
    throw new APIError("BAD_REQUEST", {
      code: problem,
      message: PROFILE_PROBLEM_MESSAGES[problem],
    });
  }
}

function checkedProfile(
  data: ProfileWrite,
): { data: { name: string } } | undefined {
  assertProfileAllowed(data);
  return typeof data.name === "string"
    ? { data: { name: data.name.trim() } }
    : undefined;
}

export function withCheckedProfile<
  Profile extends { name: string; image?: unknown },
>(profile: Profile): Profile {
  assertProfileAllowed(profile);
  return { ...profile, name: profile.name.trim() };
}

// WHY: database hooks see the user row better-auth is about to write, after every endpoint hook
// of every module plugin; a `hooks.before` check only sees the request body as it arrived.
export const profileRulesPlugin = {
  id: "gato-profile-rules",
  init() {
    return {
      options: {
        databaseHooks: {
          user: {
            create: {
              before: async (user: ProfileWrite) => checkedProfile(user),
            },
            update: {
              before: async (user: ProfileWrite) => checkedProfile(user),
            },
          },
        },
      },
    };
  },
} satisfies BetterAuthPlugin;
