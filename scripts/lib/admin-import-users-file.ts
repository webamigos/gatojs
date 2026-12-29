import { z } from "zod";
import { passwordEnabled } from "@/shared/lib/app/password-enabled";
import { roleCatalog } from "@/shared/lib/auth/project-roles";
import { isDeclaredRole, roleNames } from "@/shared/lib/auth/role-catalog";
import { ORG_ROLES } from "@/shared/lib/auth/roles";
import {
  USER_NAME_MAX_LENGTH,
  userNameSchema,
} from "@/shared/lib/auth/user-profile-rules";
import { importId } from "@/shared/lib/import/import-id";

const PASSWORD_HASH = /^[0-9a-f]{32}:[0-9a-f]{128}$/;
const EMAIL_MAX_LENGTH = 254;
const FIRST_DATE = new Date(0);
const KEY_SAFE_TO_SHOW = /^[A-Za-z_][\w-]{0,39}$/;
const UNIQUE_FIELDS = ["email", "sourceId"] as const;
const WHOLE_FILE = 0;

export interface PeopleProblem {
  row: number;
  field: string;
  message: string;
}

export type PersonStatus = "active" | "blocked";

export interface Person {
  row: number;
  id: string;
  sourceId: string;
  email: string;
  name: string;
  status: PersonStatus;
  emailVerified: boolean;
  role: string;
  passwordHash?: string;
  createdAt?: Date;
}

export interface CheckedPeople {
  people: Person[];
  problems: PeopleProblem[];
}

type Issue = z.core.$ZodIssue;

// WHY: "17 " and "17" would become two people, and "old-app " would be another app than "old-app".
function exactText(message: string) {
  return z
    .string(message)
    .refine((text) => text !== "" && text.trim() === text, message);
}

const fileSchema = z.strictObject(
  {
    source: exactText(
      "must be the name of the old app, without spaces at either end",
    ),
    users: z
      .array(z.unknown(), "must be a list of people")
      .pipe(z.array(z.unknown()).min(1, "must have at least one person")),
  },
  "must be an object with source and users",
);

function roleProblem(role: unknown, allowOwners: boolean): string | null {
  if (!isDeclaredRole(roleCatalog, role)) {
    return `must be a role of an organization: ${roleNames(roleCatalog).join(", ")}`;
  }
  return role === ORG_ROLES.OWNER && !allowOwners
    ? "an owner is imported only with --allow-owners"
    : null;
}

function roleSchema(allowOwners: boolean) {
  return z.string("must be a text").superRefine((role, context) => {
    const message = roleProblem(role, allowOwners);
    if (message !== null) {
      context.addIssue({ code: "custom", message });
    }
  });
}

function passwordHashSchema() {
  const message = passwordEnabled()
    ? "must be a hash made by better-auth: 32 and 128 characters 0-9 and a-f with a colon between them. Leave it out, and the person uses Forgot password"
    : "passwords are switched off in this project, so leave it out";
  return z
    .string(message)
    .refine((hash) => passwordEnabled() && PASSWORD_HASH.test(hash), message);
}

function createdAtSchema() {
  const now = new Date();
  return z.iso
    .datetime({
      offset: true,
      error: "must be a date and time such as 2024-03-01T08:00:00.000Z",
    })
    .transform((text) => new Date(text))
    .refine(
      (date) => date >= FIRST_DATE && date <= now,
      "must be between 1970 and now",
    );
}

function rowSchema(allowOwners: boolean) {
  return z.strictObject(
    {
      sourceId: exactText(
        "must be a text that is not empty, without spaces at either end",
      ),
      email: z.string("must be an email address").pipe(
        z
          .email("must be an email address")
          .max(
            EMAIL_MAX_LENGTH,
            `is longer than ${EMAIL_MAX_LENGTH} characters`,
          )
          .transform((email) => email.toLowerCase()),
      ),
      name: z
        .unknown()
        .refine(
          (name) => userNameSchema.safeParse(name).success,
          `must be a text of 1 to ${USER_NAME_MAX_LENGTH} characters without line breaks and control characters`,
        )
        .pipe(userNameSchema),
      status: z.enum(["active", "blocked"], 'must be "active" or "blocked"'),
      emailVerified: z.boolean("must be true or false"),
      role: roleSchema(allowOwners),
      passwordHash: passwordHashSchema().optional(),
      createdAt: createdAtSchema().optional(),
    },
    "must be an object",
  );
}

// WHY: a key comes from the file, so one that does not look like the name of a field is not shown.
function shownKey(key: string): string {
  return KEY_SAFE_TO_SHOW.test(key) ? key : "(not shown)";
}

function messageOf(issue: Issue): string {
  return issue.code === "unrecognized_keys"
    ? `unknown key: ${issue.keys.map(shownKey).join(", ")}`
    : issue.message;
}

function problemsOf(row: number, issues: readonly Issue[]): PeopleProblem[] {
  return issues.map((issue) => ({
    row,
    field: String(issue.path[0] ?? ""),
    message: messageOf(issue),
  }));
}

function comparable(row: unknown, field: string): string | null {
  const value: unknown =
    typeof row === "object" && row !== null ? Reflect.get(row, field) : null;
  return typeof value === "string" && value !== "" ? value : null;
}

function repeatedValues(
  rows: readonly unknown[],
  field: (typeof UNIQUE_FIELDS)[number],
): PeopleProblem[] {
  const firstRows = new Map<string, number>();
  return rows.flatMap((content, index) => {
    const value = comparable(content, field);
    if (value === null) {
      return [];
    }
    const key = field === "email" ? value.toLowerCase() : value;
    const firstRow = firstRows.get(key);
    if (firstRow === undefined) {
      firstRows.set(key, index + 1);
      return [];
    }
    return [
      { row: index + 1, field, message: `the same as in row ${firstRow}` },
    ];
  });
}

export function checkPeopleFile(
  content: unknown,
  { allowOwners }: { allowOwners: boolean },
): CheckedPeople {
  const file = fileSchema.safeParse(content);
  if (!file.success) {
    return { people: [], problems: problemsOf(WHOLE_FILE, file.error.issues) };
  }
  const { source, users } = file.data;
  const schema = rowSchema(allowOwners);
  const people: Person[] = [];
  const problems = UNIQUE_FIELDS.flatMap((field) =>
    repeatedValues(users, field),
  );
  for (const [index, value] of users.entries()) {
    const row = index + 1;
    const { data, error } = schema.safeParse(value);
    if (error !== undefined) {
      problems.push(...problemsOf(row, error.issues));
      continue;
    }
    const id = importId({ source, type: "user", id: data.sourceId });
    people.push({ ...data, row, id });
  }
  return { people, problems };
}
