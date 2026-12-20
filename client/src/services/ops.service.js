import api from './api';

export async function getDashboardApi() {
  const res = await api.get('/dashboard');
  return res.data.data;
}

export async function getWorkflowsApi() {
  const res = await api.get('/workflows');
  return res.data.data.workflows;
}

export async function getWorkflowDetailsApi(id) {
  const res = await api.get(`/workflows/${id}`);
  return res.data.data;
}

export async function updateWorkflowApi(id, payload) {
  const res = await api.patch(`/workflows/${id}`, payload);
  return res.data.data.workflow;
}

export async function saveWorkflowDraftApi(id, payload) {
  const res = await api.patch(`/workflows/${id}/draft`, payload);
  return res.data.data.workflow;
}

export async function publishWorkflowApi(id, payload = {}) {
  const res = await api.post(`/workflows/${id}/publish`, payload);
  return res.data.data.workflow;
}

export async function discardWorkflowDraftApi(id) {
  const res = await api.post(`/workflows/${id}/discard-draft`);
  return res.data.data.workflow;
}

export async function previewWorkflowApi(id, payload) {
  const res = await api.post(`/workflows/${id}/preview`, payload);
  return res.data.data;
}

export async function toggleWorkflowStatusApi(id, isActive) {
  const res = await api.patch(`/workflows/${id}/status`, { isActive });
  return res.data.data.workflow;
}

export async function getNotificationsApi(params = {}) {
  const res = await api.get('/notifications', { params });
  return res.data.data;
}

export async function markNotificationReadApi(id) {
  const res = await api.patch(`/notifications/${id}/read`);
  return res.data.data.notification;
}

export async function markAllNotificationsReadApi() {
  const res = await api.patch('/notifications/read-all');
  return res.data.data;
}

export async function getExecutionsApi(params = {}) {
  const res = await api.get('/executions', { params });
  return res.data.data.executions;
}

export async function getExecutionDetailsApi(id) {
  const res = await api.get(`/executions/${id}`);
  return res.data.data;
}

export async function getAnalyticsOverviewApi() {
  const res = await api.get('/analytics/overview');
  return res.data.data;
}
