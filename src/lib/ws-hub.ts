import type { IncomingMessage, Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { SESSION_COOKIE_NAME } from './auth-tokens.ts';
import { verifyRawToken } from '../middleware/auth.ts';

const clientsByUser = new Map<number, Set<WebSocket>>();

function parseCookieHeader(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0 && part.slice(0, idx).trim() === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

export function attachWebSocketHub(httpServer: HttpServer): void {
  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });

  wss.on('connection', (ws, req: IncomingMessage) => {
    let authedUserId: number | null = null;

    const cleanup = () => {
      if (authedUserId !== null) {
        const set = clientsByUser.get(authedUserId);
        if (set) {
          set.delete(ws);
          if (set.size === 0) clientsByUser.delete(authedUserId);
        }
      }
    };

    const registerUser = (userId: number) => {
      cleanup();
      authedUserId = userId;
      let set = clientsByUser.get(userId);
      if (!set) {
        set = new Set();
        clientsByUser.set(userId, set);
      }
      set.add(ws);
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'auth:ok', userId }));
      }
    };

    // Authenticate automatically from HttpOnly session cookie if present on upgrade
    const cookieToken = parseCookieHeader(req.headers.cookie, SESSION_COOKIE_NAME);
    if (cookieToken) {
      verifyRawToken(cookieToken)
        .then((user) => {
          if (user) registerUser(user.id);
        })
        .catch(() => undefined);
    }

    ws.on('message', async (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as { type?: string; token?: string };
        if (msg.type === 'auth' && typeof msg.token === 'string') {
          const user = await verifyRawToken(msg.token);
          if (!user) {
            ws.send(JSON.stringify({ type: 'auth:error' }));
            ws.close();
            return;
          }
          registerUser(user.id);
        } else if (msg.type === 'ping') {
          ws.send(JSON.stringify({ type: 'pong' }));
        }
      } catch {
        // Ignore malformed messages
      }
    });

    ws.on('close', cleanup);
    ws.on('error', cleanup);
  });
}

export function notifyUsers(
  userIds: number[],
  eventType: string,
  payload: Record<string, unknown> = {},
): void {
  const serialized = JSON.stringify({
    type: eventType,
    payload,
    timestamp: Date.now(),
  });
  for (const uid of userIds) {
    const set = clientsByUser.get(uid);
    if (!set) continue;
    for (const ws of set) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(serialized);
      }
    }
  }
}
