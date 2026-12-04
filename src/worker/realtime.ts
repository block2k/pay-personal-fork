import { DurableObject } from 'cloudflare:workers';
import type { RealtimeEventPayload, TransactionRecord } from '../shared/types';
import type { Env } from './env';

const MAX_RECENT_EVENTS = 25;

function sanitizeForStaff(tx: TransactionRecord): TransactionRecord {
  return {
    ...tx,
    balance_after: null,
    raw_data: null,
  };
}

function isAllowedForStaff(tx: TransactionRecord, allowedBanks?: string[]): boolean {
  if (tx.transaction_type !== 'credit') return false;
  if (!allowedBanks || allowedBanks.length === 0) return true;
  const upper = tx.bank_code.toUpperCase();
  return allowedBanks.some((b) => b.trim().toUpperCase() === upper);
}

export class RealtimeHub extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      if (this.ctx.storage?.sql) {
        this.ctx.storage.sql.exec(`
          CREATE TABLE IF NOT EXISTS recent_events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            payload TEXT NOT NULL,
            created_at TEXT NOT NULL
          )
        `);
      }
      if (
        typeof WebSocketRequestResponsePair !== 'undefined' &&
        typeof this.ctx.setWebSocketAutoResponse === 'function'
      ) {
        this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
      }
    });
  }

  private readRecentTransactions(): TransactionRecord[] {
    if (!this.ctx.storage?.sql) return [];
    const rows = this.ctx.storage.sql
      .exec<{ payload: string }>('SELECT payload FROM recent_events ORDER BY id DESC LIMIT 10')
      .toArray();
    const out: TransactionRecord[] = [];
    for (const r of rows) {
      try {
        out.push(JSON.parse(r.payload) as TransactionRecord);
      } catch {
        // ignore corrupted row
      }
    }
    return out;
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Expected Upgrade: websocket', { status: 426 });
    }

    const url = new URL(request.url);
    const role = url.searchParams.get('role') === 'admin' ? 'admin' : 'staff';
    const sid = url.searchParams.get('sid')?.trim() || undefined;
    const banksParam = (url.searchParams.get('banks') || '')
      .split(',')
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair) as [WebSocket, WebSocket];
    this.ctx.acceptWebSocket(server, [role]);
    const attachable = server as WebSocket & { serializeAttachment?: (val: unknown) => void };
    attachable.serializeAttachment?.({ role, banks: banksParam, sid });

    const recentRaw = this.readRecentTransactions();
    const recent =
      role === 'staff'
        ? recentRaw.filter((t) => isAllowedForStaff(t, banksParam)).map(sanitizeForStaff)
        : recentRaw;

    const welcome: RealtimeEventPayload = {
      type: 'connected',
      online: this.ctx.getWebSockets().length,
      recent,
      timestamp: new Date().toISOString(),
    };
    try {
      server.send(JSON.stringify(welcome));
    } catch {
      // client disconnected immediately
    }

    return new Response(null, { status: 101, webSocket: client } as ResponseInit);
  }

  private sendToSockets(sockets: WebSocket[], eventPayload: string): number {
    let delivered = 0;
    for (const ws of sockets) {
      try {
        ws.send(eventPayload);
        delivered += 1;
      } catch {
        try {
          ws.close(1011, 'Send failed');
        } catch {
          // already closed
        }
      }
    }
    return delivered;
  }

  private readAttachment(ws: WebSocket): { role?: string; banks: string[]; sid?: string } | null {
    const attachable = ws as WebSocket & {
      deserializeAttachment?: () => { role?: unknown; banks?: unknown; sid?: unknown } | null;
    };
    const att = attachable.deserializeAttachment?.();
    if (!att || typeof att !== 'object') return null;
    const banks = Array.isArray(att.banks)
      ? att.banks.map((b: unknown) => String(b).trim().toUpperCase()).filter(Boolean)
      : [];
    const sid = typeof att.sid === 'string' && att.sid.trim() ? att.sid.trim() : undefined;
    return {
      role: typeof att.role === 'string' ? att.role : undefined,
      banks,
      sid,
    };
  }

  private partitionSockets(): {
    adminSockets: WebSocket[];
    staffSockets: Array<{ ws: WebSocket; banks: string[] }>;
  } {
    const hasTagSupport = typeof this.ctx.getTags === 'function';
    const adminSockets: WebSocket[] = [];
    const staffSockets: Array<{ ws: WebSocket; banks: string[] }> = [];
    const seenStaff = new Set<WebSocket>();

    if (hasTagSupport) {
      for (const ws of this.ctx.getWebSockets('staff')) {
        if (seenStaff.has(ws)) continue;
        seenStaff.add(ws);
        const att = this.readAttachment(ws);
        staffSockets.push({ ws, banks: att?.banks || [] });
      }
      for (const ws of this.ctx.getWebSockets('admin')) {
        if (seenStaff.has(ws)) continue;
        const att = this.readAttachment(ws);
        if (att?.role === 'staff') {
          seenStaff.add(ws);
          staffSockets.push({ ws, banks: att.banks });
        } else {
          adminSockets.push(ws);
        }
      }
      return { adminSockets, staffSockets };
    }

    // Fallback when DO runtime/shim lacks getTags: fail closed on untagged/unknown sockets
    for (const ws of this.ctx.getWebSockets()) {
      const att = this.readAttachment(ws);
      if (att?.role === 'admin') {
        adminSockets.push(ws);
      } else {
        staffSockets.push({ ws, banks: att?.banks || [] });
      }
    }
    return { adminSockets, staffSockets };
  }

  async disconnectStaffSockets(): Promise<number> {
    const { staffSockets } = this.partitionSockets();
    let closed = 0;
    for (const entry of staffSockets) {
      try {
        entry.ws.close(1008, 'Staff viewer disabled or token rotated');
        closed += 1;
      } catch {
        // already closed
      }
    }
    return closed;
  }

  async disconnectAdminSockets(
    onlySessionIds?: string[],
    exceptSessionId?: string | null,
  ): Promise<number> {
    const { adminSockets } = this.partitionSockets();
    const hasOnly = Array.isArray(onlySessionIds);
    const onlySet = hasOnly
      ? new Set(onlySessionIds.map((s) => s.trim()).filter(Boolean))
      : null;
    const keepSid = typeof exceptSessionId === 'string' && exceptSessionId.trim() ? exceptSessionId.trim() : null;

    if (hasOnly && onlySet!.size === 0 && !keepSid) {
      return 0;
    }

    let closed = 0;
    for (const ws of adminSockets) {
      const sid = this.readAttachment(ws)?.sid;
      const shouldClose = onlySet
        ? Boolean(sid && onlySet.has(sid))
        : keepSid
          ? sid !== keepSid
          : true;
      if (!shouldClose) continue;
      try {
        ws.close(1008, 'Admin session revoked');
        closed += 1;
      } catch {
        // already closed
      }
    }
    return closed;
  }

  async broadcastTransaction(
    tx: TransactionRecord,
    staffAllowedBanks?: string[],
    staffViewerEnabled = true,
  ): Promise<number> {
    const nowIso = new Date().toISOString();
    if (this.ctx.storage?.sql) {
      this.ctx.storage.sql.exec(
        'INSERT INTO recent_events (payload, created_at) VALUES (?, ?)',
        JSON.stringify(tx),
        nowIso,
      );
      this.ctx.storage.sql.exec(
        'DELETE FROM recent_events WHERE id <= (SELECT COALESCE(MAX(id), 0) - ? FROM recent_events)',
        MAX_RECENT_EVENTS,
      );
    }

    const { adminSockets, staffSockets } = this.partitionSockets();

    const adminPayload = JSON.stringify({
      type: 'transaction.created',
      transaction: tx,
      timestamp: nowIso,
    } satisfies RealtimeEventPayload);

    let delivered = this.sendToSockets(adminSockets, adminPayload);

    if (staffSockets.length > 0) {
      if (!staffViewerEnabled) {
        await this.disconnectStaffSockets();
      } else if (tx.transaction_type === 'credit') {
        const staffPayload = JSON.stringify({
          type: 'transaction.created',
          transaction: sanitizeForStaff(tx),
          timestamp: nowIso,
        } satisfies RealtimeEventPayload);
        for (const entry of staffSockets) {
          const effectiveAllowed =
            staffAllowedBanks && staffAllowedBanks.length > 0 ? staffAllowedBanks : entry.banks;
          if (isAllowedForStaff(tx, effectiveAllowed)) {
            delivered += this.sendToSockets([entry.ws], staffPayload);
          }
        }
      }
    }

    return delivered;
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== 'string') return;
    if (message === 'ping') {
      ws.send('pong');
      return;
    }
    if (message.includes('"ping"')) {
      ws.send(JSON.stringify({ type: 'pong', timestamp: new Date().toISOString() }));
    }
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    try {
      ws.close(code, reason);
    } catch {
      // ignore
    }
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    try {
      ws.close(1011, 'WebSocket error');
    } catch {
      // ignore
    }
  }
}

export async function revokeStaffRealtimeSockets(env: Env): Promise<void> {
  if (!env.REALTIME_HUB) return;
  try {
    const stub = env.REALTIME_HUB.getByName('default') as unknown as {
      disconnectStaffSockets?: () => Promise<number>;
    };
    if (typeof stub.disconnectStaffSockets === 'function') {
      await stub.disconnectStaffSockets();
    }
  } catch (err) {
    console.warn('[pay-personal] Failed to revoke staff sockets:', err instanceof Error ? err.message : err);
  }
}

export async function revokeAdminRealtimeSockets(
  env: Env,
  opts?: { onlySessionIds?: string[]; exceptSessionId?: string | null },
): Promise<void> {
  if (!env.REALTIME_HUB) return;
  try {
    const stub = env.REALTIME_HUB.getByName('default') as unknown as {
      disconnectAdminSockets?: (onlySessionIds?: string[], exceptSessionId?: string | null) => Promise<number>;
    };
    if (typeof stub.disconnectAdminSockets === 'function') {
      await stub.disconnectAdminSockets(opts?.onlySessionIds, opts?.exceptSessionId);
    }
  } catch (err) {
    console.warn('[pay-personal] Failed to revoke admin sockets:', err instanceof Error ? err.message : err);
  }
}

export async function broadcastRealtimeTransaction(
  env: Env,
  tx: TransactionRecord,
  staffAllowedBanks?: string[],
  staffViewerEnabled = true,
): Promise<void> {
  if (!env.REALTIME_HUB) return;
  try {
    const stub = env.REALTIME_HUB.getByName('default');
    await stub.broadcastTransaction(tx, staffAllowedBanks, staffViewerEnabled);
  } catch (err) {
    console.warn('[pay-personal] Realtime broadcast error:', err instanceof Error ? err.message : err);
  }
}
