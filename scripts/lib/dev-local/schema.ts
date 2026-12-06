export function schemaCommand(migrations: string[]): string[] {
  return migrations.length > 0
    ? ["prisma", "migrate", "deploy"]
    : ["prisma", "db", "push"];
}
