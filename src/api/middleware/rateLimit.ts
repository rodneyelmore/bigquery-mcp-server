import { Request, Response, NextFunction } from 'express';
import rateLimit from 'express-rate-limit';
import { getConfig } from '../../config.js';
import { logger } from '../../logger.js';
import { AuthenticatedRequest } from './auth.js';

export function createRateLimiter() {
  const config = getConfig();

  return rateLimit({
    windowMs: config.rateLimitWindowMs,
    max: config.rateLimitMaxRequests,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req: Request) => {
      const authReq = req as AuthenticatedRequest;
      // Rate limit by user if authenticated, otherwise by IP
      return authReq.user?.sub || req.ip || 'unknown';
    },
    handler: (req: Request, res: Response) => {
      logger.warn(
        {
          ip: req.ip,
          userId: (req as AuthenticatedRequest).user?.sub,
          path: req.path,
        },
        'Rate limit exceeded'
      );
      res.status(429).json({
        error: 'Too many requests',
        retryAfter: res.getHeader('Retry-After'),
      });
    },
    skip: (req: Request) => {
      // Skip rate limiting for health checks
      return req.path === '/healthz' || req.path === '/readyz';
    },
  });
}

export function auditLog(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const startTime = Date.now();

  res.on('finish', () => {
    const duration = Date.now() - startTime;

    logger.info({
      method: req.method,
      path: req.path,
      statusCode: res.statusCode,
      duration,
      userId: req.user?.sub,
      ip: req.ip,
      userAgent: req.get('user-agent'),
    }, 'Request completed');
  });

  next();
}
