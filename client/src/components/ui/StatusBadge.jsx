import { formatLabel } from '../../utils/formatters';

const STATUS_STYLES = {
  pending: 'bg-amber-50 text-amber-800 border-amber-200',
  overdue: 'bg-rose-50 text-rose-800 border-rose-300',
  in_review: 'bg-blue-50 text-blue-800 border-blue-200',
  waiting_for_approval: 'bg-amber-50 text-amber-800 border-amber-200',
  running: 'bg-blue-50 text-blue-800 border-blue-200',
  approved: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  completed: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  active: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  rejected: 'bg-rose-50 text-rose-800 border-rose-200',
  failed: 'bg-rose-50 text-rose-900 border-rose-300',
  payment_failed: 'bg-rose-50 text-rose-900 border-rose-300',
  cancelled: 'bg-slate-100 text-slate-600 border-slate-200',
  inactive: 'bg-slate-100 text-slate-600 border-slate-200',
  submitted: 'bg-slate-100 text-slate-700 border-slate-200',
  under_review: 'bg-blue-50 text-blue-800 border-blue-200',
  needs_information: 'bg-amber-50 text-amber-800 border-amber-200',
  not_eligible: 'bg-slate-100 text-slate-600 border-slate-200',
  pending_payment: 'bg-amber-50 text-amber-800 border-amber-200',
  processing: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  on_hold: 'bg-orange-50 text-orange-800 border-orange-200',
  paid: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  pending_approval: 'bg-amber-50 text-amber-800 border-amber-200',
  approved_for_purchase: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  pending_review: 'bg-blue-50 text-blue-800 border-blue-200',
  ordered: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  partially_received: 'bg-amber-50 text-amber-800 border-amber-200',
  received: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  closed: 'bg-emerald-50 text-emerald-900 border-emerald-300'
};

export default function StatusBadge({ status }) {
  const style = STATUS_STYLES[status] || 'bg-slate-100 text-slate-700 border-slate-200';
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${style}`}
    >
      {formatLabel(status)}
    </span>
  );
}
