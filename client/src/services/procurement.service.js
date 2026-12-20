import api from './api';

export async function getProcurementDashboardApi() {
  const res = await api.get('/procurement/dashboard');
  return res.data.data;
}

export async function getProcurementPurchasesApi(params = {}) {
  const res = await api.get('/procurement/purchases', { params });
  return res.data.data.purchases;
}

export async function addQuotationApi(requestId, payload, file = null) {
  if (file) {
    const formData = new FormData();
    Object.entries(payload).forEach(([k, v]) => {
      if (v !== undefined && v !== null) formData.append(k, String(v));
    });
    formData.append('attachment', file);
    const res = await api.post(`/procurement/purchases/${requestId}/quotations`, formData);
    return res.data.data.request;
  }
  const res = await api.post(`/procurement/purchases/${requestId}/quotations`, payload);
  return res.data.data.request;
}

export async function selectSupplierApi(requestId, payload) {
  const res = await api.post(`/procurement/purchases/${requestId}/select-supplier`, payload);
  return res.data.data.request;
}

export async function createPurchaseOrderApi(requestId, payload, file = null) {
  if (file) {
    const formData = new FormData();
    Object.entries(payload).forEach(([k, v]) => {
      if (v !== undefined && v !== null) formData.append(k, String(v));
    });
    formData.append('attachment', file);
    const res = await api.post(`/procurement/purchases/${requestId}/purchase-order`, formData);
    return res.data.data.request;
  }
  const res = await api.post(`/procurement/purchases/${requestId}/purchase-order`, payload);
  return res.data.data.request;
}

export async function recordDeliveryApi(requestId, payload, file = null) {
  if (file) {
    const formData = new FormData();
    Object.entries(payload).forEach(([k, v]) => {
      if (v !== undefined && v !== null) formData.append(k, String(v));
    });
    formData.append('attachment', file);
    const res = await api.post(`/procurement/purchases/${requestId}/deliveries`, formData);
    return res.data.data.request;
  }
  const res = await api.post(`/procurement/purchases/${requestId}/deliveries`, payload);
  return res.data.data.request;
}

export async function closePurchaseApi(requestId, payload = {}) {
  const res = await api.post(`/procurement/purchases/${requestId}/close`, payload);
  return res.data.data.request;
}
