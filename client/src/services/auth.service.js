import api from './api';

export async function loginApi(credentials) {
  const res = await api.post('/auth/login', credentials);
  return res.data.data;
}

export async function registerApi(payload) {
  const res = await api.post('/auth/register', payload);
  return res.data.data;
}

export async function logoutApi() {
  const res = await api.post('/auth/logout');
  return res.data;
}

export async function getMeApi() {
  const res = await api.get('/auth/me');
  return res.data.data;
}

export async function updateProfileApi(payload) {
  const res = await api.patch('/auth/me', payload);
  return res.data.data;
}
