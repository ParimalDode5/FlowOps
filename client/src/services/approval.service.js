import api from './api';

export async function getMyApprovalTasksApi(params = {}) {
  const res = await api.get('/approvals/my-tasks', { params });
  return res.data.data.tasks;
}

export async function approveTaskApi(taskId, comment = '') {
  const res = await api.post(`/approvals/${taskId}/approve`, { comment });
  return res.data.data;
}

export async function rejectTaskApi(taskId, comment) {
  const res = await api.post(`/approvals/${taskId}/reject`, { comment });
  return res.data.data;
}
