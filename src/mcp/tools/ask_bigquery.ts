import { z } from 'zod';

import { getConfig } from '../../config.js';
import { logger } from '../../logger.js';
import { getBigQueryClient } from '../../services/bigqueryClient.js';
import { getNL2SQLService } from '../../services/nl2sql.js';
import { getQueryCache } from '../../services/queryCache.js';
import { getSQLValidator } from '../../services/sqlValidator.js';

const inputSchema = z.object({
  question: z.string().min(1).describe('Natural language question to answer with BigQuery data'),
  params: z.record(z.unknown()).optional().describe('Optional parameters for query parameterization'),
  format: z.enum(['json', 'csv']).default('json').describe('Output format'),
  maxRows: z.number().optional().describe('Maximum rows to return (defaults to configured limit)'),
  useCache: z.boolean().default(true).describe('Whether to use cached results if available'),
});

export type AskBigQueryInput = z.infer<typeof inputSchema>;

export interface AskBigQueryResult {
  sql: string;
  explanation: string;
  datasetId: string;
  confidence: number;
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
}

export async function askBigQuery(input: AskBigQueryInput): Promise<AskBigQueryResult> {
  const config = getConfig();
  const validator = getSQLValidator();
  const nl2sql = getNL2SQLService();
  const client = getBigQueryClient();
  const queryCache = getQueryCache();

  logger.info({ question: input.question }, 'Processing ask_bigquery request');

  try {
    // Step 1: Translate natural language to SQL
    const translation = await nl2sql.translateToSQL({
      question: input.question,
      context: input.params,
    });

    logger.info(
      { sql: translation.sql, confidence: translation.confidence },
      'NL to SQL translation complete'
    );

    // Step 2: Validate the generated SQL
    const validation = validator.validate(translation.sql);

    if (!validation.isValid) {
      logger.error({ errors: validation.errors }, 'Generated SQL validation failed');
      throw new Error(`SQL validation failed: ${validation.errors.join(', ')}`);
    }

    if (validation.warnings.length > 0) {
      logger.warn({ warnings: validation.warnings }, 'SQL validation warnings');
    }

    // Step 3: Enforce row limit
    const maxRows = Math.min(
      input.maxRows ?? config.maxRowsDefault,
      config.maxRowsAbsolute
    );
    const safeSql = validator.enforceRowLimit(translation.sql, maxRows);

    // Step 4: Sanitize parameters
    const safeParams = input.params ? validator.sanitizeParameters(input.params) : undefined;

    // Step 5: Check cache if enabled
    let fromQueryCache = false;
    if (input.useCache) {
      const cacheKey = queryCache.generateKey(safeSql, safeParams);
      const cached = await queryCache.get(cacheKey);

      if (cached) {
        logger.info('Returning cached query result');
        return {
          sql: safeSql,
          explanation: translation.explanation,
          datasetId: translation.datasetId,
          confidence: translation.confidence,
          rows: cached.rows,
          schema: cached.schema,
          metadata: {
            rowCount: cached.rows.length,
            bytesProcessed: cached.totalBytesProcessed,
            cacheHit: cached.cacheHit,
            executionTimeMs: cached.executionTimeMs,
            fromQueryCache: true,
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
      sql: safeSql,
      explanation: translation.explanation,
      datasetId: translation.datasetId,
      confidence: translation.confidence,
      rows: result.rows,
      schema: result.schema,
      metadata: {
        rowCount: result.rows.length,
        bytesProcessed: result.totalBytesProcessed,
        cacheHit: result.cacheHit,
        executionTimeMs: result.executionTimeMs,
        fromQueryCache,
      },
    };
  } catch (error) {
    logger.error({ error, question: input.question }, 'ask_bigquery failed');
    throw error;
  }
}

export const askBigQueryTool = {
  name: 'ask_bigquery',
  description: `Ask a natural language question and get results from BigQuery.
  
This tool:
1. Translates your question to SQL using AI
2. Validates the SQL for safety (read-only, allowed datasets)
3. Executes against approved BigQuery datasets
4. Returns structured results with metadata

Examples:
- "What were total sales by region last quarter?"
- "Show me the top 10 customers by revenue this year"
- "How many orders were placed in the last 30 days?"`,
  inputSchema: {
    type: 'object',
    properties: {
      question: {
        type: 'string',
        description: 'Natural language question to answer with BigQuery data',
      },
      params: {
        type: 'object',
        description: 'Optional parameters for query parameterization',
      },
      format: {
        type: 'string',
        enum: ['json', 'csv'],
        default: 'json',
        description: 'Output format',
      },
      maxRows: {
        type: 'number',
        description: 'Maximum rows to return (defaults to configured limit)',
      },
      useCache: {
        type: 'boolean',
        default: true,
        description: 'Whether to use cached results if available',
      },
    },
    required: ['question'],
  },
};
