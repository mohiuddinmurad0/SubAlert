const express = require('express');
const router = express.Router();
const Subscription = require('../models/Subscription');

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

// GET /api/subscriptions
router.get('/', async (req, res) => {
  try {
    const filter = req.query.deviceId ? { deviceId: req.query.deviceId } : {};
    const items = await Subscription.find(filter).sort({ date: 1 }).lean();
    res.json(items.map(item => ({ ...item, id: String(item._id) })));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/subscriptions
router.post('/', async (req, res) => {
  try {
    const created = await Subscription.create({
      name: req.body.name,
      date: req.body.date,
      notifyDays: Number(req.body.notifyDays) || 3,
      price: Number(req.body.price) || 0,
      currency: req.body.currency || 'BDT',
      cycle: req.body.cycle || 'monthly',
      category: req.body.category || 'Other',
      autoRenew: Boolean(req.body.autoRenew),
      notes: req.body.notes || '',
      deviceId: req.body.deviceId || 'default',
    });
    res.status(201).json({ ...created.toObject(), id: String(created._id) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// PUT /api/subscriptions/:id
router.put('/:id', async (req, res) => {
  try {
    const updated = await Subscription.findByIdAndUpdate(
      req.params.id,
      {
        name: req.body.name,
        date: req.body.date,
        notifyDays: Number(req.body.notifyDays) || 3,
        price: Number(req.body.price) || 0,
        currency: req.body.currency || 'BDT',
        cycle: req.body.cycle || 'monthly',
        category: req.body.category || 'Other',
        autoRenew: Boolean(req.body.autoRenew),
        notes: req.body.notes || '',
      },
      { new: true, runValidators: true }
    ).lean();
    if (!updated) return res.status(404).json({ error: 'Subscription not found' });
    res.json({ ...updated, id: String(updated._id) });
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
    await existing.save();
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
