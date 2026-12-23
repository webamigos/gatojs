/* eslint-disable no-console -- a command-line script: the console is its output */
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import { hashPassword } from "better-auth/crypto";
import { Client } from "pg";
import { assertPerfDatabase, databaseLabel } from "./database-name";

export const PERF_ADMIN_EMAIL = "admin@perf.example";
export const PERF_MANAGER_EMAIL = "manager@perf.example";

const ORGANIZATIONS = [
  { slug: "perf-large", name: "Large organization", members: 5000 },
  { slug: "perf-small-1", name: "Small organization 1", members: 10 },
  { slug: "perf-small-2", name: "Small organization 2", members: 10 },
];
const SUSPENDED_PEOPLE = 50;
const FIRST_ORDINARY_MEMBER = 2;
const FIRST_NAMES = ["Ada", "Ben", "Cleo", "Dan", "Eva", "Finn", "Gaia"];
const LAST_NAMES = ["Archer", "Brook", "Castle", "Dale", "Easton"];
const MINUTE_MS = 60_000;

interface SeedOptions {
  databaseUrl: string;
  adminPassword: string;
}

interface Person {
  id: string;
  organizationId: string;
  name: string;
  email: string;
  globalRole: string;
  organizationRole: string;
  suspended: boolean;
  createdAt: string;
}

interface SeededOrganization {
  id: string;
  slug: string;
  name: string;
  members: number;
}

function emailOf(slug: string, index: number): string {
  if (slug === "perf-large" && index === 0) {
    return PERF_ADMIN_EMAIL;
  }
  if (slug === "perf-large" && index === 1) {
    return PERF_MANAGER_EMAIL;
  }
  return `${slug}-${String(index).padStart(4, "0")}@perf.example`;
}

function organizationRoleOf(index: number): string {
  if (index === 0) {
    return "owner";
  }
  return index === 1 ? "admin" : "member";
}

function peopleOf(organization: SeededOrganization, now: number): Person[] {
  const large = organization.slug === "perf-large";
  return Array.from({ length: organization.members }, (_, index) => ({
    id: randomUUID(),
    organizationId: organization.id,
    name: `${FIRST_NAMES[index % FIRST_NAMES.length]} ${LAST_NAMES[index % LAST_NAMES.length]} ${index}`,
    email: emailOf(organization.slug, index),
    globalRole: large && index === 0 ? "admin" : "user",
    organizationRole: organizationRoleOf(index),
    suspended:
      large &&
      index >= FIRST_ORDINARY_MEMBER &&
      index < FIRST_ORDINARY_MEMBER + SUSPENDED_PEOPLE,
    createdAt: new Date(now - index * MINUTE_MS).toISOString(),
  }));
}

async function removeEarlierSeed(
  client: Client,
  people: Person[],
): Promise<void> {
  await client.query("DELETE FROM organizations WHERE slug = ANY($1)", [
    ORGANIZATIONS.map(({ slug }) => slug),
  ]);
  await client.query("DELETE FROM users WHERE email = ANY($1)", [
    people.map(({ email }) => email),
  ]);
}

async function insertSeed(
  client: Client,
  organizations: SeededOrganization[],
  people: Person[],
  passwordHash: string,
): Promise<void> {
  await client.query(
    `INSERT INTO organizations (id, name, slug, created_at, updated_at)
     SELECT id, name, slug, now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc'
     FROM unnest($1::uuid[], $2::text[], $3::text[]) AS seeded(id, name, slug)`,
    [
      organizations.map(({ id }) => id),
      organizations.map(({ name }) => name),
      organizations.map(({ slug }) => slug),
    ],
  );
  await client.query(
    `INSERT INTO users (id, name, email, role, email_verified, banned, ban_reason, created_at, updated_at)
     SELECT id, name, email, role, true, banned, CASE WHEN banned THEN 'Measurement seed' END, created_at, created_at
     FROM unnest($1::uuid[], $2::text[], $3::text[], $4::text[], $5::boolean[], $6::timestamp[])
       AS seeded(id, name, email, role, banned, created_at)`,
    [
      people.map(({ id }) => id),
      people.map(({ name }) => name),
      people.map(({ email }) => email),
      people.map(({ globalRole }) => globalRole),
      people.map(({ suspended }) => suspended),
      people.map(({ createdAt }) => createdAt),
    ],
  );
  await client.query(
    `INSERT INTO members (id, organization_id, user_id, role, created_at)
     SELECT gen_random_uuid(), organization_id, user_id, role, created_at
     FROM unnest($1::uuid[], $2::uuid[], $3::text[], $4::timestamp[])
       AS seeded(organization_id, user_id, role, created_at)`,
    [
      people.map(({ organizationId }) => organizationId),
      people.map(({ id }) => id),
      people.map(({ organizationRole }) => organizationRole),
      people.map(({ createdAt }) => createdAt),
    ],
  );
  await client.query(
    `INSERT INTO accounts (id, account_id, provider_id, user_id, password, created_at, updated_at)
     SELECT gen_random_uuid(), id::text, 'credential', id, $1, created_at, created_at
     FROM users WHERE email = ANY($2)`,
    [passwordHash, [PERF_ADMIN_EMAIL, PERF_MANAGER_EMAIL]],
  );
}

export async function seedPerfData({
  databaseUrl,
  adminPassword,
}: SeedOptions): Promise<void> {
  const now = Date.now();
  const organizations = ORGANIZATIONS.map((organization) => ({
    ...organization,
    id: randomUUID(),
  }));
  const people = organizations.flatMap((organization) =>
    peopleOf(organization, now),
  );
  const passwordHash = await hashPassword(adminPassword);
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    await client.query("BEGIN");
    await removeEarlierSeed(client, people);
    await insertSeed(client, organizations, people, passwordHash);
    await client.query("COMMIT");
    await client.query("ANALYZE organizations, users, members, accounts");
  } finally {
    // WHY: closing the connection also rolls back a transaction that did not reach COMMIT.
    await client.end();
  }
}

export async function seedCommand(options: SeedOptions): Promise<void> {
  assertPerfDatabase(options.databaseUrl);
  await seedPerfData(options);
}

async function main(): Promise<void> {
  const databaseUrl = process.env.PERF_DATABASE_URL;
  const adminPassword = process.env.PERF_ADMIN_PASSWORD;
  if (!databaseUrl || !adminPassword) {
    throw new Error("Set PERF_DATABASE_URL and PERF_ADMIN_PASSWORD");
  }
  await seedCommand({ databaseUrl, adminPassword });
  console.log(
    `Seeded ${databaseLabel(databaseUrl)}. Sign in as ${PERF_ADMIN_EMAIL} or ${PERF_MANAGER_EMAIL}`,
  );
}

if (
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
