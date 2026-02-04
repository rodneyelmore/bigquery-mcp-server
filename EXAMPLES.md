# Usage Examples

## Example 1: Natural Language Queries

### Question: Monthly Sales Trends

```bash
curl -X POST https://your-server.azurecontainerapps.io/api/query \
  -H "Authorization: Bearer $JWT_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "question": "What were the monthly sales totals and order counts for the last 12 months?",
    "maxRows": 12
  }'
```

**Generated SQL**:
```sql
SELECT 
  FORMAT_TIMESTAMP('%Y-%m', order_date) as month,
  COUNT(*) as order_count,
  SUM(amount) as total_sales
FROM `my-project.sales.orders`
WHERE order_date >= DATE_SUB(CURRENT_DATE(), INTERVAL 12 MONTH)
GROUP BY month
ORDER BY month DESC
LIMIT 12
```

**Response**:
```json
{
  "success": true,
  "data": {
    "sql": "SELECT FORMAT_TIMESTAMP('%Y-%m', order_date) as month...",
    "explanation": "This query aggregates orders by month for the last 12 months, calculating total count and sales amount.",
    "confidence": 0.95,
    "rows": [
      {"month": "2024-01", "order_count": 1523, "total_sales": 234567.89},
      {"month": "2023-12", "order_count": 1821, "total_sales": 289123.45}
    ],
    "metadata": {
      "rowCount": 12,
      "bytesProcessed": "1048576",
      "executionTimeMs": 1234
    }
  }
}
```

### Question: Top Customers by Region

```bash
curl -X POST https://your-server.azurecontainerapps.io/api/query \
  -H "Authorization: Bearer $JWT_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "question": "Who are the top 10 customers by total revenue in each region?",
    "maxRows": 100
  }'
```

## Example 2: Direct SQL Queries

### Parameterized Time Range Query

```bash
curl -X POST https://your-server.azurecontainerapps.io/api/sql \
  -H "Authorization: Bearer $JWT_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "sql": "SELECT region, product_category, SUM(quantity) as total_quantity, SUM(revenue) as total_revenue FROM `my-project.sales.order_items` WHERE order_date BETWEEN @start_date AND @end_date GROUP BY region, product_category ORDER BY total_revenue DESC LIMIT 50",
    "params": {
      "start_date": "2024-01-01",
      "end_date": "2024-03-31"
    },
    "maxRows": 50
  }'
```

### Dry Run (Validation Only)

```bash
curl -X POST https://your-server.azurecontainerapps.io/api/sql \
  -H "Authorization: Bearer $JWT_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "sql": "SELECT * FROM `my-project.sales.large_table` WHERE date > @min_date",
    "params": {"min_date": "2024-01-01"},
    "dryRun": true
  }'
```

**Response**:
```json
{
  "success": true,
  "data": {
    "rows": [],
    "schema": {
      "fields": [
        {"name": "id", "type": "INTEGER"},
        {"name": "date", "type": "DATE"}
      ]
    },
    "metadata": {
      "rowCount": 0,
      "bytesProcessed": "0",
      "executionTimeMs": 123
    },
    "validation": {
      "errors": [],
      "warnings": ["No LIMIT clause found"]
    },
    "dryRun": true
  }
}
```

## Example 3: CSV Export

### Download Results as CSV

```bash
curl -X POST https://your-server.azurecontainerapps.io/api/query.csv \
  -H "Authorization: Bearer $JWT_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "question": "Export all customer orders from last quarter with customer details",
    "maxRows": 10000
  }' \
  --output customer_orders_q1.csv
```

### Use in Power BI

1. Get Data → Web
2. URL: `https://your-server.azurecontainerapps.io/api/query.csv`
3. Method: POST
4. Headers:
   ```
   Authorization: Bearer YOUR_TOKEN
   Content-Type: application/json
   ```
5. Body:
   ```json
   {
     "question": "Monthly revenue by product category for last 12 months",
     "maxRows": 1000
   }
   ```

## Example 4: GitHub Copilot Integration

### Configure MCP Server

Add to `~/.config/Code/User/globalStorage/github.copilot-chat/mcp.json`:

```json
{
  "mcpServers": {
    "bigquery": {
      "command": "node",
      "args": ["/absolute/path/to/mcp-bigquery-server/dist/index.js", "stdio"],
      "env": {
        "NODE_ENV": "production",
        "LOG_LEVEL": "info",
        "GCP_PROJECT_ID": "my-project",
        "GCP_SA_KEY_JSON": "{\"type\":\"service_account\",...}",
        "ALLOWED_DATASETS": "sales,marketing,analytics",
        "AZURE_OPENAI_ENDPOINT": "https://myopenai.openai.azure.com/",
        "AZURE_OPENAI_API_KEY": "sk-...",
        "AZURE_OPENAI_DEPLOYMENT": "gpt-4o-mini"
      }
    }
  }
}
```

### Use in Copilot Chat

```
@workspace Using the BigQuery MCP server, answer these questions:

1. What were our top 5 products by revenue last month?
2. Show me customer growth trends by region over the last year
3. Which product categories have declining sales?
```

Copilot will use the `ask_bigquery` tool to query BigQuery and provide insights.

## Example 5: Error Handling

### SQL Injection Attempt (Blocked)

```bash
curl -X POST https://your-server.azurecontainerapps.io/api/sql \
  -H "Authorization: Bearer $JWT_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "sql": "SELECT * FROM users; DROP TABLE users;--"
  }'
```

**Response** (400):
```json
{
  "success": false,
  "error": "SQL validation failed: Multiple statements detected - only single SELECT queries allowed, Forbidden keyword detected: DROP"
}
```

### Unauthorized Dataset Access

```bash
curl -X POST https://your-server.azurecontainerapps.io/api/sql \
  -H "Authorization: Bearer $JWT_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "sql": "SELECT * FROM `my-project.forbidden_dataset.table`"
  }'
```

**Response** (403):
```json
{
  "success": false,
  "error": "Access to dataset denied"
}
```

### Rate Limit Exceeded

After 100 requests in 1 minute:

**Response** (429):
```json
{
  "error": "Too many requests",
  "retryAfter": "60"
}
```

## Example 6: MCP Inspector Testing

### Install MCP Inspector

```bash
npx @modelcontextprotocol/inspector
```

### Test Stdio Server

```bash
npx @modelcontextprotocol/inspector node dist/index.js stdio
```

This opens a web UI where you can:
- View available tools (ask_bigquery, sql_query)
- View available resources (bigquery_schema)
- Test tool calls with different inputs
- See request/response traces

### Example Tool Call in Inspector

**Tool**: `ask_bigquery`

**Input**:
```json
{
  "question": "What are the top 10 orders by value?",
  "maxRows": 10
}
```

View the generated SQL, execution time, and results in the inspector UI.

## Example 7: Programmatic Usage (TypeScript)

### Node.js Client

```typescript
import fetch from 'node-fetch';

const API_URL = 'https://your-server.azurecontainerapps.io';
const JWT_TOKEN = process.env.JWT_TOKEN;

async function askQuestion(question: string) {
  const response = await fetch(`${API_URL}/api/query`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${JWT_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ question }),
  });

  if (!response.ok) {
    throw new Error(`Query failed: ${response.statusText}`);
  }

  return response.json();
}

// Usage
const result = await askQuestion('What were sales last quarter?');
console.log('SQL:', result.data.sql);
console.log('Rows:', result.data.rows);
```

### Python Client

```python
import requests
import os

API_URL = 'https://your-server.azurecontainerapps.io'
JWT_TOKEN = os.environ['JWT_TOKEN']

def ask_question(question: str):
    response = requests.post(
        f'{API_URL}/api/query',
        headers={
            'Authorization': f'Bearer {JWT_TOKEN}',
            'Content-Type': 'application/json',
        },
        json={'question': question}
    )
    response.raise_for_status()
    return response.json()

# Usage
result = ask_question('What were sales last quarter?')
print('SQL:', result['data']['sql'])
print('Rows:', result['data']['rows'])
```

## Example 8: Monitoring & Observability

### View Logs

```bash
# Azure Container Apps
az containerapp logs show \
  --name mcp-bigquery-server-prod \
  --resource-group rg-mcp-bigquery \
  --follow

# Filter for errors
az containerapp logs show \
  --name mcp-bigquery-server-prod \
  --resource-group rg-mcp-bigquery \
  | grep "ERROR"
```

### Check Health

```bash
curl https://your-server.azurecontainerapps.io/healthz
curl https://your-server.azurecontainerapps.io/readyz
```

### View Metrics (Azure Monitor)

```bash
az monitor metrics list \
  --resource /subscriptions/.../containerApps/mcp-bigquery-server-prod \
  --metric Requests \
  --start-time 2024-01-01T00:00:00Z \
  --end-time 2024-01-31T23:59:59Z
```

## Example 9: Load Testing

### Run k6 Load Test

```bash
# Set environment variables
export BASE_URL=https://your-server.azurecontainerapps.io
export JWT_TOKEN=your-test-token

# Run load test
npm run loadtest

# Or directly
k6 run loadtest/query-load.js
```

### Custom Scenario

```javascript
import http from 'k6/http';

export const options = {
  vus: 50,
  duration: '5m',
};

export default function() {
  http.post(
    `${__ENV.BASE_URL}/api/query`,
    JSON.stringify({
      question: 'What are today\'s top orders?',
      useCache: true,
    }),
    {
      headers: {
        'Authorization': `Bearer ${__ENV.JWT_TOKEN}`,
        'Content-Type': 'application/json',
      },
    }
  );
}
```

## Example 10: Advanced Scenarios

### Multi-Dataset Join (if allowed)

```bash
curl -X POST https://your-server.azurecontainerapps.io/api/query \
  -H "Authorization: Bearer $JWT_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "question": "Join orders with customer demographics to show average order value by age group and region"
  }'
```

### Aggregation with Filters

```bash
curl -X POST https://your-server.azurecontainerapps.io/api/sql \
  -H "Authorization: Bearer $JWT_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "sql": "SELECT region, product_category, COUNT(DISTINCT customer_id) as unique_customers, SUM(amount) as total_revenue, AVG(amount) as avg_order_value FROM `project.sales.orders` WHERE order_date >= @start_date AND region IN UNNEST(@regions) GROUP BY region, product_category HAVING total_revenue > @min_revenue ORDER BY total_revenue DESC LIMIT 100",
    "params": {
      "start_date": "2024-01-01",
      "regions": ["US-West", "US-East", "EU"],
      "min_revenue": 10000
    }
  }'
```

### Window Functions

```bash
curl -X POST https://your-server.azurecontainerapps.io/api/sql \
  -H "Authorization: Bearer $JWT_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "sql": "SELECT customer_id, order_date, amount, SUM(amount) OVER (PARTITION BY customer_id ORDER BY order_date ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) as cumulative_spend FROM `project.sales.orders` WHERE customer_id = @customer_id ORDER BY order_date LIMIT 100",
    "params": {
      "customer_id": "CUST-12345"
    }
  }'
```
