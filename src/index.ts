#!/usr/bin/env node

import { getConfig } from './config.js';
import { logger } from './logger.js';
import { initializeTelemetry, shutdownTelemetry } from './telemetry.js';
import { MCPServer } from './mcp/server.js';
import { startHttpServer } from './api/index.js';

async function main() {
  try {
    const config = getConfig();

    logger.info({
      mode: config.mcpMode,
      nodeEnv: config.nodeEnv,
      version: '1.0.0',
    }, 'Starting MCP BigQuery Server');

    // Initialize telemetry
    initializeTelemetry();

    const mode = process.argv[2] || config.mcpMode;

    if (mode === 'stdio') {
      // Run as stdio MCP server (for local use with GitHub Copilot)
      logger.info('Starting in stdio mode');
      const mcpServer = new MCPServer();
      await mcpServer.runStdio();
    } else if (mode === 'http') {
      // Run as HTTP server (for remote access)
      logger.info('Starting in HTTP mode');
      await startHttpServer(config.port);
      logger.info({ port: config.port }, 'Server ready to accept connections');
    } else {
      throw new Error(`Invalid mode: ${mode}. Use 'stdio' or 'http'`);
    }

    // Graceful shutdown
    const shutdown = async (signal: string) => {
      logger.info({ signal }, 'Shutdown signal received');
      
      try {
        await shutdownTelemetry();
        logger.info('Graceful shutdown complete');
        process.exit(0);
      } catch (error) {
        logger.error({ error }, 'Error during shutdown');
        process.exit(1);
      }
    };

    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('SIGTERM', () => shutdown('SIGTERM'));

  } catch (error) {
    logger.error({ error }, 'Fatal error during startup');
    process.exit(1);
  }
}

main().catch((error) => {
  console.error('Unhandled error:', error);
  process.exit(1);
});
