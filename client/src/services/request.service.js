import api from './api';

export async function submitRequestApi({ requestType, payload, idempotencyKey, attachmentFile, receiptFile }) {
  const fileToUpload = attachmentFile || receiptFile || null;

  if (fileToUpload) {
    const formData = new FormData();
    formData.append('requestType', requestType);
    formData.append('payload', JSON.stringify(payload));
    if (idempotencyKey) formData.append('idempotencyKey', idempotencyKey);
    formData.append(requestType === 'expense' ? 'receipt' : 'attachment', fileToUpload);
    const res = await api.post('/requests', formData);
    return res.data.data;
  }

  const res = await api.post('/requests', { requestType, payload, idempotencyKey });
  return res.data.data;
}

export async function getMyRequestsApi(params = {}) {
  const res = await api.get('/requests/my', { params });
  return res.data.data.requests;
}

export async function getAllRequestsApi(params = {}) {
  const res = await api.get('/requests', { params });
  return res.data.data.requests;
}

export async function getRequestDetailsApi(id) {
  const res = await api.get(`/requests/${id}`);
  return res.data.data;
}

export async function fetchRequestAttachmentApi(id) {
  const res = await api.get(`/requests/${id}/attachment`, {
    responseType: 'blob'
  });
  return res.data;
}

export async function getRequestAttachmentUrlApi(id) {
  const res = await api.get(`/requests/${id}/attachment/url`);
  return res.data.data;
}

export async function cancelRequestApi(id) {
  const res = await api.patch(`/requests/${id}/cancel`);
  return res.data.data.request;
}

export async function respondExpenseInfoApi(id, { responseNote, attachmentFile = null }) {
  if (attachmentFile) {
    const formData = new FormData();
    formData.append('responseNote', responseNote);
    formData.append('receipt', attachmentFile);
    const res = await api.post(`/requests/${id}/respond-info`, formData);
    return res.data.data.request;
  }
  const res = await api.post(`/requests/${id}/respond-info`, { responseNote });
  return res.data.data.request;
}
