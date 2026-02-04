import { BigQuery, Query, QueryResultsOptions } from '@google-cloud/bigquery';
import PQueue from 'p-queue';

import { getConfig } from '../config.js';
import { logger } from '../logger.js';
import { getKeyVaultService } from './keyVault.js';

export interface QueryResult {
  rows: unknown[];
  schema: QuerySchema;
  jobId: string;
  totalRows: number;
  totalBytesProcessed: string;
  cacheHit: boolean;
  executionTimeMs: number;
}

export interface QuerySchema {
  fields: SchemaField[];
}

export interface SchemaField {
  name: string;
  type: string;
  mode?: string;
  description?: string;
}

export interface QueryOptions {
  params?: Record<string, unknown>;
  maxRows?: number;
  timeoutMs?: number;
  dryRun?: boolean;
  useQueryCache?: boolean;
}

export class BigQueryClient {
  private client: BigQuery | null = null;
  private queue: PQueue;
  private readonly MAX_CONCURRENT = 10;

  constructor() {
    this.queue = new PQueue({ concurrency: this.MAX_CONCURRENT });
  }

  async initialize(): Promise<void> {
    if (this.client) {
      return;
    }

    const config = getConfig();
    const keyVault = getKeyVaultService();

    try {
      const credentials = await keyVault.getBigQueryServiceAccount();

      const options: ConstructorParameters<typeof BigQuery>[0] = {
        projectId: config.gcpProjectId,
        location: config.gcpBqLocation,
      };

      if (credentials) {
        options.credentials = credentials;
        logger.info('Initializing BigQuery client with service account from Key Vault');
      } else if (config.gcpSaKeyJson) {
        options.credentials = JSON.parse(config.gcpSaKeyJson) as object;
        logger.info('Initializing BigQuery client with service account from environment');
      } else {
        logger.info('Initializing BigQuery client with default credentials');
      }

      if (config.gcpImpersonateSa) {
        options.impersonateServiceAccount = config.gcpImpersonateSa;
        logger.info({ serviceAccount: config.gcpImpersonateSa }, 'Using service account impersonation');
      }

      this.client = new BigQuery(options);
      logger.info({ projectId: config.gcpProjectId, location: config.gcpBqLocation }, 'BigQuery client initialized');
    } catch (error) {
      logger.error({ error }, 'Failed to initialize BigQuery client');
      throw error;
    }
  }

  async executeQuery(sql: string, options: QueryOptions = {}): Promise<QueryResult> {
    if (!this.client) {
      await this.initialize();
    }

    const config = getConfig();
    const startTime = Date.now();

    const queryOptions: Query = {
      query: sql,
      location: config.gcpBqLocation,
      useLegacySql: false,
      maximumBytesBilled: undefined, // Could be configured for cost control
      timeoutMs: options.timeoutMs ?? config.queryTimeoutMs,
      dryRun: options.dryRun ?? false,
      useQueryCache: options.useQueryCache ?? true,
    };

    // Add parameters if provided
    if (options.params) {
      queryOptions.params = options.params;
    }

    // Add max results
    if (options.maxRows) {
      queryOptions.maxResults = options.maxRows;
    }

    return this.queue.add(async () => {
      try {
        logger.info({ sql: this.sanitizeSqlForLogging(sql), params: options.params }, 'Executing BigQuery query');

        const [job] = await this.client!.createQueryJob(queryOptions);
        const jobId = job.id!;

        logger.debug({ jobId }, 'Query job created');

        const [rows] = await job.getQueryResults({
          maxResults: options.maxRows,
        } as QueryResultsOptions);

        const metadata = job.metadata;
        const stats = metadata.statistics;

        const executionTimeMs = Date.now() - startTime;

        const result: QueryResult = {
          rows,
          schema: {
            fields: (metadata.configuration?.query?.schema?.fields ?? []).map((f: { name: string; type: string; mode?: string; description?: string }) => ({
              name: f.name,
              type: f.type,
              mode: f.mode,
              description: f.description,
            })),
          },
          jobId,
          totalRows: parseInt(stats?.query?.totalBytesProcessed ?? '0', 10),
          totalBytesProcessed: stats?.query?.totalBytesProcessed ?? '0',
          cacheHit: stats?.query?.cacheHit ?? false,
          executionTimeMs,
        };

        logger.info(
          {
            jobId,
            rowCount: rows.length,
            bytesProcessed: result.totalBytesProcessed,
            cacheHit: result.cacheHit,
            executionTimeMs,
          },
          'Query executed successfully'
        );

        return result;
      } catch (error) {
        logger.error({ error, sql: this.sanitizeSqlForLogging(sql) }, 'Query execution failed');
        throw error;
      }
    }) as Promise<QueryResult>;
  }

  async getDatasets(): Promise<string[]> {
    if (!this.client) {
      await this.initialize();
    }

    try {
      const [datasets] = await this.client!.getDatasets();
      return datasets.map((d) => d.id!);
    } catch (error) {
      logger.error({ error }, 'Failed to list datasets');
      throw error;
    }
  }

  async getDatasetMetadata(datasetId: string) {
    if (!this.client) {
      await this.initialize();
    }

    try {
      const dataset = this.client!.dataset(datasetId);
      const [metadata] = await dataset.getMetadata();
      return metadata;
    } catch (error) {
      logger.error({ error, datasetId }, 'Failed to get dataset metadata');
      throw error;
    }
  }

  async getTables(datasetId: string): Promise<string[]> {
    if (!this.client) {
      await this.initialize();
    }

    try {
      const dataset = this.client!.dataset(datasetId);
      const [tables] = await dataset.getTables();
      return tables.map((t) => t.id!);
    } catch (error) {
      logger.error({ error, datasetId }, 'Failed to list tables');
      throw error;
    }
  }

  async getTableSchema(datasetId: string, tableId: string): Promise<QuerySchema> {
    if (!this.client) {
      await this.initialize();
    }

    try {
      const table = this.client!.dataset(datasetId).table(tableId);
      const [metadata] = await table.getMetadata();

      return {
        fields: (metadata.schema?.fields ?? []).map((f: { name: string; type: string; mode?: string; description?: string }) => ({
          name: f.name,
          type: f.type,
          mode: f.mode,
          description: f.description,
        })),
      };
    } catch (error) {
      logger.error({ error, datasetId, tableId }, 'Failed to get table schema');
      throw error;
    }
  }

  private sanitizeSqlForLogging(sql: string): string {
    // Truncate long queries for logging
    const maxLength = 500;
    if (sql.length > maxLength) {
      return sql.substring(0, maxLength) + '... [truncated]';
    }
    return sql;
  }

  async close(): Promise<void> {
    await this.queue.onIdle();
    this.client = null;
    logger.info('BigQuery client closed');
  }
}

let bigQueryClient: BigQueryClient | null = null;

export function getBigQueryClient(): BigQueryClient {
  if (!bigQueryClient) {
    bigQueryClient = new BigQueryClient();
  }
  return bigQueryClient;
}
