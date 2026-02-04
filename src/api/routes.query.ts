import { Router, Response } from 'express';
import { z } from 'zod';

import { AuthenticatedRequest } from './middleware/auth.js';
import { requireRole } from './middleware/rbac.js';
import { validateRequest } from './middleware/validation.js';
import { logger } from '../logger.js';
import { askBigQuery } from '../mcp/tools/ask_bigquery.js';
import { sqlQuery } from '../mcp/tools/sql_query.js';

const router = Router();

// Query schemas
const askQuerySchema = z.object({
  body: z.object({
    question: z.string().min(1),
    params: z.record(z.unknown()).optional(),
    maxRows: z.number().optional(),
    useCache: z.boolean().default(true),
  }),
});

const sqlQuerySchema = z.object({
  body: z.object({
    sql: z.string().min(1),
    params: z.record(z.unknown()).optional(),
    maxRows: z.number().optional(),
    useCache: z.boolean().default(true),
    dryRun: z.boolean().default(false),
  }),
});

// POST /api/query - Natural language query
router.post(
  '/query',
  requireRole('analyst', 'admin'),
  validateRequest(askQuerySchema),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const result = await askBigQuery({
        ...req.body,
        format: 'json',
      });

      res.json({
        success: true,
        data: result,
      });
    } catch (error) {
      logger.error({ error, userId: req.user?.sub }, 'Natural language query failed');
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : 'Query execution failed',
      });
    }
  }
);

// POST /api/query.csv - Natural language query with CSV output
router.post(
  '/query.csv',
  requireRole('analyst', 'admin'),
  validateRequest(askQuerySchema),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const result = await askBigQuery({
        ...req.body,
        format: 'csv',
      });

      // Convert to CSV
      const csv = convertToCSV(result.rows, result.schema.fields);

      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename="query-result.csv"');
      res.send(csv);
    } catch (error) {
      logger.error({ error, userId: req.user?.sub }, 'Natural language query (CSV) failed');
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : 'Query execution failed',
      });
    }
  }
);

// POST /api/sql - Direct SQL query
router.post(
  '/sql',
  requireRole('viewer', 'analyst', 'admin'),
  validateRequest(sqlQuerySchema),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const result = await sqlQuery({
        ...req.body,
        format: 'json',
      });

      res.json({
        success: true,
        data: result,
      });
    } catch (error) {
      logger.error({ error, userId: req.user?.sub }, 'SQL query failed');
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : 'Query execution failed',
      });
    }
  }
);

// POST /api/sql.csv - Direct SQL query with CSV output
router.post(
  '/sql.csv',
  requireRole('viewer', 'analyst', 'admin'),
  validateRequest(sqlQuerySchema),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const result = await sqlQuery({
        ...req.body,
        format: 'csv',
      });

      const csv = convertToCSV(result.rows, result.schema.fields);

      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename="query-result.csv"');
      res.send(csv);
    } catch (error) {
      logger.error({ error, userId: req.user?.sub }, 'SQL query (CSV) failed');
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : 'Query execution failed',
      });
    }
  }
);

// Helper function to convert rows to CSV
function convertToCSV(rows: unknown[], fields: Array<{ name: string }>): string {
  if (rows.length === 0) {
    return '';
  }

  const headers = fields.map((f) => f.name).join(',');
  const lines = rows.map((row) => {
    return fields
      .map((f) => {
        const value = (row as Record<string, unknown>)[f.name];
        if (value === null || value === undefined) {
          return '';
        }
        const str = String(value);
        // Escape quotes and wrap in quotes if contains comma or quote
        if (str.includes(',') || str.includes('"') || str.includes('\n')) {
          return `"${str.replace(/"/g, '""')}"`;
        }
        return str;
      })
      .join(',');
  });

  return [headers, ...lines].join('\n');
}

export default router;
