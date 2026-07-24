// Force node environment to 'test' so database initializes in-memory
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test_secret_key_12345';

const request = require('supertest');
const app = require('../server');
const { query, initDb } = require('../db');

let adminToken = '';
let memberToken = '';
let adminUser = null;
let memberUser = null;

beforeAll(async () => {
  // Initialize and seed in-memory SQLite database
  await initDb();

  // Log in as admin to get token
  const adminRes = await request(app)
    .post('/api/auth/login')
    .send({ username: 'admin', password: 'admin123' });
  adminToken = adminRes.body.token;
  adminUser = adminRes.body.user;

  // Log in as member to get token
  const memberRes = await request(app)
    .post('/api/auth/login')
    .send({ username: 'member', password: 'member123' });
  memberToken = memberRes.body.token;
  memberUser = memberRes.body.user;
});

describe('Lead Management Platform API Test Suite', () => {

  // ==========================================
  // 1. PUBLIC LEAD CAPTURE FORM TESTS
  // ==========================================
  describe('POST /api/leads (Public Lead Capture)', () => {
    it('should successfully capture a lead with valid details', async () => {
      const res = await request(app)
        .post('/api/leads')
        .send({
          name: 'Bruce Wayne',
          email: 'bruce@waynecorp.com',
          phone: '555-0122',
          company: 'Wayne Enterprises',
          source: 'Website Capture'
        });
      
      expect(res.status).toBe(201);
      expect(res.body).toHaveProperty('id');
      expect(res.body.name).toBe('Bruce Wayne');
      expect(res.body.status).toBe('new');
      expect(res.body.assigned_to).toBeNull();
    });

    it('should successfully save note content and log activities during submission', async () => {
      const res = await request(app)
        .post('/api/leads')
        .send({
          name: 'Clark Kent',
          email: 'clark@dailyplanet.com',
          company: 'Daily Planet',
          notes: 'Interested in cybersecurity consulting services.',
          source: 'Contact Page'
        });
      
      expect(res.status).toBe(201);
      const leadId = res.body.id;

      // Check note was created
      const notes = await query.all('SELECT * FROM notes WHERE lead_id = ?', [leadId]);
      expect(notes.length).toBe(1);
      expect(notes[0].content).toBe('Interested in cybersecurity consulting services.');

      // Check activities were logged (create & note_add)
      const activities = await query.all('SELECT * FROM activities WHERE lead_id = ? ORDER BY created_at ASC', [leadId]);
      expect(activities.length).toBe(2);
      expect(activities[0].action_type).toBe('create');
      expect(activities[1].action_type).toBe('note_add');
    });

    it('should fail with 400 Bad Request if name is missing', async () => {
      const res = await request(app)
        .post('/api/leads')
        .send({
          email: 'missingname@test.com'
        });
      expect(res.status).toBe(400);
      expect(res.body).toHaveProperty('error', 'Name and email are required');
    });

    it('should fail with 400 Bad Request for malformed emails', async () => {
      const res = await request(app)
        .post('/api/leads')
        .send({
          name: 'Invalid Email User',
          email: 'invalid-email-address'
        });
      expect(res.status).toBe(400);
      expect(res.body).toHaveProperty('error', 'Invalid email address format');
    });
  });

  // ==========================================
  // 2. AUTHENTICATION & SECURITY TESTS
  // ==========================================
  describe('POST /api/auth/login (User Authentication)', () => {
    it('should return token and user profile on valid login credentials', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({ username: 'admin', password: 'admin123' });
      
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('token');
      expect(res.body.user.role).toBe('admin');
      expect(res.body.user.name).toBe('Alex Admin');
    });

    it('should fail with 401 Unauthorized for incorrect password credentials', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({ username: 'admin', password: 'wrongpassword' });
      
      expect(res.status).toBe(401);
      expect(res.body).toHaveProperty('error', 'Invalid username or password');
    });

    it('should block unauthenticated access to secure leads endpoints', async () => {
      const res = await request(app).get('/api/leads');
      expect(res.status).toBe(401);
      expect(res.body).toHaveProperty('error', 'Access token required');
    });
  });

  // ==========================================
  // 3. ROLE-BASED ACCESS CONTROL (RBAC) TESTS
  // ==========================================
  describe('Role-Based Authorization Enforcements', () => {
    it('should allow admins to register new team users', async () => {
      const res = await request(app)
        .post('/api/users')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: 'Jane Doe',
          username: 'jane.sales',
          password: 'password123',
          role: 'member'
        });
      
      expect(res.status).toBe(201);
      expect(res.body.username).toBe('jane.sales');
      expect(res.body.role).toBe('member');
    });

    it('should block members from registering new team users (403 Forbidden)', async () => {
      const res = await request(app)
        .post('/api/users')
        .set('Authorization', `Bearer ${memberToken}`)
        .send({
          name: 'Hacker User',
          username: 'hacker.sales',
          password: 'password123',
          role: 'admin'
        });
      
      expect(res.status).toBe(403);
      expect(res.body).toHaveProperty('error', 'Forbidden: Insufficient permissions');
    });

    it('should allow admins to delete lead entries', async () => {
      // Create lead to delete
      const newLead = await query.run(
        'INSERT INTO leads (name, email) VALUES (?, ?)',
        ['Temporary Lead', 'temp@lead.com']
      );
      
      const res = await request(app)
        .delete(`/api/leads/${newLead.lastID}`)
        .set('Authorization', `Bearer ${adminToken}`);
      
      expect(res.status).toBe(200);
      expect(res.body.message).toBe('Lead deleted successfully');
    });

    it('should block members from deleting lead entries (403 Forbidden)', async () => {
      // Create lead
      const newLead = await query.run(
        'INSERT INTO leads (name, email) VALUES (?, ?)',
        ['Secure Lead', 'secure@lead.com']
      );

      const res = await request(app)
        .delete(`/api/leads/${newLead.lastID}`)
        .set('Authorization', `Bearer ${memberToken}`);
      
      expect(res.status).toBe(403);
      expect(res.body).toHaveProperty('error', 'Forbidden: Insufficient permissions');
    });
  });

  // ==========================================
  // 4. LEAD LIFECYCLE WORKFLOW FLOWS
  // ==========================================
  describe('Lead Lifecycle & Timeline Activity Trails', () => {
    it('should successfully execute a full member/admin lifecycle pipeline flow', async () => {
      // Flow Stage 1: Public capture lead
      const captureRes = await request(app)
        .post('/api/leads')
        .send({
          name: 'Peter Parker',
          email: 'peter@bugle.com',
          company: 'Daily Bugle',
          source: 'Web Inquiry'
        });
      expect(captureRes.status).toBe(201);
      const leadId = captureRes.body.id;

      // Flow Stage 2: Member logs in and tries to modify status of unassigned lead (should fail)
      const failStatusRes = await request(app)
        .patch(`/api/leads/${leadId}`)
        .set('Authorization', `Bearer ${memberToken}`)
        .send({ status: 'contacted' });
      expect(failStatusRes.status).toBe(403);

      // Flow Stage 3: Member claims lead (assigns it to themselves)
      const claimRes = await request(app)
        .patch(`/api/leads/${leadId}`)
        .set('Authorization', `Bearer ${memberToken}`)
        .send({ assigned_to: memberUser.id });
      expect(claimRes.status).toBe(200);
      expect(claimRes.body.assigned_to).toBe(memberUser.id);

      // Flow Stage 4: Member updates status (should pass now that it is assigned to them)
      const successStatusRes = await request(app)
        .patch(`/api/leads/${leadId}`)
        .set('Authorization', `Bearer ${memberToken}`)
        .send({ status: 'in_progress' });
      expect(successStatusRes.status).toBe(200);
      expect(successStatusRes.body.status).toBe('in_progress');

      // Flow Stage 5: Member adds action note to lead details file
      const noteRes = await request(app)
        .post(`/api/leads/${leadId}/notes`)
        .set('Authorization', `Bearer ${memberToken}`)
        .send({ content: 'Spoke with Peter, he wants to integrate our crawler services.' });
      expect(noteRes.status).toBe(201);
      expect(noteRes.body.content).toContain('Spoke with Peter');

      // Flow Stage 6: Retrieve lead activity log and notes, verifying audit trail
      const notesRes = await request(app)
        .get(`/api/leads/${leadId}/notes`)
        .set('Authorization', `Bearer ${memberToken}`);
      expect(notesRes.status).toBe(200);
      expect(notesRes.body.length).toBe(1);
      expect(notesRes.body[0].content).toBe('Spoke with Peter, he wants to integrate our crawler services.');

      const activitiesRes = await request(app)
        .get(`/api/leads/${leadId}/activities`)
        .set('Authorization', `Bearer ${memberToken}`);
      
      expect(activitiesRes.status).toBe(200);
      // Expected activities: create, assignment (claim), status_change (in_progress), note_add
      expect(activitiesRes.body.length).toBe(4);
      
      const actionTypes = activitiesRes.body.map(act => act.action_type);
      expect(actionTypes).toContain('create');
      expect(actionTypes).toContain('assignment');
      expect(actionTypes).toContain('status_change');
      expect(actionTypes).toContain('note_add');
    });

    it('should support pagination and filtering queries on secure lead files', async () => {
      // Seed several leads first for testing pagination
      await query.run('INSERT INTO leads (name, email, status) VALUES (?, ?, ?)', ['Lead Alpha', 'alpha@filter.com', 'won']);
      await query.run('INSERT INTO leads (name, email, status) VALUES (?, ?, ?)', ['Lead Beta', 'beta@filter.com', 'lost']);
      await query.run('INSERT INTO leads (name, email, status) VALUES (?, ?, ?)', ['Gamma Test', 'gamma@filter.com', 'won']);

      // Query only 'won' leads
      const filterRes = await request(app)
        .get('/api/leads?status=won')
        .set('Authorization', `Bearer ${adminToken}`);
      
      expect(filterRes.status).toBe(200);
      expect(filterRes.body.data.length).toBeGreaterThanOrEqual(2);
      filterRes.body.data.forEach(l => {
        expect(l.status).toBe('won');
      });

      // Query search text 'Gamma'
      const searchRes = await request(app)
        .get('/api/leads?q=Gamma')
        .set('Authorization', `Bearer ${adminToken}`);
      
      expect(searchRes.status).toBe(200);
      expect(searchRes.body.data.length).toBe(1);
      expect(searchRes.body.data[0].name).toBe('Gamma Test');

      // Test pagination metadata fields
      const paginatedRes = await request(app)
        .get('/api/leads?page=1&limit=2')
        .set('Authorization', `Bearer ${adminToken}`);
      
      expect(paginatedRes.status).toBe(200);
      expect(paginatedRes.body.data.length).toBe(2);
      expect(paginatedRes.body.pagination.page).toBe(1);
      expect(paginatedRes.body.pagination.limit).toBe(2);
      expect(paginatedRes.body.pagination.total).toBeGreaterThanOrEqual(5);
    });
  });
});
