import type { NextFunction, Request, Response } from 'express';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { profiles, users } from '../db/schema.ts';
import {
  parseCookie,
  SESSION_COOKIE_NAME,
  verifySessionToken,
} from '../lib/auth-tokens.ts';
import type { UserRole } from '../shared/cycleEngine.ts';

export const COUPLE_GIRL_UID = 'couple:girl';
export const COUPLE_PARTNER_UID = 'couple:partner';

export interface AuthUserContext {
  id: number;
  uid: string;
  role: UserRole;
  displayName: string;
  hasPin: boolean;
}

export interface AuthRequest extends Request {
  authUser?: AuthUserContext;
}

export async function verifyRawToken(token: string): Promise<AuthUserContext | null> {
  if (!token || !token.startsWith('purr_')) return null;

  const payload = verifySessionToken(token);
  if (!payload) return null;

  if (payload.uid !== COUPLE_GIRL_UID && payload.uid !== COUPLE_PARTNER_UID) {
    return null;
  }

  const rows = await db
    .select({
      id: users.id,
      uid: users.uid,
      passwordHash: users.passwordHash,
      role: profiles.role,
      displayName: profiles.displayName,
    })
    .from(users)
    .leftJoin(profiles, eq(profiles.userId, users.id))
    .where(eq(users.id, payload.userId))
    .limit(1);

  const row = rows[0];
  if (!row || row.uid !== payload.uid) return null;

  const expectedRole: UserRole = row.uid === COUPLE_PARTNER_UID ? 'partner' : 'girl';
  return {
    id: row.id,
    uid: row.uid,
    role: expectedRole,
    displayName: row.displayName || (expectedRole === 'girl' ? 'Her' : 'Partner'),
    hasPin: Boolean(row.passwordHash),
  };
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const authHeader = req.headers.authorization;
    let token: string | null = null;
    let usingCookie = false;

    if (authHeader && authHeader.startsWith('Bearer ')) {
      token = authHeader.slice('Bearer '.length).trim();
    } else {
      const cookieToken = parseCookie(req, SESSION_COOKIE_NAME);
      if (cookieToken) {
        token = cookieToken;
        usingCookie = true;
      }
    }

    if (!token) {
      res.status(401).json({ error: 'Please enter your name or partner code first.' });
      return;
    }

    // CSRF protection for cookie-authenticated mutations
    if (
      usingCookie &&
      ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase())
    ) {
      const origin = req.headers.origin;
      const expectedHost = (req.headers['x-forwarded-host'] || req.headers.host || '')
        .toString()
        .split(',')[0]
        .trim();
      const customHeader = req.headers['x-requested-with'];
      const originMatches =
        origin &&
        expectedHost &&
        (() => {
          try {
            return new URL(origin).host === expectedHost;
          } catch {
            return false;
          }
        })();

      if (!originMatches && customHeader !== 'PURRiod-Client') {
        res.status(403).json({ error: 'Invalid request origin.' });
        return;
      }
    }

    const user = await verifyRawToken(token);
    if (!user) {
      res.status(401).json({ error: 'Session expired. Please enter again.' });
      return;
    }

    req.authUser = user;
    next();
  } catch (error) {
    console.error('Authentication middleware error:', error);
    res.status(401).json({ error: 'Authentication failed.' });
  }
};

export const requireGirl = (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): void => {
  if (req.authUser?.role !== 'girl') {
    res.status(403).json({ error: 'This section is private to her diary.' });
    return;
  }
  next();
};

export const requirePartner = (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): void => {
  if (req.authUser?.role !== 'partner') {
    res.status(403).json({ error: 'This section is for the partner view.' });
    return;
  }
  next();
};
