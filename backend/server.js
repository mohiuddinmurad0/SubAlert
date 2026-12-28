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

// Helper: days remaining relative to APP_TIMEZONE
function todayInTimezone(tz) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return fmt.format(new Date()); // YYYY-MM-DD
}

function daysUntil(isoDate) {
  const [ty, tm, td] = todayInTimezone(APP_TIMEZONE).split('-').map(Number);
  const today = new Date(Date.UTC(ty, tm - 1, td));
  const [y, m, d] = String(isoDate).split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1, d));
  return Math.round((target - today) / (1000 * 60 * 60 * 24));
}

async function runRenewalCheck() {
  const subs = await Subscription.find({}).lean();
  const due = subs.filter(s => daysUntil(s.date) <= (Number(s.notifyDays) || 3));
  if (due.length === 0) {
    console.log('[Cron] No subscriptions due inside alert window.');
    return { dueCount: 0, sent: 0 };
  }

  const devices = await Device.find({}).lean();
  let sent = 0;

  for (const dev of devices) {
    const userDue = due.filter(s => !s.deviceId || s.deviceId === 'default' || s.deviceId === dev.deviceId);
    if (userDue.length === 0 || !dev.fcmToken) continue;

    const first = userDue[0];
    const left = daysUntil(first.date);
    const status = left < 0 ? `overdue by ${Math.abs(left)}d` : left === 0 ? 'due today!' : `in ${left} day${left > 1 ? 's' : ''}`;
    const title = userDue.length === 1 ? `${first.name} is ${status}` : `${userDue.length} subscriptions need attention`;
    const body = userDue.length === 1
      ? `Renewal date: ${first.date}. Tap to open SubAlert.`
      : `${first.name} (${status}) + ${userDue.length - 1} more upcoming renewals.`;

    if (fcmEnabled) {
      try {
        await admin.messaging().send({
          token: dev.fcmToken,
          notification: { title, body },
          webpush: { notification: { title, body, icon: '/icon-192.png' } },
        });
        sent++;
      } catch (err) {
        console.error('[FCM] Send failed:', err.message);
      }
    } else {
      console.log(`[Cron Dry-Run] Would notify ${dev.deviceId}: ${title} — ${body}`);
    }
  }
  return { dueCount: due.length, sent };
}

// External cron endpoint (Vercel / cron-job.org)
app.all('/api/cron/tick', async (req, res) => {
  if (process.env.CRON_SECRET && req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  try {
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
        const schedule = process.env.CRON_SCHEDULE || '0 9 * * *';
        cron.schedule(
          schedule,
          () => {
            console.log(`[Cron] Running renewal check (${APP_TIMEZONE})...`);
            runRenewalCheck().catch(console.error);
          },
          { timezone: APP_TIMEZONE }
        );
        console.log(`[Cron] Internal cron scheduled: "${schedule}" (${APP_TIMEZONE})`);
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
