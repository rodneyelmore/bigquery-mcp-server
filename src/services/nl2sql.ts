import { getConfig } from '../config.js';
import { logger } from '../logger.js';
import { getKeyVaultService } from './keyVault.js';
import { getSchemaCache, DatasetSchema } from './schemaCache.js';

export interface NL2SQLRequest {
  question: string;
  context?: Record<string, unknown>;
}

export interface NL2SQLResult {
  sql: string;
  explanation: string;
  datasetId: string;
  confidence: number;
}

const SYSTEM_PROMPT = `You are an expert BigQuery SQL generator. Your task is to convert natural language questions into safe, efficient BigQuery Standard SQL queries.

CRITICAL RULES:
1. ONLY generate SELECT queries - never INSERT, UPDATE, DELETE, CREATE, DROP, TRUNCATE, or ALTER
2. Always use fully qualified table names: \`project.dataset.table\`
3. Use SAFE functions (SAFE_CAST, SAFE_DIVIDE) to prevent errors
4. Add LIMIT clauses when not specified (default to 1000 rows)
5. Use parameterized queries with @param_name syntax when appropriate
6. Optimize for performance: use WHERE filters, avoid SELECT *, use appropriate JOINs
7. For time-based queries, default to recent data (last 90 days) unless specified
8. Use descriptive column aliases for better readability
9. Add comments explaining complex logic

SCHEMA SYNONYMS:
- "sales", "orders", "purchases" → look for order/sales tables
- "customers", "clients", "users" → look for customer/user tables
- "products", "items", "inventory" → look for product tables
- "revenue", "income" → SUM(price * quantity)
- "last quarter" → last 3 months
- "last month" → last 30 days
- "YTD" → year to date

OUTPUT FORMAT:
Return ONLY valid JSON with this structure:
{
  "sql": "SELECT ... FROM ...",
  "explanation": "This query calculates...",
  "datasetId": "dataset_name",
  "confidence": 0.95
}

Confidence should be:
- 0.9-1.0: Perfect match with available schema
- 0.7-0.89: Good match, some assumptions made
- 0.5-0.69: Partial match, significant assumptions
- <0.5: Poor match, may not answer the question
`;

export class NL2SQLService {
  private apiKey: string | null = null;

  async initialize(): Promise<void> {
    if (this.apiKey) {
      return;
    }

    const keyVault = getKeyVaultService();
    this.apiKey = (await keyVault.getAzureOpenAIKey()) || null;

    if (!this.apiKey) {
      logger.warn('Azure OpenAI API key not found - NL2SQL features will be unavailable');
    } else {
      logger.info('NL2SQL service initialized');
    }
  }

  async translateToSQL(request: NL2SQLRequest): Promise<NL2SQLResult> {
    if (!this.apiKey) {
      await this.initialize();
    }

    if (!this.apiKey) {
      throw new Error('Azure OpenAI API key not configured');
    }

    const config = getConfig();
    const schemaCache = getSchemaCache();

    // Get available schemas
    const schemas = await schemaCache.getAllowedSchemas();
    const schemaContext = this.buildSchemaContext(schemas);

    // Build the prompt
    const userPrompt = `Available schemas:
${schemaContext}

User question: ${request.question}

${request.context ? `Additional context: ${JSON.stringify(request.context, null, 2)}` : ''}

Generate the BigQuery SQL query to answer this question.`;

    try {
      logger.info({ question: request.question }, 'Translating NL to SQL');

      const response = await fetch(
        `${config.azureOpenaiEndpoint}/openai/deployments/${config.azureOpenaiDeployment}/chat/completions?api-version=${config.azureOpenaiApiVersion}`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'api-key': this.apiKey,
          },
          body: JSON.stringify({
            messages: [
              { role: 'system', content: SYSTEM_PROMPT },
              { role: 'user', content: userPrompt },
            ],
            temperature: 0.1,
            max_tokens: 1000,
            response_format: { type: 'json_object' },
          }),
        }
      );

      if (!response.ok) {
        const errorText = await response.text();
        logger.error({ status: response.status, error: errorText }, 'Azure OpenAI API error');
        throw new Error(`Azure OpenAI API error: ${response.status} ${errorText}`);
      }

      const data = (await response.json()) as {
        choices: Array<{ message: { content: string } }>;
      };
      const content = data.choices[0].message.content;

      logger.debug({ content }, 'Received LLM response');

      const result = JSON.parse(content) as NL2SQLResult;

      // Validate the result
      this.validateSQLResult(result);

      logger.info(
        {
          question: request.question,
          datasetId: result.datasetId,
          confidence: result.confidence,
        },
        'Successfully translated NL to SQL'
      );

      return result;
    } catch (error) {
      logger.error({ error, question: request.question }, 'Failed to translate NL to SQL');
      throw error;
    }
  }

  private buildSchemaContext(schemas: DatasetSchema[]): string {
    const lines: string[] = [];

    for (const schema of schemas) {
      lines.push(`\nDataset: ${schema.datasetId}`);
      for (const table of schema.tables) {
        lines.push(`  Table: ${table.tableId} (${table.type})`);
        if (table.description) {
          lines.push(`    Description: ${table.description}`);
        }
        lines.push('    Columns:');
        for (const field of table.schema.fields) {
          const modeStr = field.mode ? ` ${field.mode}` : '';
          const descStr = field.description ? ` - ${field.description}` : '';
          lines.push(`      - ${field.name}: ${field.type}${modeStr}${descStr}`);
        }
      }
    }

    return lines.join('\n');
  }

  private validateSQLResult(result: NL2SQLResult): void {
    if (!result.sql || typeof result.sql !== 'string') {
      throw new Error('Invalid SQL result: missing or invalid sql field');
    }

    if (!result.datasetId || typeof result.datasetId !== 'string') {
      throw new Error('Invalid SQL result: missing or invalid datasetId field');
    }

    if (typeof result.confidence !== 'number' || result.confidence < 0 || result.confidence > 1) {
      throw new Error('Invalid SQL result: confidence must be between 0 and 1');
    }

    // Basic SQL validation
    const sqlUpper = result.sql.toUpperCase();

    // Must start with SELECT
    if (!sqlUpper.trim().startsWith('SELECT')) {
      throw new Error('Generated SQL must start with SELECT');
    }

    // Check for dangerous keywords
    const dangerousKeywords = [
      'INSERT',
      'UPDATE',
      'DELETE',
      'DROP',
      'CREATE',
      'ALTER',
      'TRUNCATE',
      'GRANT',
      'REVOKE',
    ];

    for (const keyword of dangerousKeywords) {
      if (sqlUpper.includes(keyword)) {
        throw new Error(`Generated SQL contains forbidden keyword: ${keyword}`);
      }
    }
  }
}

let nl2sqlService: NL2SQLService | null = null;

export function getNL2SQLService(): NL2SQLService {
  if (!nl2sqlService) {
    nl2sqlService = new NL2SQLService();
  }
  return nl2sqlService;
}
