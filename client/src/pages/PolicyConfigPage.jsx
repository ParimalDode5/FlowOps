import { useEffect, useState, useCallback } from 'react';
import { getWorkflowsApi, getWorkflowDetailsApi } from '../services/ops.service';
import { listMembersApi } from '../services/organization.service';
import { useAuth } from '../context/AuthContext';
import { extractErrorMessage } from '../services/api';
import WorkflowConfigWorkbench from '../components/workflows/WorkflowConfigWorkbench';
import { LoadingSkeleton, ErrorBanner } from '../components/ui/StateDisplay';

export default function PolicyConfigPage({ workflowType, title, subtitle }) {
  const { organization } = useAuth();
  const [workflow, setWorkflow] = useState(null);
  const [members, setMembers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [workflows, memberList] = await Promise.all([
        getWorkflowsApi(),
        listMembersApi().catch(() => [])
      ]);
      const match = workflows.find((w) => w.workflowType === workflowType);
      if (!match) {
        throw new Error(`No ${workflowType} workflow template found`);
      }
      const details = await getWorkflowDetailsApi(match._id);
      setWorkflow(details.workflow);
      setMembers(memberList);
    } catch (err) {
      setError(extractErrorMessage(err, `Failed to load ${workflowType} configuration`));
    } finally {
      setLoading(false);
    }
  }, [workflowType]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  if (loading && !workflow) return <LoadingSkeleton rows={6} />;
  if (error) return <ErrorBanner message={error} onRetry={loadData} />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">{title}</h1>
        <p className="text-sm text-slate-600">{subtitle}</p>
      </div>

      <WorkflowConfigWorkbench
        workflow={workflow}
        members={members}
        currency={organization?.currency || 'INR'}
        onUpdated={(updated) => {
          if (updated) {
            setWorkflow(updated);
          } else {
            loadData();
          }
        }}
      />
    </div>
  );
}
