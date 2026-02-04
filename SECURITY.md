# Security Policy

## Threat Model

### Assets

- **BigQuery data**: Customer/business data in approved datasets
- **Credentials**: Service account keys, API keys, JWT tokens
- **Query metadata**: SQL queries, parameters, user identity
- **Infrastructure**: Azure Container Apps, Key Vault, Redis

### Threat Actors

- **External attackers**: Attempting SQL injection, credential theft, DDoS
- **Malicious insiders**: Attempting unauthorized data access
- **Compromised accounts**: Stolen JWT tokens, leaked credentials

### Attack Vectors

1. **SQL Injection**: Malformed queries or parameters
2. **Data Exfiltration**: Accessing non-allowed datasets or excessive rows
3. **Credential Theft**: Intercepting API keys or tokens
4. **Denial of Service**: Resource exhaustion via expensive queries
5. **Privilege Escalation**: Bypassing RBAC controls

## Security Controls

### Input Validation

✅ **SQL Injection Prevention**
- All queries validated before execution
- Parameterized queries only (no string concatenation)
- Forbidden keywords blocked (INSERT, UPDATE, DELETE, DROP, etc.)
- Parameter sanitization (no objects, suspicious names rejected)

✅ **Request Validation**
- Zod schemas for all API endpoints
- Content-Type enforcement
- Request size limits (10MB max)
- Rate limiting per user/IP

### Access Control

✅ **Authentication**
- JWT bearer tokens (RS256)
- Azure Entra ID / API Management compatible
- Token validation via JWKS
- Automatic token expiration

✅ **Authorization (RBAC)**
- **Viewer**: Read-only SQL queries
- **Analyst**: Natural language queries + SQL
- **Admin**: Cache management, schema refresh

✅ **Dataset Access Control**
- Whitelist-only dataset access
- Per-dataset role mapping
- Cross-dataset joins blocked unless explicitly allowed

### Query Safety

✅ **Read-Only Enforcement**
- Only SELECT queries allowed
- DDL/DML operations rejected (CREATE, DROP, INSERT, UPDATE, DELETE, TRUNCATE, etc.)
- Schema-modifying functions blocked

✅ **Resource Limits**
- Row limit enforcement (default: 10,000, max: 100,000)
- Query timeout (default: 30s)
- Concurrent query limits (10 per instance)
- Rate limiting (100 req/min per user)

✅ **Data Minimization**
- LIMIT clauses auto-added when missing
- Pagination support for large results
- Column selection encouraged (vs SELECT *)

### Secrets Management

✅ **Storage**
- Azure Key Vault for production secrets
- Managed Identity (no credentials in container)
- Environment variables for local dev only
- Never commit secrets to git

✅ **Access**
- Least privilege Key Vault access policies
- Secret caching with 5-minute TTL
- Automatic secret rotation support

✅ **Logging**
- PII/credentials redacted from logs
- Authorization headers removed
- Query parameters sanitized before logging

### Network Security

✅ **HTTPS Only**
- TLS 1.2+ required
- HSTS headers (max-age: 1 year)
- Certificate validation enforced

✅ **CORS**
- Configurable allowed origins
- Credentials flag controlled
- Preflight validation

✅ **Headers**
- Content Security Policy (CSP)
- X-Content-Type-Options: nosniff
- X-Frame-Options: DENY
- X-XSS-Protection: 1; mode=block

### Audit & Monitoring

✅ **Logging**
- Structured logs (JSON)
- Request/response logging
- Query execution audit trail:
  - User identity (sub/oid)
  - Query hash (not full SQL)
  - Dataset accessed
  - Row count, bytes processed
  - Execution time
  - Decision trail (NL→SQL confidence)

✅ **Alerting**
- Failed authentication attempts
- Rate limit violations
- SQL validation failures
- Abnormal query patterns
- Service health degradation

✅ **Tracing**
- OpenTelemetry distributed tracing
- Request correlation IDs
- End-to-end latency tracking

## Vulnerability Management

### Reporting

**Do not open public issues for security vulnerabilities.**

Report security issues privately:
- Email: security@yourorg.com
- Include: description, reproduction steps, impact assessment

Expected response time: 48 hours

### Disclosure Policy

- We will confirm receipt within 48 hours
- We will provide a fix timeline within 5 business days
- We will notify you when the fix is deployed
- We will publish a security advisory after patching

### Supported Versions

| Version | Supported          |
|---------|--------------------|
| 1.x     | ✅ Yes             |
| < 1.0   | ❌ No              |

## Compliance

### Data Protection

✅ **GDPR Considerations**
- Data minimization (row limits)
- Purpose limitation (approved datasets only)
- Audit logs for data access
- Right to deletion support (via BigQuery)

✅ **Data Retention**
- Query cache: TTL-based (default: 1 hour)
- Logs: 30 days (configurable)
- No persistent query storage

### Industry Standards

- **OWASP Top 10**: Mitigations implemented
- **CIS Benchmarks**: Container security hardened
- **NIST CSF**: Identify, Protect, Detect, Respond, Recover

## Configuration Hardening

### Production Checklist

- [ ] Enable Azure Key Vault (no env secrets)
- [ ] Use Managed Identity (no service principal)
- [ ] Enable HTTPS only (no HTTP)
- [ ] Configure CORS allowed origins (no wildcard)
- [ ] Set strong rate limits
- [ ] Enable OpenTelemetry monitoring
- [ ] Configure log retention
- [ ] Review RBAC dataset mappings
- [ ] Set MAX_ROWS_ABSOLUTE appropriately
- [ ] Enable Redis for distributed caching
- [ ] Configure Container Apps min replicas ≥ 2
- [ ] Enable auto-scaling
- [ ] Set up alerting rules
- [ ] Document incident response plan

### Least Privilege

**BigQuery Service Account**:
- `roles/bigquery.jobUser` (project-level)
- `roles/bigquery.dataViewer` (dataset-level, specific datasets only)

**Azure Managed Identity**:
- Key Vault: `Get`, `List` secrets only
- Container Registry: `AcrPull` only

**Users/Applications**:
- Viewer role for read-only access
- Analyst role for NL queries
- Admin role for operational tasks

## Incident Response

### Detection

Monitor for:
- Repeated authentication failures
- SQL validation failures
- Unusual query patterns (excessive rows, expensive queries)
- Rate limit violations
- Service health degradation

### Response

1. **Contain**: Revoke compromised tokens/keys
2. **Investigate**: Review audit logs, trace requests
3. **Remediate**: Apply patches, rotate secrets
4. **Notify**: Inform affected users if data breach
5. **Learn**: Update threat model, add controls

### Recovery

- Key Vault secret rotation
- JWT key rollover (via JWKS update)
- Service restart with new credentials
- Cache invalidation

## Code Security

### Dependency Management

- Automated Dependabot updates
- Security scanning in CI/CD (Trivy)
- SARIF results uploaded to GitHub Security

### Code Review

- All changes require review
- Security-focused checklist
- Automated linting (ESLint security rules)

### Testing

- SQL injection test cases
- Authentication bypass tests
- RBAC enforcement tests
- Input validation tests
- Load testing for DoS resilience

## Additional Resources

- [OWASP SQL Injection Prevention](https://cheatsheetseries.owasp.org/cheatsheets/SQL_Injection_Prevention_Cheat_Sheet.html)
- [Azure Key Vault Best Practices](https://learn.microsoft.com/en-us/azure/key-vault/general/best-practices)
- [BigQuery Security Guide](https://cloud.google.com/bigquery/docs/best-practices-security)

---

Last updated: 2026-01-26
