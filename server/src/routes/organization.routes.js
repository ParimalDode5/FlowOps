import { Router } from 'express';
import {
  createOrganization,
  getCurrentOrganization,
  updateCurrentOrganization,
  transferOwnership,
  deleteCurrentOrganization,
  getMembers,
  createMember,
  updateMember
} from '../controllers/organization.controller.js';
import { authenticate, authenticateUserOnly } from '../middleware/authenticate.js';
import authorize from '../middleware/authorize.js';
import validate from '../middleware/validate.js';
import {
  createOrganizationSchema,
  updateOrganizationSchema,
  transferOwnershipSchema,
  createMemberSchema,
  updateMemberSchema
} from '../validators/organization.validator.js';

const router = Router();

router.post('/', authenticateUserOnly, validate(createOrganizationSchema), createOrganization);
router.get('/current', authenticate, getCurrentOrganization);
router.patch(
  '/current',
  authenticate,
  authorize('owner', 'admin'),
  validate(updateOrganizationSchema),
  updateCurrentOrganization
);
router.post(
  '/transfer-ownership',
  authenticate,
  authorize('owner'),
  validate(transferOwnershipSchema),
  transferOwnership
);
router.delete(
  '/current',
  authenticate,
  authorize('owner'),
  deleteCurrentOrganization
);
router.get('/members', authenticate, authorize('owner', 'admin', 'hr', 'manager'), getMembers);
router.post(
  '/members',
  authenticate,
  authorize('owner', 'admin'),
  validate(createMemberSchema),
  createMember
);
router.patch(
  '/members/:membershipId',
  authenticate,
  authorize('owner', 'admin'),
  validate(updateMemberSchema),
  updateMember
);

export default router;
