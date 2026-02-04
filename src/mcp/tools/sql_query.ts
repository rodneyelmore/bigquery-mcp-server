import { z } from 'zod';

import { getConfig } from '../../config.js';
import { logger } from '../../logger.js';
import { getBigQueryClient, QueryResult } from '../../services/bigqueryClient.js';
import { getQueryCache } from '../../services/queryCache.js';
import { getSQLValidator } from '../../services/sqlValidator.js';

const inputSchema = z.object({
  sql: z.string().min(1).describe('BigQuery Standard SQL query (SELECT only)'),
  params: z.record(z.unknown()).optional().describe('Query parameters (use @param_name in SQL)'),
  format: z.enum(['json', 'csv']).default('json').describe('Output format'),
  maxRows: z.number().optional().describe('Maximum rows to return'),
  useCache: z.boolean().default(true).describe('Whether to use cached results'),
  dryRun: z.boolean().default(false).describe('Validate query without executing'),
});

export type SQLQueryInput = z.infer<typeof inputSchema>;

export interface SQLQueryResult {
  rows: unknown[];
  schema: {
    fields: Array<{
      name: string;
      type: string;
      mode?: string;
      description?: string;
    }>;
  };
  metadata: {
    rowCount: number;
    bytesProcessed: string;
    cacheHit: boolean;
    executionTimeMs: number;
    fromQueryCache: boolean;
  };
  validation: {
    errors: string[];
    warnings: string[];
  };
  dryRun?: boolean;
}

export async function sqlQuery(input: SQLQueryInput): Promise<SQLQueryResult> {
  const config = getConfig();
  const validator = getSQLValidator();
  const client = getBigQueryClient();
  const queryCache = getQueryCache();

  logger.info({ sqlLength: input.sql.length, dryRun: input.dryRun }, 'Processing sql_query request');

  try {
    // Step 1: Validate SQL
    const validation = validator.validate(input.sql);

    if (!validation.isValid) {
      logger.error({ errors: validation.errors }, 'SQL validation failed');
      throw new Error(`SQL validation failed: ${validation.errors.join(', ')}`);
    }

    if (validation.warnings.length > 0) {
      logger.warn({ warnings: validation.warnings }, 'SQL validation warnings');
    }

    // Step 2: Enforce row limit
    const maxRows = Math.min(
      input.maxRows ?? config.maxRowsDefault,
      config.maxRowsAbsolute
    );
    const safeSql = validator.enforceRowLimit(input.sql, maxRows);

    // Step 3: Sanitize parameters
    const safeParams = input.params ? validator.sanitizeParameters(input.params) : undefined;

    // Step 4: Dry run if requested
    if (input.dryRun) {
      logger.info('Executing dry run');
      const dryRunResult = await client.executeQuery(safeSql, {
        params: safeParams,
        dryRun: true,
      });

      return {
        rows: [],
        schema: dryRunResult.schema,
        metadata: {
          rowCount: 0,
          bytesProcessed: dryRunResult.totalBytesProcessed,
          cacheHit: false,
          executionTimeMs: dryRunResult.executionTimeMs,
          fromQueryCache: false,
        },
        validation: {
          errors: validation.errors,
          warnings: validation.warnings,
        },
        dryRun: true,
      };
    }

    // Step 5: Check cache if enabled
    let fromQueryCache = false;
    if (input.useCache) {
      const cacheKey = queryCache.generateKey(safeSql, safeParams);
      const cached = await queryCache.get(cacheKey);

      if (cached) {
        logger.info('Returning cached query result');
        return {
          rows: cached.rows,
          schema: cached.schema,
          metadata: {
            rowCount: cached.rows.length,
            bytesProcessed: cached.totalBytesProcessed,
            cacheHit: cached.cacheHit,
            executionTimeMs: cached.executionTimeMs,
            fromQueryCache: true,
          },
          validation: {
            errors: validation.errors,
            warnings: validation.warnings,
          },
        };
      }
    }

    // Step 6: Execute query
    const result = await client.executeQuery(safeSql, {
      params: safeParams,
      maxRows,
    });

    // Step 7: Cache result
    if (input.useCache) {
      const cacheKey = queryCache.generateKey(safeSql, safeParams);
      await queryCache.set(cacheKey, result);
    }

    logger.info(
      { rowCount: result.rows.length, bytesProcessed: result.totalBytesProcessed },
      'Query executed successfully'
    );

    return {
      rows: result.rows,
      schema: result.schema,
      metadata: {
        rowCount: result.rows.length,
        bytesProcessed: result.totalBytesProcessed,
        cacheHit: result.cacheHit,
        executionTimeMs: result.executionTimeMs,
        fromQueryCache,
      },
      validation: {
        errors: validation.errors,
        warnings: validation.warnings,
      },
    };
  } catch (error) {
    logger.error({ error }, 'sql_query failed');
    throw error;
  }
}

export const sqlQueryTool = {
  name: 'sql_query',
  description: `Execute a parameterized BigQuery SQL query.

This tool:
1. Validates SQL for safety (read-only, no DDL/DML)
2. Enforces row limits and dataset restrictions
3. Supports parameterized queries with @param_name syntax
4. Returns structured results with schema and metadata

Security:
- Only SELECT queries allowed
- Queries are validated against allowed datasets
- Parameters are sanitized
- Row limits are enforced

Example SQL:
SELECT customer_id, SUM(amount) as total
FROM \`project.dataset.orders\`
WHERE order_date >= @start_date
GROUP BY customer_id
ORDER BY total DESC
LIMIT 10`,
  inputSchema: {
    type: 'object',
    properties: {
      sql: {
        type: 'string',
        description: 'BigQuery Standard SQL query (SELECT only)',
      },
      params: {
        type: 'object',
        description: 'Query parameters (use @param_name in SQL)',
      },
      format: {
        type: 'string',
        enum: ['json', 'csv'],
        default: 'json',
        description: 'Output format',
      },
      maxRows: {
        type: 'number',
        description: 'Maximum rows to return',
      },
      useCache: {
        type: 'boolean',
        default: true,
        description: 'Whether to use cached results',
      },
      dryRun: {
        type: 'boolean',
        default: false,
        description: 'Validate query without executing',
      },
    },
    required: ['sql'],
  },
};
