import { describe, it, expect, beforeEach } from 'vitest';
import { getSQLValidator } from '../src/services/sqlValidator.js';

describe('SQLValidator', () => {
  let validator: ReturnType<typeof getSQLValidator>;

  beforeEach(() => {
    validator = getSQLValidator();
  });

  describe('validate', () => {
    it('should allow valid SELECT queries', () => {
      const sql = 'SELECT * FROM `project.dataset.table` LIMIT 100';
      const result = validator.validate(sql);
      expect(result.isValid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it('should reject INSERT queries', () => {
      const sql = 'INSERT INTO `project.dataset.table` VALUES (1, 2, 3)';
      const result = validator.validate(sql);
      expect(result.isValid).toBe(false);
      expect(result.errors).toContain('Only SELECT queries are allowed');
    });

    it('should reject UPDATE queries', () => {
      const sql = 'UPDATE `project.dataset.table` SET col1 = 123';
      const result = validator.validate(sql);
      expect(result.isValid).toBe(false);
      expect(result.errors.some((e) => e.includes('UPDATE'))).toBe(true);
    });

    it('should reject DELETE queries', () => {
      const sql = 'DELETE FROM `project.dataset.table` WHERE id = 1';
      const result = validator.validate(sql);
      expect(result.isValid).toBe(false);
      expect(result.errors.some((e) => e.includes('DELETE'))).toBe(true);
    });

    it('should reject DROP queries', () => {
      const sql = 'DROP TABLE `project.dataset.table`';
      const result = validator.validate(sql);
      expect(result.isValid).toBe(false);
      expect(result.errors.some((e) => e.includes('DROP'))).toBe(true);
    });

    it('should warn about missing LIMIT clause', () => {
      const sql = 'SELECT * FROM `project.dataset.table`';
      const result = validator.validate(sql);
      expect(result.warnings.some((w) => w.includes('LIMIT'))).toBe(true);
    });

    it('should detect multiple statements', () => {
      const sql = 'SELECT * FROM table1; SELECT * FROM table2';
      const result = validator.validate(sql);
      expect(result.isValid).toBe(false);
      expect(result.errors.some((e) => e.includes('Multiple statements'))).toBe(true);
    });
  });

  describe('enforceRowLimit', () => {
    it('should add LIMIT when missing', () => {
      const sql = 'SELECT * FROM `project.dataset.table`';
      const result = validator.enforceRowLimit(sql, 1000);
      expect(result).toContain('LIMIT 1000');
    });

    it('should reduce LIMIT if too high', () => {
      const sql = 'SELECT * FROM `project.dataset.table` LIMIT 100000';
      const result = validator.enforceRowLimit(sql, 1000);
      expect(result).toContain('LIMIT 1000');
      expect(result).not.toContain('100000');
    });

    it('should keep LIMIT if within bounds', () => {
      const sql = 'SELECT * FROM `project.dataset.table` LIMIT 500';
      const result = validator.enforceRowLimit(sql, 1000);
      expect(result).toContain('LIMIT 500');
    });
  });

  describe('sanitizeParameters', () => {
    it('should allow primitive types', () => {
      const params = {
        str: 'value',
        num: 123,
        bool: true,
        nul: null,
      };
      const result = validator.sanitizeParameters(params);
      expect(result).toEqual(params);
    });

    it('should allow arrays of primitives', () => {
      const params = {
        arr: [1, 2, 3],
        strArr: ['a', 'b'],
      };
      const result = validator.sanitizeParameters(params);
      expect(result).toEqual(params);
    });

    it('should reject parameters with suspicious names', () => {
      const params = {
        'valid': 'ok',
        'has.dot': 'suspicious',
        'has[bracket]': 'suspicious',
      };
      const result = validator.sanitizeParameters(params);
      expect(result).toHaveProperty('valid');
      expect(result).not.toHaveProperty('has.dot');
      expect(result).not.toHaveProperty('has[bracket]');
    });

    it('should reject complex objects', () => {
      const params = {
        valid: 'ok',
        obj: { nested: 'value' },
      };
      const result = validator.sanitizeParameters(params);
      expect(result).toHaveProperty('valid');
      expect(result).not.toHaveProperty('obj');
    });
  });
});
