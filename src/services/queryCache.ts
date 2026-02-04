import crypto from 'crypto';
import { createClient, RedisClientType } from 'redis';

import { getConfig } from '../config.js';
import { logger } from '../logger.js';
import { QueryResult } from './bigqueryClient.js';

export interface CacheEntry {
  result: QueryResult;
  cachedAt: number;
}

export class QueryCache {
  private memoryCache: Map<string, CacheEntry> = new Map();
  private redisClient: RedisClientType | null = null;
  private readonly ttlMs: number;

  constructor(ttlMs: number) {
    this.ttlMs = ttlMs;
  }

  async initialize(): Promise<void> {
    const config = getConfig();

    if (config.redisUrl) {
      try {
        this.redisClient = createClient({
          url: config.redisUrl,
          password: config.redisPassword,
        });

        this.redisClient.on('error', (err) => {
          logger.error({ error: err }, 'Redis client error');
        });

        await this.redisClient.connect();
        logger.info('Redis cache connected');
      } catch (error) {
        logger.warn({ error }, 'Failed to connect to Redis, using memory cache only');
        this.redisClient = null;
      }
    } else {
      logger.info('Redis not configured, using memory cache only');
    }
  }

  generateKey(sql: string, params?: Record<string, unknown>): string {
    const normalized = this.normalizeSQL(sql);
    const paramsStr = params ? JSON.stringify(params) : '';
    const combined = `${normalized}:${paramsStr}`;
    return crypto.createHash('sha256').update(combined).digest('hex');
  }

  private normalizeSQL(sql: string): string {
    return sql
      .replace(/\s+/g, ' ')
      .replace(/\s*,\s*/g, ',')
      .replace(/\s*=\s*/g, '=')
      .trim()
      .toLowerCase();
  }

  async get(key: string): Promise<QueryResult | null> {
    // Try memory cache first
    const memEntry = this.memoryCache.get(key);
    if (memEntry && Date.now() - memEntry.cachedAt < this.ttlMs) {
      logger.debug({ key }, 'Cache hit (memory)');
      return memEntry.result;
    }

    // Try Redis if available
    if (this.redisClient) {
      try {
        const value = await this.redisClient.get(`query:${key}`);
        if (value) {
          const entry = JSON.parse(value) as CacheEntry;
          if (Date.now() - entry.cachedAt < this.ttlMs) {
            // Update memory cache
            this.memoryCache.set(key, entry);
            logger.debug({ key }, 'Cache hit (Redis)');
            return entry.result;
          }
        }
      } catch (error) {
        logger.warn({ error, key }, 'Failed to get from Redis cache');
      }
    }

    logger.debug({ key }, 'Cache miss');
    return null;
  }

  async set(key: string, result: QueryResult): Promise<void> {
    const entry: CacheEntry = {
      result,
      cachedAt: Date.now(),
    };

    // Store in memory cache
    this.memoryCache.set(key, entry);

    // Limit memory cache size
    if (this.memoryCache.size > 1000) {
      const firstKey = this.memoryCache.keys().next().value as string;
      this.memoryCache.delete(firstKey);
    }

    // Store in Redis if available
    if (this.redisClient) {
      try {
        await this.redisClient.set(
          `query:${key}`,
          JSON.stringify(entry),
          { EX: Math.floor(this.ttlMs / 1000) }
        );
        logger.debug({ key }, 'Cached in Redis');
      } catch (error) {
        logger.warn({ error, key }, 'Failed to cache in Redis');
      }
    }
  }

  async clear(): Promise<void> {
    this.memoryCache.clear();

    if (this.redisClient) {
      try {
        const keys = await this.redisClient.keys('query:*');
        if (keys.length > 0) {
          await this.redisClient.del(keys);
        }
        logger.info({ count: keys.length }, 'Redis cache cleared');
      } catch (error) {
        logger.warn({ error }, 'Failed to clear Redis cache');
      }
    }

    logger.info('Cache cleared');
  }

  getStats() {
    return {
      memorySize: this.memoryCache.size,
      ttlMs: this.ttlMs,
      redisConnected: this.redisClient?.isOpen ?? false,
    };
  }

  async close(): Promise<void> {
    if (this.redisClient) {
      await this.redisClient.quit();
      this.redisClient = null;
    }
  }
}

let queryCache: QueryCache | null = null;

export function getQueryCache(): QueryCache {
  if (!queryCache) {
    const config = getConfig();
    queryCache = new QueryCache(config.cacheTtlSec * 1000);
  }
  return queryCache;
}
