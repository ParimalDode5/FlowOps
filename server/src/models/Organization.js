import mongoose from 'mongoose';

const organizationSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Organization name is required'],
      trim: true,
      minlength: 2,
      maxlength: 120
    },
    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true
    },
    industry: {
      type: String,
      trim: true,
      maxlength: 80,
      default: 'Technology'
    },
    currency: {
      type: String,
      trim: true,
      uppercase: true,
      default: 'INR',
      maxlength: 5
    },
    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    settings: {
      expenseEscalationThreshold: {
        type: Number,
        default: 10000,
        min: 0
      },
      leaveAdvanceNoticeDays: {
        type: Number,
        default: 0,
        min: 0
      }
    }
  },
  {
    timestamps: true
  }
);

organizationSchema.index({ ownerId: 1 });

export const Organization = mongoose.model('Organization', organizationSchema);
export default Organization;
