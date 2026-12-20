import api from './api';

export async function getFinanceDashboardApi() {
  const res = await api.get('/finance/dashboard');
  return res.data.data;
}

export async function getFinanceExpensesApi(params = {}) {
  const res = await api.get('/finance/expenses', { params });
  return res.data.data.expenses;
}

export async function reviewExpenseComplianceApi(requestId, payload) {
  const res = await api.patch(`/finance/expenses/${requestId}/review`, payload);
  return res.data.data.request;
}

export async function requestExpenseInfoApi(requestId, message) {
  const res = await api.post(`/finance/expenses/${requestId}/request-info`, { message });
  return res.data.data.request;
}

export async function processExpenseReimbursementApi(requestId, payload) {
  const res = await api.post(`/finance/expenses/${requestId}/reimburse`, payload);
  return res.data.data.request;
}
