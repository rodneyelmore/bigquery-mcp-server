import { logger } from '../../logger.js';
import { getSchemaCache } from '../../services/schemaCache.js';

export async function getBigQuerySchemaResource() {
  logger.info('Fetching BigQuery schema resource');

  try {
    const schemaCache = getSchemaCache();
    const schemas = await schemaCache.getAllowedSchemas();

    const schemaDescription = schemas
      .map((ds) => {
        const tables = ds.tables
          .map((tbl) => {
            const columns = tbl.schema.fields
              .map(
                (f) =>
                  `      - ${f.name}: ${f.type}${f.mode ? ` (${f.mode})` : ''}${
                    f.description ? ` - ${f.description}` : ''
                  }`
              )
              .join('\n');

            return `  Table: ${tbl.tableId} (${tbl.type})
    ${tbl.description ? `Description: ${tbl.description}\n    ` : ''}Columns:
${columns}`;
          })
          .join('\n\n  ');

        return `Dataset: ${ds.datasetId}
${tables}`;
      })
      .join('\n\n');

    return {
      uri: 'bigquery://schemas/approved',
      name: 'BigQuery Approved Schemas',
      description: 'Schemas for all approved BigQuery datasets, tables, and columns',
      mimeType: 'text/plain',
      text: schemaDescription,
    };
  } catch (error) {
    logger.error({ error }, 'Failed to fetch BigQuery schema resource');
    throw error;
  }
}

export const bigQuerySchemaResource = {
  uri: 'bigquery://schemas/approved',
  name: 'BigQuery Approved Schemas',
  description: 'Schemas for all approved BigQuery datasets, tables, and columns',
  mimeType: 'text/plain',
};
