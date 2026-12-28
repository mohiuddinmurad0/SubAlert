const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const Subscription = require('../models/Subscription');
const { DEFAULT_NOTIFY_TIME, isValidTimezone, nowInTimezone, toNotifyDays, baselineSlot } = require('../lib/schedule');

const APP_TIMEZONE = process.env.APP_TIMEZONE || 'Asia/Dhaka';
const SCHEDULE_FIELDS = ['date', 'notifyDays', 'notifyTime', 'timezone'];

function fieldsFrom(body) {
  const fields = {
    name: body.name,
    date: body.date,
    time: body.time || '',
    notifyDays: toNotifyDays(body.notifyDays),
    notifyTime: body.notifyTime || DEFAULT_NOTIFY_TIME,
    timezone: isValidTimezone(body.timezone) ? body.timezone : '',
    price: Number(body.price) || 0,
    currency: body.currency || 'BDT',
    cycle: body.cycle || 'monthly',
    category: body.category || 'Other',
    autoRenew: Boolean(body.autoRenew),
  };
  if (body.notes !== undefined) fields.notes = body.notes || '';
  return fields;
}

async function saveWithSchedule(doc) {
  if (doc.isNew || SCHEDULE_FIELDS.some(f => doc.isModified(f))) {
    await doc.validate();
    doc.lastNotifiedSlot = baselineSlot(doc, nowInTimezone(doc.timezone || APP_TIMEZONE));
  }
  return doc.save();
}

function advanceDate(isoDate, cycle) {
  const [y, m, d] = String(isoDate).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (cycle === 'monthly') dt.setUTCMonth(dt.getUTCMonth() + 1);
  else if (cycle === 'quarterly') dt.setUTCMonth(dt.getUTCMonth() + 3);
  else if (cycle === 'yearly') dt.setUTCFullYear(dt.getUTCFullYear() + 1);
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

// GET /api/subscriptions?deviceId=...
router.get('/', async (req, res) => {
  try {
    if (!req.query.deviceId) return res.status(400).json({ error: 'deviceId is required' });
    const items = await Subscription.find({ deviceId: String(req.query.deviceId) }).sort({ date: 1 }).lean();
    res.json(items.map(item => ({ ...item, id: String(item._id) })));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/subscriptions
router.post('/', async (req, res) => {
  try {
    const created = await saveWithSchedule(
      new Subscription({ ...fieldsFrom(req.body), deviceId: req.body.deviceId || 'default' })
    );
    res.status(201).json({ ...created.toObject(), id: String(created._id) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// PUT /api/subscriptions/sync — Make the server copy match one device's list
router.put('/sync', async (req, res) => {
  try {
    const { subscriptions } = req.body;
    const deviceId = String(req.body.deviceId || '');
    if (!deviceId || deviceId === 'default' || !Array.isArray(subscriptions)) {
      return res.status(400).json({ error: 'deviceId and subscriptions[] are required' });
    }
    const existing = await Subscription.find({ deviceId });
    const keep = [];
    for (const item of subscriptions) {
      const clientId = String(item.id);
      let doc = existing.find(d => d.clientId === clientId || String(d._id) === clientId);
      if (!doc && mongoose.isValidObjectId(clientId)) {
        // Item originally loaded from the shared 'default' list: take it over
        doc = await Subscription.findOne({ _id: clientId, deviceId: 'default' });
      }
      if (!doc) doc = new Subscription();
      doc.set({ ...fieldsFrom(item), deviceId, clientId });
      await saveWithSchedule(doc);
      keep.push(doc._id);
    }
    await Subscription.deleteMany({ deviceId, _id: { $nin: keep } });
    res.json({ ok: true, count: keep.length });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// PUT /api/subscriptions/:id
router.put('/:id', async (req, res) => {
  try {
    const existing = await Subscription.findById(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Subscription not found' });
    existing.set(fieldsFrom(req.body));
    await saveWithSchedule(existing);
    res.json({ ...existing.toObject(), id: String(existing._id) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// PATCH /api/subscriptions/:id/renew
router.patch('/:id/renew', async (req, res) => {
  try {
    const existing = await Subscription.findById(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Subscription not found' });
    if (existing.cycle === 'onetime') {
      return res.status(400).json({ error: 'One-time items cannot be renewed' });
    }
    existing.date = advanceDate(existing.date, existing.cycle);
    await saveWithSchedule(existing);
    res.json({ ...existing.toObject(), id: String(existing._id) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// DELETE /api/subscriptions/:id
router.delete('/:id', async (req, res) => {
  try {
    const deleted = await Subscription.findByIdAndDelete(req.params.id);
    if (!deleted) return res.status(404).json({ error: 'Subscription not found' });
    res.json({ ok: true, id: String(deleted._id) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

module.exports = router;
