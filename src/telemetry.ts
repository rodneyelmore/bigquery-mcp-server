import { NodeSDK } from '@opentelemetry/sdk-node';
import { getNodeAutoInstrumentations } from '@opentelemetry/auto-instrumentations-node';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { Resource } from '@opentelemetry/resources';
import { SemanticResourceAttributes } from '@opentelemetry/semantic-conventions';
import { PeriodicExportingMetricReader } from '@opentelemetry/sdk-metrics';

import { getConfig } from './config.js';
import { logger } from './logger.js';

let sdk: NodeSDK | null = null;

export function initializeTelemetry() {
  const config = getConfig();

  if (!config.enableTracing && !config.enableMetrics) {
    logger.info('Telemetry disabled');
    return;
  }

  try {
    const resource = new Resource({
      [SemanticResourceAttributes.SERVICE_NAME]: config.otelServiceName,
      [SemanticResourceAttributes.SERVICE_VERSION]: '1.0.0',
      [SemanticResourceAttributes.DEPLOYMENT_ENVIRONMENT]: config.nodeEnv,
    });

    const traceExporter = config.otelExporterOtlpEndpoint
      ? new OTLPTraceExporter({
          url: `${config.otelExporterOtlpEndpoint}/v1/traces`,
        })
      : undefined;

    sdk = new NodeSDK({
      resource,
      traceExporter: config.enableTracing ? traceExporter : undefined,
      metricReader: config.enableMetrics && config.otelExporterOtlpEndpoint
        ? new PeriodicExportingMetricReader({
            exporter: new (await import('@opentelemetry/exporter-metrics-otlp-http')).OTLPMetricExporter({
              url: `${config.otelExporterOtlpEndpoint}/v1/metrics`,
            }),
            exportIntervalMillis: 60000,
          })
        : undefined,
      instrumentations: [
        getNodeAutoInstrumentations({
          '@opentelemetry/instrumentation-fs': {
            enabled: false,
          },
        }),
      ],
    });

    sdk.start();
    logger.info('OpenTelemetry initialized');

    // Graceful shutdown
    process.on('SIGTERM', async () => {
      try {
        await sdk?.shutdown();
        logger.info('OpenTelemetry shut down');
      } catch (error) {
        logger.error({ error }, 'Error shutting down OpenTelemetry');
      }
    });
  } catch (error) {
    logger.error({ error }, 'Failed to initialize OpenTelemetry');
  }
}

export async function shutdownTelemetry() {
  if (sdk) {
    await sdk.shutdown();
    sdk = null;
  }
}
