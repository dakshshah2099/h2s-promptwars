import { useEffect, useState } from 'react';
import { Trash2, UserPlus, Users } from 'lucide-react';
import type { Facility, OperatorRole } from '../engine/types.js';
import { Pagination, usePagination } from './Pagination.js';

interface ManagedUser {
  id: string;
  email: string;
  name: string;
  role: OperatorRole;
  facilityId: string | null;
}

interface UsersTabProps {
  facilities: Facility[];
  currentUserId: string;
}

export function UsersTab({ facilities, currentUserId }: UsersTabProps) {
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState<OperatorRole>('PHARMACIST');
  const [facilityId, setFacilityId] = useState(facilities[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pagination = usePagination(users, 10);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch('/api/users');
        if (res.ok && active) {
          const data = (await res.json()) as { users: ManagedUser[] };
          setUsers(data.users);
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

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
    <div className="space-y-6">
      <section className="rounded-xl border border-[#D4CBBC] bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5DFD3] pb-3.5">
          <h2 className="flex items-center gap-2 font-display text-lg font-bold tracking-tight text-[#1C1917]">
            <Users className="h-4 w-4 text-[#7B2CBF]" aria-hidden="true" />
            Operator &amp; Facility Access ({users.length})
          </h2>
          <span className="font-mono-code text-[11px] font-semibold text-[#7B2CBF]">
            DIRECTOR ONLY
          </span>
        </div>

        <form
          onSubmit={handleSave}
          className="mt-4 grid gap-3 rounded-xl border border-[#E5DFD3] bg-[#FBFBF9] p-4 text-xs sm:grid-cols-2"
        >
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
              <span className="text-[#57534E]">
                Existing emails are updated in place with the new role and facility assignment.
              </span>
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

        {loading ? (
          <p className="mt-4 text-xs text-[#57534E]">Loading operators…</p>
        ) : (
          <>
            <div
              tabIndex={0}
              role="region"
              aria-label="Authorized operators table"
              className="table-wrapper mt-4 rounded-lg border border-[#E5DFD3]"
            >
              <table className="data-table text-left text-xs">
                <thead className="bg-[#F4F1EA] text-[#1C1917]">
                  <tr>
                    <th className="border-b border-[#E5DFD3] px-3.5 py-2.5 font-semibold">Name</th>
                    <th className="border-b border-[#E5DFD3] px-3.5 py-2.5 font-semibold">Email</th>
                    <th className="border-b border-[#E5DFD3] px-3.5 py-2.5 font-semibold">Role</th>
                    <th className="border-b border-[#E5DFD3] px-3.5 py-2.5 font-semibold">
                      Assigned Facility
                    </th>
                    <th className="border-b border-[#E5DFD3] px-3.5 py-2.5 font-semibold text-right">
                      Action
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5DFD3] bg-white">
                  {pagination.pageItems.map((u) => (
                    <tr key={u.id} className="hover:bg-[#FBFBF9]">
                      <th className="px-3.5 py-2.5 font-semibold text-[#1C1917]">{u.name}</th>
                      <td className="px-3.5 py-2.5 font-mono-code text-[#57534E]">{u.email}</td>
                      <td className="px-3.5 py-2.5">
                        <span className="rounded border border-[#D4CBBC] bg-[#F4F1EA] px-1.5 py-0.5 font-mono-code text-[10px] font-semibold text-[#7B2CBF]">
                          {u.role}
                        </span>
                      </td>
                      <td className="px-3.5 py-2.5 text-[#57534E]">
                        {u.facilityId
                          ? (facilities.find((f) => f.id === u.facilityId)?.name ?? u.facilityId)
                          : 'All Facilities'}
                      </td>
                      <td className="px-3.5 py-2.5 text-right">
                        {u.id !== currentUserId ? (
                          <button
                            type="button"
                            aria-label={`Remove ${u.email}`}
                            onClick={() => void handleDelete(u.id)}
                            className="inline-flex items-center gap-1 rounded-md border border-[#D4CBBC] px-2 py-1 text-xs text-[#57534E] hover:border-red-300 hover:text-red-700"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            Remove
                          </button>
                        ) : (
                          <span className="font-mono-code text-[11px] text-[#57534E]">Current</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination
              label="Operators table pagination"
              page={pagination.page}
              pageSize={pagination.pageSize}
              totalItems={pagination.totalItems}
              totalPages={pagination.totalPages}
              startIndex={pagination.startIndex}
              endIndex={pagination.endIndex}
              onPageChange={pagination.setPage}
              onPageSizeChange={pagination.setPageSize}
            />
          </>
        )}
      </section>
    </div>
  );
}
