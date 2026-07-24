require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { query, initDb, getDbInitPromise } = require('./db');
const { authenticateToken, requireRole } = require('./auth-middleware');

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'super_secret_digital_heroes_key';

app.use(cors());
app.use(express.json());

// Database initialization guard middleware (for serverless environments)
app.use(async (req, res, next) => {
  try {
    await getDbInitPromise();
    next();
  } catch (err) {
    console.error('Database initialization failed in middleware:', err);
    res.status(500).json({ error: 'Database initialization error' });
  }
});

// Serve static frontend assets from public directory
app.use(express.static(path.join(__dirname, 'public')));

// 1. PUBLIC LEAD CAPTURE ROUTE (No Auth Required)
app.post('/api/leads', async (req, res) => {
  const { name, email, phone, company, notes, source } = req.body;

  if (!name || !email) {
    return res.status(400).json({ error: 'Name and email are required' });
  }

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(email)) {
    return res.status(400).json({ error: 'Invalid email address format' });
  }

  try {
    const leadSource = source || 'Website Form';
    const result = await query.run(
      'INSERT INTO leads (name, email, phone, company, status, assigned_to, source) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [name, email, phone || null, company || null, 'new', null, leadSource]
    );
    const leadId = result.lastID;

    // Log creation activity
    await query.run(
      'INSERT INTO activities (lead_id, user_id, action_type, description) VALUES (?, ?, ?, ?)',
      [leadId, null, 'create', `Lead captured via ${leadSource}`]
    );

    // Insert lead note if included during capture
    if (notes && notes.trim() !== '') {
      await query.run(
        'INSERT INTO notes (lead_id, user_id, content) VALUES (?, ?, ?)',
        [leadId, null, notes.trim()]
      );
      await query.run(
        'INSERT INTO activities (lead_id, user_id, action_type, description) VALUES (?, ?, ?, ?)',
        [leadId, null, 'note_add', 'Note added during submission']
      );
    }

    const newLead = await query.get('SELECT * FROM leads WHERE id = ?', [leadId]);
    res.status(201).json(newLead);
  } catch (err) {
    console.error('Error saving lead:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// 2. USER LOGIN ROUTE (Public)
app.post('/api/auth/login', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) {
    return res.status(400).json({ error: 'Username and password are required' });
  }

  try {
    const user = await query.get('SELECT * FROM users WHERE username = ?', [username]);
    if (!user) {
      return res.status(401).json({ error: 'Invalid username or password' });
    }

    const isMatch = await bcrypt.compare(password, user.password_hash);
    if (!isMatch) {
      return res.status(401).json({ error: 'Invalid username or password' });
    }

    const token = jwt.sign(
      { id: user.id, username: user.username, role: user.role },
      JWT_SECRET,
      { expiresIn: '24h' }
    );

    res.status(200).json({
      token,
      user: {
        id: user.id,
        username: user.username,
        role: user.role,
        name: user.name
      }
    });
  } catch (err) {
    console.error('Error during login:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// 3. CURRENT USER DETAILS ROUTE (Private)
app.get('/api/auth/me', authenticateToken, (req, res) => {
  res.status(200).json({ user: req.user });
});

// 4. GET LEADS (Private - Paginated & Filtered)
app.get('/api/leads', authenticateToken, async (req, res) => {
  const filterParams = [];
  let whereClause = '';

  // Filter by status ('new', 'contacted', 'in_progress', 'won', 'lost')
  if (req.query.status) {
    whereClause += ' AND l.status = ?';
    filterParams.push(req.query.status);
  }

  // Filter by assignee ID (or 'unassigned')
  if (req.query.assigned_to) {
    if (req.query.assigned_to === 'unassigned') {
      whereClause += ' AND l.assigned_to IS NULL';
    } else {
      whereClause += ' AND l.assigned_to = ?';
      filterParams.push(Number(req.query.assigned_to));
    }
  }

  // Search filter (searches across name, email, company, and source)
  if (req.query.q) {
    const search = `%${req.query.q}%`;
    whereClause += ' AND (l.name LIKE ? OR l.email LIKE ? OR l.company LIKE ? OR l.source LIKE ?)';
    filterParams.push(search, search, search, search);
  }

  try {
    // Fetch total count for pagination metadata
    const totalResult = await query.get(
      `SELECT COUNT(*) as count FROM leads l WHERE 1=1 ${whereClause}`,
      filterParams
    );
    const total = totalResult.count;

    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.max(1, parseInt(req.query.limit) || 10);
    const offset = (page - 1) * limit;

    // Fetch matching records
    const selectSql = `
      SELECT l.*, u.name as assignee_name
      FROM leads l
      LEFT JOIN users u ON l.assigned_to = u.id
      WHERE 1=1 ${whereClause}
      ORDER BY l.created_at DESC
      LIMIT ? OFFSET ?
    `;
    const selectParams = [...filterParams, limit, offset];
    const leads = await query.all(selectSql, selectParams);

    res.status(200).json({
      data: leads,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit)
      }
    });
  } catch (err) {
    console.error('Error fetching leads:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// 5. GET SINGLE LEAD DETAILS (Private)
app.get('/api/leads/:id', authenticateToken, async (req, res) => {
  const { id } = req.params;
  try {
    const lead = await query.get(
      `SELECT l.*, u.name as assignee_name 
       FROM leads l 
       LEFT JOIN users u ON l.assigned_to = u.id 
       WHERE l.id = ?`,
      [id]
    );

    if (!lead) {
      return res.status(404).json({ error: 'Lead not found' });
    }

    res.status(200).json(lead);
  } catch (err) {
    console.error('Error fetching lead details:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// 6. UPDATE LEAD (Private - Enforced Client/Server Permissions)
app.patch('/api/leads/:id', authenticateToken, async (req, res) => {
  const { id } = req.params;
  const { status, assigned_to } = req.body;
  const user = req.user;

  try {
    const lead = await query.get('SELECT * FROM leads WHERE id = ?', [id]);
    if (!lead) {
      return res.status(404).json({ error: 'Lead not found' });
    }

    const isAdmin = user.role === 'admin';
    const isAssignedToMe = lead.assigned_to === user.id;

    // Rule 1: Validate Status updates
    if (status !== undefined) {
      const validStatuses = ['new', 'contacted', 'in_progress', 'won', 'lost'];
      if (!validStatuses.includes(status)) {
        return res.status(400).json({ error: 'Invalid lead status' });
      }

      // Permissions check: Members can only update status of leads assigned to them.
      if (!isAdmin && !isAssignedToMe) {
        return res.status(403).json({ error: 'Forbidden: You can only update leads assigned to you' });
      }
    }

    // Rule 2: Validate Assignment updates
    if (assigned_to !== undefined) {
      // Permissions check: Members can only assign an unassigned lead to themselves.
      if (!isAdmin) {
        if (assigned_to !== user.id) {
          return res.status(403).json({ error: 'Forbidden: Members can only assign leads to themselves' });
        }
        if (lead.assigned_to !== null && lead.assigned_to !== user.id) {
          return res.status(403).json({ error: 'Forbidden: Lead is already assigned to another user' });
        }
      }
    }

    // Prepare update parameters
    const updates = [];
    const params = [];
    const activities = [];

    if (status !== undefined && status !== lead.status) {
      updates.push('status = ?');
      params.push(status);
      activities.push({
        type: 'status_change',
        desc: `Status updated from '${lead.status}' to '${status}' by ${user.name}`
      });
    }

    if (assigned_to !== undefined && assigned_to !== lead.assigned_to) {
      updates.push('assigned_to = ?');
      params.push(assigned_to);

      if (assigned_to === null) {
        activities.push({
          type: 'assignment',
          desc: `Lead unassigned by ${user.name}`
        });
      } else {
        const assignee = await query.get('SELECT name FROM users WHERE id = ?', [assigned_to]);
        if (!assignee) {
          return res.status(400).json({ error: 'Assignee user not found' });
        }
        activities.push({
          type: 'assignment',
          desc: `Lead assigned to ${assignee.name} by ${user.name}`
        });
      }
    }

    if (updates.length === 0) {
      // No updates needed, return the current lead
      const currentLead = await query.get(
        `SELECT l.*, u.name as assignee_name 
         FROM leads l 
         LEFT JOIN users u ON l.assigned_to = u.id 
         WHERE l.id = ?`,
        [id]
      );
      return res.status(200).json(currentLead);
    }

    updates.push('updated_at = CURRENT_TIMESTAMP');
    params.push(id);

    // Apply update query
    await query.run(`UPDATE leads SET ${updates.join(', ')} WHERE id = ?`, params);

    // Log activities triggered by updates
    for (const log of activities) {
      await query.run(
        'INSERT INTO activities (lead_id, user_id, action_type, description) VALUES (?, ?, ?, ?)',
        [id, user.id, log.type, log.desc]
      );
    }

    const updatedLead = await query.get(
      `SELECT l.*, u.name as assignee_name 
       FROM leads l 
       LEFT JOIN users u ON l.assigned_to = u.id 
       WHERE l.id = ?`,
      [id]
    );

    res.status(200).json(updatedLead);
  } catch (err) {
    console.error('Error updating lead:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// 7. GET NOTES FOR LEAD (Private)
app.get('/api/leads/:id/notes', authenticateToken, async (req, res) => {
  const { id } = req.params;
  try {
    const lead = await query.get('SELECT id FROM leads WHERE id = ?', [id]);
    if (!lead) {
      return res.status(404).json({ error: 'Lead not found' });
    }

    const notes = await query.all(
      `SELECT n.*, u.name as author_name 
       FROM notes n 
       LEFT JOIN users u ON n.user_id = u.id 
       WHERE n.lead_id = ? 
       ORDER BY n.created_at DESC`,
      [id]
    );
    res.status(200).json(notes);
  } catch (err) {
    console.error('Error fetching notes:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// 8. ADD NOTE TO LEAD (Private - Enforced Permissions)
app.post('/api/leads/:id/notes', authenticateToken, async (req, res) => {
  const { id } = req.params;
  const { content } = req.body;
  const user = req.user;

  if (!content || content.trim() === '') {
    return res.status(400).json({ error: 'Note content cannot be empty' });
  }

  try {
    const lead = await query.get('SELECT * FROM leads WHERE id = ?', [id]);
    if (!lead) {
      return res.status(404).json({ error: 'Lead not found' });
    }

    const isAdmin = user.role === 'admin';
    const isAssignedToMe = lead.assigned_to === user.id;

    // Members can only add notes to leads assigned to them.
    if (!isAdmin && !isAssignedToMe) {
      return res.status(403).json({ error: 'Forbidden: You can only add notes to leads assigned to you' });
    }

    const result = await query.run(
      'INSERT INTO notes (lead_id, user_id, content) VALUES (?, ?, ?)',
      [id, user.id, content.trim()]
    );

    // Track in activities trail
    const shortContent = content.trim().length > 40 ? content.trim().substring(0, 40) + '...' : content.trim();
    await query.run(
      'INSERT INTO activities (lead_id, user_id, action_type, description) VALUES (?, ?, ?, ?)',
      [id, user.id, 'note_add', `Note added: "${shortContent}" by ${user.name}`]
    );

    const note = await query.get(
      `SELECT n.*, u.name as author_name 
       FROM notes n 
       LEFT JOIN users u ON n.user_id = u.id 
       WHERE n.id = ?`,
      [result.lastID]
    );

    res.status(201).json(note);
  } catch (err) {
    console.error('Error creating note:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// 9. GET LEAD ACTIVITIES TRAIL (Private)
app.get('/api/leads/:id/activities', authenticateToken, async (req, res) => {
  const { id } = req.params;
  try {
    const lead = await query.get('SELECT id FROM leads WHERE id = ?', [id]);
    if (!lead) {
      return res.status(404).json({ error: 'Lead not found' });
    }

    const activities = await query.all(
      `SELECT a.*, u.name as actor_name 
       FROM activities a 
       LEFT JOIN users u ON a.user_id = u.id 
       WHERE a.lead_id = ? 
       ORDER BY a.created_at DESC`,
      [id]
    );
    res.status(200).json(activities);
  } catch (err) {
    console.error('Error fetching activities:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// 10. GET USERS FOR SELECTION (Private)
app.get('/api/users', authenticateToken, async (req, res) => {
  try {
    const users = await query.all('SELECT id, name, username, role, created_at FROM users ORDER BY name ASC');
    res.status(200).json(users);
  } catch (err) {
    console.error('Error fetching users:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// 11. CREATE USER (Private - Admin Only)
app.post('/api/users', authenticateToken, requireRole('admin'), async (req, res) => {
  const { username, password, role, name } = req.body;
  if (!username || !password || !role || !name) {
    return res.status(400).json({ error: 'All fields (username, password, role, name) are required' });
  }
  if (!['admin', 'member'].includes(role)) {
    return res.status(400).json({ error: 'Invalid role. Must be admin or member' });
  }

  try {
    const existingUser = await query.get('SELECT id FROM users WHERE username = ?', [username]);
    if (existingUser) {
      return res.status(400).json({ error: 'Username already exists' });
    }

    const passwordHash = bcrypt.hashSync(password, 10);
    const result = await query.run(
      'INSERT INTO users (username, password_hash, role, name) VALUES (?, ?, ?, ?)',
      [username, passwordHash, role, name]
    );

    res.status(201).json({
      id: result.lastID,
      username,
      role,
      name
    });
  } catch (err) {
    console.error('Error creating user:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// 12. DELETE LEAD (Private - Admin Only)
app.delete('/api/leads/:id', authenticateToken, requireRole('admin'), async (req, res) => {
  const { id } = req.params;
  try {
    const result = await query.run('DELETE FROM leads WHERE id = ?', [id]);
    if (result.changes === 0) {
      return res.status(404).json({ error: 'Lead not found' });
    }
    res.status(200).json({ message: 'Lead deleted successfully' });
  } catch (err) {
    console.error('Error deleting lead:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// INITIALIZATION LOGIC (Only start listening locally; Vercel mounts the exported app serverless handler)
const isVercel = process.env.VERCEL === '1' || process.env.VERCEL === 'true' || !!process.env.VERCEL;

if (process.env.NODE_ENV !== 'test' && !isVercel) {
  initDb()
    .then(() => {
      app.listen(PORT, () => {
        console.log(`Server is running on port ${PORT}`);
      });
    })
    .catch((err) => {
      console.error('Failed to initialize database:', err);
      process.exit(1);
    });
}

module.exports = app;
