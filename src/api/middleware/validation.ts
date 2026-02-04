import { z, ZodSchema } from 'zod';
import { Request, Response, NextFunction } from 'express';
import { logger } from '../../logger.js';

export function validateRequest<T extends ZodSchema>(schema: T) {
  return (req: Request, res: Response, next: NextFunction) => {
    try {
      // Validate body, query, and params
      const data = {
        body: req.body,
        query: req.query,
        params: req.params,
      };

      schema.parse(data);
      next();
    } catch (error) {
      if (error instanceof z.ZodError) {
        logger.warn({ errors: error.errors, path: req.path }, 'Request validation failed');
        res.status(400).json({
          error: 'Validation failed',
          details: error.errors.map((err) => ({
            path: err.path.join('.'),
            message: err.message,
          })),
        });
      } else {
        logger.error({ error, path: req.path }, 'Unexpected validation error');
        res.status(500).json({ error: 'Internal server error' });
      }
    }
  };
}
