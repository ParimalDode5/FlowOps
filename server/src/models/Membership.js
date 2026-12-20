import mongoose from 'mongoose';

export const ROLES = ['owner', 'admin', 'hr', 'manager', 'employee'];
export const CAPABILITIES = ['finance', 'procurement'];

const membershipSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    organizationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true
    },
    role: {
      type: String,
      enum: ROLES,
      required: true,
      default: 'employee'
    },
    capabilities: {
      type: [String],
      enum: CAPABILITIES,
      default: []
    },
    department: {
      type: String,
      trim: true,
      maxlength: 80,
      default: 'General'
    },
    managerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },
    status: {
      type: String,
      enum: ['active', 'inactive'],
      default: 'active'
    }
  },
  {
    timestamps: true
  }
);

membershipSchema.index({ userId: 1, organizationId: 1 }, { unique: true });
membershipSchema.index({ organizationId: 1, role: 1, status: 1 });
membershipSchema.index({ organizationId: 1, capabilities: 1, status: 1 });
membershipSchema.index({ organizationId: 1, managerId: 1 });

export const Membership = mongoose.model('Membership', membershipSchema);
export default Membership;
