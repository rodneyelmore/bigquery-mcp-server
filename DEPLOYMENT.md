# Deployment Guide

Complete guide for deploying the MCP BigQuery Server to Azure Container Apps.

## Prerequisites

- Azure subscription
- Azure CLI installed and configured
- Docker installed (for building images)
- Google Cloud Platform project with BigQuery
- BigQuery service account with appropriate permissions
- Azure OpenAI resource

## Step-by-Step Deployment

### 1. Prepare BigQuery Service Account

1. **Create service account**:
```bash
gcloud iam service-accounts create mcp-bigquery-server \
  --display-name="MCP BigQuery Server" \
  --project=YOUR_GCP_PROJECT_ID
```

2. **Grant permissions**:
```bash
# Project-level job user permission
gcloud projects add-iam-policy-binding YOUR_GCP_PROJECT_ID \
  --member="serviceAccount:mcp-bigquery-server@YOUR_GCP_PROJECT_ID.iam.gserviceaccount.com" \
  --role="roles/bigquery.jobUser"

# Dataset-level data viewer permissions (repeat for each dataset)
bq show --format=prettyjson YOUR_DATASET | \
  jq '.access += [{"role": "READER", "userByEmail": "mcp-bigquery-server@YOUR_GCP_PROJECT_ID.iam.gserviceaccount.com"}]' | \
  bq update --source /dev/stdin YOUR_DATASET
```

3. **Create and download key**:
```bash
gcloud iam service-accounts keys create service-account.json \
  --iam-account=mcp-bigquery-server@YOUR_GCP_PROJECT_ID.iam.gserviceaccount.com
```

**⚠️ IMPORTANT**: Keep this file secure and never commit it to git!

### 2. Set Up Azure Resources

#### 2.1 Create Resource Group

```bash
az group create \
  --name rg-mcp-bigquery-prod \
  --location eastus
```

#### 2.2 Create Container Registry

```bash
az acr create \
  --resource-group rg-mcp-bigquery-prod \
  --name mcpbqregistry \
  --sku Basic \
  --admin-enabled true
```

Get credentials:
```bash
az acr credential show --name mcpbqregistry
```

#### 2.3 Create Key Vault

```bash
# Get your Azure AD user object ID
USER_OBJECT_ID=$(az ad signed-in-user show --query id -o tsv)

# Deploy Key Vault
az deployment group create \
  --resource-group rg-mcp-bigquery-prod \
  --template-file bicep/keyvault.bicep \
  --parameters adminObjectId=$USER_OBJECT_ID
```

#### 2.4 Upload Secrets to Key Vault

```bash
# Get Key Vault name from deployment output
KV_NAME=$(az deployment group show \
  --resource-group rg-mcp-bigquery-prod \
  --name keyvault \
  --query properties.outputs.keyVaultName.value -o tsv)

# Upload BigQuery service account
az keyvault secret set \
  --vault-name $KV_NAME \
  --name bigquery-service-account \
  --file service-account.json

# Upload Azure OpenAI key
az keyvault secret set \
  --vault-name $KV_NAME \
  --name azure-openai-key \
  --value "YOUR_AZURE_OPENAI_KEY"
```

### 3. Build and Push Docker Image

```bash
# Login to ACR
az acr login --name mcpbqregistry

# Build image
docker build -t mcpbqregistry.azurecr.io/mcp-bigquery-server:latest .

# Push image
docker push mcpbqregistry.azurecr.io/mcp-bigquery-server:latest

# Tag with version
docker tag mcpbqregistry.azurecr.io/mcp-bigquery-server:latest \
  mcpbqregistry.azurecr.io/mcp-bigquery-server:1.0.0
docker push mcpbqregistry.azurecr.io/mcp-bigquery-server:1.0.0
```

### 4. Configure Deployment Parameters

Edit `bicep/main.parameters.json`:

```json
{
  "$schema": "https://schema.management.azure.com/schemas/2019-04-01/deploymentParameters.json#",
  "contentVersion": "1.0.0.0",
  "parameters": {
    "environment": {
      "value": "prod"
    },
    "imageTag": {
      "value": "1.0.0"
    },
    "containerRegistry": {
      "value": "mcpbqregistry.azurecr.io"
    },
    "minReplicas": {
      "value": 2
    },
    "maxReplicas": {
      "value": 10
    },
    "keyVaultName": {
      "value": "YOUR_KV_NAME"
    },
    "gcpProjectId": {
      "value": "YOUR_GCP_PROJECT_ID"
    },
    "allowedDatasets": {
      "value": "dataset1,dataset2,dataset3"
    },
    "azureOpenAIEndpoint": {
      "value": "https://YOUR_OPENAI.openai.azure.com/"
    },
    "jwtIssuer": {
      "value": "https://login.microsoftonline.com/YOUR_TENANT_ID/v2.0"
    },
    "jwtAudience": {
      "value": "api://YOUR_APP_ID"
    },
    "jwksUri": {
      "value": "https://login.microsoftonline.com/YOUR_TENANT_ID/discovery/v2.0/keys"
    }
  }
}
```

### 5. Deploy Container App

```bash
az deployment group create \
  --resource-group rg-mcp-bigquery-prod \
  --template-file bicep/main.bicep \
  --parameters bicep/main.parameters.json
```

Get the deployed URL:
```bash
az deployment group show \
  --resource-group rg-mcp-bigquery-prod \
  --name main \
  --query properties.outputs.containerAppUrl.value -o tsv
```

### 6. Verify Deployment

```bash
# Get the URL
APP_URL=$(az deployment group show \
  --resource-group rg-mcp-bigquery-prod \
  --name main \
  --query properties.outputs.containerAppUrl.value -o tsv)

# Check health
curl $APP_URL/healthz

# Check readiness
curl $APP_URL/readyz
```

### 7. Configure Authentication

#### Option A: Azure Entra ID (Recommended)

1. **Register application**:
```bash
az ad app create \
  --display-name "MCP BigQuery Server" \
  --sign-in-audience AzureADMyOrg
```

2. **Create service principal**:
```bash
APP_ID=$(az ad app list --display-name "MCP BigQuery Server" --query [0].appId -o tsv)
az ad sp create --id $APP_ID
```

3. **Configure API permissions and expose API** (via Azure Portal)

4. **Get JWT token for testing**:
```bash
az account get-access-token \
  --resource api://YOUR_APP_ID \
  --query accessToken -o tsv
```

#### Option B: Azure API Management

1. Create API Management instance
2. Import OpenAPI spec (`openapi.yaml`)
3. Configure JWT validation policy
4. Enable subscription keys

### 8. Set Up Monitoring

#### Application Insights

```bash
# Create Application Insights
az monitor app-insights component create \
  --app mcp-bigquery-insights \
  --location eastus \
  --resource-group rg-mcp-bigquery-prod

# Get instrumentation key
INSTRUMENTATION_KEY=$(az monitor app-insights component show \
  --app mcp-bigquery-insights \
  --resource-group rg-mcp-bigquery-prod \
  --query instrumentationKey -o tsv)

# Update container app with OTEL endpoint
az containerapp update \
  --name mcp-bigquery-server-prod \
  --resource-group rg-mcp-bigquery-prod \
  --set-env-vars "OTEL_EXPORTER_OTLP_ENDPOINT=https://dc.services.visualstudio.com/v2/track"
```

#### Alerts

```bash
# CPU alert
az monitor metrics alert create \
  --name high-cpu \
  --resource-group rg-mcp-bigquery-prod \
  --scopes /subscriptions/.../containerApps/mcp-bigquery-server-prod \
  --condition "avg Percentage CPU > 80" \
  --description "CPU usage above 80%"

# Request rate alert
az monitor metrics alert create \
  --name high-request-rate \
  --resource-group rg-mcp-bigquery-prod \
  --scopes /subscriptions/.../containerApps/mcp-bigquery-server-prod \
  --condition "total Requests > 10000" \
  --description "Request rate above 10k/min"
```

### 9. Configure GitHub Actions CI/CD

1. **Create service principal**:
```bash
az ad sp create-for-rbac \
  --name "mcp-bigquery-server-github" \
  --role contributor \
  --scopes /subscriptions/YOUR_SUBSCRIPTION_ID/resourceGroups/rg-mcp-bigquery-prod \
  --sdk-auth
```

2. **Add GitHub secrets**:
- `AZURE_CREDENTIALS`: Output from previous command
- `AZURE_RG`: `rg-mcp-bigquery-prod`
- `ACR_USERNAME`: From ACR credentials
- `ACR_PASSWORD`: From ACR credentials

3. **Enable workflows** in `.github/workflows/ci-cd.yml`

### 10. Configure Custom Domain (Optional)

```bash
# Add custom domain
az containerapp hostname add \
  --hostname api.yourdomain.com \
  --resource-group rg-mcp-bigquery-prod \
  --name mcp-bigquery-server-prod

# Bind certificate
az containerapp hostname bind \
  --hostname api.yourdomain.com \
  --resource-group rg-mcp-bigquery-prod \
  --name mcp-bigquery-server-prod \
  --certificate YOUR_CERTIFICATE_ID \
  --environment YOUR_ENVIRONMENT_ID
```

## Post-Deployment Configuration

### 1. Test the Deployment

```bash
# Get a JWT token (replace with your method)
TOKEN="your-jwt-token"

# Test natural language query
curl -X POST $APP_URL/api/query \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "question": "What are the top 10 orders by value?"
  }'

# Test SQL query
curl -X POST $APP_URL/api/sql \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "sql": "SELECT COUNT(*) as total FROM `project.dataset.table` LIMIT 1"
  }'
```

### 2. Register with GitHub Copilot (for HTTP mode)

Update your MCP configuration to use the remote server:

```json
{
  "mcpServers": {
    "bigquery-remote": {
      "url": "https://your-app-url.azurecontainerapps.io",
      "headers": {
        "Authorization": "Bearer YOUR_TOKEN"
      }
    }
  }
}
```

### 3. Configure Redis (Optional)

For distributed caching:

```bash
# Create Redis instance
az redis create \
  --resource-group rg-mcp-bigquery-prod \
  --name mcp-bigquery-redis \
  --location eastus \
  --sku Basic \
  --vm-size c0

# Get connection string
REDIS_KEY=$(az redis list-keys \
  --resource-group rg-mcp-bigquery-prod \
  --name mcp-bigquery-redis \
  --query primaryKey -o tsv)

# Update container app
az containerapp update \
  --name mcp-bigquery-server-prod \
  --resource-group rg-mcp-bigquery-prod \
  --set-env-vars \
    "REDIS_URL=redis://mcp-bigquery-redis.redis.cache.windows.net:6380" \
    "REDIS_PASSWORD=$REDIS_KEY"
```

## Scaling Configuration

### Manual Scaling

```bash
az containerapp update \
  --name mcp-bigquery-server-prod \
  --resource-group rg-mcp-bigquery-prod \
  --min-replicas 3 \
  --max-replicas 20
```

### Auto-Scaling Rules

Already configured in Bicep:
- HTTP concurrency: 50 requests per replica
- Min replicas: 2 (prod)
- Max replicas: 10

To adjust:
```bash
az containerapp update \
  --name mcp-bigquery-server-prod \
  --resource-group rg-mcp-bigquery-prod \
  --scale-rule-name http-scaling \
  --scale-rule-http-concurrency 100
```

## Troubleshooting

### View Logs

```bash
# Stream logs
az containerapp logs show \
  --name mcp-bigquery-server-prod \
  --resource-group rg-mcp-bigquery-prod \
  --follow

# View logs from specific time
az containerapp logs show \
  --name mcp-bigquery-server-prod \
  --resource-group rg-mcp-bigquery-prod \
  --since 1h
```

### Common Issues

**Container fails to start**:
- Check Key Vault permissions
- Verify service account JSON is valid
- Check environment variables

**Authentication fails**:
- Verify JWT issuer and audience
- Check JWKS URI is accessible
- Ensure user has required roles

**BigQuery connection fails**:
- Verify service account has correct permissions
- Check GCP project ID and dataset names
- Ensure firewall allows outbound HTTPS

## Rollback

```bash
# List revisions
az containerapp revision list \
  --name mcp-bigquery-server-prod \
  --resource-group rg-mcp-bigquery-prod

# Activate previous revision
az containerapp revision activate \
  --name mcp-bigquery-server-prod \
  --resource-group rg-mcp-bigquery-prod \
  --revision PREVIOUS_REVISION_NAME
```

## Cost Optimization

1. **Use spot instances** for dev/test
2. **Scale to zero** in non-prod environments
3. **Enable query caching** to reduce BigQuery costs
4. **Set BigQuery quota limits** to prevent runaway costs
5. **Use Redis** for better cache hit rates

## Security Hardening

1. **Enable Azure Private Link** for Key Vault
2. **Use Managed Identity** instead of service principal
3. **Enable Azure Firewall** to restrict outbound traffic
4. **Set up Azure Front Door** with WAF
5. **Enable diagnostic logging** for security monitoring
6. **Rotate secrets regularly** (automated via Key Vault)

## Disaster Recovery

### Backup Configuration

1. **Export Infrastructure as Code**: Bicep templates in git
2. **Key Vault backup**: Automatic with soft-delete
3. **Container images**: Tagged and stored in ACR

### Recovery Steps

1. Redeploy from Bicep templates
2. Restore secrets from Key Vault
3. Deploy latest container image
4. Update DNS if needed

---

For questions or issues, contact the DevOps team or open a GitHub issue.
