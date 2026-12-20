import { useEffect, useState, useCallback } from 'react';
import { UserPlus } from 'lucide-react';
import { listMembersApi, addMemberApi, updateMemberApi } from '../services/organization.service';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { extractErrorMessage } from '../services/api';
import StatusBadge from '../components/ui/StatusBadge';
import { LoadingSkeleton, ErrorBanner } from '../components/ui/StateDisplay';
import { formatLabel } from '../utils/formatters';

export default function Team() {
  const { role } = useAuth();
  const { showToast } = useToast();
  const canManage = ['owner', 'admin'].includes(role);

  const [members, setMembers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [form, setForm] = useState({
    name: '',
    email: '',
    password: '',
    role: 'employee',
    capabilities: [],
    department: 'Engineering',
    jobTitle: '',
    managerId: ''
  });

  const loadMembers = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const list = await listMembersApi();
      setMembers(list);
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to load team members'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMembers();
  }, [loadMembers]);

  const approverCandidates = members.filter((m) =>
    ['owner', 'admin', 'manager'].includes(m.role) && m.status === 'active'
  );

  const handleAddMember = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await addMemberApi({
        ...form,
        managerId: form.managerId || null
      });
      showToast('Team member added successfully', 'success');
      setForm({
        name: '',
        email: '',
        password: '',
        role: 'employee',
        capabilities: [],
        department: 'Engineering',
        jobTitle: '',
        managerId: ''
      });
      setShowAddForm(false);
      await loadMembers();
    } catch (err) {
      showToast(extractErrorMessage(err, 'Failed to add member'), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleManagerChange = async (membershipId, managerId) => {
    try {
      await updateMemberApi(membershipId, { managerId: managerId || null });
      showToast('Reporting manager updated', 'success');
      await loadMembers();
    } catch (err) {
      showToast(extractErrorMessage(err, 'Failed to update member'), 'error');
    }
  };

  const handleRoleChange = async (membershipId, newRole) => {
    try {
      await updateMemberApi(membershipId, { role: newRole });
      showToast('Member role updated', 'success');
      await loadMembers();
    } catch (err) {
      showToast(extractErrorMessage(err, 'Failed to update role'), 'error');
    }
  };

  const handleCapabilityToggle = async (member, cap) => {
    const current = Array.isArray(member.capabilities) ? member.capabilities : [];
    const next = current.includes(cap)
      ? current.filter((c) => c !== cap)
      : [...current, cap];
    try {
      await updateMemberApi(member._id, { capabilities: next });
      showToast(`${formatLabel(cap)} capability updated`, 'success');
      await loadMembers();
    } catch (err) {
      showToast(extractErrorMessage(err, 'Failed to update capabilities'), 'error');
    }
  };

  if (loading) return <LoadingSkeleton rows={5} />;
  if (error) return <ErrorBanner message={error} onRetry={loadMembers} />;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Team Management</h1>
          <p className="text-sm text-slate-600">
            Manage organization members, roles, and reporting managers for approval routing.
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={() => setShowAddForm((prev) => !prev)}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
          >
            <UserPlus className="h-4 w-4" />
            {showAddForm ? 'Close Form' : 'Add Member'}
          </button>
        )}
      </div>

      {showAddForm && canManage && (
        <form
          onSubmit={handleAddMember}
          className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-4"
        >
          <h2 className="text-sm font-semibold text-slate-900">Add Organization Member</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="member-full-name" className="block text-xs font-medium text-slate-700">
                Full Name
              </label>
              <input
                id="member-full-name"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="member-email" className="block text-xs font-medium text-slate-700">
                Email
              </label>
              <input
                id="member-email"
                type="email"
                required
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="member-password" className="block text-xs font-medium text-slate-700">
                Temporary Password
              </label>
              <input
                id="member-password"
                type="password"
                minLength={8}
                required
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Role</label>
              <select
                value={form.role}
                onChange={(e) => setForm({ ...form, role: e.target.value })}
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="employee">Employee</option>
                <option value="manager">Manager</option>
                <option value="hr">HR</option>
                {role === 'owner' && <option value="admin">Admin</option>}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Department</label>
              <input
                required
                value={form.department}
                onChange={(e) => setForm({ ...form, department: e.target.value })}
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Reporting Manager</label>
              <select
                value={form.managerId}
                onChange={(e) => setForm({ ...form, managerId: e.target.value })}
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">None assigned</option>
                {approverCandidates.map((c) => (
                  <option key={c.userId} value={c.userId}>
                    {c.name} ({formatLabel(c.role)})
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2 lg:col-span-3">
              <span className="block text-xs font-medium text-slate-700 mb-1.5">
                Operational Capabilities (Optional)
              </span>
              <div className="flex flex-wrap items-center gap-4">
                {['finance', 'procurement'].map((cap) => {
                  const checked = (form.capabilities || []).includes(cap);
                  return (
                    <label
                      key={cap}
                      className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          const next = e.target.checked
                            ? [...(form.capabilities || []), cap]
                            : (form.capabilities || []).filter((c) => c !== cap);
                          setForm({ ...form, capabilities: next });
                        }}
                        className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                      />
                      <span>{cap === 'finance' ? 'Finance' : 'Procurement'}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {submitting ? 'Adding...' : 'Create Member'}
            </button>
          </div>
        </form>
      )}

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50">
              <tr>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Member
                </th>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Role
                </th>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Capabilities
                </th>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Department
                </th>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Reporting Manager
                </th>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Status
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {members.map((m) => (
                <tr key={m._id} className="hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <p className="font-medium text-slate-900">{m.name}</p>
                    <p className="text-xs text-slate-500">{m.email}</p>
                  </td>
                  <td className="px-4 py-3">
                    {canManage && m.role !== 'owner' && (role === 'owner' || m.role !== 'admin') ? (
                      <select
                        value={m.role}
                        onChange={(e) => handleRoleChange(m._id, e.target.value)}
                        className="rounded-md border border-slate-300 px-2 py-1 text-xs"
                      >
                        <option value="employee">Employee</option>
                        <option value="manager">Manager</option>
                        <option value="hr">HR</option>
                        {role === 'owner' && <option value="admin">Admin</option>}
                      </select>
                    ) : (
                      <span className="font-medium text-slate-800">{formatLabel(m.role)}</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-2">
                      {['finance', 'procurement'].map((cap) => {
                        const checked = (m.capabilities || []).includes(cap);
                        const canEditCap =
                          canManage &&
                          (m.role !== 'owner' || role === 'owner') &&
                          (m.role !== 'admin' || role === 'owner');
                        return (
                          <label
                            key={cap}
                            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                              checked
                                ? 'border-indigo-300 bg-indigo-50 text-indigo-800'
                                : 'border-slate-200 bg-white text-slate-500'
                            } ${canEditCap ? 'cursor-pointer' : 'opacity-70'}`}
                          >
                            <input
                              type="checkbox"
                              className="sr-only"
                              disabled={!canEditCap}
                              checked={checked}
                              onChange={() => handleCapabilityToggle(m, cap)}
                            />
                            <span>{formatLabel(cap)}</span>
                          </label>
                        );
                      })}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-slate-600">{m.department}</td>
                  <td className="px-4 py-3">
                    {canManage && m.role !== 'owner' ? (
                      <select
                        value={m.manager?._id || ''}
                        onChange={(e) => handleManagerChange(m._id, e.target.value)}
                        className="rounded-md border border-slate-300 px-2 py-1 text-xs"
                      >
                        <option value="">None</option>
                        {approverCandidates
                          .filter((c) => String(c.userId) !== String(m.userId))
                          .map((c) => (
                            <option key={c.userId} value={c.userId}>
                              {c.name}
                            </option>
                          ))}
                      </select>
                    ) : (
                      <span className="text-slate-600">{m.manager?.name || '-'}</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={m.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
