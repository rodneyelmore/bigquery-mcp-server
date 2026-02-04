import jwt from 'jsonwebtoken';
import jwksClient from 'jwks-rsa';
import { Request, Response, NextFunction } from 'express';

import { getConfig } from '../config.js';
import { logger } from '../logger.js';

export interface JWTPayload {
  sub: string;
  oid?: string;
  roles?: string[];
  groups?: string[];
  [key: string]: unknown;
}

export interface AuthenticatedRequest extends Request {
  user?: JWTPayload;
}

export class AuthMiddleware {
  private jwksClient: jwksClient.JwksClient;

  constructor() {
    const config = getConfig();
    this.jwksClient = jwksClient({
      jwksUri: config.jwksUri,
      cache: true,
      cacheMaxAge: 86400000, // 24 hours
      rateLimit: true,
      jwksRequestsPerMinute: 10,
    });
  }

  private async getSigningKey(kid: string): Promise<string> {
    try {
      const key = await this.jwksClient.getSigningKey(kid);
      return key.getPublicKey();
    } catch (error) {
      logger.error({ error, kid }, 'Failed to get signing key');
      throw new Error('Failed to verify token');
    }
  }

  authenticate = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      logger.warn({ path: req.path }, 'Missing or invalid authorization header');
      res.status(401).json({ error: 'Missing or invalid authorization header' });
      return;
    }

    const token = authHeader.substring(7);

    try {
      const config = getConfig();

      // Decode to get header
      const decoded = jwt.decode(token, { complete: true });
      if (!decoded || !decoded.header.kid) {
        throw new Error('Invalid token structure');
      }

      // Get signing key
      const signingKey = await this.getSigningKey(decoded.header.kid);

      // Verify token
      const payload = jwt.verify(token, signingKey, {
        issuer: config.jwtIssuer,
        audience: config.jwtAudience,
        algorithms: ['RS256'],
      }) as JWTPayload;

      req.user = payload;
      logger.debug({ userId: payload.sub }, 'User authenticated');
      next();
    } catch (error) {
      logger.warn({ error, path: req.path }, 'Authentication failed');
      res.status(401).json({ error: 'Invalid or expired token' });
    }
  };
}

export function getAuthMiddleware(): AuthMiddleware {
  return new AuthMiddleware();
}
