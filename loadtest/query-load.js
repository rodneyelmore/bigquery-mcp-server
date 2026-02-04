import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate, Trend } from 'k6/metrics';

// Custom metrics
const errorRate = new Rate('errors');
const queryDuration = new Trend('query_duration');

// Test configuration
export const options = {
  stages: [
    { duration: '2m', target: 100 }, // Ramp up to 100 users
    { duration: '5m', target: 100 }, // Stay at 100 users
    { duration: '2m', target: 200 }, // Ramp up to 200 users
    { duration: '5m', target: 200 }, // Stay at 200 users
    { duration: '2m', target: 0 },   // Ramp down to 0 users
  ],
  thresholds: {
    http_req_duration: ['p(95)<2000'], // 95% of requests should be below 2s
    errors: ['rate<0.05'],              // Error rate should be below 5%
  },
};

// Base URL - replace with your server URL
const BASE_URL = __ENV.BASE_URL || 'http://localhost:3000';

// Test JWT token - replace with valid token
const TOKEN = __ENV.JWT_TOKEN || 'your-test-token';

export default function () {
  // Test 1: Natural language query
  const nlPayload = JSON.stringify({
    question: 'What are the top 10 orders by amount?',
    maxRows: 10,
    useCache: true,
  });

  const nlParams = {
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${TOKEN}`,
    },
  };

  const nlResponse = http.post(`${BASE_URL}/api/query`, nlPayload, nlParams);

  check(nlResponse, {
    'NL query status is 200': (r) => r.status === 200,
    'NL query has data': (r) => {
      const body = JSON.parse(r.body);
      return body.success === true && body.data !== undefined;
    },
  });

  errorRate.add(nlResponse.status !== 200);
  queryDuration.add(nlResponse.timings.duration);

  sleep(1);

  // Test 2: Direct SQL query
  const sqlPayload = JSON.stringify({
    sql: 'SELECT COUNT(*) as total FROM `project.dataset.table` LIMIT 1',
    useCache: true,
  });

  const sqlParams = {
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${TOKEN}`,
    },
  };

  const sqlResponse = http.post(`${BASE_URL}/api/sql`, sqlPayload, sqlParams);

  check(sqlResponse, {
    'SQL query status is 200': (r) => r.status === 200,
    'SQL query has data': (r) => {
      const body = JSON.parse(r.body);
      return body.success === true && body.data !== undefined;
    },
  });

  errorRate.add(sqlResponse.status !== 200);
  queryDuration.add(sqlResponse.timings.duration);

  sleep(1);

  // Test 3: Health check
  const healthResponse = http.get(`${BASE_URL}/healthz`);

  check(healthResponse, {
    'Health check status is 200': (r) => r.status === 200,
    'Health check is healthy': (r) => {
      const body = JSON.parse(r.body);
      return body.status === 'healthy';
    },
  });

  sleep(1);
}

export function handleSummary(data) {
  return {
    'loadtest/summary.json': JSON.stringify(data, null, 2),
    stdout: textSummary(data, { indent: ' ', enableColors: true }),
  };
}

function textSummary(data, options) {
  const indent = options.indent || '';
  const lines = [];

  lines.push(`${indent}Test Summary:`);
  lines.push(`${indent}  Duration: ${data.state.testRunDurationMs}ms`);
  lines.push(`${indent}  Scenarios: ${Object.keys(data.metrics).length}`);
  
  // HTTP metrics
  if (data.metrics.http_req_duration) {
    lines.push(`${indent}  HTTP Request Duration:`);
    lines.push(`${indent}    avg: ${data.metrics.http_req_duration.values.avg.toFixed(2)}ms`);
    lines.push(`${indent}    p95: ${data.metrics.http_req_duration.values['p(95)'].toFixed(2)}ms`);
    lines.push(`${indent}    p99: ${data.metrics.http_req_duration.values['p(99)'].toFixed(2)}ms`);
  }

  // Error rate
  if (data.metrics.errors) {
    const errorPct = (data.metrics.errors.values.rate * 100).toFixed(2);
    lines.push(`${indent}  Error Rate: ${errorPct}%`);
  }

  // Request rate
  if (data.metrics.http_reqs) {
    const rps = data.metrics.http_reqs.values.rate.toFixed(2);
    lines.push(`${indent}  Requests/sec: ${rps}`);
  }

  return lines.join('\n');
}
