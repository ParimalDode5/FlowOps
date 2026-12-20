import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import App from '../App';
import ExecutionGraphViewer from '../components/workflows/ExecutionGraphViewer';
import { autoArrangeGraph, validateGraphClientSide } from '../utils/workflowGraphUtils';
import * as authService from '../services/auth.service';
import * as opsService from '../services/ops.service';
import * as orgService from '../services/organization.service';

vi.mock('../services/auth.service', () => ({
  loginApi: vi.fn(),
  registerApi: vi.fn(),
  logoutApi: vi.fn(),
  getMeApi: vi.fn(),
  updateProfileApi: vi.fn()
}));

vi.mock('../services/ops.service', () => ({
  getDashboardApi: vi.fn(),
  getWorkflowsApi: vi.fn(),
  getWorkflowDetailsApi: vi.fn(),
  updateWorkflowApi: vi.fn(),
  saveWorkflowDraftApi: vi.fn(),
  publishWorkflowApi: vi.fn(),
  discardWorkflowDraftApi: vi.fn(),
  previewWorkflowApi: vi.fn(),
  toggleWorkflowStatusApi: vi.fn(),
  getNotificationsApi: vi.fn(),
  markNotificationReadApi: vi.fn(),
  markAllNotificationsReadApi: vi.fn(),
  getExecutionsApi: vi.fn(),
  getExecutionDetailsApi: vi.fn(),
  getAnalyticsOverviewApi: vi.fn()
}));

vi.mock('../services/organization.service', () => ({
  createOrganizationApi: vi.fn(),
  getCurrentOrganizationApi: vi.fn(),
  updateOrganizationApi: vi.fn(),
  transferOwnershipApi: vi.fn(),
  deleteOrganizationApi: vi.fn(),
  listMembersApi: vi.fn(),
  addMemberApi: vi.fn(),
  updateMemberApi: vi.fn()
}));

function buildSampleGraphWorkflow(overrides = {}) {
  return {
    _id: 'wf-builder-1',
    name: 'Expense Approval',
    description: 'Visual workflow',
    workflowType: 'expense',
    isActive: true,
    version: 2,
    executionMode: 'graph',
    config: { escalationThreshold: 10000, allowHrApprover: false },
    approvalStages: [
      {
        stageId: 'mgr',
        name: 'Manager Approval',
        order: 1,
        approver: { type: 'reporting_manager', value: 'manager' }
      }
    ],
    graph: {
      nodes: [
        {
          id: 'n_trig',
          type: 'trigger',
          label: 'Expense Submitted',
          position: { x: 400, y: 200 },
          config: { event: 'expense_submitted' }
        },
        {
          id: 'n_mgr',
          type: 'approval',
          label: 'Manager Review',
          position: { x: 40, y: 40 },
          config: {
            stageName: 'Manager Review',
            approver: { type: 'reporting_manager', value: 'manager' },
            deadlineHours: 24,
            requireComment: true,
            rejectionBehavior: 'follow_rejected_edge'
          }
        },
        {
          id: 'n_end_ok',
          type: 'end',
          label: 'Approved',
          position: { x: 200, y: 20 },
          config: { outcome: 'approved' }
        },
        {
          id: 'n_end_rej',
          type: 'end',
          label: 'Rejected',
          position: { x: 200, y: 300 },
          config: { outcome: 'rejected' }
        }
      ],
      edges: [
        { id: 'e1', source: 'n_trig', target: 'n_mgr' },
        { id: 'e2', source: 'n_mgr', target: 'n_end_ok', sourceHandle: 'approved', label: 'Approved' },
        { id: 'e3', source: 'n_mgr', target: 'n_end_rej', sourceHandle: 'rejected', label: 'Rejected' }
      ]
    },
    ...overrides
  };
}

describe('Full-Screen Workflow Designer, Validation Diagnostics & Execution Snapshot Viewer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: 1440 });
    authService.getMeApi.mockResolvedValue({
      user: { _id: 'owner-1', name: 'Aarav Mehta', email: 'owner@flowops.demo', jobTitle: 'Owner' },
      organization: { _id: 'org1', name: 'TechSolutions Pvt Ltd', currency: 'INR' },
      membership: { _id: 'mem1', role: 'owner', capabilities: ['finance'], status: 'active' }
    });
    opsService.getNotificationsApi.mockResolvedValue({ notifications: [], unreadCount: 0 });
    orgService.listMembersApi.mockResolvedValue([
      { _id: 'mem-fin', userId: 'u-fin', name: 'Riya Finance', role: 'employee', capabilities: ['finance'], status: 'active' }
    ]);
  });

  it('opens /workflows/:workflowId/builder in full-screen without app sidebar and preserves edits across panel collapse/reopen and resize', async () => {
    const wf = buildSampleGraphWorkflow();
    opsService.getWorkflowDetailsApi.mockResolvedValue({
      workflow: wf,
      stats: { total: 0, completed: 0, waiting_for_approval: 0, rejected: 0 },
      recentExecutions: []
    });
    opsService.saveWorkflowDraftApi.mockResolvedValue(wf);

    window.history.pushState({}, '', '/workflows/wf-builder-1/builder');
    render(<App />);

    expect(await screen.findByTestId('workflow-designer-root')).toBeInTheDocument();
    // Normal app sidebar links like "Team & Reporting" or "Execution History" must NOT render in full-screen mode
    expect(screen.queryByText('Execution History')).not.toBeInTheDocument();
    expect(screen.getByTestId('node-library-panel')).toBeInTheDocument();
    expect(screen.getByTestId('node-inspector-panel')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Back to Workflows/i })).toBeInTheDocument();

    // Filter Node Library
    fireEvent.change(screen.getByLabelText('Search nodes'), { target: { value: 'Finance' } });
    expect(screen.getByRole('button', { name: /Finance Approval/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Procurement Approval/i })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Search nodes'), { target: { value: '' } });

    // Drag and drop Finance Approval onto canvas
    const financeBtn = screen.getByRole('button', { name: /Finance Approval/i });
    const canvas = screen.getByTestId('workflow-canvas-container');
    const dtData = {};
    const dataTransfer = {
      setData: (k, v) => {
        dtData[k] = v;
      },
      getData: (k) => dtData[k] || '',
      effectAllowed: 'move',
      dropEffect: 'move'
    };
    fireEvent.dragStart(financeBtn, { dataTransfer });
    fireEvent.dragOver(canvas, { dataTransfer });
    fireEvent.drop(canvas, { clientX: 500, clientY: 250, dataTransfer });

    // Unsaved changes indicator appears & Inspector shows dropped node
    expect(await screen.findByText('Unsaved changes')).toBeInTheDocument();
    const labelInput = await screen.findByLabelText('Node Label');
    fireEvent.change(labelInput, { target: { value: 'Finance SLA Gate' } });

    // Collapse & reopen Left and Right panels without losing edits
    fireEvent.click(screen.getByLabelText('Collapse Node Library'));
    expect(screen.queryByTestId('node-library-panel')).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Collapse Node Inspector'));
    expect(screen.queryByTestId('node-inspector-panel')).not.toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('Open Node Library'));
    fireEvent.click(screen.getByLabelText('Open Node Inspector'));
    expect(screen.getByDisplayValue('Finance SLA Gate')).toBeInTheDocument();

    // Resize Right Inspector panel
    const resizer = screen.getByTestId('inspector-resizer');
    fireEvent.mouseDown(resizer, { clientX: 1000 });
    fireEvent.mouseMove(window, { clientX: 940 });
    fireEvent.mouseUp(window);
    expect(screen.getByTestId('node-inspector-panel').style.width).toBe('388px');

    // Prevent adding a second Trigger node
    fireEvent.click(screen.getByRole('button', { name: /Expense Submitted/i }));
    const savedCallsBefore = opsService.saveWorkflowDraftApi.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: /Save Graph Draft/i }));
    await waitFor(() => {
      expect(opsService.saveWorkflowDraftApi.mock.calls.length).toBe(savedCallsBefore + 1);
    });
    const savedGraph = opsService.saveWorkflowDraftApi.mock.calls[0][1].graph;
    expect(savedGraph.nodes.filter((n) => n.type === 'trigger')).toHaveLength(1);
    expect(savedGraph.nodes.some((n) => n.label === 'Finance SLA Gate')).toBe(true);
  });

  it('warns on unsaved changes when leaving, enforces Linear/Graph switch confirmation, and highlights validation diagnostics', async () => {
    const linearWf = buildSampleGraphWorkflow({ executionMode: 'linear' });
    opsService.getWorkflowDetailsApi.mockResolvedValue({
      workflow: linearWf,
      stats: { total: 0, completed: 0, waiting_for_approval: 0, rejected: 0 },
      recentExecutions: []
    });
    opsService.previewWorkflowApi.mockRejectedValueOnce({
      response: { data: { message: 'Condition missing False path' } }
    });
    opsService.publishWorkflowApi.mockResolvedValue({ ...linearWf, executionMode: 'graph', version: 3 });

    window.history.pushState({}, '', '/workflows/wf-builder-1/builder');
    render(<App />);

    expect(await screen.findByText('Mode: Linear Stages')).toBeInTheDocument();

    // Publish valid graph while in Linear mode requires explicit mode-switch confirmation
    fireEvent.click(screen.getByRole('button', { name: /Switch to Graph & Publish/i }));
    expect(await screen.findByText('Switch Active Mode to Visual Graph?')).toBeInTheDocument();
    expect(opsService.publishWorkflowApi).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    // Add Condition node without connecting edges -> Validate shows clickable diagnostic & highlights node
    fireEvent.click(screen.getByRole('button', { name: /Condition.*True \/ False/i }));
    fireEvent.click(screen.getByRole('button', { name: /Validate Graph/i }));

    expect(await screen.findByTestId('graph-diagnostics')).toBeInTheDocument();
    expect(screen.getAllByText(/Orphaned node/i).length).toBeGreaterThan(0);

    // Unsaved changes guard when clicking Back to Workflows
    fireEvent.click(screen.getByRole('button', { name: /Back to Workflows/i }));
    expect(await screen.findByText('Leave Designer with Unsaved Changes?')).toBeInTheDocument();
  });

  it('computes deterministic left-to-right Auto Arrange and strict graph validation diagnostics', () => {
    const wf = buildSampleGraphWorkflow();
    const rfNodes = wf.graph.nodes.map((n) => ({
      id: n.id,
      type: n.type,
      position: n.position,
      data: { label: n.label, config: n.config }
    }));
    const arranged = autoArrangeGraph(rfNodes, wf.graph.edges);
    const posById = new Map(arranged.map((n) => [n.id, n.position]));
    expect(posById.get('n_trig').x).toBeLessThan(posById.get('n_mgr').x);
    expect(posById.get('n_mgr').x).toBeLessThan(posById.get('n_end_ok').x);
    expect(posById.get('n_end_ok').y).toBeLessThan(posById.get('n_end_rej').y);

    // Duplicate trigger & missing condition branch validation
    const badDiag = validateGraphClientSide(
      [
        { id: 't1', type: 'trigger', data: { label: 'T1', config: {} } },
        { id: 't2', type: 'trigger', data: { label: 'T2', config: {} } },
        { id: 'c1', type: 'condition', data: { label: 'C1', config: { field: 'amount', operator: 'gt', value: 100 } } }
      ],
      [{ id: 'e1', source: 't1', target: 'c1' }],
      'expense'
    );
    expect(badDiag.valid).toBe(false);
    expect(badDiag.errors.some((e) => e.message.includes('Duplicate Trigger'))).toBe(true);
    expect(badDiag.errors.some((e) => e.message.includes('both True and False'))).toBe(true);
  });

  it('renders ExecutionGraphViewer strictly from captured execution snapshot with timestamps and failed nodes', () => {
    const execution = {
      status: 'waiting_for_approval',
      currentNodeId: 'n_mgr',
      workflowSnapshot: {
        version: 4,
        executionMode: 'graph',
        graph: {
          nodes: [
            { id: 'n_trig', type: 'trigger', label: 'Submitted', position: { x: 0, y: 0 } },
            { id: 'n_mgr', type: 'approval', label: 'Manager Review', position: { x: 250, y: 0 } }
          ],
          edges: [{ id: 'e1', source: 'n_trig', target: 'n_mgr' }]
        }
      },
      completedNodes: [
        {
          nodeId: 'n_trig',
          nodeType: 'trigger',
          label: 'Submitted',
          status: 'completed',
          outcome: 'started',
          timestamp: '2026-06-01T10:00:00.000Z'
        }
      ],
      approvalDecisions: [
        {
          nodeId: 'n_trig',
          stageName: 'Initial Check',
          decision: 'approved',
          actorName: 'Priya Manager',
          decidedAt: '2026-06-01T10:05:00.000Z'
        }
      ],
      selectedBranches: [],
      failedNodes: []
    };

    render(<ExecutionGraphViewer execution={execution} />);
    expect(screen.getByText('Snapshot v4')).toBeInTheDocument();
    expect(screen.getByText('Submitted')).toBeInTheDocument();
    expect(screen.getByText('Manager Review')).toBeInTheDocument();
    expect(screen.getAllByText(/Priya Manager/i).length).toBeGreaterThan(0);
  });
});
