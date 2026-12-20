import { useEffect, useState, useCallback, Suspense, lazy } from 'react';
import { Link } from 'react-router-dom';
import { Activity, Eye } from 'lucide-react';
import { getExecutionsApi, getExecutionDetailsApi } from '../services/ops.service';
import { extractErrorMessage } from '../services/api';
import StatusBadge from '../components/ui/StatusBadge';
import { LoadingSkeleton, ErrorBanner, EmptyState } from '../components/ui/StateDisplay';
import { formatDateTime } from '../utils/formatters';

const ExecutionGraphViewer = lazy(() => import('../components/workflows/ExecutionGraphViewer'));
import LinearExecutionTimeline from '../components/workflows/LinearExecutionTimeline';

export default function ExecutionHistory() {
  const [executions, setExecutions] = useState([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [selectedDetails, setSelectedDetails] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadExecutions = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = statusFilter ? { status: statusFilter } : {};
      const list = await getExecutionsApi(params);
      setExecutions(list);
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to load execution history'));
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    loadExecutions();
  }, [loadExecutions]);

  const inspectExecution = async (id) => {
    try {
      const details = await getExecutionDetailsApi(id);
      setSelectedDetails(details);
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to inspect execution'));
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Execution History</h1>
          <p className="text-sm text-slate-600">
            Monitor persisted workflow runs, current approval stages, and execution timestamps.
          </p>
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700"
        >
          <option value="">All Statuses</option>
          <option value="waiting_for_approval">Waiting for Approval</option>
          <option value="completed">Completed</option>
          <option value="rejected">Rejected</option>
          <option value="failed">Failed</option>
        </select>
      </div>

      {loading ? (
        <LoadingSkeleton rows={5} />
      ) : error ? (
        <ErrorBanner message={error} onRetry={loadExecutions} />
      ) : executions.length === 0 ? (
        <EmptyState
          icon={Activity}
          title="No executions recorded"
          description="Workflow executions appear automatically when team members submit requests."
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Workflow
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Request
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Submitted By
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Current Stage
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Status
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Started / Completed
                  </th>
                  <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Inspect
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {executions.map((ex) => (
                  <tr key={ex._id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-900">{ex.workflowSnapshot?.name}</p>
                      <p className="text-xs text-slate-400">
                        v{ex.workflowSnapshot?.version} · #{String(ex._id).slice(-6)}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <Link
                        to={`/requests/${ex.requestId?._id}`}
                        className="font-medium text-indigo-600 hover:underline"
                      >
                        {ex.requestId?.title || 'Request'}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{ex.requesterId?.name}</td>
                    <td className="px-4 py-3 text-slate-600">{ex.currentStepName}</td>
                    <td className="px-4 py-3">
                      <StatusBadge status={ex.status} />
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500">
                      <p>Start: {formatDateTime(ex.startedAt)}</p>
                      {ex.completedAt && <p>End: {formatDateTime(ex.completedAt)}</p>}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => inspectExecution(ex._id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                      >
                        <Eye className="h-3.5 w-3.5" /> Trace
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {selectedDetails && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-4xl rounded-xl border border-slate-200 bg-white p-6 shadow-xl max-h-[90vh] overflow-y-auto space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Execution Trace · {selectedDetails.execution.workflowSnapshot?.name} (v
                  {selectedDetails.execution.workflowSnapshot?.version})
                </h3>
                <p className="text-xs text-slate-500">ID: {selectedDetails.execution._id}</p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDetails(null)}
                className="rounded-lg border border-slate-200 px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Close
              </button>
            </div>

            <div className="rounded-lg bg-slate-50 p-3 text-xs space-y-1">
              <p>
                <strong>Status:</strong> {selectedDetails.execution.status}
              </p>
              <p>
                <strong>Current Step:</strong> {selectedDetails.execution.currentStepName}
              </p>
              <p>
                <strong>Snapshot Mode:</strong>{' '}
                {selectedDetails.execution.workflowSnapshot?.executionMode === 'graph'
                  ? 'Visual Graph'
                  : 'Linear Stages'}{' '}
                (v{selectedDetails.execution.workflowSnapshot?.version || 1})
              </p>
              {selectedDetails.execution.error?.message && (
                <p className="text-rose-700">
                  <strong>Error:</strong> {selectedDetails.execution.error.message}
                </p>
              )}
            </div>

            {selectedDetails.execution.workflowSnapshot?.executionMode === 'graph' &&
            selectedDetails.execution.workflowSnapshot?.graph?.nodes?.length > 0 ? (
              <div className="space-y-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Visual Execution Path
                </h4>
                <Suspense fallback={<div className="text-xs text-slate-500">Loading graph...</div>}>
                  <ExecutionGraphViewer execution={selectedDetails.execution} />
                </Suspense>
              </div>
            ) : (
              <div className="space-y-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Sequential Execution Timeline
                </h4>
                <LinearExecutionTimeline execution={selectedDetails.execution} />
              </div>
            )}

            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">
                Activity Log
              </h4>
              <div className="space-y-2">
                {selectedDetails.activityLogs.map((log) => (
                  <div key={log._id} className="rounded border border-slate-100 px-3 py-2 text-xs">
                    <p className="font-medium text-slate-900">{log.description}</p>
                    <p className="text-slate-400">
                      {log.actorId?.name || 'System'} · {formatDateTime(log.createdAt)}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
