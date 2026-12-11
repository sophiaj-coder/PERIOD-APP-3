import type { NextFunction, Request, Response } from 'express';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { users } from '../db/schema.ts';
import { adminAuth } from '../lib/firebase-admin.ts';
import {
  parseCookie,
  SESSION_COOKIE_NAME,
  verifySessionToken,
} from '../lib/auth-tokens.ts';

export interface AuthUserContext {
  id: number;
  uid: string;
  email: string;
  authProvider: string;
}

export interface AuthRequest extends Request {
  authUser?: AuthUserContext;
}

async function upsertFirebaseUser(uid: string, email: string) {
  const result = await db
    .insert(users)
    .values({
      uid,
      email,
      authProvider: 'google',
    })
    .onConflictDoUpdate({
      target: users.uid,
      set: {
        email,
        updatedAt: new Date(),
      },
    })
    .returning({
      id: users.id,
      uid: users.uid,
      email: users.email,
      authProvider: users.authProvider,
    });
  return result[0];
}

export async function verifyRawToken(token: string): Promise<AuthUserContext | null> {
  if (!token) return null;

  if (token.startsWith('purr_')) {
    const payload = verifySessionToken(token);
    if (!payload) return null;
    const rows = await db
      .select({
        id: users.id,
        uid: users.uid,
        email: users.email,
        authProvider: users.authProvider,
      })
      .from(users)
      .where(eq(users.id, payload.userId))
      .limit(1);
    return rows[0] ?? null;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const email = decoded.email ?? `${decoded.uid}@firebase.local`;
    const user = await upsertFirebaseUser(decoded.uid, email);
    return user;
  } catch {
    return null;
  }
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
      res.status(401).json({ error: 'Authentication required. Please sign in.' });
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
      res.status(401).json({ error: 'Invalid or expired session. Please sign in again.' });
      return;
    }

    req.authUser = user;
    next();
  } catch (error) {
    console.error('Authentication middleware error:', error);
    res.status(401).json({ error: 'Authentication failed.' });
  }
};
