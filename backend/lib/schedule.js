// Reminder scheduling. All values are wall-clock strings in the user's timezone
// ("YYYY-MM-DD", "HH:MM", "YYYY-MM-DDTHH:MM"), so they compare correctly as text.
const DEFAULT_NOTIFY_TIME = '09:00';
const DEFAULT_NOTIFY_DAYS = 3;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

function isValidTimezone(tz) {
  if (!tz) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch (e) {
    return false;
  }
}

function nowInTimezone(tz, now = new Date()) {
  // sv-SE formats as "YYYY-MM-DD HH:MM"
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(now).replace(' ', 'T');
}

function addDays(isoDate, days) {
  const [y, m, d] = String(isoDate).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function daysBetween(fromIso, toIso) {
  return Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / 86400000);
}

// 0 is valid ("on the renewal day"), so `|| 3` cannot be used here.
function toNotifyDays(value) {
  if (value === null || value === undefined || value === '') return DEFAULT_NOTIFY_DAYS;
  const n = Number(value);
  return Number.isFinite(n) ? n : DEFAULT_NOTIFY_DAYS;
}

// Most recent reminder slot at or before `nowKey`, or null if reminders have not
// started. Reminders repeat daily at notifyTime from the first one until renewed.
function latestSlot(sub, nowKey) {
  const time = sub.notifyTime || DEFAULT_NOTIFY_TIME;
  const today = nowKey.slice(0, 10);
  const slotDate = nowKey.slice(11) >= time ? today : addDays(today, -1);
  const firstDate = addDays(sub.date, -toNotifyDays(sub.notifyDays));
  return slotDate >= firstDate ? `${slotDate}T${time}` : null;
}

// Slot to treat as already handled when a schedule is created or changed, so that
// saving at 15:00 with a 09:00 reminder does not notify immediately.
function baselineSlot(sub, nowKey) {
  const slot = latestSlot(sub, nowKey);
  return slot && slot < nowKey ? slot : '';
}

module.exports = {
  DEFAULT_NOTIFY_TIME,
  TIME_PATTERN,
  isValidTimezone,
  nowInTimezone,
  daysBetween,
  toNotifyDays,
  latestSlot,
  baselineSlot,
};
