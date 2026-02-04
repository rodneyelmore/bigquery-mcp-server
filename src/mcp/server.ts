import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema,
  ListPromptsRequestSchema,
  GetPromptRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';

import { logger } from '../logger.js';
import { askBigQuery, askBigQueryTool } from './tools/ask_bigquery.js';
import { sqlQuery, sqlQueryTool } from './tools/sql_query.js';
import { getBigQuerySchemaResource, bigQuerySchemaResource } from './resources/schema.js';

export class MCPServer {
  private server: Server;

  constructor() {
    this.server = new Server(
      {
        name: 'mcp-bigquery-server',
        version: '1.0.0',
      },
      {
        capabilities: {
          tools: {},
          resources: {},
          prompts: {},
        },
      }
    );

    this.setupHandlers();
  }

  private setupHandlers() {
    // List available tools
    this.server.setRequestHandler(ListToolsRequestSchema, async () => {
      logger.debug('Listing tools');
      return {
        tools: [askBigQueryTool, sqlQueryTool],
      };
    });

    // Handle tool calls
    this.server.setRequestHandler(CallToolRequestSchema, async (request) => {
      logger.info({ tool: request.params.name }, 'Tool called');

      try {
        switch (request.params.name) {
          case 'ask_bigquery': {
            const result = await askBigQuery(request.params.arguments as never);
            return {
              content: [
                {
                  type: 'text',
                  text: JSON.stringify(result, null, 2),
                },
              ],
            };
          }

          case 'sql_query': {
            const result = await sqlQuery(request.params.arguments as never);
            return {
              content: [
                {
                  type: 'text',
                  text: JSON.stringify(result, null, 2),
                },
              ],
            };
          }

          default:
            throw new Error(`Unknown tool: ${request.params.name}`);
        }
      } catch (error) {
        logger.error({ error, tool: request.params.name }, 'Tool execution failed');
        return {
          content: [
            {
              type: 'text',
              text: `Error: ${error instanceof Error ? error.message : String(error)}`,
            },
          ],
          isError: true,
        };
      }
    });

    // List available resources
    this.server.setRequestHandler(ListResourcesRequestSchema, async () => {
      logger.debug('Listing resources');
      return {
        resources: [bigQuerySchemaResource],
      };
    });

    // Read resource
    this.server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
      logger.info({ uri: request.params.uri }, 'Reading resource');

      if (request.params.uri === 'bigquery://schemas/approved') {
        const resource = await getBigQuerySchemaResource();
        return {
          contents: [
            {
              uri: resource.uri,
              mimeType: resource.mimeType,
              text: resource.text,
            },
          ],
        };
      }

      throw new Error(`Unknown resource: ${request.params.uri}`);
    });

    // List prompts
    this.server.setRequestHandler(ListPromptsRequestSchema, async () => {
      logger.debug('Listing prompts');
      return {
        prompts: [
          {
            name: 'analyze_data',
            description: 'Analyze BigQuery data with natural language',
            arguments: [
              {
                name: 'question',
                description: 'The analysis question',
                required: true,
              },
            ],
          },
        ],
      };
    });

    // Get prompt
    this.server.setRequestHandler(GetPromptRequestSchema, async (request) => {
      logger.info({ prompt: request.params.name }, 'Getting prompt');

      if (request.params.name === 'analyze_data') {
        const question = request.params.arguments?.question as string;
        return {
          messages: [
            {
              role: 'user',
              content: {
                type: 'text',
                text: `Analyze the following question using BigQuery data: ${question}
                
Please use the ask_bigquery tool to get the data, then provide insights and visualizations if appropriate.`,
              },
            },
          ],
        };
      }

      throw new Error(`Unknown prompt: ${request.params.name}`);
    });
  }

  async runStdio() {
    logger.info('Starting MCP server in stdio mode');
    const transport = new StdioServerTransport();
    await this.server.connect(transport);
    logger.info('MCP server running in stdio mode');
  }

  getServer() {
    return this.server;
  }
}
