import api from './api';

export async function getHrLeaveRequestsApi(params = {}) {
  const res = await api.get('/hr/leave-requests', { params });
  return res.data.data.requests;
}

export async function getEmployeeLeaveHistoryApi(userId) {
  const res = await api.get(`/hr/employees/${userId}/leave-history`);
  return res.data.data;
}

export async function getLeavePolicyApi() {
  const res = await api.get('/hr/leave-policy');
  return res.data.data.workflow;
}

export async function updateLeavePolicyApi(payload) {
  const res = await api.patch('/hr/leave-policy', payload);
  return res.data.data.workflow;
}

export async function getHrLeaveAnalyticsApi() {
  const res = await api.get('/hr/leave-analytics');
  return res.data.data;
}
