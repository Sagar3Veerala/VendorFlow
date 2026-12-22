import { useEffect, useState } from 'react';
import { Copy, KeyRound, Loader2, RefreshCw, UserPlus } from 'lucide-react';
import { apiFetch, copyToClipboard, formatTimestamp } from '../lib/api';
import { StatusText } from './StatusIndicators';
import type { InternalRole, SafeInternalUser } from '../types';

export function UsersView({ currentUser }: { currentUser: SafeInternalUser }) {
  const [users, setUsers] = useState<SafeInternalUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState<{ text: string; link?: string } | null>(null);

  // Add user state
  const [showAdd, setShowAdd] = useState(false);
  const [addName, setAddName] = useState('');
  const [addEmail, setAddEmail] = useState('');
  const [addRole, setAddRole] = useState<InternalRole>('Approver');
  const [saving, setSaving] = useState(false);

  // Edit user state
  const [editing, setEditing] = useState<SafeInternalUser | null>(null);
  const [editName, setEditName] = useState('');
  const [editRole, setEditRole] = useState<InternalRole>('Approver');
  const [editStatus, setEditStatus] = useState<'Active' | 'Inactive'>('Active');

  async function loadUsers() {
    setLoading(true);
    try {
      const res = await apiFetch<{ users: SafeInternalUser[] }>('/api/users');
      setUsers(res.users);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load users.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadUsers();
  }, []);

  async function handleAddUser(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice(null);
    setSaving(true);
    try {
      const res = await apiFetch<{ user: SafeInternalUser; activationLink: string }>(
        '/api/users',
        {
          method: 'POST',
          body: JSON.stringify({ name: addName, email: addEmail, role: addRole }),
        },
      );
      setNotice({
        text: `Activation link created for ${res.user.email} (${res.user.role}). Share this one-time link:`,
        link: res.activationLink,
      });
      setAddName('');
      setAddEmail('');
      setAddRole('Approver');
      setShowAdd(false);
      await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add user.');
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setError('');
    setSaving(true);
    try {
      await apiFetch(`/api/users/${encodeURIComponent(editing.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editName,
          role: editRole,
          status: editing.status === 'Invited' ? undefined : editStatus,
        }),
      });
      setNotice({ text: `Updated ${editName}'s account.` });
      setEditing(null);
      await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update user.');
    } finally {
      setSaving(false);
    }
  }

  async function handleResendInvite(user: SafeInternalUser) {
    setError('');
    try {
      const res = await apiFetch<{ activationLink: string }>(
        `/api/users/${encodeURIComponent(user.id)}/resend-invite`,
        { method: 'POST' },
      );
      setNotice({
        text: `Fresh activation link issued for ${user.email}:`,
        link: res.activationLink,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not resend activation link.');
    }
  }

  async function handleResetPassword(user: SafeInternalUser) {
    setError('');
    try {
      const res = await apiFetch<{ resetLink: string }>(
        `/api/users/${encodeURIComponent(user.id)}/reset-password`,
        { method: 'POST' },
      );
      setNotice({
        text: `24-hour password reset link issued for ${user.email}:`,
        link: res.resetLink,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not issue reset link.');
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[14px] text-[#64748B]">
          Manage Admin and Approver accounts, one-time activation links, and 24-hour password resets.
        </p>
        <button
          type="button"
          onClick={() => {
            setShowAdd((s) => !s);
            setEditing(null);
          }}
          className="h-9 px-4 rounded-lg bg-[#4338CA] hover:bg-[#3730A3] text-white text-[13px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
        >
          <UserPlus className="w-4 h-4" />
          <span>Add employee</span>
        </button>
      </div>

      {error && (
        <div className="bg-[#FFF1F2] border border-[#FECDD3] rounded-lg px-4 py-2.5 text-[13px] text-[#BE123C]">
          {error}
        </div>
      )}

      {notice && (
        <div className="bg-[#EEF2FF] border border-[#C7D2FE] rounded-xl px-5 py-3.5 space-y-2">
          <div className="text-[13px] font-medium text-[#312E81]">{notice.text}</div>
          {notice.link && (
            <div className="flex items-center gap-2">
              <code className="flex-1 text-[12px] font-mono bg-white border border-[#C7D2FE] rounded-lg px-3 py-2 truncate text-[#111827]">
                {notice.link}
              </code>
              <button
                type="button"
                onClick={() => copyToClipboard(notice.link!)}
                className="h-8 px-3 rounded-lg bg-white border border-[#C7D2FE] text-[12px] font-medium text-[#312E81] inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Copy</span>
              </button>
            </div>
          )}
        </div>
      )}

      {showAdd && (
        <form
          onSubmit={handleAddUser}
          className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-4"
        >
          <h2 className="text-[15px] font-semibold text-[#111827]">Add an employee</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-[12px] font-medium text-[#475569] mb-1">
                Employee name *
              </label>
              <input
                type="text"
                required
                value={addName}
                onChange={(e) => setAddName(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-[14px] focus:border-[#4338CA] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#475569] mb-1">
                Work email *
              </label>
              <input
                type="email"
                required
                value={addEmail}
                onChange={(e) => setAddEmail(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-[14px] focus:border-[#4338CA] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#475569] mb-1">
                Role
              </label>
              <select
                value={addRole}
                onChange={(e) => setAddRole(e.target.value as InternalRole)}
                className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white text-[14px] focus:border-[#4338CA] focus:outline-none"
              >
                <option value="Approver">Approver</option>
                <option value="Admin">Admin</option>
              </select>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="submit"
              disabled={saving}
              className="h-9 px-4 rounded-lg bg-[#4338CA] hover:bg-[#3730A3] text-white text-[13px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Create activation link</span>
            </button>
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="h-9 px-4 rounded-lg border border-[#E2E8F0] text-[13px] font-medium text-[#475569] cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {editing && (
        <form
          onSubmit={handleSaveEdit}
          className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-4"
        >
          <h2 className="text-[15px] font-semibold text-[#111827]">
            Update {editing.email}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-[12px] font-medium text-[#475569] mb-1">
                Employee name
              </label>
              <input
                type="text"
                required
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-[14px] focus:border-[#4338CA] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#475569] mb-1">
                Role
              </label>
              <select
                value={editRole}
                disabled={editing.id === currentUser.id}
                onChange={(e) => setEditRole(e.target.value as InternalRole)}
                className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white disabled:bg-[#F8FAFC] text-[14px] focus:border-[#4338CA] focus:outline-none"
              >
                <option value="Approver">Approver</option>
                <option value="Admin">Admin</option>
              </select>
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#475569] mb-1">
                Status
              </label>
              <select
                value={editing.status === 'Invited' ? 'Invited' : editStatus}
                disabled={editing.id === currentUser.id || editing.status === 'Invited'}
                onChange={(e) => setEditStatus(e.target.value as 'Active' | 'Inactive')}
                className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white disabled:bg-[#F8FAFC] text-[14px] focus:border-[#4338CA] focus:outline-none"
              >
                {editing.status === 'Invited' ? (
                  <option value="Invited">Invited</option>
                ) : (
                  <>
                    <option value="Active">Active</option>
                    <option value="Inactive">Inactive</option>
                  </>
                )}
              </select>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="submit"
              disabled={saving}
              className="h-9 px-4 rounded-lg bg-[#4338CA] hover:bg-[#3730A3] text-white text-[13px] font-medium cursor-pointer"
            >
              Save changes
            </button>
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="h-9 px-4 rounded-lg border border-[#E2E8F0] text-[13px] font-medium text-[#475569] cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      <div className="bg-white border border-[#E2E8F0] rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[12px] font-medium text-[#64748B]">
                <th className="py-2.5 px-5 whitespace-nowrap">Employee</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Email</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Role</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Last sign-in</th>
                <th className="py-2.5 px-5 text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F5F9] text-[13px]">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-[#64748B]">
                    Loading users…
                  </td>
                </tr>
              ) : (
                users.map((u) => (
                  <tr key={u.id} className="hover:bg-[#F8FAFC]">
                    <td className="py-3 px-5 font-medium text-[#111827] whitespace-nowrap">
                      {u.name}
                      {u.id === currentUser.id && (
                        <span className="ml-1.5 text-[12px] font-normal text-[#64748B]">(you)</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-[#475569]">{u.email}</td>
                    <td className="py-3 px-4 text-[#334155] whitespace-nowrap">{u.role}</td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <StatusText
                        status={u.status === 'Active' ? 'Approved' : u.status === 'Invited' ? 'Pending' : 'Rejected'}
                        labelOverride={u.status}
                      />
                    </td>
                    <td className="py-3 px-4 text-[12px] text-[#64748B] whitespace-nowrap tabular-nums">
                      {formatTimestamp(u.lastLogin)}
                    </td>
                    <td className="py-3 px-5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-3 text-[12px] font-medium">
                        <button
                          type="button"
                          onClick={() => {
                            setEditing(u);
                            setEditName(u.name);
                            setEditRole(u.role);
                            setEditStatus(u.status === 'Inactive' ? 'Inactive' : 'Active');
                            setShowAdd(false);
                          }}
                          className="text-[#4338CA] hover:text-[#3730A3] cursor-pointer"
                        >
                          Edit
                        </button>
                        {u.status === 'Invited' && (
                          <button
                            type="button"
                            onClick={() => handleResendInvite(u)}
                            className="text-[#475569] hover:text-[#111827] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <RefreshCw className="w-3 h-3" />
                            <span>Resend</span>
                          </button>
                        )}
                        {u.status === 'Active' && (
                          <button
                            type="button"
                            onClick={() => handleResetPassword(u)}
                            className="text-[#475569] hover:text-[#111827] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <KeyRound className="w-3 h-3" />
                            <span>Reset link</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
