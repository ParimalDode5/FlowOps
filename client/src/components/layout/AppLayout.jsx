import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  FileText,
  PlusCircle,
  CheckSquare,
  GitBranch,
  Users,
  Bell,
  Activity,
  BarChart3,
  Settings,
  LogOut,
  Menu,
  X,
  Workflow,
  CalendarCheck,
  Calendar,
  Receipt,
  ShoppingCart,
  Wallet,
  PackageCheck
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { formatLabel } from '../../utils/formatters';

export default function AppLayout() {
  const { user, organization, role, capabilities = [], unreadCount, logout } = useAuth();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const navItems = [
    { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, roles: ['owner', 'admin', 'hr', 'manager', 'employee'] },
    { to: '/requests', label: role === 'employee' ? 'My Requests' : 'Requests', icon: FileText, roles: ['owner', 'admin', 'hr', 'manager', 'employee'] },
    { to: '/requests/new', label: 'Submit Request', icon: PlusCircle, roles: ['owner', 'admin', 'hr', 'manager', 'employee'] },
    { to: '/approvals', label: 'My Approvals', icon: CheckSquare, roles: ['owner', 'admin', 'hr', 'manager'], capabilities: ['finance', 'procurement'] },
    { to: '/finance', label: 'Finance Workspace', icon: Wallet, capabilities: ['finance'] },
    { to: '/procurement', label: 'Procurement Hub', icon: PackageCheck, capabilities: ['procurement'] },
    { to: '/hr/leaves', label: 'HR Leave Hub', icon: CalendarCheck, roles: ['hr', 'owner', 'admin'] },
    { to: '/config/leave', label: 'Leave Configuration', icon: Calendar, roles: ['owner', 'hr'] },
    { to: '/config/expense', label: 'Expense Configuration', icon: Receipt, roles: ['owner', 'admin'] },
    { to: '/config/purchase', label: 'Purchase Configuration', icon: ShoppingCart, roles: ['owner', 'admin'] },
    { to: '/workflows', label: 'Approval Workflows', icon: GitBranch, roles: ['owner', 'admin'] },
    { to: '/team', label: 'Team & Reporting', icon: Users, roles: ['owner', 'admin', 'manager'] },
    { to: '/executions', label: 'Execution History', icon: Activity, roles: ['owner', 'admin'] },
    { to: '/analytics', label: 'Analytics', icon: BarChart3, roles: ['owner', 'admin'] },
    { to: '/notifications', label: 'Notifications', icon: Bell, badge: unreadCount, roles: ['owner', 'admin', 'hr', 'manager', 'employee'] },
    { to: '/settings', label: 'General Settings', icon: Settings, roles: ['owner', 'admin', 'hr', 'manager', 'employee'] }
  ].filter((item) => {
    const roleMatch = item.roles ? item.roles.includes(role) : false;
    const capMatch = item.capabilities
      ? item.capabilities.some((c) => capabilities.includes(c))
      : false;
    return roleMatch || capMatch;
  });

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const renderNavLinks = () => (
    <nav className="flex-1 space-y-1 px-3 py-4 overflow-y-auto">
      {navItems.map((item) => {
        const Icon = item.icon;
        return (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === '/requests'}
            onClick={() => setSidebarOpen(false)}
            className={({ isActive }) =>
              `flex items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                isActive
                  ? 'bg-indigo-50 text-indigo-700'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`
            }
          >
            <span className="flex items-center gap-3">
              <Icon className="h-4 w-4 shrink-0" />
              <span>{item.label}</span>
            </span>
            {item.badge > 0 && (
              <span className="rounded-full bg-indigo-600 px-2 py-0.5 text-xs font-semibold text-white">
                {item.badge}
              </span>
            )}
          </NavLink>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-slate-200 bg-white">
        <div className="flex h-16 items-center gap-2.5 border-b border-slate-200 px-5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white">
            <Workflow className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold tracking-tight text-slate-900">FlowOps</p>
            <p className="truncate text-xs text-slate-500">{organization?.name}</p>
          </div>
        </div>
        {renderNavLinks()}
        <div className="border-t border-slate-200 p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-slate-900">{user?.name}</p>
              <p className="truncate text-xs text-slate-500">{formatLabel(role)}</p>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              title="Sign out"
              className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Sidebar Overlay */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div className="fixed inset-0 bg-slate-900/40" onClick={() => setSidebarOpen(false)} />
          <aside className="relative flex w-64 flex-col bg-white border-r border-slate-200 z-50">
            <div className="flex h-16 items-center justify-between border-b border-slate-200 px-5">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white">
                  <Workflow className="h-4 w-4" />
                </div>
                <span className="text-sm font-bold text-slate-900">FlowOps</span>
              </div>
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {renderNavLinks()}
            <div className="border-t border-slate-200 p-4 flex items-center justify-between">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-slate-900">{user?.name}</p>
                <p className="truncate text-xs text-slate-500">{formatLabel(role)}</p>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-slate-200 bg-white/95 backdrop-blur px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="hidden sm:block text-xs text-slate-500">
              Workspace: <span className="font-medium text-slate-800">{organization?.name}</span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <NavLink
              to="/notifications"
              className="relative rounded-lg p-2 text-slate-600 hover:bg-slate-100"
              aria-label="Notifications"
            >
              <Bell className="h-5 w-5" />
              {unreadCount > 0 && (
                <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-indigo-600" />
              )}
            </NavLink>
            <div className="hidden sm:flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5">
              <span className="text-xs font-medium text-slate-800">{user?.name}</span>
              <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[11px] font-semibold text-indigo-700">
                {formatLabel(role)}
              </span>
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
