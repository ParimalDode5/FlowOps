import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import env from '../config/environment.js';
import User from '../models/User.js';
import Organization from '../models/Organization.js';
import Membership from '../models/Membership.js';
import ApiError from '../utils/ApiError.js';
import { provisionDefaultWorkflows } from '../engine/workflowDefinitions.js';

const SALT_ROUNDS = 10;

function slugifyCompanyName(name) {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
  const suffix = Math.random().toString(36).slice(2, 7);
  return `${base || 'org'}-${suffix}`;
}

export function signAuthToken({ userId, organizationId }) {
  return jwt.sign({ userId: String(userId), organizationId: organizationId ? String(organizationId) : null }, env.jwtSecret, {
    expiresIn: env.jwtExpiresIn
  });
}

export async function registerUser({ name, email, password, organizationName, industry, jobTitle }) {
  const existing = await User.findOne({ email: email.toLowerCase() }).lean();
  if (existing) {
    throw new ApiError(409, 'An account with this email already exists');
  }

  const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);
  const user = await User.create({
    name,
    email: email.toLowerCase(),
    passwordHash,
    jobTitle: jobTitle || (organizationName ? 'Founder & Owner' : '')
  });

  let organization = null;
  let membership = null;

  if (organizationName) {
    organization = await Organization.create({
      name: organizationName,
      slug: slugifyCompanyName(organizationName),
      industry: industry || 'Technology',
      currency: 'INR',
      ownerId: user._id
    });

    membership = await Membership.create({
      userId: user._id,
      organizationId: organization._id,
      role: 'owner',
      department: 'Executive',
      status: 'active'
    });

    await provisionDefaultWorkflows(organization._id, user._id, 10000);
  }

  const token = signAuthToken({
    userId: user._id,
    organizationId: organization?._id || null
  });

  return {
    token,
    user: {
      _id: user._id,
      name: user.name,
      email: user.email,
      jobTitle: user.jobTitle
    },
    organization,
    membership
  };
}

export async function loginUser({ email, password }) {
  const user = await User.findOne({ email: email.toLowerCase() }).select('+passwordHash');
  if (!user || !user.isActive) {
    throw new ApiError(401, 'Invalid email or password');
  }

  const isValid = await bcrypt.compare(password, user.passwordHash);
  if (!isValid) {
    throw new ApiError(401, 'Invalid email or password');
  }

  const membership = await Membership.findOne({ userId: user._id, status: 'active' })
    .sort({ createdAt: 1 })
    .lean();

  if (!membership) {
    throw new ApiError(403, 'No active organization membership found for this account');
  }

  const organization = await Organization.findById(membership.organizationId).lean();
  if (!organization) {
    throw new ApiError(403, 'Organization not found');
  }

  user.lastLoginAt = new Date();
  await user.save();

  const token = signAuthToken({
    userId: user._id,
    organizationId: organization._id
  });

  return {
    token,
    user: {
      _id: user._id,
      name: user.name,
      email: user.email,
      jobTitle: user.jobTitle,
      lastLoginAt: user.lastLoginAt
    },
    organization,
    membership
  };
}

export async function updateUserProfile({ userId, name, jobTitle }) {
  const updates = {};
  if (name !== undefined) updates.name = name;
  if (jobTitle !== undefined) updates.jobTitle = jobTitle;

  const user = await User.findByIdAndUpdate(userId, { $set: updates }, { new: true }).lean();
  if (!user) {
    throw new ApiError(404, 'User not found');
  }

  return {
    _id: user._id,
    name: user.name,
    email: user.email,
    jobTitle: user.jobTitle
  };
}
