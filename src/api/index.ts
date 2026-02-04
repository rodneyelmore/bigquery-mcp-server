import express, { Request, Response } from 'express';
import helmet from 'helmet';
import compression from 'compression';
import cors from 'cors';
import pinoHttp from 'pino-http';

import { getConfig } from '../config.js';
import { logger } from '../logger.js';
import { getAuthMiddleware } from './middleware/auth.js';
import { createRateLimiter, auditLog } from './middleware/rateLimit.js';
import queryRoutes from './routes.query.js';
import { getBigQueryClient } from '../services/bigqueryClient.js';
import { getSchemaCache } from '../services/schemaCache.js';
import { getQueryCache } from '../services/queryCache.js';
import { getNL2SQLService } from '../services/nl2sql.js';

export function createApp() {
  const app = express();
  const config = getConfig();

  // Security middleware
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        imgSrc: ["'self'", 'data:'],
      },
    },
    hsts: {
      maxAge: 31536000,
      includeSubDomains: true,
      preload: true,
    },
  }));

  // CORS
  if (config.enableCors) {
    app.use(cors({
      origin: config.allowedOrigins,
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    }));
  }

  // Compression
  app.use(compression());

  // Body parsing
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));

  // Request logging
  app.use(pinoHttp({ logger }));

  // Audit logging
  app.use(auditLog);

  // Rate limiting
  app.use(createRateLimiter());

  // Health check endpoints (no auth required)
  app.get('/healthz', async (req: Request, res: Response) => {
    try {
      // Check if BigQuery client can be initialized
      const client = getBigQueryClient();
      await client.initialize();

      res.status(200).json({
        status: 'healthy',
        timestamp: new Date().toISOString(),
        checks: {
          bigquery: 'ok',
        },
      });
    } catch (error) {
      logger.error({ error }, 'Health check failed');
      res.status(503).json({
        status: 'unhealthy',
        timestamp: new Date().toISOString(),
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  });

  app.get('/readyz', async (req: Request, res: Response) => {
    try {
      // Check if all services are ready
      const client = getBigQueryClient();
      await client.initialize();

      const schemaCache = getSchemaCache();
      const schemas = await schemaCache.getAllowedSchemas();

      const queryCache = getQueryCache();
      await queryCache.initialize();

      const nl2sql = getNL2SQLService();
      await nl2sql.initialize();

      res.status(200).json({
        status: 'ready',
        timestamp: new Date().toISOString(),
        checks: {
          bigquery: 'ok',
          schemaCache: `${schemas.length} datasets cached`,
          queryCache: 'ok',
          nl2sql: 'ok',
        },
      });
    } catch (error) {
      logger.error({ error }, 'Readiness check failed');
      res.status(503).json({
        status: 'not ready',
        timestamp: new Date().toISOString(),
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  });

  // Auth middleware for protected routes
  const authMiddleware = getAuthMiddleware();
  app.use('/api', authMiddleware.authenticate);

  // API routes
  app.use('/api', queryRoutes);

  // 404 handler
  app.use((req: Request, res: Response) => {
    res.status(404).json({ error: 'Not found' });
  });

  // Error handler
  app.use((err: Error, req: Request, res: Response) => {
    logger.error({ err, path: req.path }, 'Unhandled error');
    res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}

export async function startHttpServer(port: number) {
  const app = createApp();

  // Initialize services
  logger.info('Initializing services...');
  
  const client = getBigQueryClient();
  await client.initialize();

  const schemaCache = getSchemaCache();
  await schemaCache.warmCache();

  const queryCache = getQueryCache();
  await queryCache.initialize();

  const nl2sql = getNL2SQLService();
  await nl2sql.initialize();

  logger.info('Services initialized');

  // Start server
  return new Promise<void>((resolve) => {
    app.listen(port, () => {
      logger.info({ port }, 'HTTP server started');
      resolve();
    });
  });
}
