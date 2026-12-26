export type SchemaPlan = { command: string[]; note: string | null };

const NOTE_NEW =
  "Created the first migration in prisma/migrations. Commit this folder: other people and the deployment need it.";

const NOTE_PUSHED = `This database was made without migrations. Before your first "prisma migrate dev", record its current state, or Prisma will ask to delete the data:
  npx prisma migrate diff --from-empty --to-schema prisma/schema --script -o prisma/migrations/0_init/migration.sql
  npx prisma migrate resolve --applied 0_init
Then commit prisma/migrations.`;

export async function schemaPlan(input: {
  migrations: string[];
  isGatoRepository: boolean;
  databaseIsEmpty: () => Promise<boolean>;
}): Promise<SchemaPlan> {
  if (input.migrations.length > 0) {
    return { command: ["prisma", "migrate", "deploy"], note: null };
  }
  if (input.isGatoRepository) {
    return { command: ["prisma", "db", "push"], note: null };
  }
  // WHY: on a database with tables `migrate dev` offers to reset it, which
  // deletes the data. Only a database known to be empty may get it.
  return (await input.databaseIsEmpty())
    ? {
        command: ["prisma", "migrate", "dev", "--name", "init"],
        note: NOTE_NEW,
      }
    : { command: ["prisma", "db", "push"], note: NOTE_PUSHED };
}
