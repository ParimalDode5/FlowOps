import { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import ProtectedRoute from './components/common/ProtectedRoute';
import AppLayout from './components/layout/AppLayout';
import { LoadingSkeleton } from './components/ui/StateDisplay';

import Login from './pages/Login';
import Register from './pages/Register';
import OrganizationSetup from './pages/OrganizationSetup';
import Requests from './pages/Requests';
import SubmitRequest from './pages/SubmitRequest';
import RequestDetails from './pages/RequestDetails';
import Approvals from './pages/Approvals';
import Team from './pages/Team';
import Notifications from './pages/Notifications';
import Settings from './pages/Settings';
import NotFound from './pages/NotFound';

// Lazy-load analytics/charts and admin workflow views to keep the initial bundle lightweight
const Dashboard = lazy(() => import('./pages/Dashboard'));
const Workflows = lazy(() => import('./pages/Workflows'));
const WorkflowDetails = lazy(() => import('./pages/WorkflowDetails'));
const WorkflowBuilderPage = lazy(() => import('./pages/WorkflowBuilderPage'));
const ExecutionHistory = lazy(() => import('./pages/ExecutionHistory'));
const Analytics = lazy(() => import('./pages/Analytics'));
const HrLeaveManagement = lazy(() => import('./pages/HrLeaveManagement'));
const PolicyConfigPage = lazy(() => import('./pages/PolicyConfigPage'));
const FinanceDashboard = lazy(() => import('./pages/FinanceDashboard'));
const ProcurementDashboard = lazy(() => import('./pages/ProcurementDashboard'));

function RouteLoader() {
  return (
    <div className="py-4">
      <LoadingSkeleton rows={5} />
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider>
          <Suspense fallback={<RouteLoader />}>
            <Routes>
              <Route path="/login" element={<Login />} />
              <Route path="/register" element={<Register />} />
              <Route path="/setup-organization" element={<OrganizationSetup />} />

              <Route element={<ProtectedRoute />}>
                <Route element={<AppLayout />}>
                  <Route path="/" element={<Navigate to="/dashboard" replace />} />
                  <Route path="/dashboard" element={<Dashboard />} />
                  <Route path="/requests" element={<Requests />} />
                  <Route path="/requests/new" element={<SubmitRequest />} />
                  <Route path="/requests/:id" element={<RequestDetails />} />
                  <Route path="/notifications" element={<Notifications />} />
                  <Route path="/settings" element={<Settings />} />

                  <Route
                    element={
                      <ProtectedRoute
                        allowedRoles={['owner', 'admin', 'hr', 'manager']}
                        allowedCapabilities={['finance', 'procurement']}
                      />
                    }
                  >
                    <Route path="/approvals" element={<Approvals />} />
                  </Route>

                  <Route element={<ProtectedRoute allowedRoles={['owner', 'admin', 'manager']} />}>
                    <Route path="/team" element={<Team />} />
                  </Route>

                  <Route element={<ProtectedRoute allowedRoles={['hr', 'owner', 'admin']} />}>
                    <Route path="/hr/leaves" element={<HrLeaveManagement />} />
                  </Route>

                  <Route element={<ProtectedRoute allowedCapabilities={['finance']} />}>
                    <Route path="/finance" element={<FinanceDashboard />} />
                  </Route>

                  <Route element={<ProtectedRoute allowedCapabilities={['procurement']} />}>
                    <Route path="/procurement" element={<ProcurementDashboard />} />
                  </Route>

                  <Route element={<ProtectedRoute allowedRoles={['owner', 'hr']} />}>
                    <Route
                      path="/config/leave"
                      element={
                        <PolicyConfigPage
                          workflowType="leave"
                          title="Leave Configuration"
                          subtitle="Configure company leave types, supporting document rules, date policies, and approval stages."
                        />
                      }
                    />
                  </Route>

                  <Route element={<ProtectedRoute allowedRoles={['owner', 'admin']} />}>
                    <Route
                      path="/config/expense"
                      element={
                        <PolicyConfigPage
                          workflowType="expense"
                          title="Expense Configuration"
                          subtitle="Configure expense categories, submission limits, receipt policies, and approval stages."
                        />
                      }
                    />
                    <Route
                      path="/config/purchase"
                      element={
                        <PolicyConfigPage
                          workflowType="purchase"
                          title="Purchase Configuration"
                          subtitle="Configure purchase categories, quotation rules, spend caps, and procurement approval stages."
                        />
                      }
                    />
                    <Route path="/workflows" element={<Workflows />} />
                    <Route path="/workflows/:id" element={<WorkflowDetails />} />
                    <Route path="/executions" element={<ExecutionHistory />} />
                    <Route path="/analytics" element={<Analytics />} />
                  </Route>
                </Route>

                {/* Dedicated Full-Screen Visual Workflow Designer (no app sidebar) */}
                <Route element={<ProtectedRoute allowedRoles={['owner', 'admin', 'hr']} />}>
                  <Route path="/workflows/:workflowId/builder" element={<WorkflowBuilderPage />} />
                </Route>
              </Route>

              <Route path="*" element={<NotFound />} />
            </Routes>
          </Suspense>
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}
