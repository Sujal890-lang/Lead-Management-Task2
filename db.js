const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const bcrypt = require('bcryptjs');

// Determine database path. In-memory for testing, /tmp for Vercel, or local file
const isTest = process.env.NODE_ENV === 'test';
const isVercel = process.env.VERCEL === '1' || process.env.VERCEL === 'true' || !!process.env.VERCEL;

let dbPath;
if (isTest) {
  dbPath = ':memory:';
} else if (isVercel) {
  dbPath = '/tmp/database.sqlite';
} else {
  dbPath = path.resolve(__dirname, process.env.DB_FILE || 'database.sqlite');
}

const db = new sqlite3.Database(dbPath);

let dbInitPromise = null;

function getDbInitPromise() {
  if (!dbInitPromise) {
    dbInitPromise = initDb();
  }
  return dbInitPromise;
}

// Helper functions wrapped in Promises for modern async/await syntax
const query = {
  run(sql, params = []) {
    return new Promise((resolve, reject) => {
      db.run(sql, params, function (err) {
        if (err) reject(err);
        else resolve({ lastID: this.lastID, changes: this.changes });
      });
    });
  },
  get(sql, params = []) {
    return new Promise((resolve, reject) => {
      db.get(sql, params, (err, row) => {
        if (err) reject(err);
        else resolve(row);
      });
    });
  },
  all(sql, params = []) {
    return new Promise((resolve, reject) => {
      db.all(sql, params, (err, rows) => {
        if (err) reject(err);
        else resolve(rows);
      });
    });
  },
  exec(sql) {
    return new Promise((resolve, reject) => {
      db.exec(sql, (err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  }
};

async function initDb() {
  // Enable foreign keys constraints
  await query.run('PRAGMA foreign_keys = ON');

  // Create tables
  await query.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT CHECK(role IN ('admin', 'member')) NOT NULL,
      name TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS leads (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT,
      company TEXT,
      status TEXT CHECK(status IN ('new', 'contacted', 'in_progress', 'won', 'lost')) DEFAULT 'new',
      assigned_to INTEGER,
      source TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (assigned_to) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      lead_id INTEGER NOT NULL,
      user_id INTEGER,
      content TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS activities (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      lead_id INTEGER NOT NULL,
      user_id INTEGER,
      action_type TEXT CHECK(action_type IN ('create', 'status_change', 'assignment', 'note_add')) NOT NULL,
      description TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
    );
  `);

  // Seed default users and leads if empty
  const userCount = await query.get('SELECT COUNT(*) as count FROM users');
  if (userCount.count === 0) {
    const adminPasswordHash = bcrypt.hashSync('admin123', 10);
    const memberPasswordHash = bcrypt.hashSync('member123', 10);

    const adminId = (await query.run(
      'INSERT INTO users (username, password_hash, role, name) VALUES (?, ?, ?, ?)',
      ['admin', adminPasswordHash, 'admin', 'Alex Admin']
    )).lastID;

    const memberId = (await query.run(
      'INSERT INTO users (username, password_hash, role, name) VALUES (?, ?, ?, ?)',
      ['member', memberPasswordHash, 'member', 'Sam Sales']
    )).lastID;

    // Seed initial leads
    const lead1 = (await query.run(
      'INSERT INTO leads (name, email, phone, company, status, assigned_to, source) VALUES (?, ?, ?, ?, ?, ?, ?)',
      ['Alice Johnson', 'alice@example.com', '123-456-7890', 'Acme Corp', 'new', null, 'Website Form']
    )).lastID;

    const lead2 = (await query.run(
      'INSERT INTO leads (name, email, phone, company, status, assigned_to, source) VALUES (?, ?, ?, ?, ?, ?, ?)',
      ['Bob Smith', 'bob@work.com', '987-654-3210', 'Stark Industries', 'contacted', memberId, 'Referral']
    )).lastID;

    const lead3 = (await query.run(
      'INSERT INTO leads (name, email, phone, company, status, assigned_to, source) VALUES (?, ?, ?, ?, ?, ?, ?)',
      ['Charlie Brown', 'charlie@peanut.com', '555-0199', 'Peanut Co', 'in_progress', memberId, 'Cold Outreach']
    )).lastID;

    const lead4 = (await query.run(
      'INSERT INTO leads (name, email, phone, company, status, assigned_to, source) VALUES (?, ?, ?, ?, ?, ?, ?)',
      ['Diana Prince', 'diana@themiscira.org', '555-0100', 'Justice League', 'won', adminId, 'Partner']
    )).lastID;

    // Log activities for initial seeds
    await query.run(
      'INSERT INTO activities (lead_id, user_id, action_type, description) VALUES (?, ?, ?, ?)',
      [lead1, null, 'create', 'Lead captured via Website Form']
    );

    await query.run(
      'INSERT INTO activities (lead_id, user_id, action_type, description) VALUES (?, ?, ?, ?)',
      [lead2, adminId, 'create', 'Lead created manually by Alex Admin']
    );
    await query.run(
      'INSERT INTO activities (lead_id, user_id, action_type, description) VALUES (?, ?, ?, ?)',
      [lead2, adminId, 'assignment', 'Lead assigned to Sam Sales']
    );
    await query.run(
      'INSERT INTO activities (lead_id, user_id, action_type, description) VALUES (?, ?, ?, ?)',
      [lead2, memberId, 'status_change', 'Lead status updated to Contacted']
    );

    await query.run(
      'INSERT INTO activities (lead_id, user_id, action_type, description) VALUES (?, ?, ?, ?)',
      [lead3, adminId, 'create', 'Lead created manually']
    );
    await query.run(
      'INSERT INTO activities (lead_id, user_id, action_type, description) VALUES (?, ?, ?, ?)',
      [lead3, adminId, 'assignment', 'Lead assigned to Sam Sales']
    );
    await query.run(
      'INSERT INTO activities (lead_id, user_id, action_type, description) VALUES (?, ?, ?, ?)',
      [lead3, memberId, 'status_change', 'Lead status updated to In Progress']
    );

    await query.run(
      'INSERT INTO activities (lead_id, user_id, action_type, description) VALUES (?, ?, ?, ?)',
      [lead4, adminId, 'create', 'Lead created manually']
    );
    await query.run(
      'INSERT INTO activities (lead_id, user_id, action_type, description) VALUES (?, ?, ?, ?)',
      [lead4, adminId, 'assignment', 'Lead assigned to Alex Admin']
    );
    await query.run(
      'INSERT INTO activities (lead_id, user_id, action_type, description) VALUES (?, ?, ?, ?)',
      [lead4, adminId, 'status_change', 'Lead status updated to Closed-Won']
    );

    // Add initial notes and corresponding activities
    await query.run(
      'INSERT INTO notes (lead_id, user_id, content) VALUES (?, ?, ?)',
      [lead2, memberId, 'Called Bob. He is interested in our enterprise suite and wants a demo next Tuesday.']
    );
    await query.run(
      'INSERT INTO activities (lead_id, user_id, action_type, description) VALUES (?, ?, ?, ?)',
      [lead2, memberId, 'note_add', 'Note added: "Called Bob. He is interested in our enterprise suite..."']
    );

    await query.run(
      'INSERT INTO notes (lead_id, user_id, content) VALUES (?, ?, ?)',
      [lead3, memberId, 'Sent follow up email with the pricing brochure.']
    );
    await query.run(
      'INSERT INTO activities (lead_id, user_id, action_type, description) VALUES (?, ?, ?, ?)',
      [lead3, memberId, 'note_add', 'Note added: "Sent follow up email..."']
    );
  }
}

// Start database initialization automatically in production/Vercel (non-test environments)
if (!isTest) {
  getDbInitPromise().catch(err => {
    console.error('Failed to auto-initialize database:', err);
  });
}

module.exports = {
  db,
  query,
  initDb,
  getDbInitPromise
};
