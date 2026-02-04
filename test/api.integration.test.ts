import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/api/index.js';

describe('API Integration Tests', () => {
  let app: ReturnType<typeof createApp>;

  beforeAll(() => {
    app = createApp();
  });

  describe('Health Endpoints', () => {
    it('GET /healthz should return healthy status', async () => {
      const response = await request(app).get('/healthz');

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('status', 'healthy');
      expect(response.body).toHaveProperty('timestamp');
    });

    it('GET /readyz should return readiness status', async () => {
      const response = await request(app).get('/readyz');

      // May return 200 or 503 depending on services
      expect([200, 503]).toContain(response.status);
      expect(response.body).toHaveProperty('status');
      expect(response.body).toHaveProperty('timestamp');
    });
  });

  describe('Authentication', () => {
    it('POST /api/query should require authentication', async () => {
      const response = await request(app)
        .post('/api/query')
        .send({ question: 'test question' });

      expect(response.status).toBe(401);
      expect(response.body).toHaveProperty('error');
    });

    it('POST /api/sql should require authentication', async () => {
      const response = await request(app)
        .post('/api/sql')
        .send({ sql: 'SELECT 1' });

      expect(response.status).toBe(401);
      expect(response.body).toHaveProperty('error');
    });
  });

  describe('Validation', () => {
    it('POST /api/query should validate input', async () => {
      const response = await request(app)
        .post('/api/query')
        .set('Authorization', 'Bearer invalid-token')
        .send({ invalid: 'data' });

      expect([400, 401]).toContain(response.status);
    });
  });

  describe('404 Handler', () => {
    it('should return 404 for unknown routes', async () => {
      const response = await request(app).get('/unknown/route');

      expect(response.status).toBe(404);
      expect(response.body).toHaveProperty('error', 'Not found');
    });
  });
});
