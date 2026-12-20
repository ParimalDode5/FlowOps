import { useEffect, useState, useCallback } from 'react';
import { useParams, Link } from 'react-router-dom';
import { ArrowLeft, Maximize2 } from 'lucide-react';
import { getWorkflowDetailsApi } from '../services/ops.service';
import { listMembersApi } from '../services/organization.service';
import { useAuth } from '../context/AuthContext';
import { extractErrorMessage } from '../services/api';
import StatusBadge from '../components/ui/StatusBadge';
import { LoadingSkeleton, ErrorBanner } from '../components/ui/StateDisplay';
import { formatDateTime, formatLabel } from '../utils/formatters';
import WorkflowConfigWorkbench from '../components/workflows/WorkflowConfigWorkbench';

export default function WorkflowDetails() {
  const { id } = useParams();
  const { organization } = useAuth();

  const [details, setDetails] = useState(null);
  const [members, setMembers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadWorkflow = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [data, memberList] = await Promise.all([
        getWorkflowDetailsApi(id),
        listMembersApi().catch(() => [])
      ]);
      setDetails(data);
      setMembers(Array.isArray(memberList) ? memberList : []);
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to load workflow details'));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadWorkflow();
  }, [loadWorkflow]);

  if (loading) return <LoadingSkeleton rows={5} />;
  if (error) return <ErrorBanner message={error} onRetry={loadWorkflow} />;
  if (!details) return null;

  const { workflow, stats, recentExecutions } = details;
  const currency = organization?.currency || 'INR';

  return (
    <div className="space-y-6">
      <div>
        <Link
          to="/workflows"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 mb-2"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Workflows
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-xl font-bold text-slate-900">{workflow.name}</h1>
          <StatusBadge status={workflow.isActive ? 'active' : 'inactive'} />
          <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
            Published v{workflow.version}
          </span>
          <span
            className={`rounded px-2.5 py-0.5 text-xs font-semibold ${
              workflow.executionMode === 'graph'
                ? 'bg-violet-50 text-violet-700 border border-violet-200'
                : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
            }`}
          >
            Active Mode: {workflow.executionMode === 'graph' ? 'Visual Graph' : 'Linear Stages'}
          </span>
          <Link
            to={`/workflows/${workflow._id}/builder`}
            className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <Maximize2 className="h-3.5 w-3.5" />
            Open Full-Screen Designer
          </Link>
        </div>
      </div>

      <WorkflowConfigWorkbench
        workflow={workflow}
        members={members}
        currency={currency}
        onUpdated={loadWorkflow}
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-sm font-semibold text-slate-900 mb-3">Execution Statistics</h2>
          <dl className="grid grid-cols-2 gap-3 text-xs">
            <div className="rounded-lg bg-slate-50 p-2.5">
              <dt className="text-slate-500">Total</dt>
              <dd className="text-lg font-semibold text-slate-900">{stats.total}</dd>
            </div>
            <div className="rounded-lg bg-emerald-50 p-2.5">
              <dt className="text-emerald-700">Completed</dt>
              <dd className="text-lg font-semibold text-emerald-900">{stats.completed}</dd>
            </div>
            <div className="rounded-lg bg-amber-50 p-2.5">
              <dt className="text-amber-700">Waiting</dt>
              <dd className="text-lg font-semibold text-amber-900">{stats.waiting_for_approval}</dd>
            </div>
            <div className="rounded-lg bg-rose-50 p-2.5">
              <dt className="text-rose-700">Rejected</dt>
              <dd className="text-lg font-semibold text-rose-900">{stats.rejected}</dd>
            </div>
          </dl>
        </section>

        <section className="lg:col-span-2 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-sm font-semibold text-slate-900 mb-3">Recent Executions</h2>
          {recentExecutions.length === 0 ? (
            <p className="text-sm text-slate-500">No executions recorded for this workflow yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50">
                  <tr>
                    <th className="px-3 py-2 text-left text-xs font-semibold text-slate-500">Request</th>
                    <th className="px-3 py-2 text-left text-xs font-semibold text-slate-500">Requester</th>
                    <th className="px-3 py-2 text-left text-xs font-semibold text-slate-500">Version</th>
                    <th className="px-3 py-2 text-left text-xs font-semibold text-slate-500">Status</th>
                    <th className="px-3 py-2 text-left text-xs font-semibold text-slate-500">Started</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {recentExecutions.map((ex) => (
                    <tr key={ex._id}>
                      <td className="px-3 py-2.5 font-medium text-slate-900">
                        <Link to={`/requests/${ex.requestId?._id}`} className="hover:text-indigo-600">
                          {ex.requestId?.title || formatLabel(ex.workflowSnapshot?.workflowType)}
                        </Link>
                      </td>
                      <td className="px-3 py-2.5 text-slate-600">{ex.requesterId?.name}</td>
                      <td className="px-3 py-2.5 text-slate-600">v{ex.workflowSnapshot?.version}</td>
                      <td className="px-3 py-2.5">
                        <StatusBadge status={ex.status} />
                      </td>
                      <td className="px-3 py-2.5 text-slate-500">{formatDateTime(ex.startedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
