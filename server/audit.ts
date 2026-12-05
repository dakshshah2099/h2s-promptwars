import crypto from 'node:crypto';
import type { AuditAction, AuditLogEntry } from '../src/engine/types.js';
import type { SessionUser } from './auth.js';

export function appendAuditEntry(
  existing: AuditLogEntry[],
  simDay: number,
  actor: SessionUser,
  action: AuditAction,
  targetId: string,
  summary: string,
): AuditLogEntry[] {
  const entry: AuditLogEntry = {
    id: `aud-${crypto.randomUUID().slice(0, 8)}`,
    simDay,
    timestampIso: new Date().toISOString(),
    actorName: actor.name,
    actorRole: actor.role,
    action,
    targetId,
    summary,
  };
  return [entry, ...existing];
}
