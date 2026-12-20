import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import App from '../App';
import * as authService from '../services/auth.service';
import * as opsService from '../services/ops.service';
import * as requestService from '../services/request.service';
import * as approvalService from '../services/approval.service';
import * as hrService from '../services/hr.service';
import * as orgService from '../services/organization.service';
import * as financeService from '../services/finance.service';
import * as procurementService from '../services/procurement.service';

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

vi.mock('../services/request.service', () => ({
  submitRequestApi: vi.fn(),
  getMyRequestsApi: vi.fn(),
  getAllRequestsApi: vi.fn(),
  getRequestDetailsApi: vi.fn(),
  fetchRequestAttachmentApi: vi.fn(),
  getRequestAttachmentUrlApi: vi.fn(),
  respondExpenseInfoApi: vi.fn(),
  cancelRequestApi: vi.fn()
}));

vi.mock('../services/finance.service', () => ({
  getFinanceDashboardApi: vi.fn(),
  getFinanceExpensesApi: vi.fn(),
  reviewExpenseComplianceApi: vi.fn(),
  requestExpenseInfoApi: vi.fn(),
  processExpenseReimbursementApi: vi.fn()
}));

vi.mock('../services/procurement.service', () => ({
  getProcurementDashboardApi: vi.fn(),
  getProcurementPurchasesApi: vi.fn(),
  addQuotationApi: vi.fn(),
  selectSupplierApi: vi.fn(),
  createPurchaseOrderApi: vi.fn(),
  recordDeliveryApi: vi.fn(),
  closePurchaseApi: vi.fn()
}));

vi.mock('../services/approval.service', () => ({
  getMyApprovalTasksApi: vi.fn(),
  approveTaskApi: vi.fn(),
  rejectTaskApi: vi.fn()
}));

vi.mock('../services/hr.service', () => ({
  getHrLeaveRequestsApi: vi.fn(),
  getEmployeeLeaveHistoryApi: vi.fn(),
  getLeavePolicyApi: vi.fn(),
  updateLeavePolicyApi: vi.fn(),
  getHrLeaveAnalyticsApi: vi.fn()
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

function mockAuthenticatedSession({
  userId = 'user1',
  role = 'employee',
  capabilities = [],
  organization = { _id: 'org1', name: 'TechSolutions Pvt Ltd', currency: 'INR' }
} = {}) {
  authService.getMeApi.mockResolvedValue({
    user: { _id: userId, name: 'Test User', email: `${role}@flowops.demo`, jobTitle: role },
    organization,
    membership: organization ? { _id: 'mem1', role, capabilities, status: 'active' } : null
  });
  opsService.getNotificationsApi.mockResolvedValue({ notifications: [], unreadCount: 2 });
}

function mockUnauthenticatedSession() {
  authService.getMeApi.mockRejectedValue({ response: { status: 401 } });
}

describe('FlowOps Frontend Integration, Cookie Sessions, Multi-Tab Sync & Role Authorization', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it('redirects unauthenticated users from protected routes to /login without reading localStorage', async () => {
    mockUnauthenticatedSession();
    window.history.pushState({}, '', '/dashboard');
    render(<App />);
    expect(await screen.findByText('Sign in to FlowOps')).toBeInTheDocument();
    expect(authService.getMeApi).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('flowops_token')).toBeNull();
  });

  it('supports login, session restoration via /api/auth/me, and logout without storing JWT', async () => {
    mockUnauthenticatedSession();
    authService.loginApi.mockResolvedValue({
      user: { _id: 'user1', name: 'Neha Kapoor', email: 'employee@flowops.demo' },
      organization: { _id: 'org1', name: 'TechSolutions Pvt Ltd', currency: 'INR' },
      membership: { _id: 'mem1', role: 'employee', status: 'active' }
    });
    authService.logoutApi.mockResolvedValue({ success: true });
    opsService.getDashboardApi.mockResolvedValue({
      role: 'employee',
      metrics: { totalRequests: 1, pendingRequests: 1, approvedRequests: 0, rejectedRequests: 0 },
      recentRequests: [],
      recentNotifications: []
    });
    opsService.getNotificationsApi.mockResolvedValue({ notifications: [], unreadCount: 0 });

    window.history.pushState({}, '', '/login');
    render(<App />);

    fireEvent.change(await screen.findByLabelText('Work Email'), {
      target: { value: 'employee@flowops.demo' }
    });
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'DemoUser@123' }
    });
    fireEvent.click(screen.getByRole('button', { name: /Sign in/i }));

    expect(await screen.findByText('Welcome, Neha Kapoor', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(localStorage.getItem('flowops_token')).toBeNull();
    const sessionEvt = JSON.parse(localStorage.getItem('flowops_session_event') || '{}');
    expect(sessionEvt.type).toBe('LOGIN');
    expect(sessionEvt.token).toBeUndefined();

    fireEvent.click(screen.getByTitle('Sign out'));
    await waitFor(() => {
      expect(authService.logoutApi).toHaveBeenCalledTimes(1);
    });
    expect(await screen.findByText('Sign in to FlowOps')).toBeInTheDocument();
  });

  it('synchronizes cross-tab logout and session identity change without storing JWTs', async () => {
    mockAuthenticatedSession({ userId: 'emp-1', role: 'employee' });
    opsService.getDashboardApi.mockResolvedValue({
      role: 'employee',
      metrics: { totalRequests: 1, pendingRequests: 1, approvedRequests: 0, rejectedRequests: 0 },
      recentRequests: [],
      recentNotifications: []
    });

    window.history.pushState({}, '', '/dashboard');
    render(<App />);
    expect(await screen.findByText(/Welcome, Test User/i, {}, { timeout: 5000 })).toBeInTheDocument();

    // Another tab logs in as a different user -> triggers /api/auth/me refresh
    authService.getMeApi.mockResolvedValueOnce({
      user: { _id: 'hr-1', name: 'Meera Nair', email: 'hr@flowops.demo', jobTitle: 'HR Manager' },
      organization: { _id: 'org1', name: 'TechSolutions Pvt Ltd', currency: 'INR' },
      membership: { _id: 'mem2', role: 'hr', status: 'active' }
    });
    opsService.getDashboardApi.mockResolvedValueOnce({
      role: 'hr',
      metrics: {
        totalLeaveRequests: 3,
        pendingLeaveRequests: 1,
        approvedLeaveRequests: 2,
        rejectedLeaveRequests: 0,
        hrPendingApprovals: 1
      },
      recentLeaveRequests: [],
      awaitingHrAction: []
    });

    await act(async () => {
      window.dispatchEvent(
        new StorageEvent('storage', {
          key: 'flowops_session_event',
          newValue: JSON.stringify({ type: 'LOGIN', userId: 'hr-1', senderId: 'other-tab', ts: Date.now() })
        })
      );
    });

    expect(await screen.findByText('Welcome, Meera Nair', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getAllByText('HR Leave Hub').length).toBeGreaterThanOrEqual(1);

    // Another tab logs out -> clears state and redirects protected page to /login
    await act(async () => {
      window.dispatchEvent(
        new StorageEvent('storage', {
          key: 'flowops_session_event',
          newValue: JSON.stringify({ type: 'LOGOUT', userId: null, senderId: 'other-tab', ts: Date.now() })
        })
      );
    });

    expect(await screen.findByText('Sign in to FlowOps')).toBeInTheDocument();
  });

  it('hides admin/hr links for employee and blocks unauthorized routes', async () => {
    mockAuthenticatedSession({ role: 'employee' });
    opsService.getDashboardApi.mockResolvedValue({
      role: 'employee',
      metrics: { totalRequests: 2, pendingRequests: 1, approvedRequests: 1, rejectedRequests: 0 },
      recentRequests: [],
      recentNotifications: []
    });

    window.history.pushState({}, '', '/hr/leaves');
    render(<App />);

    expect(await screen.findByText(/Welcome, Test User/i, {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByText('HR Leave Hub')).not.toBeInTheDocument();
    expect(screen.queryByText('Approval Workflows')).not.toBeInTheDocument();
    expect(screen.queryByText('Leave Configuration')).not.toBeInTheDocument();
    expect(screen.queryByText('Expense Configuration')).not.toBeInTheDocument();
    expect(screen.queryByText('Purchase Configuration')).not.toBeInTheDocument();
    expect(screen.queryByText('My Approvals')).not.toBeInTheDocument();
    expect(screen.queryByText('Analytics')).not.toBeInTheDocument();
  });

  it('validates leave supporting document upload (unsupported, oversized, remove/replace) and submits multipart request', async () => {
    mockAuthenticatedSession({ role: 'employee' });
    opsService.getWorkflowsApi.mockResolvedValue([
      { _id: 'wf1', workflowType: 'leave', name: 'Leave Approval', isActive: true, config: {} },
      { _id: 'wf2', workflowType: 'expense', name: 'Expense Approval', isActive: true, config: { escalationThreshold: 10000 } }
    ]);
    requestService.submitRequestApi.mockResolvedValue({
      request: { _id: 'req-77', title: 'Sick Leave', status: 'in_review', requestType: 'leave', payload: {}, requesterId: { name: 'Test User' } }
    });
    requestService.getRequestDetailsApi.mockResolvedValue({
      request: {
        _id: 'req-77',
        title: 'Sick Leave',
        status: 'in_review',
        requestType: 'leave',
        createdAt: new Date().toISOString(),
        requesterId: { _id: 'user1', name: 'Test User' },
        payload: { leaveType: 'sick', startDate: '2026-12-25', endDate: '2026-12-26', totalDays: 2, reason: 'Medical checkup' },
        attachment: { originalName: 'doctor-note.pdf', size: 1024 }
      },
      execution: { status: 'waiting_for_approval', currentStepName: 'Manager Approval', workflowSnapshot: { name: 'Leave Approval', version: 1 } },
      tasks: [],
      activityLogs: [],
      actionableTaskId: null
    });

    window.history.pushState({}, '', '/requests/new');
    render(<App />);
    expect(await screen.findByText('Submit New Request')).toBeInTheDocument();

    const fileInput = document.getElementById('leave-attachment-input');

    // Unsupported file
    const badFile = new File(['hello'], 'notes.txt', { type: 'text/plain' });
    fireEvent.change(fileInput, { target: { files: [badFile] } });
    expect(await screen.findByText(/Unsupported file format/i)).toBeInTheDocument();

    // Oversized file > 5 MB
    const bigFile = new File(['a'], 'huge.pdf', { type: 'application/pdf' });
    Object.defineProperty(bigFile, 'size', { value: 6 * 1024 * 1024 });
    fireEvent.change(fileInput, { target: { files: [bigFile] } });
    expect(await screen.findByText(/exceeds the 5 MB/i)).toBeInTheDocument();

    // Valid PDF file shows name and size, and can be removed
    const validPdf = new File(['%PDF-1.4'], 'doctor-note.pdf', { type: 'application/pdf' });
    fireEvent.change(fileInput, { target: { files: [validPdf] } });
    expect(await screen.findByText('doctor-note.pdf')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Remove attachment/i }));
    expect(screen.queryByText('doctor-note.pdf')).not.toBeInTheDocument();

    // Re-attach and submit
    fireEvent.change(fileInput, { target: { files: [validPdf] } });
    const dateInputs = document.querySelectorAll('input[type="date"]');
    fireEvent.change(dateInputs[0], { target: { value: '2026-12-25' } });
    fireEvent.change(dateInputs[1], { target: { value: '2026-12-26' } });
    fireEvent.change(screen.getByPlaceholderText(/brief reason/i), { target: { value: 'Medical checkup' } });
    fireEvent.click(screen.getByRole('button', { name: /Submit Request/i }));

    await waitFor(() => {
      expect(requestService.submitRequestApi).toHaveBeenCalledWith(
        expect.objectContaining({
          requestType: 'leave',
          attachmentFile: validPdf
        })
      );
    });
    expect(await screen.findByText('Sick Leave')).toBeInTheDocument();
    // Employee does NOT see Approval Decision panel
    expect(screen.queryByText(/Approval Decision Required/i)).not.toBeInTheDocument();
  });

  it('shows Approval Decision panel on Request Details for assigned manager and enforces rejection reason', async () => {
    mockAuthenticatedSession({ userId: 'mgr-1', role: 'manager' });
    requestService.getRequestDetailsApi
      .mockResolvedValueOnce({
        request: {
          _id: 'req-55',
          title: 'Annual Leave',
          status: 'in_review',
          requestType: 'leave',
          createdAt: new Date().toISOString(),
          requesterId: { _id: 'emp-1', name: 'Neha Kapoor' },
          payload: { leaveType: 'annual', startDate: '2026-12-25', endDate: '2026-12-26', totalDays: 2, reason: 'Family trip' }
        },
        execution: { status: 'waiting_for_approval', currentStepName: 'Manager Approval', workflowSnapshot: { name: 'Leave Approval', version: 1 } },
        tasks: [
          {
            _id: 'task-55',
            stepName: 'Manager Approval',
            assigneeId: { _id: 'mgr-1', name: 'Rohan Verma' },
            assigneeRole: 'manager',
            status: 'pending'
          }
        ],
        activityLogs: [],
        actionableTaskId: 'task-55'
      })
      .mockResolvedValueOnce({
        request: {
          _id: 'req-55',
          title: 'Annual Leave',
          status: 'approved',
          requestType: 'leave',
          createdAt: new Date().toISOString(),
          requesterId: { _id: 'emp-1', name: 'Neha Kapoor' },
          payload: { leaveType: 'annual', startDate: '2026-12-25', endDate: '2026-12-26', totalDays: 2, reason: 'Family trip' }
        },
        execution: { status: 'completed', currentStepName: 'Complete Leave Workflow', workflowSnapshot: { name: 'Leave Approval', version: 1 } },
        tasks: [
          {
            _id: 'task-55',
            stepName: 'Manager Approval',
            assigneeId: { _id: 'mgr-1', name: 'Rohan Verma' },
            assigneeRole: 'manager',
            status: 'approved',
            decisionComment: 'Approved on details'
          }
        ],
        activityLogs: [],
        actionableTaskId: null
      });
    approvalService.approveTaskApi.mockResolvedValue({});

    window.history.pushState({}, '', '/requests/req-55');
    render(<App />);

    expect(await screen.findByText(/Approval Decision Required/i)).toBeInTheDocument();

    // Reject without comment shows validation error
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
    expect(await screen.findByText(/at least 3 characters/i)).toBeInTheDocument();
    expect(approvalService.rejectTaskApi).not.toHaveBeenCalled();

    // Approve with comment refreshes details and hides panel
    fireEvent.change(screen.getByLabelText(/Decision Comment/i), { target: { value: 'Approved on details' } });
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));

    await waitFor(() => {
      expect(approvalService.approveTaskApi).toHaveBeenCalledWith('task-55', 'Approved on details');
    });
    await waitFor(() => {
      expect(screen.queryByText(/Approval Decision Required/i)).not.toBeInTheDocument();
    });
  });

  it('allows HR user to view HR Leave Management Hub and configure Leave Policies with drafts & publishing', async () => {
    mockAuthenticatedSession({ userId: 'hr-1', role: 'hr' });
    orgService.listMembersApi.mockResolvedValue([
      { userId: 'emp-1', name: 'Neha Kapoor', role: 'employee', status: 'active', department: 'Engineering' },
      { userId: 'hr-1', name: 'Meera Nair', role: 'hr', status: 'active', department: 'People Ops' }
    ]);
    hrService.getHrLeaveRequestsApi.mockResolvedValue([
      {
        _id: 'req-l1',
        title: 'Sick Leave',
        status: 'in_review',
        pendingHrTaskId: 'task-hr-1',
        requesterId: { name: 'Neha Kapoor', email: 'employee@flowops.demo' },
        payload: { leaveType: 'sick', startDate: '2026-12-25', endDate: '2026-12-26', totalDays: 2 },
        attachment: { originalName: 'med.pdf' }
      }
    ]);
    const leaveWfFixture = {
      _id: 'wf-leave',
      workflowType: 'leave',
      name: 'Leave Approval',
      description: 'Org leave workflow',
      isActive: true,
      version: 2,
      config: {
        leaveTypes: [
          { key: 'annual', name: 'Annual Leave', enabled: true, requiresDocument: false },
          { key: 'sick', name: 'Sick Leave', enabled: true, requiresDocument: true }
        ],
        minimumNoticeDays: 1,
        maxLeaveDays: 20,
        allowPastDates: false
      },
      approvalStages: [
        {
          stageId: 'stage_1',
          name: 'Manager Approval',
          order: 1,
          approver: { type: 'reporting_manager', value: 'manager' },
          condition: { enabled: false, field: 'totalDays', operator: 'gt', value: 0 },
          required: true
        }
      ],
      notifications: {
        notifySubmitterOnSubmit: true,
        notifyApproversOnAssign: true,
        notifyRequesterOnDecision: true,
        notifyAdminsOnFailure: true
      },
      versionHistory: [{ version: 2, approvalStages: [{}], publishedAt: new Date().toISOString() }]
    };
    hrService.getLeavePolicyApi.mockResolvedValue(leaveWfFixture);
    opsService.publishWorkflowApi.mockResolvedValue({ ...leaveWfFixture, version: 3 });

    window.history.pushState({}, '', '/hr/leaves');
    render(<App />);

    expect(await screen.findByText('HR Leave Management', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(await screen.findByText('HR Action Needed')).toBeInTheDocument();
    expect(screen.getAllByText('Leave Configuration').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText('Expense Configuration')).not.toBeInTheDocument();
    expect(screen.queryByText('Purchase Configuration')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Leave Policies/i }));
    expect(await screen.findByText('Published v2')).toBeInTheDocument();

    // Add a custom leave type and publish
    fireEvent.click(screen.getByRole('button', { name: /2\. Leave Types & Form/i }));
    fireEvent.click(screen.getByRole('button', { name: /Add Leave Type/i }));
    fireEvent.click(screen.getByRole('button', { name: /Publish Workflow/i }));

    await waitFor(() => {
      expect(opsService.publishWorkflowApi).toHaveBeenCalledWith(
        'wf-leave',
        expect.objectContaining({
          config: expect.objectContaining({
            leaveTypes: expect.arrayContaining([
              expect.objectContaining({ key: 'custom_leave_3', name: 'Custom Leave 3' })
            ])
          })
        })
      );
    });
  });

  it('supports company expense policy editing, stage add/remove, draft saving, preview, and validation errors', async () => {
    mockAuthenticatedSession({ userId: 'adm-1', role: 'admin' });
    const expenseWf = {
      _id: 'wf-exp',
      workflowType: 'expense',
      name: 'Expense Approval',
      description: 'Org expense workflow',
      isActive: true,
      version: 1,
      config: {
        escalationThreshold: 10000,
        expenseCategories: [{ key: 'travel', name: 'Travel', enabled: true }],
        minAmount: 1,
        maxAmount: 500000
      },
      approvalStages: [
        {
          stageId: 'mgr_stage',
          name: 'Manager Review',
          order: 1,
          approver: { type: 'reporting_manager', value: 'manager' },
          condition: { enabled: false, field: 'amount', operator: 'gte', value: 0 },
          required: true
        }
      ],
      notifications: { notifySubmitterOnSubmit: true },
      versionHistory: [{ version: 1, approvalStages: [{}], publishedAt: new Date().toISOString() }]
    };

    opsService.getWorkflowsApi.mockResolvedValue([expenseWf]);
    opsService.getWorkflowDetailsApi.mockResolvedValue({ workflow: expenseWf });
    orgService.listMembersApi.mockResolvedValue([
      { userId: 'adm-1', name: 'Asha Admin', role: 'admin', status: 'active' },
      { userId: 'own-1', name: 'Vikram Owner', role: 'owner', status: 'active' }
    ]);
    opsService.saveWorkflowDraftApi.mockResolvedValue({
      ...expenseWf,
      draft: {
        hasDraft: true,
        name: expenseWf.name,
        config: { ...expenseWf.config, escalationThreshold: 5000 },
        approvalStages: expenseWf.approvalStages
      }
    });
    opsService.previewWorkflowApi.mockResolvedValue({
      preview: {
        name: 'Expense Approval',
        approvalStages: expenseWf.approvalStages
      }
    });
    opsService.publishWorkflowApi.mockRejectedValueOnce({
      response: { data: { message: 'At least one unconditional stage is required' } }
    });

    window.history.pushState({}, '', '/config/expense');
    render(<App />);

    expect(await screen.findByText('Expense Configuration', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getAllByText('Purchase Configuration').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText('Leave Configuration')).not.toBeInTheDocument();

    // Update receipt threshold in Rules & Limits
    fireEvent.click(screen.getByRole('button', { name: /3\. Rules & Limits/i }));
    const maxAmountInput = screen.getByDisplayValue('500000');
    fireEvent.change(maxAmountInput, { target: { value: '250000' } });

    // Save Draft without affecting published version
    fireEvent.click(screen.getByRole('button', { name: /Save Draft/i }));
    await waitFor(() => {
      expect(opsService.saveWorkflowDraftApi).toHaveBeenCalledWith(
        'wf-exp',
        expect.objectContaining({
          config: expect.objectContaining({ maxAmount: 250000 })
        })
      );
    });

    // Add and remove stage in Approval Flow
    fireEvent.click(screen.getByRole('button', { name: /4\. Approval Flow/i }));
    fireEvent.click(screen.getByRole('button', { name: /Add Stage/i }));
    expect(await screen.findByText('Stage 2')).toBeInTheDocument();

    const removeButtons = screen.getAllByTitle('Remove stage');
    fireEvent.click(removeButtons[removeButtons.length - 1]);
    expect(screen.queryByText('Stage 2')).not.toBeInTheDocument();

    // Preview workflow modal
    fireEvent.click(screen.getByRole('button', { name: /Preview Workflow/i }));
    expect(await screen.findByText(/Configuration validated and ready to publish/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));

    // Validation error banner on publish failure
    fireEvent.click(screen.getByRole('button', { name: /Publish Workflow/i }));
    const errs = await screen.findAllByText('At least one unconditional stage is required');
    expect(errs.length).toBeGreaterThanOrEqual(1);
  });

  it('populates Submit Request dropdowns from organization-specific leave and purchase config', async () => {
    mockAuthenticatedSession({ role: 'employee' });
    opsService.getWorkflowsApi.mockResolvedValue([
      {
        _id: 'wf-l',
        workflowType: 'leave',
        name: 'Leave Approval',
        isActive: true,
        config: {
          leaveTypes: [
            { key: 'study_break', name: 'Study Break', enabled: true },
            { key: 'disabled_old', name: 'Disabled Old Leave', enabled: false }
          ]
        }
      },
      {
        _id: 'wf-e',
        workflowType: 'expense',
        name: 'Expense Approval',
        isActive: true,
        config: { escalationThreshold: 5000 }
      },
      {
        _id: 'wf-p',
        workflowType: 'purchase',
        name: 'Purchase Request',
        isActive: true,
        config: {
          escalationThreshold: 25000,
          purchaseCategories: [{ key: 'cloud_gpu', name: 'Cloud GPU Cluster', enabled: true }]
        }
      }
    ]);

    window.history.pushState({}, '', '/requests/new');
    render(<App />);

    expect(await screen.findByText('Study Break')).toBeInTheDocument();
    expect(screen.queryByText('Disabled Old Leave')).not.toBeInTheDocument();

    fireEvent.click(screen.getByText('Purchase Request'));
    expect(await screen.findByText('Cloud GPU Cluster')).toBeInTheDocument();
    expect(document.getElementById('purchase-attachment-input')).toBeInTheDocument();
  });

  it('renders Visual Workflow Builder, inspects nodes, and publishes a graph workflow', async () => {
    mockAuthenticatedSession({ userId: 'adm-1', role: 'admin' });
    const expenseWf = {
      _id: 'wf-exp-v',
      workflowType: 'expense',
      name: 'Expense Approval',
      description: 'Visual expense graph',
      isActive: true,
      version: 1,
      executionMode: 'graph',
      config: { escalationThreshold: 10000, expenseCategories: [{ key: 'travel', name: 'Travel', enabled: true }] },
      approvalStages: [
        {
          stageId: 'mgr',
          name: 'Manager Approval',
          order: 1,
          approver: { type: 'reporting_manager', value: 'manager' },
          required: true
        }
      ],
      graph: {
        nodes: [
          { id: 'n_trig', type: 'trigger', label: 'Expense Submitted', position: { x: 50, y: 120 }, config: { event: 'expense_submitted' } },
          { id: 'n_end', type: 'end', label: 'Approved', position: { x: 350, y: 120 }, config: { outcome: 'approved' } }
        ],
        edges: [{ id: 'e_1', source: 'n_trig', target: 'n_end', sourceHandle: null, label: '' }]
      },
      notifications: { notifySubmitterOnSubmit: true },
      versionHistory: [{ version: 1, approvalStages: [{}], publishedAt: new Date().toISOString() }]
    };

    opsService.getWorkflowsApi.mockResolvedValue([expenseWf]);
    opsService.getWorkflowDetailsApi.mockResolvedValue({ workflow: expenseWf });
    orgService.listMembersApi.mockResolvedValue([]);
    opsService.previewWorkflowApi.mockResolvedValue({ valid: true, preview: expenseWf });
    opsService.saveWorkflowDraftApi.mockResolvedValue(expenseWf);
    opsService.publishWorkflowApi.mockResolvedValue({ ...expenseWf, version: 2 });

    window.history.pushState({}, '', '/config/expense');
    render(<App />);

    fireEvent.click(await screen.findByRole('button', { name: /6\. Visual Builder/i }, { timeout: 5000 }));
    expect(await screen.findByText('Node Library', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByText('Node Inspector')).toBeInTheDocument();

    // Add an Approval node from palette -> opens inspector for the new node
    fireEvent.click(screen.getByRole('button', { name: /Reporting Manager Approval/i }));
    const labelInput = await screen.findByDisplayValue('Reporting Manager Approval');
    fireEvent.change(labelInput, { target: { value: 'Finance Budget Check' } });

    // Saving draft works even while the new node is not yet wired into the graph
    fireEvent.click(screen.getByRole('button', { name: /Save Graph Draft/i }));
    await waitFor(() => {
      expect(opsService.saveWorkflowDraftApi).toHaveBeenCalledWith(
        'wf-exp-v',
        expect.objectContaining({
          executionMode: 'graph',
          graph: expect.objectContaining({
            nodes: expect.arrayContaining([
              expect.objectContaining({ type: 'approval', label: 'Finance Budget Check' })
            ])
          })
        })
      );
    });

    // Remove the unwired draft node so the published graph topology (n_trig -> n_end) is valid
    fireEvent.click(screen.getByLabelText('Delete node'));

    fireEvent.click(screen.getByRole('button', { name: /Validate Graph/i }));
    expect(await screen.findByText(/Graph topology, branches, and approvers are valid/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Publish Graph/i }));
    await waitFor(() => {
      expect(opsService.publishWorkflowApi).toHaveBeenCalledWith(
        'wf-exp-v',
        expect.objectContaining({ executionMode: 'graph' })
      );
    });
  });

  it('grants Finance Workspace access by capability and processes reimbursement', async () => {
    mockAuthenticatedSession({ userId: 'fin-1', role: 'employee', capabilities: ['finance'] });
    financeService.getFinanceDashboardApi.mockResolvedValue({
      metrics: {
        pendingFinanceReviews: 1,
        approvedExpenses: 2,
        pendingReimbursements: 1,
        paidReimbursements: 1,
        totalApprovedAmount: 18000,
        outstandingReimbursementAmount: 8000,
        rejectedExpenses: 0
      },
      byCategory: [{ category: 'travel', count: 2, totalAmount: 18000 }],
      byMonth: [{ month: '2026-12', approvedAmount: 18000, paidAmount: 10000 }]
    });
    financeService.getFinanceExpensesApi.mockResolvedValue([
      {
        _id: 'exp-fin-1',
        title: 'Client Flight Ticket',
        status: 'approved',
        requesterId: { _id: 'emp-9', name: 'Neha Kapoor' },
        payload: { expenseCategory: 'travel', amount: 8000, expenseDate: '2026-12-20' },
        expenseLifecycle: {
          approvalStatus: 'approved',
          reimbursementStatus: 'pending_payment',
          financeQueueStatus: 'queued'
        }
      }
    ]);
    financeService.processExpenseReimbursementApi.mockResolvedValue({});

    window.history.pushState({}, '', '/finance');
    render(<App />);

    expect(await screen.findByText(/Finance & Reimbursement Workspace/i, {}, { timeout: 5000 })).toBeInTheDocument();
    expect(await screen.findByText('Client Flight Ticket')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Reimburse' }));
    expect(await screen.findByText('Process Reimbursement')).toBeInTheDocument();
    const statusSelects = document.querySelectorAll('form select');
    fireEvent.change(statusSelects[statusSelects.length - 1], { target: { value: 'paid' } });
    fireEvent.change(screen.getByPlaceholderText(/UTR \/ NEFT/i), {
      target: { value: 'UTR-998811' }
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(financeService.processExpenseReimbursementApi).toHaveBeenCalledWith(
        'exp-fin-1',
        expect.objectContaining({
          reimbursementStatus: 'paid',
          transactionReference: 'UTR-998811'
        })
      );
    });
  });

  it('grants Procurement Hub access by capability and allows PO placement', async () => {
    mockAuthenticatedSession({ userId: 'proc-1', role: 'employee', capabilities: ['procurement'] });
    procurementService.getProcurementDashboardApi.mockResolvedValue({
      metrics: {
        newRequisitions: 1,
        pendingProcurementReview: 1,
        waitingBudgetApproval: 0,
        approvedPurchases: 1,
        ordersPlaced: 0,
        pendingDeliveries: 0,
        partiallyReceivedOrders: 0,
        completedPurchases: 0
      },
      recentPurchases: []
    });
    procurementService.getProcurementPurchasesApi.mockResolvedValue([
      {
        _id: 'pur-1',
        title: 'Purchase: Monitors (x2)',
        status: 'approved',
        requesterId: { _id: 'emp-9', name: 'Neha Kapoor' },
        payload: { itemName: 'Monitors', category: 'hardware', quantity: 2, estimatedCost: 40000 },
        purchaseLifecycle: {
          approvalStatus: 'approved_for_purchase',
          procurementStatus: 'pending_review',
          selectedSupplier: 'Dell Business',
          quotations: [{ quotationId: 'qt_1', supplierName: 'Dell Business', quotedAmount: 39000 }]
        }
      }
    ]);
    procurementService.createPurchaseOrderApi.mockResolvedValue({});

    window.history.pushState({}, '', '/procurement');
    render(<App />);

    expect(await screen.findByText(/Procurement & Purchasing Workspace/i, {}, { timeout: 5000 })).toBeInTheDocument();
    expect(await screen.findByText('Purchase: Monitors (x2)')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Place PO' }));
    expect(await screen.findByText('Create Purchase Order')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));

    await waitFor(() => {
      expect(procurementService.createPurchaseOrderApi).toHaveBeenCalledWith(
        'pur-1',
        expect.objectContaining({ selectedSupplier: 'Dell Business' }),
        null
      );
    });
  });

  it('displays error banner and recovers when clicking Retry on Dashboard', async () => {
    mockAuthenticatedSession({ role: 'employee' });
    opsService.getDashboardApi
      .mockRejectedValueOnce({ response: { data: { message: 'Temporary database outage' } } })
      .mockResolvedValueOnce({
        role: 'employee',
        metrics: { totalRequests: 4, pendingRequests: 2, approvedRequests: 1, rejectedRequests: 1 },
        recentRequests: [],
        recentNotifications: []
      });

    window.history.pushState({}, '', '/dashboard');
    render(<App />);

    expect(await screen.findByText('Temporary database outage', {}, { timeout: 5000 })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Welcome, Test User', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByText('4')).toBeInTheDocument();
  });

  it('allows Finance-capability employee to switch company request scope on Requests page while keeping ordinary employee restricted', async () => {
    mockAuthenticatedSession({ userId: 'emp-fin', role: 'employee', capabilities: ['finance'] });
    requestService.getAllRequestsApi.mockResolvedValue([
      {
        _id: 'r-comp-1',
        title: 'Company Flight Booking',
        requestType: 'expense',
        status: 'in_review',
        currentStage: 'manager_approval',
        createdAt: new Date().toISOString(),
        payload: { amount: 14500 },
        requesterId: { name: 'Other Employee' }
      }
    ]);
    requestService.getMyRequestsApi.mockResolvedValue([]);

    window.history.pushState({}, '', '/requests');
    render(<App />);

    expect(await screen.findByText('Company Flight Booking')).toBeInTheDocument();
    expect(requestService.getAllRequestsApi).toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'My Submissions' }));
    await waitFor(() => {
      expect(requestService.getMyRequestsApi).toHaveBeenCalled();
    });
  });

  it('includes Finance and Procurement checkboxes in Add Organization Member form on Team page', async () => {
    mockAuthenticatedSession({ userId: 'owner-1', role: 'owner' });
    orgService.listMembersApi.mockResolvedValue([
      {
        _id: 'm1',
        userId: 'owner-1',
        name: 'Aarav Mehta',
        email: 'owner@flowops.demo',
        role: 'owner',
        capabilities: [],
        department: 'Executive',
        status: 'active',
        manager: null
      }
    ]);
    orgService.addMemberApi.mockResolvedValue({ _id: 'm2' });

    window.history.pushState({}, '', '/team');
    render(<App />);

    fireEvent.click(await screen.findByRole('button', { name: /Add Member/i }));
    fireEvent.change(screen.getByLabelText('Full Name'), { target: { value: 'Nikhil FinProc' } });
    fireEvent.change(screen.getByLabelText('Email'), {
      target: { value: 'nikhil@flowops.demo' }
    });
    fireEvent.change(screen.getByLabelText('Temporary Password'), {
      target: { value: 'DemoUser@123' }
    });

    const financeCheckboxes = screen.getAllByLabelText('Finance');
    const procurementCheckboxes = screen.getAllByLabelText('Procurement');
    fireEvent.click(financeCheckboxes[0]);
    fireEvent.click(procurementCheckboxes[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Create Member' }));

    await waitFor(() => {
      expect(orgService.addMemberApi).toHaveBeenCalledWith(
        expect.objectContaining({
          email: 'nikhil@flowops.demo',
          capabilities: ['finance', 'procurement']
        })
      );
    });
  });

  it('displays overdue deadline indicators and enforces required approval comment in Approvals Inbox', async () => {
    mockAuthenticatedSession({ userId: 'mgr-1', role: 'manager' });
    const pastDue = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString();
    approvalService.getMyApprovalTasksApi.mockResolvedValue([
      {
        _id: 'task-due-1',
        stepName: 'Manager Mandatory Review',
        status: 'pending',
        dueAt: pastDue,
        requireComment: true,
        createdAt: new Date(Date.now() - 15 * 60 * 60 * 1000).toISOString(),
        requestId: {
          _id: 'req-due-1',
          title: 'Laptop Charger Reimbursement',
          requestType: 'expense',
          payload: { amount: 2200 },
          requesterId: { _id: 'emp-1', name: 'Neha Kapoor' }
        }
      }
    ]);
    approvalService.approveTaskApi.mockResolvedValue({});

    window.history.pushState({}, '', '/approvals');
    render(<App />);

    expect(await screen.findByText('Laptop Charger Reimbursement')).toBeInTheDocument();
    expect(screen.getByText('Overdue')).toBeInTheDocument();
    expect(screen.getByText('Comment required')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Approve/i }));
    expect(await screen.findByText('Approval Comment (required)')).toBeInTheDocument();

    // Clicking Confirm Approval with empty comment should block API call
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Approval' }));
    expect(approvalService.approveTaskApi).not.toHaveBeenCalled();

    fireEvent.change(screen.getByPlaceholderText(/Enter required approval comment/i), {
      target: { value: 'Receipt verified and justified.' }
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Approval' }));

    await waitFor(() => {
      expect(approvalService.approveTaskApi).toHaveBeenCalledWith(
        'task-due-1',
        'Receipt verified and justified.'
      );
    });
  });

  it('supports default Finance assignee selector, employee capability approver, and mode-switch confirmation', async () => {
    mockAuthenticatedSession({
      userId: 'owner-1',
      role: 'owner',
      capabilities: ['finance'],
      organization: { _id: 'org1', name: 'TechSolutions Pvt Ltd', currency: 'GBP' }
    });

    const graphWorkflow = {
      _id: 'wf-exp-1',
      name: 'Expense Approval',
      description: 'Org expense workflow',
      workflowType: 'expense',
      isActive: true,
      version: 2,
      executionMode: 'graph',
      config: {
        expenseCategories: [{ key: 'travel', name: 'Travel', enabled: true }],
        minAmount: 1,
        maxAmount: 100000,
        defaultFinanceAssigneeMembershipId: ''
      },
      approvalStages: [
        { stageId: 'mgr', name: 'Manager Approval', order: 1, approver: { type: 'reporting_manager', value: 'manager' } }
      ],
      graph: {
        nodes: [
          { id: 't1', type: 'trigger', label: 'Submitted', config: {} },
          { id: 'c1', type: 'condition', label: 'Threshold', config: { field: 'amount', operator: 'gte', value: 25000 } },
          { id: 'a1', type: 'approval', label: 'Director Review', config: { approver: { type: 'role', value: 'owner' } } },
          { id: 'e1', type: 'end', label: 'Done', config: { outcome: 'approved' } }
        ],
        edges: []
      }
    };

    opsService.getWorkflowDetailsApi.mockResolvedValue({
      workflow: graphWorkflow,
      stats: { total: 0, completed: 0, waiting_for_approval: 0, rejected: 0 },
      recentExecutions: []
    });
    orgService.listMembersApi.mockResolvedValue([
      { _id: 'mem-fin', userId: 'u-fin', name: 'Riya Fin', role: 'employee', capabilities: ['finance'], status: 'active' }
    ]);
    opsService.publishWorkflowApi.mockResolvedValue({ ...graphWorkflow, executionMode: 'linear', version: 3 });

    window.history.pushState({}, '', '/workflows/wf-exp-1');
    render(<App />);

    const modeBadges = await screen.findAllByText('Active Mode: Visual Graph');
    expect(modeBadges.length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: /Rules & Limits/i }));
    expect(screen.getByText('Default Finance Processor (Optional)')).toBeInTheDocument();

    // Selecting Specific Member in linear stages shows Finance employee Riya Fin
    fireEvent.click(screen.getByRole('button', { name: /Approval Flow/i }));
    const approverSelect = document.querySelectorAll('select')[0];
    fireEvent.change(approverSelect, { target: { value: 'user' } });
    expect(screen.getByText(/Riya Fin \(Employee\)/i)).toBeInTheDocument();

    // Switching back from graph to linear requires confirmation modal
    fireEvent.click(screen.getByRole('button', { name: /Switch to Linear & Publish/i }));
    expect(await screen.findByText('Switch Active Mode to Linear Stages?')).toBeInTheDocument();
    expect(opsService.publishWorkflowApi).not.toHaveBeenCalled();
  });

  it('displays real active workflow conditions in SubmitRequest, Dashboard capability queues, and expanded currencies in Settings', async () => {
    mockAuthenticatedSession({
      userId: 'owner-1',
      role: 'owner',
      capabilities: ['finance', 'procurement'],
      organization: { _id: 'org1', name: 'TechSolutions Pvt Ltd', currency: 'GBP' }
    });

    const graphWorkflow = {
      _id: 'wf-exp-1',
      name: 'Expense Approval',
      workflowType: 'expense',
      isActive: true,
      version: 2,
      executionMode: 'graph',
      config: {
        expenseCategories: [{ key: 'travel', name: 'Travel', enabled: true }],
        minAmount: 1,
        maxAmount: 100000
      },
      graph: {
        nodes: [
          { id: 't1', type: 'trigger', label: 'Submitted', config: {} },
          { id: 'c1', type: 'condition', label: 'Threshold', config: { field: 'amount', operator: 'gte', value: 25000 } },
          { id: 'a1', type: 'approval', label: 'Director Review', config: { approver: { type: 'role', value: 'owner' } } },
          { id: 'e1', type: 'end', label: 'Done', config: { outcome: 'approved' } }
        ],
        edges: []
      }
    };

    opsService.getWorkflowsApi.mockResolvedValue([graphWorkflow]);
    window.history.pushState({}, '', '/requests/new');
    const firstRender = render(<App />);
    fireEvent.click(await screen.findByText('Expense Reimbursement'));
    expect(await screen.findByText(/Active Flow \(Visual Graph v2\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Director Review/i)).toBeInTheDocument();
    firstRender.unmount();

    opsService.getDashboardApi.mockResolvedValue({
      role: 'owner',
      capabilities: ['finance', 'procurement'],
      operationalQueues: {
        finance: { pendingFinanceQueue: 3, assignedToMeFinance: 2 },
        procurement: { pendingProcurementQueue: 1, assignedToMeProcurement: 1 }
      },
      metrics: { totalRequests: 5, pendingRequests: 2, approvedRequests: 3, rejectedRequests: 0 },
      charts: { byType: [], byStatus: [] },
      recentActivity: []
    });
    window.history.pushState({}, '', '/dashboard');
    const secondRender = render(<App />);
    expect(await screen.findByText('Finance Reimbursement Queue')).toBeInTheDocument();
    expect(screen.getByText(/2 assigned to you/i)).toBeInTheDocument();
    expect(screen.getByText('Procurement Fulfillment Queue')).toBeInTheDocument();
    secondRender.unmount();

    orgService.listMembersApi.mockResolvedValue([]);
    orgService.updateOrganizationApi.mockResolvedValue({ currency: 'JPY' });
    window.history.pushState({}, '', '/settings');
    render(<App />);
    const currencySelect = await screen.findByLabelText('Currency');
    expect(screen.getByRole('option', { name: /AED/i })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /GBP/i })).toBeInTheDocument();
    fireEvent.change(currencySelect, { target: { value: 'CUSTOM' } });
    fireEvent.change(screen.getByLabelText('Custom ISO Currency Code'), { target: { value: 'jpy' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Organization' }));

    await waitFor(() => {
      expect(orgService.updateOrganizationApi).toHaveBeenCalledWith(
        expect.objectContaining({ currency: 'JPY' })
      );
    });
  });
});
