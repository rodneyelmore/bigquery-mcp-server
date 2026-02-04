import { SecretClient } from '@azure/keyvault-secrets';
import { DefaultAzureCredential, ClientSecretCredential } from '@azure/identity';

import { getConfig } from '../config.js';
import { logger } from '../logger.js';

export class KeyVaultService {
  private client: SecretClient | null = null;
  private secretCache: Map<string, { value: string; expiresAt: number }> = new Map();
  private readonly CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

  constructor() {
    const config = getConfig();

    if (!config.azureKeyVaultUri) {
      logger.info('Azure Key Vault URI not configured, secrets will be loaded from environment');
      return;
    }

    try {
      const credential = config.useManagedIdentity
        ? new DefaultAzureCredential()
        : new ClientSecretCredential(
            config.azureTenantId!,
            config.azureClientId!,
            config.azureClientSecret!
          );

      this.client = new SecretClient(config.azureKeyVaultUri, credential);
      logger.info({ vaultUri: config.azureKeyVaultUri }, 'Key Vault client initialized');
    } catch (error) {
      logger.error({ error }, 'Failed to initialize Key Vault client');
      throw error;
    }
  }

  async getSecret(secretName: string, fallbackEnvVar?: string): Promise<string | undefined> {
    // Check cache first
    const cached = this.secretCache.get(secretName);
    if (cached && Date.now() < cached.expiresAt) {
      logger.debug({ secretName }, 'Secret retrieved from cache');
      return cached.value;
    }

    // Try Key Vault if configured
    if (this.client) {
      try {
        const secret = await this.client.getSecret(secretName);
        if (secret.value) {
          logger.info({ secretName }, 'Secret retrieved from Key Vault');
          // Cache the secret
          this.secretCache.set(secretName, {
            value: secret.value,
            expiresAt: Date.now() + this.CACHE_TTL_MS,
          });
          return secret.value;
        }
      } catch (error) {
        logger.warn({ secretName, error }, 'Failed to retrieve secret from Key Vault');
      }
    }

    // Fallback to environment variable
    if (fallbackEnvVar && process.env[fallbackEnvVar]) {
      logger.info({ secretName, fallbackEnvVar }, 'Using secret from environment variable');
      return process.env[fallbackEnvVar];
    }

    logger.warn({ secretName }, 'Secret not found in Key Vault or environment');
    return undefined;
  }

  async getBigQueryServiceAccount(): Promise<object | undefined> {
    const config = getConfig();
    const secretJson = await this.getSecret(config.kvSecretBqSaJson, 'GCP_SA_KEY_JSON');

    if (!secretJson) {
      return undefined;
    }

    try {
      return JSON.parse(secretJson) as object;
    } catch (error) {
      logger.error({ error }, 'Failed to parse BigQuery service account JSON');
      throw new Error('Invalid BigQuery service account JSON');
    }
  }

  async getAzureOpenAIKey(): Promise<string | undefined> {
    const config = getConfig();
    return this.getSecret(config.kvSecretAoaiKey, 'AZURE_OPENAI_API_KEY');
  }

  clearCache(): void {
    this.secretCache.clear();
    logger.info('Secret cache cleared');
  }
}

let keyVaultService: KeyVaultService | null = null;

export function getKeyVaultService(): KeyVaultService {
  if (!keyVaultService) {
    keyVaultService = new KeyVaultService();
  }
  return keyVaultService;
}
