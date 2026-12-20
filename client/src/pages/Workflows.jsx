import { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { GitBranch, Settings2, Power } from 'lucide-react';
import { getWorkflowsApi, toggleWorkflowStatusApi } from '../services/ops.service';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { extractErrorMessage } from '../services/api';
import StatusBadge from '../components/ui/StatusBadge';
import { LoadingSkeleton, ErrorBanner, EmptyState } from '../components/ui/StateDisplay';
import { formatCurrency, formatDateTime, formatLabel } from '../utils/formatters';

export default function Workflows() {
  const { organization } = useAuth();
  const { showToast } = useToast();
  const [workflows, setWorkflows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [togglingId, setTogglingId] = useState(null);

  const loadWorkflows = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const list = await getWorkflowsApi();
      setWorkflows(list);
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to load workflows'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadWorkflows();
  }, [loadWorkflows]);

  const handleToggle = async (wf) => {
    setTogglingId(wf._id);
    try {
      const updated = await toggleWorkflowStatusApi(wf._id, !wf.isActive);
      setWorkflows((prev) =>
        prev.map((item) => (item._id === wf._id ? { ...item, isActive: updated.isActive } : item))
      );
      showToast(`${wf.name} ${updated.isActive ? 'activated' : 'deactivated'}`, 'success');
    } catch (err) {
      showToast(extractErrorMessage(err, 'Failed to update workflow status'), 'error');
    } finally {
      setTogglingId(null);
    }
  };

  if (loading) return <LoadingSkeleton rows={3} />;
  if (error) return <ErrorBanner message={error} onRetry={loadWorkflows} />;

  const currency = organization?.currency || 'INR';

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Workflow Templates</h1>
        <p className="text-sm text-slate-600">
          Configure approval rules and escalation thresholds. Running executions always keep a snapshot of the version active when submitted.
        </p>
      </div>

      {workflows.length === 0 ? (
        <EmptyState title="No workflow templates" description="Default workflow templates will appear here." />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {workflows.map((wf) => (
            <div key={wf._id} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm flex flex-col justify-between">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="rounded-lg bg-indigo-50 p-2 text-indigo-600">
                      <GitBranch className="h-5 w-5" />
                    </div>
                    <div>
                      <h2 className="text-base font-semibold text-slate-900">{wf.name}</h2>
                      <p className="text-xs text-slate-500">
                        {formatLabel(wf.workflowType)} · v{wf.version}
                      </p>
                    </div>
                  </div>
                  <StatusBadge status={wf.isActive ? 'active' : 'inactive'} />
                </div>

                <p className="mt-3 text-sm text-slate-600">{wf.description}</p>

                <div className="mt-4 rounded-lg bg-slate-50 p-3 text-xs space-y-1.5">
                  {wf.workflowType !== 'leave' && (
                    <div className="flex justify-between">
                      <span className="text-slate-500">Escalation Threshold</span>
                      <span className="font-semibold text-slate-900">
                        {formatCurrency(wf.config?.escalationThreshold ?? 10000, currency)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span className="text-slate-500">Total Executions</span>
                    <span className="font-semibold text-slate-900">{wf.stats?.total ?? 0}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Completed / Rejected</span>
                    <span className="font-medium text-slate-800">
                      {wf.stats?.completed ?? 0} / {wf.stats?.rejected ?? 0}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Updated</span>
                    <span className="text-slate-600">{formatDateTime(wf.updatedAt)}</span>
                  </div>
                </div>
              </div>

              <div className="mt-5 flex items-center justify-between gap-2 pt-4 border-t border-slate-100">
                <button
                  type="button"
                  disabled={togglingId === wf._id}
                  onClick={() => handleToggle(wf)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  <Power className="h-3.5 w-3.5" />
                  {wf.isActive ? 'Deactivate' : 'Activate'}
                </button>

                <div className="flex items-center gap-2">
                  <Link
                    to={`/workflows/${wf._id}/builder`}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                  >
                    <GitBranch className="h-3.5 w-3.5" />
                    Designer
                  </Link>
                  <Link
                    to={`/workflows/${wf._id}`}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                  >
                    <Settings2 className="h-3.5 w-3.5" />
                    Configure
                  </Link>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
