import api from './api';

export async function createOrganizationApi(payload) {
  const res = await api.post('/organizations', payload);
  return res.data.data;
}

export async function getCurrentOrganizationApi() {
  const res = await api.get('/organizations/current');
  return res.data.data;
}

export async function updateOrganizationApi(payload) {
  const res = await api.patch('/organizations/current', payload);
  return res.data.data;
}

export async function transferOwnershipApi(newOwnerUserId) {
  const res = await api.post('/organizations/transfer-ownership', { newOwnerUserId });
  return res.data.data;
}

export async function deleteOrganizationApi() {
  const res = await api.delete('/organizations/current');
  return res.data.data;
}

export async function listMembersApi() {
  const res = await api.get('/organizations/members');
  return res.data.data.members;
}

export async function addMemberApi(payload) {
  const res = await api.post('/organizations/members', payload);
  return res.data.data.member;
}

export async function updateMemberApi(membershipId, payload) {
  const res = await api.patch(`/organizations/members/${membershipId}`, payload);
  return res.data.data.member;
}
