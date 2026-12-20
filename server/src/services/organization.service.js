import bcrypt from 'bcrypt';
import Organization from '../models/Organization.js';
import Membership from '../models/Membership.js';
import User from '../models/User.js';
import Workflow from '../models/Workflow.js';
import Request from '../models/Request.js';
import WorkflowExecution from '../models/WorkflowExecution.js';
import ApprovalTask from '../models/ApprovalTask.js';
import Notification from '../models/Notification.js';
import ActivityLog from '../models/ActivityLog.js';
import ApiError from '../utils/ApiError.js';
import { provisionDefaultWorkflows } from '../engine/workflowDefinitions.js';
import { recordActivity } from './activity.service.js';

function createSlug(name) {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
  return `${base || 'org'}-${Math.random().toString(36).slice(2, 7)}`;
}

export async function createOrganizationForUser({ userId, name, industry, currency }) {
  const existingMembership = await Membership.findOne({ userId, status: 'active' }).lean();
  if (existingMembership) {
    throw new ApiError(409, 'User already belongs to an active organization');
  }

  const organization = await Organization.create({
    name,
    slug: createSlug(name),
    industry: industry || 'Technology',
    currency: currency || 'INR',
    ownerId: userId
  });

  const membership = await Membership.create({
    userId,
    organizationId: organization._id,
    role: 'owner',
    department: 'Executive',
    status: 'active'
  });

  await provisionDefaultWorkflows(organization._id, userId, 10000);

  return { organization, membership };
}

export async function updateOrganization({ organizationId, updates }) {
  const allowed = {};
  if (updates.name !== undefined) allowed.name = updates.name;
  if (updates.industry !== undefined) allowed.industry = updates.industry;
  if (updates.currency !== undefined) allowed.currency = updates.currency;
  if (updates.settings !== undefined) {
    if (updates.settings.expenseEscalationThreshold !== undefined) {
      allowed['settings.expenseEscalationThreshold'] = updates.settings.expenseEscalationThreshold;
    }
    if (updates.settings.leaveAdvanceNoticeDays !== undefined) {
      allowed['settings.leaveAdvanceNoticeDays'] = updates.settings.leaveAdvanceNoticeDays;
    }
  }

  const org = await Organization.findByIdAndUpdate(
    organizationId,
    { $set: allowed },
    { new: true }
  ).lean();

  if (!org) {
    throw new ApiError(404, 'Organization not found');
  }
  return org;
}

export async function transferOrganizationOwnership({
  organizationId,
  currentOwnerId,
  newOwnerUserId
}) {
  if (String(currentOwnerId) === String(newOwnerUserId)) {
    throw new ApiError(400, 'Selected user is already the organization owner');
  }

  const targetMembership = await Membership.findOne({
    organizationId,
    userId: newOwnerUserId,
    status: 'active'
  });
  if (!targetMembership) {
    throw new ApiError(404, 'Target member must be active in this organization');
  }

  const currentOwnerMembership = await Membership.findOne({
    organizationId,
    userId: currentOwnerId,
    role: 'owner'
  });
  if (!currentOwnerMembership) {
    throw new ApiError(403, 'Only the current owner can transfer ownership');
  }

  await Organization.findByIdAndUpdate(organizationId, {
    $set: { ownerId: newOwnerUserId }
  });

  currentOwnerMembership.role = 'admin';
  targetMembership.role = 'owner';
  await Promise.all([currentOwnerMembership.save(), targetMembership.save()]);

  await recordActivity({
    organizationId,
    actorId: currentOwnerId,
    eventType: 'member_updated',
    description: 'Transferred workspace ownership to another organization member.',
    metadata: { newOwnerUserId }
  });

  return { previousOwnerId: currentOwnerId, newOwnerUserId };
}

export async function deleteOrganizationWorkspace({ organizationId }) {
  await Promise.all([
    ActivityLog.deleteMany({ organizationId }),
    Notification.deleteMany({ organizationId }),
    ApprovalTask.deleteMany({ organizationId }),
    WorkflowExecution.deleteMany({ organizationId }),
    Request.deleteMany({ organizationId }),
    Workflow.deleteMany({ organizationId }),
    Membership.deleteMany({ organizationId }),
    Organization.deleteOne({ _id: organizationId })
  ]);

  return { deleted: true };
}

export async function listOrganizationMembers(organizationId) {
  const memberships = await Membership.find({ organizationId })
    .populate('userId', 'name email jobTitle isActive lastLoginAt')
    .populate('managerId', 'name email')
    .sort({ createdAt: 1 })
    .lean();

  return memberships.map((m) => ({
    _id: m._id,
    userId: m.userId?._id,
    name: m.userId?.name,
    email: m.userId?.email,
    jobTitle: m.userId?.jobTitle || '',
    role: m.role,
    capabilities: Array.isArray(m.capabilities) ? m.capabilities : [],
    department: m.department,
    status: m.status,
    manager: m.managerId
      ? { _id: m.managerId._id, name: m.managerId.name, email: m.managerId.email }
      : null,
    lastLoginAt: m.userId?.lastLoginAt || null,
    createdAt: m.createdAt
  }));
}

export async function addOrganizationMember({
  organizationId,
  actorId,
  actorRole,
  name,
  email,
  password,
  role,
  capabilities = [],
  department,
  jobTitle,
  managerId
}) {
  if (role === 'admin' && actorRole !== 'owner') {
    throw new ApiError(403, 'Only the organization owner can create or manage administrators');
  }

  const existingUser = await User.findOne({ email: email.toLowerCase() }).lean();
  if (existingUser) {
    throw new ApiError(409, 'A user with this email already exists');
  }

  let verifiedManagerId = null;
  if (managerId) {
    const managerMembership = await Membership.findOne({
      organizationId,
      userId: managerId,
      status: 'active',
      role: { $in: ['manager', 'admin', 'owner'] }
    }).lean();

    if (!managerMembership) {
      throw new ApiError(400, 'Selected manager must be an active manager, admin, or owner in this organization');
    }
    verifiedManagerId = managerMembership.userId;
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const user = await User.create({
    name,
    email: email.toLowerCase(),
    passwordHash,
    jobTitle: jobTitle || ''
  });

  const uniqueCapabilities = Array.from(new Set(Array.isArray(capabilities) ? capabilities : []));

  const membership = await Membership.create({
    userId: user._id,
    organizationId,
    role,
    capabilities: uniqueCapabilities,
    department: department || 'General',
    managerId: verifiedManagerId,
    status: 'active'
  });

  await recordActivity({
    organizationId,
    actorId,
    eventType: 'member_added',
    description: `Added ${user.name} (${role}) to the organization.`,
    metadata: { memberUserId: user._id, role, capabilities: uniqueCapabilities }
  });

  return {
    _id: membership._id,
    userId: user._id,
    name: user.name,
    email: user.email,
    jobTitle: user.jobTitle,
    role: membership.role,
    capabilities: membership.capabilities,
    department: membership.department,
    status: membership.status
  };
}

export async function updateOrganizationMember({
  organizationId,
  actorId,
  actorRole,
  membershipId,
  updates
}) {
  const membership = await Membership.findOne({ _id: membershipId, organizationId });
  if (!membership) {
    throw new ApiError(404, 'Organization member not found');
  }

  const isModifyingRoleOrStatus =
    updates.role !== undefined || updates.status !== undefined || updates.department !== undefined;
  if (membership.role === 'owner' && isModifyingRoleOrStatus) {
    throw new ApiError(403, 'Owner membership role and status cannot be modified here');
  }

  if (membership.role === 'owner' && actorRole !== 'owner') {
    throw new ApiError(403, 'Only the owner can update owner operational capabilities');
  }

  if ((membership.role === 'admin' || updates.role === 'admin') && actorRole !== 'owner') {
    throw new ApiError(403, 'Only the organization owner can assign or modify administrator accounts');
  }

  if (updates.managerId !== undefined) {
    if (updates.managerId === null || updates.managerId === '') {
      membership.managerId = null;
    } else {
      if (String(updates.managerId) === String(membership.userId)) {
        throw new ApiError(400, 'A member cannot be assigned as their own manager');
      }
      const managerMembership = await Membership.findOne({
        organizationId,
        userId: updates.managerId,
        status: 'active',
        role: { $in: ['manager', 'admin', 'owner'] }
      }).lean();
      if (!managerMembership) {
        throw new ApiError(400, 'Assigned manager must belong to this organization with an approver role');
      }
      membership.managerId = managerMembership.userId;
    }
  }

  if (updates.role !== undefined) membership.role = updates.role;
  if (updates.capabilities !== undefined) {
    membership.capabilities = Array.from(new Set(updates.capabilities));
  }
  if (updates.department !== undefined) membership.department = updates.department;
  if (updates.status !== undefined) membership.status = updates.status;

  await membership.save();

  await recordActivity({
    organizationId,
    actorId,
    eventType: 'member_updated',
    description: `Updated team membership settings.`,
    metadata: { membershipId: membership._id, updates }
  });

  return membership;
}
