import crypto from 'node:crypto';
import { Hono } from 'hono';
import { z } from 'zod';
import { appendAuditEntry } from '../audit.js';
import { hashPassword, requireRole, type StoredUser } from '../auth.js';
import type { AuthMiddleware } from '../middleware.js';
import type { Store } from '../storeSchema.js';

const upsertUserSchema = z.object({
  email: z.string().email(),
  name: z.string().min(1).max(80),
  role: z.enum(['DIRECTOR', 'OFFICER', 'PHARMACIST']),
  facilityId: z.string().optional(),
  password: z.string().min(6).optional(),
});

const approveUserSchema = z.object({
  role: z.enum(['DIRECTOR', 'OFFICER', 'PHARMACIST']).optional(),
  facilityId: z.string().optional(),
});

function serializeUsers(users: StoredUser[]) {
  return users.map((u) => ({
    id: u.id,
    email: u.email,
    name: u.name,
    role: u.role,
    facilityId: u.facilityId ?? null,
    status: u.status ?? 'ACTIVE',
  }));
}

export function registerUserRoutes(app: Hono, store: Store, auth: AuthMiddleware): void {
  app.get('/api/users', auth, requireRole(['DIRECTOR', 'OFFICER']), async (c) => {
    const state = await store.getState();
    return c.json({ users: serializeUsers(state.users) });
  });

  app.post(
    '/api/users/:id/approve',
    auth,
    requireRole(['DIRECTOR', 'OFFICER']),
    async (c) => {
      const userId = c.req.param('id');
      const parsed = approveUserSchema.safeParse(await c.req.json().catch(() => ({})));
      if (!parsed.success) {
        return c.json({ error: 'Invalid approval payload' }, 400);
      }
      const actor = c.get('user');
      if (parsed.data.role === 'DIRECTOR' && actor.role !== 'DIRECTOR') {
        return c.json({ error: 'Only a DIRECTOR can assign the DIRECTOR role' }, 403);
      }

      const state = await store.getState();
      const target = state.users.find((u) => u.id === userId);
      if (!target) {
        return c.json({ error: 'User not found' }, 404);
      }
      if (target.status !== 'PENDING') {
        return c.json({ error: 'User is not pending approval' }, 400);
      }
      if (target.role === 'DIRECTOR' && actor.role !== 'DIRECTOR') {
        return c.json({ error: 'Only a DIRECTOR can modify a DIRECTOR user' }, 403);
      }

      const assignedRole = parsed.data.role ?? target.role;
      const nextUsers = state.users.map((u) =>
        u.id === userId
          ? {
              ...u,
              status: 'ACTIVE' as const,
              role: assignedRole,
              facilityId:
                parsed.data.facilityId !== undefined
                  ? parsed.data.facilityId || undefined
                  : u.facilityId,
            }
          : u,
      );
      const nextAudit = appendAuditEntry(
        state.auditLog,
        state.currentSimDay,
        actor,
        'USER_UPDATED',
        userId,
        `Approved operator ${target.email} as ${assignedRole}`,
      );
      await store.setState({
        ...state,
        users: nextUsers,
        auditLog: nextAudit,
      });

      return c.json({ users: serializeUsers(nextUsers) });
    },
  );

  app.post(
    '/api/users/:id/reject',
    auth,
    requireRole(['DIRECTOR', 'OFFICER']),
    async (c) => {
      const userId = c.req.param('id');
      const actor = c.get('user');
      const state = await store.getState();
      const target = state.users.find((u) => u.id === userId);
      if (!target) {
        return c.json({ error: 'User not found' }, 404);
      }
      if (target.status !== 'PENDING') {
        return c.json({ error: 'Only pending registrations can be rejected here' }, 400);
      }

      const nextAudit = appendAuditEntry(
        state.auditLog,
        state.currentSimDay,
        actor,
        'USER_UPDATED',
        userId,
        `Rejected pending registration for ${target.email}`,
      );
      await store.setState({
        ...state,
        users: state.users.filter((u) => u.id !== userId),
        auditLog: nextAudit,
      });

      return c.json({ rejected: true });
    },
  );

  app.post('/api/users', auth, requireRole(['DIRECTOR']), async (c) => {
    const parsed = upsertUserSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: 'Invalid user payload' }, 400);
    }

    const state = await store.getState();
    const actor = c.get('user');
    const emailLower = parsed.data.email.toLowerCase();
    const existing = state.users.find((u) => u.email.toLowerCase() === emailLower);

    let nextUsers: StoredUser[];
    let targetId: string;
    if (existing) {
      targetId = existing.id;
      nextUsers = state.users.map((u) =>
        u.id === existing.id
          ? {
              ...u,
              name: parsed.data.name,
              role: parsed.data.role,
              status: 'ACTIVE',
              facilityId: parsed.data.facilityId || undefined,
              ...(parsed.data.password ? { passwordHash: hashPassword(parsed.data.password) } : {}),
            }
          : u,
      );
    } else {
      targetId = `user-${crypto.randomUUID().slice(0, 8)}`;
      const newUser: StoredUser = {
        id: targetId,
        email: emailLower,
        name: parsed.data.name,
        role: parsed.data.role,
        passwordHash: hashPassword(parsed.data.password ?? crypto.randomUUID()),
        ...(parsed.data.facilityId ? { facilityId: parsed.data.facilityId } : {}),
        status: 'ACTIVE',
      };
      nextUsers = [...state.users, newUser];
    }

    const nextAudit = appendAuditEntry(
      state.auditLog,
      state.currentSimDay,
      actor,
      'USER_UPDATED',
      targetId,
      `${existing ? 'Updated' : 'Invited'} ${parsed.data.role} ${emailLower}${parsed.data.facilityId ? ` (facility ${parsed.data.facilityId})` : ''}`,
    );

    await store.setState({
      ...state,
      users: nextUsers,
      auditLog: nextAudit,
    });

    return c.json({ users: serializeUsers(nextUsers) });
  });

  app.delete('/api/users/:id', auth, requireRole(['DIRECTOR']), async (c) => {
    const userId = c.req.param('id');
    const actor = c.get('user');
    if (actor.id === userId) {
      return c.json({ error: 'Cannot delete the currently signed-in user' }, 400);
    }

    const state = await store.getState();
    const target = state.users.find((u) => u.id === userId);
    if (!target) {
      return c.json({ error: 'User not found' }, 404);
    }

    const nextAudit = appendAuditEntry(
      state.auditLog,
      state.currentSimDay,
      actor,
      'USER_UPDATED',
      userId,
      `Removed operator ${target.email} (${target.role})`,
    );

    await store.setState({
      ...state,
      users: state.users.filter((u) => u.id !== userId),
      auditLog: nextAudit,
    });

    return c.json({ removed: true });
  });
}
