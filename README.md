# HeroLeads - Lead Management Platform

HeroLeads is a secure, high-fidelity, and modern full-stack lead management dashboard. It allows prospective clients to submit inquiries via a public capture form and empowers sales teams to track their pipeline, update states, log audit trails, and maintain note records through role-based access rules.

## Core Features

- **Public Capture Form:** Web interface for prospects to submit contact requests. Automatically creates a record, links notes, and triggers log entries.
- **Role-Based Access Control (RBAC):** Authentic client/server enforcement for **Admins** and **Members** using JWT.
  - **Admins:** Full control. Can create team members, view all leads, assign leads to any user, update states, add notes, and delete leads.
  - **Members:** Access pipeline. Can claim unassigned leads to assign to themselves. Can only update status and append notes to leads assigned to them.
- **Interactive Kanban Pipeline:** Dynamic columns (`New`, `Contacted`, `In Progress`, `Closed Won`, `Closed Lost`) to track leads' lifecycles.
- **Search & Pagination Directory:** Filter leads by query texts, status, and assignees with fully structured paginated tables.
- **Audit Trails & Timeline Logs:** Activity trackers for status changes, notes, and assignments with exact timestamps and authors.

---

## Getting Started

### Prerequisites

- [Node.js](https://nodejs.org/) (Version >= 16.0.0)
- npm (Node Package Manager)

### Installation

1. Install npm dependencies:
   ```bash
   npm install
   ```

2. Initialize local environment variables:
   A default `.env` is provided. If you wish to modify settings, configure them here:
   ```env
   PORT=3000
   JWT_SECRET=super_secret_digital_heroes_key
   DB_FILE=database.sqlite
   ```

### Running Locally

To run the development server (with automatic restarts via nodemon):
```bash
npm run dev
```

Navigate to `http://localhost:3000` to access the application:
- **Landing Page:** `http://localhost:3000` (Lead Capture Form)
- **Team Login:** Click **Team Portal** in the top-right header or navigate directly to `http://localhost:3000/#login`.

### Demo User Accounts

The SQLite database seeds itself automatically with two accounts on initialization:

| User Role | Username | Password | Full Name |
|---|---|---|---|
| **Admin** | `admin` | `admin123` | Alex Admin |
| **Member** | `member` | `member123` | Sam Sales |

---

## API Documentation

All secure routes require an `Authorization` header containing the JWT token:
`Authorization: Bearer <your_jwt_token>`

### Public Endpoints

#### 1. Capture Public Lead
* **Path:** `POST /api/leads`
* **Request Body:**
  ```json
  {
    "name": "Bruce Wayne",
    "email": "bruce@waynecorp.com",
    "phone": "555-0122",
    "company": "Wayne Enterprises",
    "notes": "Looking for custom SaaS solutions.",
    "source": "Website Form"
  }
  ```
* **Success Response (201 Created):**
  ```json
  {
    "id": 5,
    "name": "Bruce Wayne",
    "email": "bruce@waynecorp.com",
    "phone": "555-0122",
    "company": "Wayne Enterprises",
    "status": "new",
    "assigned_to": null,
    "source": "Website Form",
    "created_at": "2026-07-24 13:54:10",
    "updated_at": "2026-07-24 13:54:10"
  }
  ```
* **Errors:**
  * `400 Bad Request` if name or email are missing.
  * `400 Bad Request` if email format is invalid.

#### 2. User Authentication (Login)
* **Path:** `POST /api/auth/login`
* **Request Body:**
  ```json
  {
    "username": "admin",
    "password": "admin123"
  }
  ```
* **Success Response (200 OK):**
  ```json
  {
    "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
    "user": {
      "id": 1,
      "username": "admin",
      "role": "admin",
      "name": "Alex Admin"
    }
  }
  ```
* **Errors:**
  * `401 Unauthorized` for incorrect credentials.

---

### Private Endpoints (Auth Header Required)

#### 3. Fetch User Info
* **Path:** `GET /api/auth/me`
* **Success Response (200 OK):**
  ```json
  {
    "user": {
      "id": 1,
      "username": "admin",
      "role": "admin",
      "name": "Alex Admin"
    }
  }
  ```

#### 4. Query Leads (Paginated & Filtered)
* **Path:** `GET /api/leads`
* **Parameters:**
  * `page` (integer, default `1`)
  * `limit` (integer, default `10`)
  * `status` (string, choices: `new`, `contacted`, `in_progress`, `won`, `lost`)
  * `assigned_to` (integer user ID, or the string `'unassigned'`)
  * `q` (string, searches name, email, company, and source)
* **Success Response (200 OK):**
  ```json
  {
    "data": [
      {
        "id": 2,
        "name": "Bob Smith",
        "email": "bob@work.com",
        "phone": "987-654-3210",
        "company": "Stark Industries",
        "status": "contacted",
        "assigned_to": 2,
        "source": "Referral",
        "created_at": "2026-07-24 13:54:10",
        "updated_at": "2026-07-24 13:54:10",
        "assignee_name": "Sam Sales"
      }
    ],
    "pagination": {
      "total": 1,
      "page": 1,
      "limit": 10,
      "totalPages": 1
    }
  }
  ```

#### 5. Fetch Single Lead
* **Path:** `GET /api/leads/:id`
* **Success Response (200 OK):** Returns lead schema details with `assignee_name` string.
* **Errors:** `404 Not Found` if the lead ID does not exist.

#### 6. Update Lead controls
* **Path:** `PATCH /api/leads/:id`
* **Request Body:**
  ```json
  {
    "status": "in_progress",
    "assigned_to": 2
  }
  ```
* **Success Response (200 OK):** Returns the fully updated lead details.
* **Permissions Enforcement:**
  * Admin accounts can edit status and assignment of *any* lead.
  * Member accounts can *only* edit status if the lead is currently assigned to them.
  * Member accounts can *only* assign unassigned leads to *themselves*.
* **Errors:**
  * `403 Forbidden` if permissions guidelines are breached.
  * `400 Bad Request` if status choice or assignee user ID does not exist.

#### 7. Fetch Notes for Lead
* **Path:** `GET /api/leads/:id/notes`
* **Success Response (200 OK):** Array of notes ordered from newest to oldest.

#### 8. Add Note to Lead
* **Path:** `POST /api/leads/:id/notes`
* **Request Body:**
  ```json
  {
    "content": "Had a great phone meeting today. Setting up proposal reviews."
  }
  ```
* **Success Response (201 Created):** Created note object with `author_name` string.
* **Permissions Enforcement:** Members can only add notes to leads assigned to them.

#### 9. Fetch Lead Audit Trail
* **Path:** `GET /api/leads/:id/activities`
* **Success Response (200 OK):** Array of activity trail entries logs showing status alterations, assignation, and note updates.

#### 10. List Team Members
* **Path:** `GET /api/users`
* **Success Response (200 OK):** Lists all active usernames, system roles, names, and creations dates.

#### 11. Register Team User
* **Path:** `POST /api/users`
* **Access:** **Admin Only**
* **Request Body:**
  ```json
  {
    "name": "Jane Sales",
    "username": "jane.sales",
    "password": "password123",
    "role": "member"
  }
  ```
* **Success Response (201 Created):** Returns the registered user details (excluding password hash).

#### 12. Delete Lead
* **Path:** `DELETE /api/leads/:id`
* **Access:** **Admin Only**
* **Success Response (200 OK):**
  ```json
  {
    "message": "Lead deleted successfully"
  }
  ```

---

## Verification & Testing

### Running Automated Tests

The automated test suite runs with in-memory database mocks to ensure integrity. Run tests:
```bash
npm run test
```

Expected output:
```text
 PASS  tests/app.test.js
  Lead Management Platform API Test Suite
    POST /api/leads (Public Lead Capture)
      ✓ should successfully capture a lead with valid details (42 ms)
      ✓ should successfully save note content and log activities during submission (12 ms)
      ✓ should fail with 400 Bad Request if name is missing (8 ms)
      ✓ should fail with 400 Bad Request for malformed emails (7 ms)
    POST /api/auth/login (User Authentication)
      ✓ should return token and user profile on valid login credentials (11 ms)
      ✓ should fail with 401 Unauthorized for incorrect password credentials (10 ms)
      ✓ should block unauthenticated access to secure leads endpoints (8 ms)
    Role-Based Authorization Enforcements
      ✓ should allow admins to register new team users (14 ms)
      ✓ should block members from registering new team users (403 Forbidden) (8 ms)
      ✓ should allow admins to delete lead entries (12 ms)
      ✓ should block members from deleting lead entries (403 Forbidden) (9 ms)
    Lead Lifecycle & Timeline Activity Trails
      ✓ should successfully execute a full member/admin lifecycle pipeline flow (36 ms)
      ✓ should support pagination and filtering queries on secure lead files (22 ms)

Test Suites: 1 passed, 1 total
Tests:       13 passed, 13 total
Snapshots:   0 total
Time:        0.985 s
Ran all test suites.
```

---

## Task B - Inherit and Improve Report

An interactive dashboard presenting all Task B deliverables has been integrated into the platform frontend:
- **Part A: Codebase Architecture Assessment**: Security Scorecard and details of 5 major codebase issues.
- **Part B: Phased Migration Roadmap**: Timeline tracing Week 1, Month 1, and Quarter 1 milestones.
- **Part C: Before/After Refactor Showcase**: Side-by-side modular Express refactoring compare.
- **Part D: Engineering Standards & Adoption Playbook**: Checklists and an interactive simulation widget showing team adoption score progress.

### 🌐 Live Production URLs
* **Vercel Web App:** [https://lead-management-platform-ten.vercel.app](https://lead-management-platform-ten.vercel.app)
* **Direct Interactive Report Route:** [https://lead-management-platform-ten.vercel.app/#report](https://lead-management-platform-ten.vercel.app/#report)

---

## Live Build Requirement Credits

This application includes a verified credit footer visible on all application screens:
> **Built for Digital Heroes Training Task**, linked directly to `https://digitalheroesco.com`.
