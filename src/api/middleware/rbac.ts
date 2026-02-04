import { Request, Response, NextFunction } from 'express';

import { logger } from '../../logger.js';
import { AuthenticatedRequest } from './auth.js';
import { getConfig } from '../../config.js';

export type Role = 'viewer' | 'analyst' | 'admin';

export interface RBACConfig {
  datasetAccess: Record<string, Role[]>;
  operationAccess: Record<string, Role[]>;
}

const defaultRBACConfig: RBACConfig = {
  datasetAccess: {
    // All allowed datasets accessible by analysts and admins
    '*': ['analyst', 'admin'],
  },
  operationAccess: {
    'query:read': ['viewer', 'analyst', 'admin'],
    'query:nl': ['analyst', 'admin'],
    'cache:clear': ['admin'],
    'schema:refresh': ['admin'],
  },
};

export function extractRoles(user: { roles?: string[]; groups?: string[] }): Role[] {
  const roles: Role[] = [];
  const allRoles = [...(user.roles || []), ...(user.groups || [])];

  for (const role of allRoles) {
    const roleLower = role.toLowerCase();
    if (roleLower.includes('admin')) {
      roles.push('admin');
    } else if (roleLower.includes('analyst')) {
      roles.push('analyst');
    } else if (roleLower.includes('viewer') || roleLower.includes('reader')) {
      roles.push('viewer');
    }
  }

  // Default to viewer if no roles found
  if (roles.length === 0) {
    roles.push('viewer');
  }

  return [...new Set(roles)]; // Remove duplicates
}

export function requireRole(...allowedRoles: Role[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      logger.warn({ path: req.path }, 'RBAC check failed: no user');
      res.status(401).json({ error: 'Authentication required' });
      return;
    }

    const userRoles = extractRoles(req.user);
    const hasRole = allowedRoles.some((role) => userRoles.includes(role));

    if (!hasRole) {
      logger.warn(
        { userId: req.user.sub, userRoles, requiredRoles: allowedRoles, path: req.path },
        'RBAC check failed: insufficient permissions'
      );
      res.status(403).json({
        error: 'Insufficient permissions',
        required: allowedRoles,
        current: userRoles,
      });
      return;
    }

    logger.debug({ userId: req.user.sub, userRoles, path: req.path }, 'RBAC check passed');
    next();
  };
}

export function requireDatasetAccess(datasetId: string) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }

    const config = getConfig();
    const userRoles = extractRoles(req.user);

    // Check if dataset is allowed
    if (!config.allowedDatasets.includes(datasetId)) {
      logger.warn({ datasetId, userId: req.user.sub }, 'Access to non-allowed dataset denied');
      res.status(403).json({ error: 'Dataset not allowed' });
      return;
    }

    // Check RBAC
    const allowedRoles = defaultRBACConfig.datasetAccess[datasetId] || defaultRBACConfig.datasetAccess['*'];
    const hasAccess = allowedRoles.some((role) => userRoles.includes(role));

    if (!hasAccess) {
      logger.warn(
        { datasetId, userId: req.user.sub, userRoles, allowedRoles },
        'Dataset access denied by RBAC'
      );
      res.status(403).json({ error: 'Access to dataset denied' });
      return;
    }

    next();
  };
}
