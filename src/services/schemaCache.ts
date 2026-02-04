import { getConfig } from '../config.js';
import { logger } from '../logger.js';
import { getBigQueryClient, QuerySchema } from './bigqueryClient.js';

export interface DatasetSchema {
  datasetId: string;
  tables: TableSchema[];
  lastRefreshed: number;
}

export interface TableSchema {
  tableId: string;
  type: 'TABLE' | 'VIEW';
  schema: QuerySchema;
  description?: string;
  rowCount?: number;
}

export class SchemaCache {
  private cache: Map<string, DatasetSchema> = new Map();
  private refreshPromises: Map<string, Promise<DatasetSchema>> = new Map();

  constructor(private readonly ttlMs: number) {}

  async getDatasetSchema(datasetId: string): Promise<DatasetSchema | null> {
    const cached = this.cache.get(datasetId);

    if (cached && Date.now() - cached.lastRefreshed < this.ttlMs) {
      logger.debug({ datasetId }, 'Schema retrieved from cache');
      return cached;
    }

    // Check if refresh is already in progress
    const refreshPromise = this.refreshPromises.get(datasetId);
    if (refreshPromise) {
      logger.debug({ datasetId }, 'Waiting for in-progress schema refresh');
      return refreshPromise;
    }

    // Start refresh
    const promise = this.refreshDatasetSchema(datasetId);
    this.refreshPromises.set(datasetId, promise);

    try {
      const result = await promise;
      return result;
    } finally {
      this.refreshPromises.delete(datasetId);
    }
  }

  private async refreshDatasetSchema(datasetId: string): Promise<DatasetSchema> {
    logger.info({ datasetId }, 'Refreshing dataset schema');
    const client = getBigQueryClient();

    try {
      const tables = await client.getTables(datasetId);
      const tableSchemas: TableSchema[] = [];

      for (const tableId of tables) {
        try {
          const schema = await client.getTableSchema(datasetId, tableId);
          tableSchemas.push({
            tableId,
            type: 'TABLE', // Could be enhanced to detect views
            schema,
          });
        } catch (error) {
          logger.warn({ error, datasetId, tableId }, 'Failed to get table schema, skipping');
        }
      }

      const datasetSchema: DatasetSchema = {
        datasetId,
        tables: tableSchemas,
        lastRefreshed: Date.now(),
      };

      this.cache.set(datasetId, datasetSchema);
      logger.info({ datasetId, tableCount: tableSchemas.length }, 'Dataset schema refreshed');

      return datasetSchema;
    } catch (error) {
      logger.error({ error, datasetId }, 'Failed to refresh dataset schema');
      throw error;
    }
  }

  async getAllowedSchemas(): Promise<DatasetSchema[]> {
    const config = getConfig();
    const schemas: DatasetSchema[] = [];

    for (const datasetId of config.allowedDatasets) {
      try {
        const schema = await this.getDatasetSchema(datasetId);
        if (schema) {
          schemas.push(schema);
        }
      } catch (error) {
        logger.error({ error, datasetId }, 'Failed to load allowed dataset schema');
      }
    }

    return schemas;
  }

  async warmCache(): Promise<void> {
    logger.info('Warming schema cache');
    await this.getAllowedSchemas();
    logger.info('Schema cache warmed');
  }

  clearCache(): void {
    this.cache.clear();
    logger.info('Schema cache cleared');
  }

  getCacheStats() {
    return {
      size: this.cache.size,
      datasets: Array.from(this.cache.keys()),
      lastRefreshed: Object.fromEntries(
        Array.from(this.cache.entries()).map(([k, v]) => [k, new Date(v.lastRefreshed).toISOString()])
      ),
    };
  }
}

let schemaCache: SchemaCache | null = null;

export function getSchemaCache(): SchemaCache {
  if (!schemaCache) {
    const config = getConfig();
    schemaCache = new SchemaCache(config.cacheTtlSec * 1000);
  }
  return schemaCache;
}
