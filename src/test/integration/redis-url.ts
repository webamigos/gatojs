const DEFAULT_REDIS_URL = "redis://localhost:6379";

export function integrationRedisUrl(
  env: Record<string, string | undefined> = process.env,
): string {
  return env.INTEGRATION_REDIS_URL || DEFAULT_REDIS_URL;
}

export function redisDatabaseIndex(redisUrl: string): number {
  const segment = new URL(redisUrl).pathname.replace(/^\//, "");
  return segment === "" ? 0 : Number(segment);
}

export function redisClientListFilter(redisUrl: string): string {
  return ` db=${redisDatabaseIndex(redisUrl)} `;
}
