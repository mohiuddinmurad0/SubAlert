# SubAlert — Full-Stack Subscription & Renewal Tracker

```
SubAlert/
├── frontend/   # PWA UI (HTML, Tailwind, Chart.js, Firebase FCM, Service Worker)
└── backend/    # Node.js + Express + MongoDB Atlas (Mongoose) + Cron + Firebase Admin
```

## Security Notice
Do **not** commit real passwords or `.env` files to GitHub. Always keep your MongoDB Atlas URI inside `backend/.env` (which is git-ignored). Since your previous database password was shared in chat, **rotate/change it in MongoDB Atlas → Database Access** before deploying.

## 1. Run the Backend (MongoDB Atlas)
```bash
cd SubAlert/backend
cp .env.example .env
# Edit .env and paste your real MONGODB_URI (with rotated password)
npm install
npm start
```
Health check: `http://localhost:5000/api/health`

## 2. Run the Frontend (PWA)
Open `SubAlert/frontend/index.html` using VS Code **Live Server** (or deploy `frontend/` to Vercel / Netlify).
- It automatically tries to load subscriptions from `http://localhost:5000/api/subscriptions`.
- For production, set your deployed backend URL in browser console or localStorage:
  `localStorage.setItem('subalert_api_url', 'https://your-backend-url.com/api')`

## 3. Enable Background Firebase Push Notifications
1. Add `FIREBASE_SERVICE_ACCOUNT_JSON` to `backend/.env` (or your hosting platform env vars).
2. Replace placeholders in `frontend/firebase-messaging-sw.js` with your Firebase Web App config.
3. Open the app, click **Firebase Push**, paste your config + VAPID key, and enable push notifications.
# SubAlert
