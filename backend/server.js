require('dotenv').config();
const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');
const cron = require('node-cron');
const admin = require('firebase-admin');

const Subscription = require('./models/Subscription');
const Device = require('./models/Device');
const subscriptionRoutes = require('./routes/subscriptions');
const deviceRoutes = require('./routes/devices');
const { nowInTimezone, daysBetween, latestSlot } = require('./lib/schedule');

const app = express();
const PORT = process.env.PORT || 5000;
const APP_TIMEZONE = process.env.APP_TIMEZONE || 'Asia/Dhaka';
const DISABLE_INTERNAL_CRON = process.env.DISABLE_INTERNAL_CRON === '1';

// CORS
const allowedOrigins = (process.env.CLIENT_ORIGIN || '').split(',').map(s => s.trim()).filter(Boolean);
app.use(cors({ origin: allowedOrigins.length ? allowedOrigins : true }));
app.use(express.json());

// Parse FIREBASE_SERVICE_ACCOUNT (supports raw JSON OR base64-encoded JSON)
function loadServiceAccount() {
  const raw = (process.env.FIREBASE_SERVICE_ACCOUNT || process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (!raw) return null;
  if (raw.startsWith('{')) {
    return JSON.parse(raw);
  }
  const decoded = Buffer.from(raw, 'base64').toString('utf8');
  return JSON.parse(decoded);
}

let fcmEnabled = false;
try {
  const serviceAccount = loadServiceAccount();
  if (serviceAccount) {
    if (!admin.apps.length) {
      admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
      });
    }
    fcmEnabled = true;
    console.log('[FCM] Firebase Admin initialized.');
  } else {
    console.log('[FCM] FIREBASE_SERVICE_ACCOUNT not set; running without push.');
  }
} catch (err) {
  console.warn('[FCM] Failed to parse FIREBASE_SERVICE_ACCOUNT:', err.message);
}

// Health check
app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    timezone: APP_TIMEZONE,
    dbConnected: mongoose.connection.readyState === 1,
    fcmEnabled,
    internalCronEnabled: !DISABLE_INTERNAL_CRON,
    timestamp: new Date().toISOString(),
  });
});

// Routes
app.use('/api/subscriptions', async (req, res, next) => { try { await ensureDbConnected(); next(); } catch (e) { res.status(500).json({ error: e.message }); } }, subscriptionRoutes);
app.use('/api/devices', async (req, res, next) => { try { await ensureDbConnected(); next(); } catch (e) { res.status(500).json({ error: e.message }); } }, deviceRoutes);

// Sends every reminder whose chosen time has arrived. Safe to run every minute:
// lastNotifiedSlot ensures each reminder slot is sent only once.
async function runRenewalCheck(now = new Date()) {
  const subs = await Subscription.find({}).lean();
  const due = [];
  for (const sub of subs) {
    const nowKey = nowInTimezone(sub.timezone || APP_TIMEZONE, now);
    const slot = latestSlot(sub, nowKey);
    if (slot && slot > (sub.lastNotifiedSlot || '')) due.push({ sub, slot, today: nowKey.slice(0, 10) });
  }
  if (due.length === 0 || !fcmEnabled) return { dueCount: due.length, sent: 0 };

  const devices = await Device.find({}).lean();
  let sent = 0;

  for (const { sub, slot, today } of due) {
    const targets = devices.filter(
      d => d.fcmToken && (!sub.deviceId || sub.deviceId === 'default' || sub.deviceId === d.deviceId)
    );
    if (targets.length === 0) continue;

    // Claim the slot first so overlapping runs cannot send it twice
    const claim = await Subscription.updateOne(
      { _id: sub._id, lastNotifiedSlot: sub.lastNotifiedSlot === undefined ? null : sub.lastNotifiedSlot },
      { lastNotifiedSlot: slot }
    );
    if (claim.modifiedCount === 0) continue;

    const left = daysBetween(today, sub.date);
    const status = left < 0 ? `overdue by ${Math.abs(left)}d` : left === 0 ? 'due today!' : `in ${left} day${left > 1 ? 's' : ''}`;
    const title = `${sub.name} is ${status}`;
    const body = `Renewal: ${sub.date}${sub.time ? ` ${sub.time}` : ''}. Tap to open SubAlert.`;
    const tag = `subalert-${sub.clientId || sub._id}-${slot}`;

    for (const dev of targets) {
      try {
        await admin.messaging().send({
          token: dev.fcmToken,
          notification: { title, body },
          data: { tag },
          webpush: {
            headers: { Urgency: 'high' },
            notification: { title, body, icon: '/icon-192.png', tag },
          },
        });
        sent++;
      } catch (err) {
        console.error('[FCM] Send failed:', err.message);
      }
    }
  }
  if (sent) console.log(`[Cron] Sent ${sent} reminder(s).`);
  return { dueCount: due.length, sent };
}

// External cron endpoint (Vercel / cron-job.org)
app.all('/api/cron/tick', async (req, res) => {
  if (process.env.CRON_SECRET && req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  try {
    await ensureDbConnected();
    const result = await runRenewalCheck();
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Lazy MongoDB connection (works for both Vercel Serverless and local/Render server)
let dbConnectPromise = null;
async function ensureDbConnected() {
  if (mongoose.connection.readyState === 1) return;
  if (!process.env.MONGODB_URI) {
    throw new Error('Missing MONGODB_URI environment variable.');
  }
  if (!dbConnectPromise) {
    dbConnectPromise = mongoose.connect(process.env.MONGODB_URI);
  }
  await dbConnectPromise;
}

app.use(async (req, res, next) => {
  if (req.path === '/api/health') return next();
  try {
    await ensureDbConnected();
    next();
  } catch (err) {
    res.status(500).json({ error: 'Database connection failed: ' + err.message });
  }
});

// Start listening only when run directly (not imported by Vercel serverless)
if (require.main === module) {
  ensureDbConnected()
    .then(() => {
      console.log('[DB] Connected to MongoDB Atlas (sub-alert)');
      if (!DISABLE_INTERNAL_CRON) {
        cron.schedule('* * * * *', () => {
          runRenewalCheck().catch(console.error);
        });
        console.log('[Cron] Checking for due reminders every minute.');
      }
      app.listen(PORT, () => {
        console.log(`[Server] SubAlert backend running on http://localhost:${PORT}`);
      });
    })
    .catch(err => {
      console.error('[DB] MongoDB connection error:', err.message);
      process.exit(1);
    });
}

module.exports = app;
