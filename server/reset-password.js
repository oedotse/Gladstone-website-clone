/**
 * reset-password.js
 * Run this ONCE from the command line to set a new admin password.
 *
 * Usage:
 *   node reset-password.js yourNewPassword123
 *
 * It overwrites whatever hash is in the database, so it works
 * whether the DB is brand new or already exists.
 */

'use strict';

const path     = require('path');
const bcrypt   = require('bcrypt');
const Database = require('better-sqlite3');

const newPassword = process.argv[2];

if (!newPassword) {
    console.error('Usage: node reset-password.js <newPassword>');
    process.exit(1);
}

if (newPassword.length < 8) {
    console.error('Password must be at least 8 characters.');
    process.exit(1);
}

const db = new Database(path.join(__dirname, 'site.db'));

// Make sure the settings table exists (safe even if it already does)
db.exec(`CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);

const hash = bcrypt.hashSync(newPassword, 12);

db.prepare(`
    INSERT INTO settings (key, value) VALUES ('admin_password_hash', ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
`).run(hash);

console.log('✓ Password updated successfully. You can now log in with your new password.');
db.close();
