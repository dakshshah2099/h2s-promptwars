import { useEffect, useState, type RefObject } from 'react';
import { Trash2, UserPlus, Users, X } from 'lucide-react';
import type { Facility, OperatorRole } from '../engine/types.js';

interface ManagedUser {
  id: string;
  email: string;
  name: string;
  role: OperatorRole;
  facilityId: string | null;
}

interface UsersDialogProps {
  dialogRef: RefObject<HTMLDialogElement | null>;
  facilities: Facility[];
  currentUserId: string;
}

export function UsersDialog({ dialogRef, facilities, currentUserId }: UsersDialogProps) {
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState<OperatorRole>('PHARMACIST');
  const [facilityId, setFacilityId] = useState(facilities[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function loadUsers() {
    const res = await fetch('/api/users');
    if (res.ok) {
      const data = (await res.json()) as { users: ManagedUser[] };
      setUsers(data.users);
    }
  }

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    const onShow = () => void loadUsers();
    el.addEventListener('toggle', onShow);
    return () => el.removeEventListener('toggle', onShow);
  }, [dialogRef]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch('/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email,
          name,
          role,
          facilityId: role === 'PHARMACIST' && facilityId ? facilityId : undefined,
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setError(body.error ?? 'Failed to save operator');
        return;
      }
      const data = (await res.json()) as { users: ManagedUser[] };
      setUsers(data.users);
      setEmail('');
      setName('');
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(id: string) {
    setError(null);
    const res = await fetch(`/api/users/${id}`, { method: 'DELETE' });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      setError(body.error ?? 'Failed to delete operator');
      return;
    }
    setUsers((prev) => prev.filter((u) => u.id !== id));
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="users-dialog-title"
      className="m-auto w-full max-w-2xl rounded-2xl border border-[#D4CBBC] bg-white p-6 text-[#1C1917]"
    >
      <div className="flex items-start justify-between gap-4">
        <h1 id="users-dialog-title" className="flex items-center gap-2 text-base font-bold">
          <Users className="h-4 w-4 text-[#7B2CBF]" aria-hidden="true" />
          Operator &amp; Facility Access
        </h1>
        <form method="dialog">
          <button
            type="submit"
            aria-label="Close users dialog"
            className="rounded-lg border border-[#D4CBBC] p-1.5 text-[#57534E] hover:bg-[#F4F1EA]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </form>
      </div>

      <form onSubmit={handleSave} className="mt-4 grid gap-3 rounded-xl border border-[#E5DFD3] bg-[#FBFBF9] p-4 text-xs sm:grid-cols-2">
        <div>
          <label htmlFor="user-email" className="block font-medium text-[#57534E]">
            Email
          </label>
          <input
            id="user-email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="pharmacist@clinic.org"
            className="mt-1 w-full rounded-lg border border-[#D4CBBC] bg-white px-3 py-1.5 text-sm"
          />
        </div>
        <div>
          <label htmlFor="user-name" className="block font-medium text-[#57534E]">
            Full Name
          </label>
          <input
            id="user-name"
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Dr. A. Patel"
            className="mt-1 w-full rounded-lg border border-[#D4CBBC] bg-white px-3 py-1.5 text-sm"
          />
        </div>
        <div>
          <label htmlFor="user-role" className="block font-medium text-[#57534E]">
            Role
          </label>
          <select
            id="user-role"
            value={role}
            onChange={(e) => setRole(e.target.value as OperatorRole)}
            className="mt-1 w-full rounded-lg border border-[#D4CBBC] bg-white px-3 py-1.5 text-sm"
          >
            <option value="PHARMACIST">PHARMACIST (Facility-scoped Dispense &amp; Receive)</option>
            <option value="OFFICER">OFFICER (Network Triage &amp; Approvals)</option>
            <option value="DIRECTOR">DIRECTOR (Full Network Admin)</option>
          </select>
        </div>
        <div>
          <label htmlFor="user-fac" className="block font-medium text-[#57534E]">
            Assigned Facility (Pharmacist Scope)
          </label>
          <select
            id="user-fac"
            value={facilityId}
            disabled={role !== 'PHARMACIST'}
            onChange={(e) => setFacilityId(e.target.value)}
            className="mt-1 w-full rounded-lg border border-[#D4CBBC] bg-white px-3 py-1.5 text-sm disabled:opacity-50"
          >
            <option value="">All Facilities (Unscoped)</option>
            {facilities.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-2 flex items-center justify-between gap-2">
          {error ? (
            <span role="alert" className="text-red-700">
              {error}
            </span>
          ) : (
            <span />
          )}
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#7B2CBF] px-3.5 py-1.5 font-semibold text-white hover:bg-[#6B21A8] disabled:opacity-50"
          >
            <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
            Add / Update Operator
          </button>
        </div>
      </form>

      <div className="mt-4 max-h-60 space-y-2 overflow-y-auto text-xs">
        {users.map((u) => (
          <div
            key={u.id}
            className="flex items-center justify-between gap-3 rounded-lg border border-[#E5DFD3] px-3.5 py-2"
          >
            <div>
              <span className="font-semibold text-[#1C1917]">{u.name}</span>{' '}
              <span className="text-[#57534E]">({u.email})</span>
              <span className="ml-2 rounded border border-[#D4CBBC] bg-[#F4F1EA] px-1.5 py-0.5 font-mono-code text-[10px] font-semibold text-[#7B2CBF]">
                {u.role}
              </span>
              {u.facilityId && (
                <span className="ml-1.5 font-mono-code text-[11px] text-[#57534E]">
                  · {facilities.find((f) => f.id === u.facilityId)?.name ?? u.facilityId}
                </span>
              )}
            </div>
            {u.id !== currentUserId && (
              <button
                type="button"
                aria-label={`Remove ${u.email}`}
                onClick={() => void handleDelete(u.id)}
                className="rounded-md border border-[#D4CBBC] p-1 text-[#57534E] hover:border-red-300 hover:text-red-700"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        ))}
      </div>
    </dialog>
  );
}
