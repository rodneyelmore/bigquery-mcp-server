import { z } from 'zod';
import dotenv from 'dotenv';

// Load environment variables
dotenv.config();

const configSchema = z.object({
  // Environment
  nodeEnv: z.enum(['development', 'production', 'test']).default('development'),
  port: z.coerce.number().default(3000),
  logLevel: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  mcpMode: z.enum(['stdio', 'http']).default('http'),

  // BigQuery
  gcpProjectId: z.string().min(1),
  gcpBqLocation: z.string().default('US'),
  gcpSaKeyJson: z.string().optional(),
  gcpImpersonateSa: z.string().optional(),

  // BigQuery Limits
  allowedDatasets: z.string().transform((val) => val.split(',').map((d) => d.trim())),
  maxRowsDefault: z.coerce.number().default(10000),
  maxRowsAbsolute: z.coerce.number().default(100000),
  queryTimeoutMs: z.coerce.number().default(30000),
  cacheTtlSec: z.coerce.number().default(3600),

  // Azure Key Vault
  azureKeyVaultUri: z.string().optional(),
  useManagedIdentity: z.coerce.boolean().default(false),
  azureClientId: z.string().optional(),
  azureTenantId: z.string().optional(),
  azureClientSecret: z.string().optional(),

  // Key Vault Secret Names
  kvSecretBqSaJson: z.string().default('bigquery-service-account'),
  kvSecretAoaiKey: z.string().default('azure-openai-key'),

  // Azure OpenAI
  azureOpenaiEndpoint: z.string().url(),
  azureOpenaiApiKey: z.string().optional(),
  azureOpenaiDeployment: z.string().default('gpt-4o-mini'),
  azureOpenaiApiVersion: z.string().default('2024-02-15-preview'),

  // Authentication
  jwtIssuer: z.string().url(),
  jwtAudience: z.string(),
  jwksUri: z.string().url(),

  // Rate Limiting
  rateLimitWindowMs: z.coerce.number().default(60000),
  rateLimitMaxRequests: z.coerce.number().default(100),

  // Redis
  redisUrl: z.string().optional(),
  redisPassword: z.string().optional(),

  // OpenTelemetry
  otelExporterOtlpEndpoint: z.string().url().optional(),
  otelServiceName: z.string().default('mcp-bigquery-server'),
  enableTracing: z.coerce.boolean().default(true),
  enableMetrics: z.coerce.boolean().default(true),

  // Security
  allowedOrigins: z.string().transform((val) => val.split(',').map((o) => o.trim())),
  enableCors: z.coerce.boolean().default(true),
  helmetCsp: z.string().default("default-src 'self'"),
});

export type Config = z.infer<typeof configSchema>;

let cachedConfig: Config | null = null;

export function getConfig(): Config {
  if (cachedConfig) {
    return cachedConfig;
  }

  const rawConfig = {
    nodeEnv: process.env.NODE_ENV,
    port: process.env.PORT,
    logLevel: process.env.LOG_LEVEL,
    mcpMode: process.env.MCP_MODE,

    gcpProjectId: process.env.GCP_PROJECT_ID,
    gcpBqLocation: process.env.GCP_BQ_LOCATION,
    gcpSaKeyJson: process.env.GCP_SA_KEY_JSON,
    gcpImpersonateSa: process.env.GCP_IMPERSONATE_SA,

    allowedDatasets: process.env.ALLOWED_DATASETS,
    maxRowsDefault: process.env.MAX_ROWS_DEFAULT,
    maxRowsAbsolute: process.env.MAX_ROWS_ABSOLUTE,
    queryTimeoutMs: process.env.QUERY_TIMEOUT_MS,
    cacheTtlSec: process.env.CACHE_TTL_SEC,

    azureKeyVaultUri: process.env.AZURE_KEY_VAULT_URI,
    useManagedIdentity: process.env.USE_MANAGED_IDENTITY,
    azureClientId: process.env.AZURE_CLIENT_ID,
    azureTenantId: process.env.AZURE_TENANT_ID,
    azureClientSecret: process.env.AZURE_CLIENT_SECRET,

    kvSecretBqSaJson: process.env.KV_SECRET_BQ_SA_JSON,
    kvSecretAoaiKey: process.env.KV_SECRET_AOAI_KEY,

    azureOpenaiEndpoint: process.env.AZURE_OPENAI_ENDPOINT,
    azureOpenaiApiKey: process.env.AZURE_OPENAI_API_KEY,
    azureOpenaiDeployment: process.env.AZURE_OPENAI_DEPLOYMENT,
    azureOpenaiApiVersion: process.env.AZURE_OPENAI_API_VERSION,

    jwtIssuer: process.env.JWT_ISSUER,
    jwtAudience: process.env.JWT_AUDIENCE,
    jwksUri: process.env.JWKS_URI,

    rateLimitWindowMs: process.env.RATE_LIMIT_WINDOW_MS,
    rateLimitMaxRequests: process.env.RATE_LIMIT_MAX_REQUESTS,

    redisUrl: process.env.REDIS_URL,
    redisPassword: process.env.REDIS_PASSWORD,

    otelExporterOtlpEndpoint: process.env.OTEL_EXPORTER_OTLP_ENDPOINT,
    otelServiceName: process.env.OTEL_SERVICE_NAME,
    enableTracing: process.env.ENABLE_TRACING,
    enableMetrics: process.env.ENABLE_METRICS,

    allowedOrigins: process.env.ALLOWED_ORIGINS,
    enableCors: process.env.ENABLE_CORS,
    helmetCsp: process.env.HELMET_CSP,
  };

  cachedConfig = configSchema.parse(rawConfig);
  return cachedConfig;
}

export function resetConfig(): void {
  cachedConfig = null;
}
