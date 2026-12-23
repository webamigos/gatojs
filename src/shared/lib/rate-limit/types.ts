export type RateLimitRule = { windowSeconds: number; max: number };

export type RateLimitState = {
  allowed: boolean;
  remaining: number;
  resetSeconds: number;
};

export type RateLimiter = {
  consume(key: string, rule: RateLimitRule): Promise<RateLimitState>;
  peek(key: string, rule: RateLimitRule): Promise<RateLimitState>;
};
