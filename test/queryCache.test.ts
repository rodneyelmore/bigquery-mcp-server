import { describe, it, expect } from 'vitest';
import { getQueryCache } from '../src/services/queryCache.js';
import { QueryResult } from '../src/services/bigqueryClient.js';

describe('QueryCache', () => {
  const mockResult: QueryResult = {
    rows: [{ id: 1, name: 'test' }],
    schema: {
      fields: [
        { name: 'id', type: 'INTEGER' },
        { name: 'name', type: 'STRING' },
      ],
    },
    jobId: 'test-job-id',
    totalRows: 1,
    totalBytesProcessed: '1024',
    cacheHit: false,
    executionTimeMs: 100,
  };

  describe('generateKey', () => {
    it('should generate consistent keys for same SQL', () => {
      const cache = getQueryCache();
      const sql = 'SELECT * FROM table WHERE id = @id';
      const params = { id: 123 };

      const key1 = cache.generateKey(sql, params);
      const key2 = cache.generateKey(sql, params);

      expect(key1).toBe(key2);
    });

    it('should generate different keys for different SQL', () => {
      const cache = getQueryCache();
      const sql1 = 'SELECT * FROM table1';
      const sql2 = 'SELECT * FROM table2';

      const key1 = cache.generateKey(sql1);
      const key2 = cache.generateKey(sql2);

      expect(key1).not.toBe(key2);
    });

    it('should normalize whitespace', () => {
      const cache = getQueryCache();
      const sql1 = 'SELECT  *  FROM   table';
      const sql2 = 'SELECT * FROM table';

      const key1 = cache.generateKey(sql1);
      const key2 = cache.generateKey(sql2);

      expect(key1).toBe(key2);
    });

    it('should include parameters in key', () => {
      const cache = getQueryCache();
      const sql = 'SELECT * FROM table WHERE id = @id';

      const key1 = cache.generateKey(sql, { id: 1 });
      const key2 = cache.generateKey(sql, { id: 2 });

      expect(key1).not.toBe(key2);
    });
  });

  describe('set and get', () => {
    it('should store and retrieve cached results', async () => {
      const cache = getQueryCache();
      const key = 'test-key-123';

      await cache.set(key, mockResult);
      const retrieved = await cache.get(key);

      expect(retrieved).toEqual(mockResult);
    });

    it('should return null for non-existent keys', async () => {
      const cache = getQueryCache();
      const retrieved = await cache.get('non-existent-key');
      expect(retrieved).toBeNull();
    });
  });

  describe('getStats', () => {
    it('should return cache statistics', () => {
      const cache = getQueryCache();
      const stats = cache.getStats();

      expect(stats).toHaveProperty('memorySize');
      expect(stats).toHaveProperty('ttlMs');
      expect(stats).toHaveProperty('redisConnected');
    });
  });
});
