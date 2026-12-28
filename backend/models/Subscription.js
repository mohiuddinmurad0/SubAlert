const mongoose = require('mongoose');

const subscriptionSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    date: {
      type: String, // ISO YYYY-MM-DD
      required: true,
    },
    notifyDays: {
      type: Number,
      default: 3,
      min: 0,
      max: 90,
    },
    price: {
      type: Number,
      default: 0,
      min: 0,
    },
    currency: {
      type: String,
      enum: ['BDT', 'USD', 'EUR', 'GBP'],
      default: 'BDT',
    },
    cycle: {
      type: String,
      enum: ['monthly', 'quarterly', 'yearly', 'onetime'],
      default: 'monthly',
    },
    category: {
      type: String,
      enum: ['Entertainment', 'Software', 'Utility', 'Hosting', 'Fitness', 'Other'],
      default: 'Other',
    },
    autoRenew: {
      type: Boolean,
      default: true,
    },
    notes: {
      type: String,
      default: '',
      trim: true,
    },
    deviceId: {
      type: String,
      default: 'default',
      index: true,
    },
  },
  {
    timestamps: true,
  }
);

module.exports = mongoose.model('Subscription', subscriptionSchema);
