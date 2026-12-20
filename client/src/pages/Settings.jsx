import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Save, ShieldAlert } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { updateProfileApi } from '../services/auth.service';
import {
  updateOrganizationApi,
  listMembersApi,
  transferOwnershipApi,
  deleteOrganizationApi
} from '../services/organization.service';
import { extractErrorMessage } from '../services/api';
import ConfirmDialog from '../components/ui/ConfirmDialog';
import { formatLabel } from '../utils/formatters';

const PRESET_CURRENCIES = [
  { code: 'INR', label: 'INR (₹)' },
  { code: 'USD', label: 'USD ($)' },
  { code: 'EUR', label: 'EUR (€)' },
  { code: 'GBP', label: 'GBP (£)' },
  { code: 'CAD', label: 'CAD (C$)' },
  { code: 'AUD', label: 'AUD (A$)' },
  { code: 'SGD', label: 'SGD (S$)' },
  { code: 'AED', label: 'AED (د.إ)' }
];

const PRESET_CODES = new Set(PRESET_CURRENCIES.map((c) => c.code));

export default function Settings() {
  const { user, organization, role, refreshSession, logout } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const canEditOrg = ['owner', 'admin'].includes(role);
  const isOwner = role === 'owner';

  const [profileForm, setProfileForm] = useState({
    name: user?.name || '',
    jobTitle: user?.jobTitle || ''
  });
  const [savingProfile, setSavingProfile] = useState(false);

  const initialCurrency = (organization?.currency || 'INR').toUpperCase();
  const [orgForm, setOrgForm] = useState({
    name: organization?.name || '',
    industry: organization?.industry || '',
    currency: initialCurrency
  });
  const [useCustomCurrency, setUseCustomCurrency] = useState(
    Boolean(initialCurrency) && !PRESET_CODES.has(initialCurrency)
  );
  const [savingOrg, setSavingOrg] = useState(false);

  useEffect(() => {
    const nextCur = (organization?.currency || 'INR').toUpperCase();
    setOrgForm({
      name: organization?.name || '',
      industry: organization?.industry || '',
      currency: nextCur
    });
    setUseCustomCurrency(Boolean(nextCur) && !PRESET_CODES.has(nextCur));
  }, [organization?.name, organization?.industry, organization?.currency]);

  const [members, setMembers] = useState([]);
  const [newOwnerUserId, setNewOwnerUserId] = useState('');
  const [transferOpen, setTransferOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [dangerProcessing, setDangerProcessing] = useState(false);

  useEffect(() => {
    if (isOwner) {
      listMembersApi()
        .then((list) => setMembers(list.filter((m) => String(m.userId) !== String(user?._id) && m.status === 'active')))
        .catch(() => {});
    }
  }, [isOwner, user?._id]);

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      await updateProfileApi(profileForm);
      await refreshSession();
      showToast('Profile updated', 'success');
    } catch (err) {
      showToast(extractErrorMessage(err, 'Failed to update profile'), 'error');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSaveOrg = async (e) => {
    e.preventDefault();
    const normalizedCurrency = String(orgForm.currency || '').trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(normalizedCurrency)) {
      showToast('Currency code must be exactly 3 uppercase letters (e.g. GBP, AED, JPY)', 'error');
      return;
    }
    setSavingOrg(true);
    try {
      await updateOrganizationApi({ ...orgForm, currency: normalizedCurrency });
      await refreshSession();
      showToast('Organization settings updated', 'success');
    } catch (err) {
      showToast(extractErrorMessage(err, 'Failed to update organization'), 'error');
    } finally {
      setSavingOrg(false);
    }
  };

  const handleTransferOwnership = async () => {
    if (!newOwnerUserId) return;
    setDangerProcessing(true);
    try {
      await transferOwnershipApi(newOwnerUserId);
      setTransferOpen(false);
      await refreshSession();
      showToast('Workspace ownership transferred', 'success');
    } catch (err) {
      showToast(extractErrorMessage(err, 'Failed to transfer ownership'), 'error');
    } finally {
      setDangerProcessing(false);
    }
  };

  const handleDeleteOrganization = async () => {
    setDangerProcessing(true);
    try {
      await deleteOrganizationApi();
      setDeleteOpen(false);
      await logout();
      showToast('Organization workspace deleted', 'info');
      navigate('/login');
    } catch (err) {
      showToast(extractErrorMessage(err, 'Failed to delete organization'), 'error');
    } finally {
      setDangerProcessing(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Profile & Settings</h1>
        <p className="text-sm text-slate-600">
          Manage your account information and workspace preferences.
        </p>
      </div>

      <form
        onSubmit={handleSaveProfile}
        className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-4"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">Personal Profile</h2>
          <span className="rounded bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700">
            Role: {formatLabel(role)}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-slate-700">Full Name</label>
            <input
              required
              value={profileForm.name}
              onChange={(e) => setProfileForm({ ...profileForm, name: e.target.value })}
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700">Job Title</label>
            <input
              value={profileForm.jobTitle}
              onChange={(e) => setProfileForm({ ...profileForm, jobTitle: e.target.value })}
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium text-slate-700">Email</label>
          <input
            disabled
            value={user?.email || ''}
            className="mt-1 block w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-500"
          />
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={savingProfile}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            {savingProfile ? 'Saving...' : 'Save Profile'}
          </button>
        </div>
      </form>

      {canEditOrg && (
        <form
          onSubmit={handleSaveOrg}
          className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-4"
        >
          <h2 className="text-sm font-semibold text-slate-900">Organization Workspace</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-sm font-medium text-slate-700">Company Name</label>
              <input
                required
                value={orgForm.name}
                onChange={(e) => setOrgForm({ ...orgForm, name: e.target.value })}
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="org-currency-select" className="block text-sm font-medium text-slate-700">
                Currency
              </label>
              <select
                id="org-currency-select"
                value={useCustomCurrency ? 'CUSTOM' : orgForm.currency}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === 'CUSTOM') {
                    setUseCustomCurrency(true);
                    setOrgForm((prev) => ({
                      ...prev,
                      currency: PRESET_CODES.has(prev.currency) ? '' : prev.currency
                    }));
                  } else {
                    setUseCustomCurrency(false);
                    setOrgForm((prev) => ({ ...prev, currency: val }));
                  }
                }}
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {PRESET_CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.label}
                  </option>
                ))}
                <option value="CUSTOM">Custom 3-letter ISO code...</option>
              </select>
              {useCustomCurrency && (
                <input
                  type="text"
                  maxLength={3}
                  required
                  aria-label="Custom ISO Currency Code"
                  value={orgForm.currency}
                  onChange={(e) =>
                    setOrgForm((prev) => ({
                      ...prev,
                      currency: e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3)
                    }))
                  }
                  placeholder="e.g. JPY"
                  className="mt-2 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase"
                />
              )}
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700">Industry</label>
            <input
              value={orgForm.industry}
              onChange={(e) => setOrgForm({ ...orgForm, industry: e.target.value })}
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingOrg}
              className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              {savingOrg ? 'Saving...' : 'Save Organization'}
            </button>
          </div>
        </form>
      )}

      {isOwner && (
        <section className="rounded-xl border border-rose-200 bg-white p-6 shadow-sm space-y-5">
          <div className="flex items-center gap-2 text-rose-800">
            <ShieldAlert className="h-4 w-4" />
            <h2 className="text-sm font-semibold">Owner Governance & Danger Zone</h2>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-slate-100 pb-4">
            <div className="flex-1">
              <label className="block text-sm font-medium text-slate-800">Transfer Ownership</label>
              <p className="text-xs text-slate-500 mb-2">
                Promote an active organization member to Owner. Your role will change to Admin.
              </p>
              <select
                value={newOwnerUserId}
                onChange={(e) => setNewOwnerUserId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">Select member...</option>
                {members.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.name} ({formatLabel(m.role)})
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              disabled={!newOwnerUserId}
              onClick={() => setTransferOpen(true)}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
            >
              Transfer Ownership
            </button>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium text-rose-800">Delete Organization Workspace</p>
              <p className="text-xs text-slate-500">
                Permanently deletes this workspace and all requests, workflows, and logs.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setDeleteOpen(true)}
              className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700"
            >
              Delete Organization
            </button>
          </div>
        </section>
      )}

      <ConfirmDialog
        open={transferOpen}
        title="Transfer workspace ownership?"
        message="You will become an Admin and the selected member will become the sole Owner."
        confirmLabel="Confirm Transfer"
        loading={dangerProcessing}
        onConfirm={handleTransferOwnership}
        onCancel={() => setTransferOpen(false)}
      />

      <ConfirmDialog
        open={deleteOpen}
        title="Delete organization workspace?"
        message="This permanently removes all organization data and cannot be undone."
        confirmLabel="Delete Permanently"
        tone="danger"
        loading={dangerProcessing}
        onConfirm={handleDeleteOrganization}
        onCancel={() => setDeleteOpen(false)}
      />
    </div>
  );
}
