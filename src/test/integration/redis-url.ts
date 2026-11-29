export function redisDatabaseIndex(redisUrl: string): number {
  const segment = new URL(redisUrl).pathname.replace(/^\//, "");
  return segment === "" ? 0 : Number(segment);
}

export function redisClientListFilter(redisUrl: string): string {
  return ` db=${redisDatabaseIndex(redisUrl)} `;
}
