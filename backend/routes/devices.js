const express = require('express');
const router = express.Router();
const Device = require('../models/Device');
const Subscription = require('../models/Subscription');

// POST /api/devices/register — Save or update device FCM token
router.post('/register', async (req, res) => {
  try {
    const { deviceId, fcmToken, userAgent } = req.body;
    if (!deviceId || !fcmToken) {
      return res.status(400).json({ error: 'deviceId and fcmToken are required' });
    }
    const saved = await Device.findOneAndUpdate(
      { deviceId },
      { deviceId, fcmToken, userAgent: userAgent || '' },
      { upsert: true, new: true }
    );
    res.json({ ok: true, device: saved });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/devices/:deviceId — Stop push and remove this device's synced data
router.delete('/:deviceId', async (req, res) => {
  try {
    const { deviceId } = req.params;
    if (deviceId === 'default') return res.status(400).json({ error: 'Invalid deviceId' });
    await Device.deleteOne({ deviceId });
    await Subscription.deleteMany({ deviceId });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
