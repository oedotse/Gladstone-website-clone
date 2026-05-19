/**
 * server.js — Gladstone Deklu Personal Website Backend
 * Node.js + Express + SQLite (better-sqlite3)
 *
 * INSTALL:
 *   npm install express better-sqlite3 bcrypt express-rate-limit cors helmet uuid nodemailer dotenv compression
 *
 * .env variables needed:
 *   PORT=3000
 *   FRONTEND_ORIGIN=http://192.168.1.92
 *   DEFAULT_ADMIN_PW=Olloncca12
 *   SMTP_HOST=smtp.gmail.com
 *   SMTP_PORT=587
 *   SMTP_USER=your@gmail.com
 *   SMTP_PASS=your-16-char-app-password
 *   ADMIN_EMAIL=your@gmail.com
 *   INTERNAL_API_KEY=generate-a-long-random-string-here
 *
 * Generate INTERNAL_API_KEY:
 *   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
 */

'use strict';

require('dotenv').config();
const express     = require('express');
const Database    = require('better-sqlite3');
const bcrypt      = require('bcrypt');
const rateLimit   = require('express-rate-limit');
const cors        = require('cors');
const helmet      = require('helmet');
const compression = require('compression');
const { v4: uuidv4 } = require('uuid');
const nodemailer  = require('nodemailer');
const path        = require('path');

// ─────────────────────────────────────────────
// CONFIG
// ─────────────────────────────────────────────
const PORT             = parseInt(process.env.PORT || '3000', 10);
const FRONTEND_ORIGIN  = process.env.FRONTEND_ORIGIN || 'http://localhost:5500';
const SESSION_TTL_MS   = 30 * 60 * 1000;
const BCRYPT_ROUNDS    = 12;
const DEFAULT_ADMIN_PW = process.env.DEFAULT_ADMIN_PW || 'Olloncca12';
const INTERNAL_API_KEY = process.env.INTERNAL_API_KEY || '';

// ─────────────────────────────────────────────
// DATABASE
// WAL mode = multiple readers + 1 writer simultaneously = handles traffic spikes
// cache_size = keeps hot data in memory = fewer disk reads
// temp_store = MEMORY = faster sorting/grouping queries
// ─────────────────────────────────────────────
const db = new Database(path.join(__dirname, 'site.db'));

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous  = NORMAL;
  PRAGMA cache_size   = -16000;
  PRAGMA temp_store   = MEMORY;

  CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS posts (
    id        TEXT    PRIMARY KEY,
    title     TEXT    NOT NULL,
    content   TEXT    NOT NULL DEFAULT '',
    date      TEXT    NOT NULL,
    readtime  TEXT    NOT NULL DEFAULT '',
    image     TEXT    NOT NULL DEFAULT 'blog.avif',
    status    TEXT    NOT NULL DEFAULT 'draft',
    is_owner  INTEGER NOT NULL DEFAULT 1,
    created   INTEGER NOT NULL DEFAULT (strftime('%s','now')),
    updated   INTEGER NOT NULL DEFAULT (strftime('%s','now'))
  );

  CREATE TABLE IF NOT EXISTS subscribers (
    id         TEXT    PRIMARY KEY,
    email      TEXT    NOT NULL UNIQUE,
    token      TEXT    NOT NULL UNIQUE,
    confirmed  INTEGER NOT NULL DEFAULT 0,
    created    INTEGER NOT NULL DEFAULT (strftime('%s','now'))
  );

  CREATE TABLE IF NOT EXISTS page_views (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    page     TEXT    NOT NULL,
    ts       INTEGER NOT NULL DEFAULT (strftime('%s','now')),
    session  TEXT    NOT NULL DEFAULT ''
  );

  CREATE TABLE IF NOT EXISTS share_events (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    post_id  TEXT    NOT NULL,
    platform TEXT    NOT NULL,
    ts       INTEGER NOT NULL DEFAULT (strftime('%s','now'))
  );

  CREATE TABLE IF NOT EXISTS messages (
    id       TEXT    PRIMARY KEY,
    name     TEXT    NOT NULL,
    email    TEXT    NOT NULL,
    phone    TEXT    NOT NULL DEFAULT '',
    subject  TEXT    NOT NULL,
    message  TEXT    NOT NULL,
    read     INTEGER NOT NULL DEFAULT 0,
    ts       INTEGER NOT NULL DEFAULT (strftime('%s','now'))
  );

  CREATE TABLE IF NOT EXISTS admin_sessions (
    token   TEXT    PRIMARY KEY,
    created INTEGER NOT NULL DEFAULT (strftime('%s','now'))
  );

  CREATE INDEX IF NOT EXISTS idx_views_page ON page_views(page);
  CREATE INDEX IF NOT EXISTS idx_views_ts   ON page_views(ts);
  CREATE INDEX IF NOT EXISTS idx_share_ts   ON share_events(ts);
  CREATE INDEX IF NOT EXISTS idx_msgs_ts    ON messages(ts);
  CREATE INDEX IF NOT EXISTS idx_subs_ts    ON subscribers(created);
`);

// Seed admin password — upsert so .env always wins on restart
const pwHash = bcrypt.hashSync(DEFAULT_ADMIN_PW, BCRYPT_ROUNDS);
db.prepare(`
  INSERT INTO settings (key,value) VALUES ('admin_password_hash',?)
  ON CONFLICT(key) DO UPDATE SET value=excluded.value
`).run(pwHash);
console.log('[boot] Admin password ready.');

// ─────────────────────────────────────────────
// MAILER — Gmail SMTP with connection pooling
// pool:true = reuses the same SMTP connection for multiple emails
// instead of opening and closing a new connection every time
// ─────────────────────────────────────────────
const mailer = nodemailer.createTransport({
  host: process.env.SMTP_HOST || 'smtp.gmail.com',
  port: parseInt(process.env.SMTP_PORT || '587', 10),
  secure: false,
  auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  pool: true,
  maxConnections: 3,
  maxMessages: 100
});

async function sendMail(opts) {
  if (!process.env.SMTP_USER) {
    console.warn('[mail] SMTP not configured — skipping email.');
    return;
  }
  try {
    await mailer.sendMail(opts);
    console.log('[mail] Sent to:', opts.to);
  } catch (err) {
    console.error('[mail error]', err.message);
  }
}

// ─────────────────────────────────────────────
// APP + MIDDLEWARE
// ─────────────────────────────────────────────
const app = express();

// helmet — sets secure HTTP headers automatically:
// prevents XSS, clickjacking, MIME sniffing, etc.
app.use(helmet());

// compression — gzip-encodes all responses
// cuts bandwidth by ~70% for HTML/JSON — faster for users on slow connections
app.use(compression());

// cors — only your frontend origin can call the API
// any other website trying to call your API gets blocked
app.use(cors({
  origin: FRONTEND_ORIGIN,
  credentials: true,
  methods: ['GET','POST','PUT','PATCH','DELETE','OPTIONS'],
  allowedHeaders: ['Content-Type','x-admin-token','x-internal-key']
}));

// limit request body to 512KB — stops memory exhaustion attacks
app.use(express.json({ limit: '512kb' }));

// trust first proxy — required for accurate IP detection behind Nginx
app.set('trust proxy', 1);

// ─────────────────────────────────────────────
// RATE LIMITERS
// Each one tracks how many requests a single IP has made in a time window.
// If they go over the limit they get a 429 error until the window resets.
// This stops bots from hammering your server.
// ─────────────────────────────────────────────
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, max: 5,
  message: { error: 'Too many login attempts. Try again in 15 minutes.' }
});
const publicLimiter = rateLimit({
  windowMs: 60 * 1000, max: 120,
  message: { error: 'Rate limit exceeded.' }
});
const subscribeLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, max: 5,
  message: { error: 'Too many subscribe attempts.' }
});
const contactLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, max: 5,
  message: { error: 'Too many messages sent. Try again later.' }
});
const analyticsLimiter = rateLimit({
  windowMs: 60 * 1000, max: 300,
  message: { error: 'Analytics rate limit exceeded.' }
});

app.use('/api/', publicLimiter);

// ─────────────────────────────────────────────
// MIDDLEWARE: INTERNAL API KEY
// Your script.js sends this secret key with every analytics ping.
// If the key is wrong or missing, the request is rejected.
// This stops outsiders from polluting your analytics with fake data.
// ─────────────────────────────────────────────
function requireInternalKey(req, res, next) {
  if (!INTERNAL_API_KEY) return next(); // skip check in dev if key not set
  const key = req.headers['x-internal-key'];
  if (!key || key !== INTERNAL_API_KEY)
    return res.status(403).json({ error: 'Forbidden' });
  next();
}

// ─────────────────────────────────────────────
// MIDDLEWARE: ADMIN AUTH
// Checks x-admin-token header against admin_sessions table.
// Token is issued at login, expires after 30 min of inactivity.
// ─────────────────────────────────────────────
function requireAdmin(req, res, next) {
  const token = req.headers['x-admin-token'];
  if (!token) return res.status(401).json({ error: 'Unauthorised' });
  const row = db.prepare('SELECT created FROM admin_sessions WHERE token=?').get(token);
  if (!row) return res.status(401).json({ error: 'Unauthorised' });
  if (Date.now() - row.created * 1000 > SESSION_TTL_MS) {
    db.prepare('DELETE FROM admin_sessions WHERE token=?').run(token);
    return res.status(401).json({ error: 'Session expired' });
  }
  db.prepare("UPDATE admin_sessions SET created=strftime('%s','now') WHERE token=?").run(token);
  next();
}

// ─────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────
function nowUnix() { return Math.floor(Date.now() / 1000); }

// Parses ?from=YYYY-MM-DD&to=YYYY-MM-DD from the query string
// Defaults to the last 7 days if not provided
function parseDateRange(query) {
  const now = nowUnix();
  let fromTs, toTs;
  if (query.from && query.to) {
    fromTs = Math.floor(new Date(query.from + 'T00:00:00Z').getTime() / 1000);
    toTs   = Math.floor(new Date(query.to   + 'T23:59:59Z').getTime() / 1000);
  } else {
    fromTs = now - 7 * 86400;
    toTs   = now;
  }
  if (toTs - fromTs > 2 * 365 * 86400) fromTs = toTs - 2 * 365 * 86400;
  if (fromTs > toTs) fromTs = toTs - 86400;
  return { fromTs, toTs };
}

// Chooses bucket granularity based on the range width:
// <= 2 days  → hourly buckets
// <= 90 days → daily buckets
// > 90 days  → monthly buckets
function bucketTs(ts, fromTs, toTs) {
  const rangeDays = (toTs - fromTs) / 86400;
  const d = new Date(ts * 1000);
  if (rangeDays <= 2)  return d.toISOString().slice(0, 13) + ':00';
  if (rangeDays <= 90) return d.toISOString().slice(0, 10);
  return d.toISOString().slice(0, 7);
}

// ─────────────────────────────────────────────
// AUTH ROUTES
// ─────────────────────────────────────────────

app.post('/api/auth/login', loginLimiter, async (req, res) => {
  const { password } = req.body || {};
  if (!password) return res.status(400).json({ error: 'Password required' });
  const row = db.prepare("SELECT value FROM settings WHERE key='admin_password_hash'").get();
  if (!row) return res.status(500).json({ error: 'Server error' });
  const ok = await bcrypt.compare(String(password), row.value);
  if (!ok) return res.status(401).json({ error: 'Invalid password' });
  const token = uuidv4() + '-' + uuidv4();
  db.prepare('INSERT INTO admin_sessions (token,created) VALUES (?,?)').run(token, nowUnix());
  res.json({ token });
});

app.post('/api/auth/logout', requireAdmin, (req, res) => {
  db.prepare('DELETE FROM admin_sessions WHERE token=?').run(req.headers['x-admin-token']);
  res.json({ ok: true });
});

app.post('/api/auth/change-password', requireAdmin, async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (!currentPassword || !newPassword)
    return res.status(400).json({ error: 'Both fields required' });
  if (newPassword.length < 8)
    return res.status(400).json({ error: 'Password too short (min 8 chars)' });
  if (!/[A-Z]/.test(newPassword) || !/[0-9]/.test(newPassword))
    return res.status(400).json({ error: 'Password must include an uppercase letter and a number' });
  const row = db.prepare("SELECT value FROM settings WHERE key='admin_password_hash'").get();
  const ok  = await bcrypt.compare(String(currentPassword), row.value);
  if (!ok) return res.status(401).json({ error: 'Current password is incorrect' });
  const hash = await bcrypt.hash(String(newPassword), BCRYPT_ROUNDS);
  db.prepare("UPDATE settings SET value=? WHERE key='admin_password_hash'").run(hash);
  db.prepare('DELETE FROM admin_sessions WHERE token!=?').run(req.headers['x-admin-token']);
  res.json({ ok: true });
});

// ─────────────────────────────────────────────
// POSTS ROUTES
// ─────────────────────────────────────────────

app.get('/api/posts', (req, res) => {
  const rows = db.prepare("SELECT * FROM posts WHERE status='published' ORDER BY created DESC").all();
  res.json(rows.map(r => ({ ...r, is_owner: !!r.is_owner })));
});

app.get('/api/posts/all', requireAdmin, (req, res) => {
  const rows = db.prepare('SELECT * FROM posts ORDER BY created DESC').all();
  res.json(rows.map(r => ({ ...r, is_owner: !!r.is_owner })));
});

app.get('/api/posts/:id', (req, res) => {
  const row = db.prepare("SELECT * FROM posts WHERE id=? AND status='published'").get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Not found' });
  res.json({ ...row, is_owner: !!row.is_owner });
});

app.post('/api/posts', requireAdmin, (req, res) => {
  const { title, content, date, readtime, image, status, is_owner } = req.body || {};
  if (!title) return res.status(400).json({ error: 'Title required' });
  const id = uuidv4(), ts = nowUnix();
  db.prepare(`INSERT INTO posts (id,title,content,date,readtime,image,status,is_owner,created,updated)
    VALUES (?,?,?,?,?,?,?,?,?,?)`).run(
    id, String(title), String(content||''),
    String(date || new Date().toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'})),
    String(readtime||''), String(image||'blog.avif'),
    ['published','draft'].includes(status) ? status : 'draft',
    is_owner ? 1 : 0, ts, ts);
  res.status(201).json({ id });
});

app.put('/api/posts/:id', requireAdmin, (req, res) => {
  const { title, content, date, readtime, image, status, is_owner } = req.body || {};
  if (!db.prepare('SELECT id FROM posts WHERE id=?').get(req.params.id))
    return res.status(404).json({ error: 'Not found' });
  db.prepare(`UPDATE posts SET title=?,content=?,date=?,readtime=?,image=?,status=?,is_owner=?,updated=? WHERE id=?`)
    .run(String(title||''), String(content||''), String(date||''), String(readtime||''),
         String(image||'blog.avif'), ['published','draft'].includes(status) ? status : 'draft',
         is_owner ? 1 : 0, nowUnix(), req.params.id);
  res.json({ ok: true });
});

app.delete('/api/posts/:id', requireAdmin, (req, res) => {
  db.prepare('DELETE FROM posts WHERE id=?').run(req.params.id);
  res.json({ ok: true });
});

// ─────────────────────────────────────────────
// SITE INFO ROUTES
// ─────────────────────────────────────────────

app.get('/api/siteinfo', (req, res) => {
  const rows = db.prepare("SELECT key,value FROM settings WHERE key LIKE 'si_%'").all();
  const obj  = {};
  rows.forEach(r => { obj[r.key.slice(3)] = r.value; });
  res.json(obj);
});

app.put('/api/siteinfo', requireAdmin, (req, res) => {
  const allowed = ['heroHeading','heroSubtitle','exp1','exp2','exp3',
                   'email','phone','linkedin','facebook','twitter','instagram',
                   'footerName','footerTagline'];
  const upsert = db.prepare("INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value");
  const tx     = db.transaction(fields => fields.forEach(([k,v]) => upsert.run(k,v)));
  tx(allowed.filter(f => req.body[f] !== undefined).map(f => ['si_'+f, String(req.body[f])]));
  res.json({ ok: true });
});

// ─────────────────────────────────────────────
// SUBSCRIBER ROUTES
// ─────────────────────────────────────────────

app.get('/api/subscribers', requireAdmin, (req, res) => {
  res.json(db.prepare('SELECT id,email,confirmed,created FROM subscribers ORDER BY created DESC').all());
});

app.post('/api/subscribers', subscribeLimiter, async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    return res.status(400).json({ error: 'Invalid email' });
  const existing = db.prepare('SELECT id,confirmed,token FROM subscribers WHERE email=?').get(email);
  if (existing) {
    if (existing.confirmed) return res.json({ ok: true, already: true });
    await sendConfirmationEmail(email, existing.token);
    return res.json({ ok: true, resent: true });
  }
  const token = uuidv4();
  db.prepare('INSERT INTO subscribers (id,email,token,confirmed) VALUES (?,?,?,0)').run(uuidv4(), email, token);
  await sendConfirmationEmail(email, token);
  res.json({ ok: true });
});

async function sendConfirmationEmail(email, token) {
  const confirmUrl = `${FRONTEND_ORIGIN}/subscribe.html?action=confirm&token=${token}`;
  const unsubUrl   = `${FRONTEND_ORIGIN}/subscribe.html?action=unsubscribe&token=${token}`;
  await sendMail({
    from: `"Gladstone Deklu" <${process.env.SMTP_USER}>`,
    to: email,
    subject: 'Confirm your subscription — Gladstone Deklu',
    html: `
      <div style="font-family:Georgia,serif;max-width:560px;margin:0 auto;padding:32px 24px;color:#333;">
        <h2 style="color:#002855;">You're almost subscribed!</h2>
        <p>Thanks for signing up for updates from Gladstone Deklu, PhD.</p>
        <p style="margin:24px 0;">
          <a href="${confirmUrl}" style="background:#002855;color:#fff;padding:12px 28px;border-radius:25px;text-decoration:none;font-weight:bold;">
            Confirm Subscription
          </a>
        </p>
        <p style="color:#aaa;font-size:0.85rem;">
          If you didn't sign up, ignore this email.<br>
          <a href="${unsubUrl}" style="color:#aaa;">Unsubscribe</a>
        </p>
      </div>`
  });
}

app.get('/api/subscribers/confirm', (req, res) => {
  const { token } = req.query;
  if (!token) return res.status(400).json({ error: 'Token required' });
  const row = db.prepare('SELECT id FROM subscribers WHERE token=?').get(String(token));
  if (!row) return res.status(404).json({ error: 'Invalid or expired token' });
  db.prepare('UPDATE subscribers SET confirmed=1 WHERE token=?').run(String(token));
  res.json({ ok: true });
});

app.get('/api/subscribers/unsubscribe', (req, res) => {
  const { token } = req.query;
  if (!token) return res.status(400).json({ error: 'Token required' });
  if (!db.prepare('SELECT id FROM subscribers WHERE token=?').get(String(token)))
    return res.status(404).json({ error: 'Token not found' });
  db.prepare('DELETE FROM subscribers WHERE token=?').run(String(token));
  res.json({ ok: true });
});

app.delete('/api/subscribers/:id', requireAdmin, (req, res) => {
  db.prepare('DELETE FROM subscribers WHERE id=?').run(req.params.id);
  res.json({ ok: true });
});

// ─────────────────────────────────────────────
// MESSAGES ROUTES  (contact form)
// ─────────────────────────────────────────────

// GET /api/messages — admin: list all messages
app.get('/api/messages', requireAdmin, (req, res) => {
  res.json(db.prepare('SELECT * FROM messages ORDER BY ts DESC').all());
});

// POST /api/contact — public: submit contact form
// 1. Saves to DB  2. Emails Gladstone
app.post('/api/contact', contactLimiter, async (req, res) => {
  const { name, email, phone, subject, message } = req.body || {};
  if (!name || !email || !subject || !message)
    return res.status(400).json({ error: 'All required fields must be filled' });

  const id = uuidv4();
  db.prepare(`INSERT INTO messages (id,name,email,phone,subject,message,read,ts) VALUES (?,?,?,?,?,?,0,?)`)
    .run(id, String(name).slice(0,120), String(email).slice(0,120),
         String(phone||'').slice(0,40), String(subject).slice(0,200),
         String(message).slice(0,5000), nowUnix());

  await sendMail({
    from: `"Gladstone Site" <${process.env.SMTP_USER}>`,
    to: process.env.ADMIN_EMAIL,
    replyTo: String(email),
    subject: `[New Message] ${String(subject).slice(0,120)}`,
    html: `
      <div style="font-family:Georgia,serif;max-width:560px;margin:0 auto;padding:32px 24px;color:#333;">
        <h2 style="color:#002855;">New contact form message</h2>
        <table style="width:100%;border-collapse:collapse;font-size:0.95rem;">
          <tr><td style="padding:8px;color:#888;width:80px;">Name</td><td style="padding:8px;font-weight:bold;">${String(name)}</td></tr>
          <tr><td style="padding:8px;color:#888;">Email</td><td style="padding:8px;"><a href="mailto:${String(email)}">${String(email)}</a></td></tr>
          ${phone ? `<tr><td style="padding:8px;color:#888;">Phone</td><td style="padding:8px;">${String(phone)}</td></tr>` : ''}
          <tr><td style="padding:8px;color:#888;">Subject</td><td style="padding:8px;">${String(subject)}</td></tr>
        </table>
        <div style="background:#f9f9f9;border-left:4px solid #002855;padding:16px;margin-top:16px;border-radius:0 8px 8px 0;">
          <p style="margin:0;white-space:pre-wrap;">${String(message).replace(/</g,'&lt;').replace(/>/g,'&gt;')}</p>
        </div>
        <p style="color:#aaa;font-size:0.8rem;margin-top:24px;">
          Reply directly to this email to respond to ${String(name)}.
        </p>
      </div>`
  });

  res.json({ ok: true });
});

// PATCH /api/messages/:id/read — admin: mark message as read
app.patch('/api/messages/:id/read', requireAdmin, (req, res) => {
  db.prepare('UPDATE messages SET read=1 WHERE id=?').run(req.params.id);
  res.json({ ok: true });
});

// DELETE /api/messages/:id — admin: delete message
app.delete('/api/messages/:id', requireAdmin, (req, res) => {
  db.prepare('DELETE FROM messages WHERE id=?').run(req.params.id);
  res.json({ ok: true });
});

// ─────────────────────────────────────────────
// ANALYTICS ROUTES
// ─────────────────────────────────────────────

// POST /api/analytics/view — fire-and-forget page view ping
// requireInternalKey = only your own frontend can write analytics data
app.post('/api/analytics/view', analyticsLimiter, requireInternalKey, (req, res) => {
  const page    = String(req.body?.page    || 'unknown').slice(0, 120);
  const session = String(req.body?.session || '').slice(0, 64);
  db.prepare('INSERT INTO page_views (page,session,ts) VALUES (?,?,?)').run(page, session, nowUnix());
  res.json({ ok: true });
});

// POST /api/analytics/share — track share button clicks
app.post('/api/analytics/share', analyticsLimiter, requireInternalKey, (req, res) => {
  const post_id  = String(req.body?.post_id  || '').slice(0, 64);
  const platform = String(req.body?.platform || '').slice(0, 32);
  if (!post_id || !platform) return res.status(400).json({ error: 'post_id and platform required' });
  db.prepare('INSERT INTO share_events (post_id,platform,ts) VALUES (?,?,?)').run(post_id, platform, nowUnix());
  res.json({ ok: true });
});

// GET /api/analytics/overview?from=YYYY-MM-DD&to=YYYY-MM-DD
app.get('/api/analytics/overview', requireAdmin, (req, res) => {
  const { fromTs, toTs } = parseDateRange(req.query);

  const totalViews = db.prepare(
    'SELECT COUNT(*) as n FROM page_views WHERE ts>=? AND ts<=?').get(fromTs,toTs).n;

  const uniqueSessions = db.prepare(
    "SELECT COUNT(DISTINCT session) as n FROM page_views WHERE ts>=? AND ts<=? AND session!=''").get(fromTs,toTs).n;

  const byPage = db.prepare(
    'SELECT page,COUNT(*) as views FROM page_views WHERE ts>=? AND ts<=? GROUP BY page ORDER BY views DESC LIMIT 10'
  ).all(fromTs, toTs);

  const totalSubs   = db.prepare('SELECT COUNT(*) as n FROM subscribers WHERE confirmed=1').get().n;
  const pendingSubs = db.prepare('SELECT COUNT(*) as n FROM subscribers WHERE confirmed=0').get().n;

  const allViews = db.prepare('SELECT ts FROM page_views WHERE ts>=? AND ts<=? ORDER BY ts').all(fromTs,toTs);
  const viewBuckets = {};
  allViews.forEach(r => { const b = bucketTs(r.ts,fromTs,toTs); viewBuckets[b]=(viewBuckets[b]||0)+1; });
  const viewsOverTime = Object.entries(viewBuckets).map(([bucket,count])=>({bucket,count}));

  const allSubs = db.prepare('SELECT created as ts FROM subscribers WHERE created>=? AND created<=? ORDER BY ts').all(fromTs,toTs);
  const subBuckets = {};
  allSubs.forEach(r => { const b = bucketTs(r.ts,fromTs,toTs); subBuckets[b]=(subBuckets[b]||0)+1; });
  const subsOverTime = Object.entries(subBuckets).map(([bucket,count])=>({bucket,count}));

  const sharesByPlatform = db.prepare(
    'SELECT platform,COUNT(*) as count FROM share_events WHERE ts>=? AND ts<=? GROUP BY platform ORDER BY count DESC'
  ).all(fromTs,toTs);

  const totalMessages  = db.prepare('SELECT COUNT(*) as n FROM messages WHERE ts>=? AND ts<=?').get(fromTs,toTs).n;
  const unreadMessages = db.prepare('SELECT COUNT(*) as n FROM messages WHERE read=0').get().n;
  const totalPublished = db.prepare("SELECT COUNT(*) as n FROM posts WHERE status='published'").get().n;
  const totalDrafts    = db.prepare("SELECT COUNT(*) as n FROM posts WHERE status='draft'").get().n;

  res.json({
    fromTs, toTs,
    totalViews, uniqueSessions, byPage,
    totalSubs, pendingSubs,
    viewsOverTime, subsOverTime,
    sharesByPlatform,
    totalMessages, unreadMessages,
    totalPublished, totalDrafts
  });
});

// ─────────────────────────────────────────────
// GRACEFUL SHUTDOWN
// When PM2 restarts the process, finish in-flight requests
// before closing the DB — prevents data corruption
// ─────────────────────────────────────────────
let server;
function shutdown(signal) {
  console.log(`[server] ${signal} — shutting down gracefully`);
  server.close(() => { db.close(); console.log('[server] Closed.'); process.exit(0); });
  setTimeout(() => process.exit(1), 10000);
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT',  () => shutdown('SIGINT'));

// ─────────────────────────────────────────────
// START
// Bind to 127.0.0.1 only — Node is NOT exposed to the internet.
// All public traffic comes through Nginx which proxies /api/* here.
// ─────────────────────────────────────────────
server = app.listen(PORT, '127.0.0.1', () => {
  console.log(`[server] Running on http://127.0.0.1:${PORT}`);
  console.log(`[server] Frontend origin: ${FRONTEND_ORIGIN}`);
  if (!INTERNAL_API_KEY)
    console.warn('[server] WARNING: INTERNAL_API_KEY not set — analytics endpoints are unprotected');
});