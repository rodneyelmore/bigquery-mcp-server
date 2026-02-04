import { getConfig } from '../config.js';
import { logger } from '../logger.js';

export interface SQLValidationResult {
  isValid: boolean;
  errors: string[];
  warnings: string[];
}

export class SQLValidator {
  private readonly FORBIDDEN_KEYWORDS = [
    'INSERT',
    'UPDATE',
    'DELETE',
    'DROP',
    'CREATE',
    'ALTER',
    'TRUNCATE',
    'GRANT',
    'REVOKE',
    'EXECUTE',
    'CALL',
    'MERGE',
  ];

  private readonly RISKY_FUNCTIONS = [
    'CURRENT_USER',
    'SESSION_USER',
    'SCRIPT',
    'EXTERNAL_QUERY',
  ];

  validate(sql: string): SQLValidationResult {
    const errors: string[] = [];
    const warnings: string[] = [];

    const sqlUpper = sql.toUpperCase();
    const sqlTrimmed = sql.trim();

    // Must be SELECT query
    if (!sqlUpper.startsWith('SELECT')) {
      errors.push('Only SELECT queries are allowed');
    }

    // Check for forbidden keywords
    for (const keyword of this.FORBIDDEN_KEYWORDS) {
      if (sqlUpper.includes(keyword)) {
        errors.push(`Forbidden keyword detected: ${keyword}`);
      }
    }

    // Check for risky functions
    for (const func of this.RISKY_FUNCTIONS) {
      if (sqlUpper.includes(func)) {
        warnings.push(`Potentially risky function detected: ${func}`);
      }
    }

    // Check for semicolons (possible SQL injection or multiple statements)
    const semicolonCount = (sqlTrimmed.match(/;/g) || []).length;
    if (semicolonCount > 1 || (semicolonCount === 1 && !sqlTrimmed.endsWith(';'))) {
      errors.push('Multiple statements detected - only single SELECT queries allowed');
    }

    // Check for comments (could hide malicious code)
    if (sqlTrimmed.includes('--') || sqlTrimmed.includes('/*')) {
      warnings.push('SQL comments detected - ensure they are intentional');
    }

    // Warn if no LIMIT clause
    if (!sqlUpper.includes('LIMIT')) {
      warnings.push('No LIMIT clause found - query may return large result sets');
    }

    // Check dataset restrictions
    const config = getConfig();
    const allowedDatasets = config.allowedDatasets;
    
    for (const dataset of allowedDatasets) {
      // Simple check - could be enhanced with SQL parsing
      const datasetPattern = new RegExp(`\`[^.]+\.${dataset}\.`, 'i');
      if (datasetPattern.test(sql)) {
        logger.debug({ dataset }, 'Found reference to allowed dataset');
      }
    }

    return {
      isValid: errors.length === 0,
      errors,
      warnings,
    };
  }

  sanitizeParameters(params: Record<string, unknown>): Record<string, unknown> {
    const sanitized: Record<string, unknown> = {};

    for (const [key, value] of Object.entries(params)) {
      // Remove any parameter keys that could be dangerous
      if (key.includes('.') || key.includes('[') || key.includes(']')) {
        logger.warn({ key }, 'Skipping parameter with suspicious name');
        continue;
      }

      // Type validation
      if (
        typeof value === 'string' ||
        typeof value === 'number' ||
        typeof value === 'boolean' ||
        value === null
      ) {
        sanitized[key] = value;
      } else if (Array.isArray(value)) {
        // Allow arrays of primitives
        if (value.every((v) => typeof v === 'string' || typeof v === 'number')) {
          sanitized[key] = value;
        } else {
          logger.warn({ key }, 'Skipping parameter with complex array value');
        }
      } else {
        logger.warn({ key, type: typeof value }, 'Skipping parameter with unsupported type');
      }
    }

    return sanitized;
  }

  enforceRowLimit(sql: string, maxRows: number): string {
    const sqlUpper = sql.toUpperCase();
    
    // Check if LIMIT already exists
    const limitMatch = sqlUpper.match(/LIMIT\s+(\d+)/);
    
    if (limitMatch) {
      const existingLimit = parseInt(limitMatch[1], 10);
      if (existingLimit > maxRows) {
        // Replace with lower limit
        return sql.replace(/LIMIT\s+\d+/i, `LIMIT ${maxRows}`);
      }
      return sql;
    }

    // Add LIMIT if not present
    const trimmed = sql.trim();
    const endsWithSemicolon = trimmed.endsWith(';');
    const base = endsWithSemicolon ? trimmed.slice(0, -1) : trimmed;
    
    return `${base} LIMIT ${maxRows}${endsWithSemicolon ? ';' : ''}`;
  }
}

export function getSQLValidator(): SQLValidator {
  return new SQLValidator();
}
