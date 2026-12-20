import { useEffect, useState, useCallback } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { getWorkflowDetailsApi } from '../services/ops.service';
import { listMembersApi } from '../services/organization.service';
import { useAuth } from '../context/AuthContext';
import { extractErrorMessage } from '../services/api';
import { LoadingSkeleton, ErrorBanner } from '../components/ui/StateDisplay';
import VisualWorkflowEditor from '../components/workflows/VisualWorkflowEditor';

export default function WorkflowBuilderPage() {
  const { workflowId } = useParams();
  const navigate = useNavigate();
  const { role } = useAuth();

  const [workflow, setWorkflow] = useState(null);
  const [members, setMembers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadBuilderData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [details, memberList] = await Promise.all([
        getWorkflowDetailsApi(workflowId),
        listMembersApi().catch(() => [])
      ]);
      setWorkflow(details.workflow);
      setMembers(Array.isArray(memberList) ? memberList : []);
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to load workflow designer'));
    } finally {
      setLoading(false);
    }
  }, [workflowId]);

  useEffect(() => {
    loadBuilderData();
  }, [loadBuilderData]);

  if (loading && !workflow) {
    return (
      <div className="h-[100dvh] w-full bg-slate-50 p-6">
        <LoadingSkeleton rows={6} />
      </div>
    );
  }

  if (error || !workflow) {
    return (
      <div className="h-[100dvh] w-full bg-slate-50 p-6 space-y-4">
        <Link
          to={role === 'hr' ? '/config/leave' : '/workflows'}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-indigo-600 hover:text-indigo-500"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Workflows
        </Link>
        <ErrorBanner message={error || 'Workflow template not found'} onRetry={loadBuilderData} />
      </div>
    );
  }

  if (role === 'hr' && workflow.workflowType !== 'leave') {
    return (
      <div className="h-[100dvh] w-full bg-slate-50 p-6 space-y-4">
        <Link
          to="/config/leave"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-indigo-600 hover:text-indigo-500"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Leave Configuration
        </Link>
        <ErrorBanner message="HR users can only open the full-screen designer for Leave workflows." />
      </div>
    );
  }

  const backTarget = role === 'hr' ? '/config/leave' : '/workflows';
  const detailsTarget = role === 'hr' ? '/config/leave' : `/workflows/${workflow._id}`;
  const sourceCfg = workflow?.draft?.hasDraft ? workflow.draft : workflow;
  const basePayload = {
    name: sourceCfg.name || workflow.name,
    description: sourceCfg.description || workflow.description || '',
    isActive: sourceCfg.isActive !== false,
    config: sourceCfg.config || workflow.config || {},
    notifications: sourceCfg.notifications || workflow.notifications || {}
  };

  return (
    <VisualWorkflowEditor
      fullScreenLayout
      workflow={workflow}
      basePayload={basePayload}
      members={members}
      backTarget={backTarget}
      detailsTarget={detailsTarget}
      onNavigateBack={(target) => navigate(target)}
      onUpdated={(updated) => {
        if (updated) {
          setWorkflow(updated);
        } else {
          loadBuilderData();
        }
      }}
    />
  );
}
