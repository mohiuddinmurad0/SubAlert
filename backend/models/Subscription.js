const mongoose = require('mongoose');
const { DEFAULT_NOTIFY_TIME, TIME_PATTERN } = require('../lib/schedule');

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
      match: /^\d{4}-\d{2}-\d{2}$/,
    },
    time: {
      type: String, // Renewal time HH:MM (24h), empty when unknown
      default: '',
      match: TIME_PATTERN,
    },
    notifyTime: {
      type: String, // Reminder time HH:MM (24h)
      default: DEFAULT_NOTIFY_TIME,
      match: TIME_PATTERN,
    },
    timezone: {
      type: String, // IANA name; empty falls back to APP_TIMEZONE
      default: '',
    },
    lastNotifiedSlot: {
      type: String, // Last reminder slot sent, YYYY-MM-DDTHH:MM
      default: '',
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
    clientId: {
      type: String, // Id used by the browser that synced this item
      default: '',
    },
  },
  {
    timestamps: true,
  }
);

module.exports = mongoose.model('Subscription', subscriptionSchema);
