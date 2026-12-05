import { Redis } from "@upstash/redis";

// TO BE TESTED
export const redis = Redis.fromEnv();

// For `cacheThrough` reads in rendered pages. The SDK's default `no-store`
// opts a whole Next.js page out of ISR; `default` leaves the page cacheable.
export const cacheRedis = Redis.fromEnv({ cache: "default" });
