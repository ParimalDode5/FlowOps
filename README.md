# FlowOps — Internal Workflow Automation for Small Teams

> **Submit, approve, and track internal business requests from one centralized workspace.**

FlowOps is a full-stack MERN (MongoDB, Express.js, React.js, Node.js) internal request and approval management platform designed for small teams and growing businesses.

---

## Problem Being Solved

Small companies frequently manage internal requests through scattered emails, WhatsApp messages, spreadsheets, and manual follow-ups, resulting in:
- Lost or forgotten requests
- Delayed approvals and unclear ownership
- Zero visibility into current request stages
- No centralized audit trail or execution history
- Repeated manual status check-ins

FlowOps does not replace team chat or email—it serves as the official system of record for structured request submission, rule-based approval routing, status tracking, notifications, and audit history.

---

## Core Features

- **Multi-Role Authentication & Cross-Tab Session Sync**: HttpOnly cookie-only JWT authentication (`flowops_token`), double-submit CSRF protection (`flowops_csrf` + `X-CSRF-Token`), `BroadcastChannel` + `storage` fallback multi-tab session synchronization (never broadcasting JWTs), bcrypt password hashing, and organization-scoped data isolation.
- **Role-Based Dashboards**: Live MongoDB-backed dashboards tailored to **Employee**, **Manager**, **HR**, **Admin**, and **Owner** roles.
- **Company-Specific Workflow & Policy Configuration + Visual Drag-and-Drop Builder**: Organization-isolated configuration workbenches and a 3-panel `@xyflow/react` visual workflow editor supporting **Trigger**, **Condition** (True/False branches), **Approval** (Reporting Manager, Role, Finance/Procurement capability, or Specific Member), whitelisted **Action**, and **End** nodes—with cycle/reachability validation, undo/redo, workflow preview, **Draft → Validate → Publish** versioning, and immutable execution snapshots.
- **Private AWS S3 Object Storage**: Unified storage abstraction (`LocalStorageProvider` for local development, `S3StorageProvider` using AWS SDK v3 with SSE-S3 `AES256`, private org-scoped keys `organizations/{orgId}/requests/{requestId}/{randomObjectId}`, magic-byte & SHA-256 verification, and 60–120s presigned download URLs served only after role & document-category authorization).
- **Finance Capability & Expense Reimbursement Lifecycle**: Scoped `finance` operational capability separating approval status (`waiting_for_approval`, `needs_information`, `approved`, `rejected`) from reimbursement status (`not_eligible`, `pending_payment`, `processing`, `paid`, `payment_failed`, `on_hold`), compliance review, requester info requests, transaction reference & payment date recording, and MongoDB-aggregated Finance analytics.
- **Procurement Capability & Purchase Fulfillment Lifecycle**: Scoped `procurement` operational capability separating approval workflow status from fulfillment (`not_started`, `pending_review`, `ordered`, `partially_received`, `received`, `closed`), multi-vendor quotation comparison, recommended supplier selection, PO tracking, partial/full delivery logs, and procurement dashboard metrics.
- **Approval Actions on Inbox & Request Details**: Approvers can filter and decide from the Approval Inbox or directly from the Request Details page using shared atomic approval logic (`409 Conflict` duplicate protection).
- **In-App Notifications & Activity Timeline**: Real-time persisted notifications (read/unread, mark all read) and chronological request/execution audit logs.
- **Execution Monitoring & Analytics**: Owner/Admin execution trace inspection and real MongoDB aggregations visualized with Recharts.

---

## User Roles & Permissions

| Role | Capabilities |
| --- | --- |
| **Owner** | Workspace ownership, full company access, create/manage administrators, transfer ownership, delete organization, configure & publish all workflow policies (Leave, Expense, Purchase), view reports & analytics, approve escalated tasks. |
| **Admin** | Operational workspace management: manage non-admin members and reporting managers, configure & publish Expense and Purchase policies and operational workflows, view operational requests, executions & analytics, approve assigned/escalated tasks. Cannot transfer ownership, delete organization, configure Leave policies, or automatically access restricted medical leave attachments. |
| **HR** | Access organization-wide leave requests, view employee leave history, review authorized leave supporting documents, configure & publish company **Leave** policies (custom leave types, document rules, date policies, approval stages), view HR leave analytics, and act on HR approval stages. Cannot configure or approve Expense/Purchase workflows unless explicitly permitted/assigned. |
| **Manager** | View team-related requests, approve/reject assigned tasks with comments, view relevant team activity, and access supporting documents for assigned requests. |
| **Employee** | Submit leave, expense, and purchase requests; track personal requests, reimbursement/delivery progress, notifications, and own documents. |

**Scoped Operational Capabilities** (assignable independently or together on active members by Owner/Admin):
- **Finance (`finance`)**: Review approved expense receipts & policy compliance, request additional info from submitters, process reimbursements (`pending_payment` → `processing` → `paid`) with mandatory transaction references, view Finance dashboard summaries, and participate in Finance workflow approval stages. Never gains automatic access to sensitive Leave medical documents or Owner workspace administration.
- **Procurement (`procurement`)**: Record and compare vendor quotations, select recommended suppliers, issue Purchase Orders after approval, record partial/full deliveries, close completed purchases, and access procurement documents. Never gains access to Leave medical documents or Expense reimbursements.

**Enforced Security Rules**:
- Self-approval is blocked at both task assignment and decision processing.
- Managers cannot approve or reject tasks not assigned to them.
- All database queries are scoped to the authenticated user's verified `organizationId`.
- Role, `organizationId`, and `userId` are always loaded from the verified JWT session and MongoDB—never trusted from client input.

---

## Technologies Used

- **Frontend**: React 18, Vite, JavaScript, Tailwind CSS, React Router v6, Axios, React Context, Lucide React, Recharts
- **Backend**: Node.js, Express.js, JavaScript (ESM), JWT (`jsonwebtoken`), `bcrypt`, `zod`, `helmet`, `cors`, `express-rate-limit`, `multer`
- **Database**: MongoDB with Mongoose ODM
- **Testing**: Vitest, Supertest, MongoDB Memory Server, React Testing Library

---

## Architecture Overview

```
React (Vite + Tailwind)
   │  Axios (withCredentials: true + X-CSRF-Token)
   ▼
Express REST API (/api/*)
   ├── Middleware: helmet, cors, csrf (Origin + double-submit token), rate-limit, authenticate, authorize, zod validate, multer 2.x
   ├── Controllers: HTTP request parsing & standardized ApiResponse formatting
   ├── Services: auth, organization, workflow, request, approval, notification, analytics, execution
   ├── Workflow Engine: workflowDefinitions, executionTransitions, workflowEngine (state machine)
   └── Mongoose Models: 9 normalized collections with organizationId & status indexes
```

### Workflow Execution Lifecycle

FlowOps executes workflows using a **persisted state-machine** (`Trigger -> Condition -> Approval -> Completion`) rather than holding HTTP requests open:

1. Employee submits a request (`POST /api/requests`).
2. `workflowEngine.startExecution()` snapshots the active `Workflow` definition into `WorkflowExecution`.
3. Deterministic nodes (`trigger`, `condition`) evaluate server-side without arbitrary JS execution.
4. On an `approval` node, the engine creates an `ApprovalTask`, sets `WorkflowExecution.status = "waiting_for_approval"`, logs `ActivityLog`, notifies the assignee, and returns the HTTP response immediately.
5. When the authorized approver decides (`POST /api/approvals/:id/approve` or `/reject`), `ApprovalTask.findOneAndUpdate({ _id, organizationId, status: 'pending' }, ...)` prevents duplicate processing atomically.
6. `workflowEngine.resumeExecution()` either terminates (`rejected`) or advances to the next node—e.g. checking `amount >= escalationThreshold` (default `₹10,000`) to generate an `escalated_approval` task for Owner/Admin or completing the workflow.

---

## Project Folder Structure

```text
FlowOps/
├── docker-compose.yml
├── package.json
├── .env.example
├── .gitignore
├── README.md
├── server/
│   ├── package.json
│   ├── package-lock.json
│   ├── vitest.config.js
│   ├── .env.example
│   ├── storage/              (gitignored local/private attachment storage)
│   ├── tests/
│   │   ├── setup.js
│   │   ├── auth.test.js
│   │   ├── workflows.e2e.test.js
│   │   ├── hr_and_leave_docs.test.js
│   │   ├── company_config.test.js
│   │   ├── visual_graph_workflow.test.js
│   │   ├── finance_reimbursement.test.js
│   │   ├── procurement_lifecycle.test.js
│   │   ├── s3_storage.test.js
│   │   ├── edgecases.test.js
│   │   ├── audit_fixes.test.js
│   │   ├── env_and_seed_guard.test.js
│   │   ├── security.test.js
│   │   └── monitoring.test.js
│   └── src/
│       ├── app.js
│       ├── server.js
│       ├── config/         (database.js, environment.js)
│       ├── models/         (User, Organization, Membership, Workflow, Request, WorkflowExecution, ApprovalTask, Notification, ActivityLog)
│       ├── middleware/     (authenticate, authorize, csrf, validate, upload, errorHandler)
│       ├── validators/     (auth, organization, workflow, request, approval, hr, finance, procurement)
│       ├── engine/         (workflowDefinitions, executionTransitions, workflowValidation, graphWorkflowValidation, workflowEngine)
│       ├── services/       (auth, organization, workflow, request, approval, notification, activity, dashboard, analytics, execution, hr, finance, procurement, storage/*)
│       ├── controllers/    (auth, organization, dashboard, workflow, request, approval, notification, execution, analytics, hr, finance, procurement)
│       ├── routes/         (auth, organization, dashboard, workflow, request, approval, notification, execution, analytics, hr, finance, procurement)
│       ├── seed/           (seedDemo.js, migrateWorkflows.js, migrateAttachmentsToS3.js, migrateLegacyExpenses.js)
│       └── utils/          (ApiError, ApiResponse, asyncHandler)
└── client/
    ├── package.json
    ├── package-lock.json
    ├── vite.config.js
    ├── tailwind.config.js
    ├── index.html
    └── src/
        ├── App.jsx
        ├── main.jsx
        ├── context/        (AuthContext, ToastContext)
        ├── services/       (api, auth, organization, request, approval, hr, finance, procurement, ops)
        ├── components/     (common/ProtectedRoute, layout/AppLayout, workflows/WorkflowConfigWorkbench, workflows/VisualWorkflowEditor, workflows/WorkflowNodes, workflows/WorkflowNodeInspector, workflows/ExecutionGraphViewer, workflows/LinearExecutionTimeline, ui/*)
        ├── pages/          (Login, Register, OrganizationSetup, Dashboard, Requests, SubmitRequest, RequestDetails, Approvals, Workflows, WorkflowDetails, WorkflowBuilderPage, PolicyConfigPage, HrLeaveManagement, FinanceDashboard, ProcurementDashboard, Team, Notifications, ExecutionHistory, Analytics, Settings, NotFound)
        ├── utils/          (formatters.js, workflowGraphUtils.js)
        └── tests/          (setup.js, App.test.jsx, Integration.test.jsx, WorkflowBuilder.test.jsx)
```

---

## Database Design Summary

| Collection | Responsibility |
| --- | --- |
| `users` | Account identity, email, `bcrypt` password hash, active status |
| `organizations` | Company workspace metadata, currency, default settings |
| `memberships` | Links `userId` ↔ `organizationId`, role, department, `managerId` |
| `workflows` | Reusable template definitions, version, config, deterministic step nodes |
| `requests` | Leave, expense, or purchase submission details, payload, optional receipt attachment |
| `workflowexecutions` | Persisted state-machine run, immutable `workflowSnapshot`, step index, status, timestamps, error info |
| `approvaltasks` | Actionable approval decision assigned to a specific approver (`pending`, `approved`, `rejected`, `cancelled`) |
| `notifications` | In-app notifications linked to requests/tasks with `isRead` tracking |
| `activitylogs` | Append-only audit trail of request, workflow, and team events |

---

## API Overview

All endpoints are prefixed with `/api` and return a consistent `{ success, message, data }` (or `{ success, message, errors }`) JSON structure.

- **Auth**: `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`, `PATCH /api/auth/me`
- **Organizations & Team**: `POST /api/organizations`, `GET /api/organizations/current`, `PATCH /api/organizations/current`, `POST /api/organizations/transfer-ownership`, `DELETE /api/organizations/current`, `GET /api/organizations/members`, `POST /api/organizations/members`, `PATCH /api/organizations/members/:membershipId`
- **HR Leave Management**: `GET /api/hr/leave-requests`, `GET /api/hr/employees/:userId/leave-history`, `GET /api/hr/leave-policy`, `PATCH /api/hr/leave-policy`, `GET /api/hr/leave-analytics`
- **Dashboard**: `GET /api/dashboard`
- **Workflows & Configuration**: `GET /api/workflows`, `GET /api/workflows/:id`, `PATCH /api/workflows/:id`, `PATCH /api/workflows/:id/draft`, `POST /api/workflows/:id/publish`, `POST /api/workflows/:id/discard-draft`, `POST /api/workflows/:id/preview`, `PATCH /api/workflows/:id/status`, `POST /api/workflows/migrate`
- **Finance** *(requires `finance` capability)*: `GET /api/finance/dashboard`, `GET /api/finance/expenses`, `PATCH /api/finance/expenses/:id/review`, `POST /api/finance/expenses/:id/request-info`, `POST /api/finance/expenses/:id/reimburse`
- **Procurement** *(requires `procurement` capability)*: `GET /api/procurement/dashboard`, `GET /api/procurement/purchases`, `POST /api/procurement/purchases/:id/quotations`, `POST /api/procurement/purchases/:id/select-supplier`, `POST /api/procurement/purchases/:id/purchase-order`, `POST /api/procurement/purchases/:id/deliveries`, `POST /api/procurement/purchases/:id/close`
- **Requests**: `POST /api/requests`, `GET /api/requests`, `GET /api/requests/my`, `GET /api/requests/:id`, `GET /api/requests/:id/attachment`, `GET /api/requests/:id/attachment/url`, `GET /api/requests/:id/documents/:docKind/:docId?`, `POST /api/requests/:id/respond-info`, `PATCH /api/requests/:id/cancel`
- **Approvals**: `GET /api/approvals/my-tasks`, `GET /api/approvals/:id`, `POST /api/approvals/:id/approve`, `POST /api/approvals/:id/reject`
- **Notifications**: `GET /api/notifications`, `PATCH /api/notifications/:id/read`, `PATCH /api/notifications/read-all`
- **Executions & Analytics** *(Owner/Admin)*: `GET /api/executions`, `GET /api/executions/:id`, `GET /api/analytics/overview`

---

## Environment Variable Configuration

Copy `.env.example` into `server/.env` (and optionally `client/.env`):

```env
NODE_ENV=development
PORT=5000
MONGODB_URI=mongodb://127.0.0.1:27017/flowops
JWT_SECRET=replace-with-a-long-random-secret-at-least-32-chars
JWT_EXPIRES_IN=7d
CLIENT_URL=http://localhost:5173
USE_IN_MEMORY_DB=false

# Object Storage (local | s3)
STORAGE_PROVIDER=local
AWS_REGION=ap-south-1
AWS_S3_BUCKET=
AWS_ACCESS_KEY_ID=
AWS_SECRET_ACCESS_KEY=
S3_PRESIGN_EXPIRES_SECONDS=90
```

### Least-Privilege S3 IAM Policy & Private Bucket Setup
1. Enable **S3 Block Public Access** on the bucket, enforce default SSE-S3 (`AES256`) encryption, and keep all objects private (no public-read ACLs).
2. Attach an IAM role/user policy scoped exclusively to the private bucket (never root credentials):
```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["s3:PutObject", "s3:GetObject", "s3:DeleteObject"],
      "Resource": "arn:aws:s3:::YOUR_PRIVATE_BUCKET/organizations/*"
    },
    {
      "Effect": "Allow",
      "Action": ["s3:ListBucket"],
      "Resource": "arn:aws:s3:::YOUR_PRIVATE_BUCKET"
    }
  ]
}
```

---

## Installation & Running Locally

### 1. Start MongoDB
Run a local MongoDB instance on port `27017`, or start one via Docker:
```bash
docker compose up -d
```
*(For offline evaluation without MongoDB installed, you may set `USE_IN_MEMORY_DB=true` in `server/.env`; note that in-memory data resets when the server restarts.)*

### 2. Install Dependencies
```bash
npm --prefix server install
npm --prefix client install
```

### 3. Seed or Migrate Demonstration Data *(Development/Test Only)*
```bash
npm run seed
```
*(Demo seeding and `--reset` are strictly blocked when `NODE_ENV=production` to prevent overwriting live data.)*

To safely inspect or backfill existing organization workflows with configurable stages, categories, notification flags, and version history (run `--dry-run` first, optionally scoped to one organization):
```bash
npm --prefix server run migrate:workflows -- --dry-run --org="TechSolutions Pvt Ltd"
npm --prefix server run migrate:workflows -- --org="TechSolutions Pvt Ltd"
```
To inspect legacy expenses missing `expenseLifecycle` fields safely (dry-run by default):
```bash
node server/src/seed/migrateLegacyExpenses.js
node server/src/seed/migrateLegacyExpenses.js --apply
```
To migrate existing local attachments (`server/storage/receipts/` and `server/storage/private/`) to S3 (run `--dry-run` first; local files are always preserved for safe rollback):
```bash
npm --prefix server run migrate:s3 -- --dry-run
npm --prefix server run migrate:s3
```
*(Rollback procedure: set `STORAGE_PROVIDER=local` in `server/.env`; preserved local copies under `server/storage/receipts/` and `server/storage/private/` remain readable via `LocalStorageProvider` or metadata `storageProvider` fallback.)*
To wipe and recreate the demonstration organization (`TechSolutions Pvt Ltd`) from scratch in development:
```bash
npm run seed:reset
```

### 4. Production Deployment Prerequisites
When `NODE_ENV=production`, the backend fails fast at startup unless all of the following are explicitly configured:
- `MONGODB_URI`: Valid MongoDB connection string (no fallback to `127.0.0.1`).
- `CLIENT_URL`: Valid `http://` or `https://` origin URL for CORS (no fallback to `localhost`).
- `JWT_SECRET`: Strong non-default random secret (`>= 32` characters).
- `STORAGE_PROVIDER`: Explicitly set to `s3` (recommended) or `local`.
- `AWS_REGION` & `AWS_S3_BUCKET`: Required whenever `STORAGE_PROVIDER=s3` (with Block Public Access enabled and least-privilege IAM credentials or IAM role).
- Demo seed scripts (`npm run seed` / `npm run seed:reset`) must never run against production and are blocked programmatically in `NODE_ENV=production`.

### 4. Run Backend & Frontend
In two separate terminals from the project root:
```bash
npm run dev:server
```
```bash
npm run dev:client
```
- Frontend: `http://localhost:5173`
- Backend API: `http://localhost:5000/api/health`

---

## Demo Credentials

Development-only credentials seeded for **TechSolutions Pvt Ltd** (password for all accounts: `DemoUser@123`):

| Role | Name | Email | Password |
| --- | --- | --- | --- |
| **Owner** | Aarav Mehta | `owner@flowops.demo` | `DemoUser@123` |
| **Admin** | Priya Sharma | `admin@flowops.demo` | `DemoUser@123` |
| **HR** | Meera Nair | `hr@flowops.demo` | `DemoUser@123` |
| **Manager** | Rohan Verma | `manager@flowops.demo` | `DemoUser@123` |
| **Employee** | Neha Kapoor | `employee@flowops.demo` | `DemoUser@123` |

> **Multi-Tab & Multi-Role Testing Note**: Because FlowOps uses secure HttpOnly cookies scoped per browser profile and origin, tabs within the same browser profile share one active session and synchronize logins/logouts automatically. To test multiple user roles simultaneously (e.g., Employee + Manager + HR), use separate browser profiles or independent incognito/private browser windows.

---

## Testing Instructions

Run backend unit & API integration tests (Vitest + Supertest + MongoDB Memory Server):
```bash
npm test --prefix server
```

Run frontend component & routing tests (Vitest + React Testing Library):
```bash
npm test --prefix client
```

Build frontend production bundle:
```bash
npm run build --prefix client
```

---

## Screenshots / Demonstration

*Screenshots will be added after running and capturing the live UI screens during final submission review.*

---

## Known Limitations

- **Single Active Organization per User (MVP)**: The `Membership` collection supports multi-organization membership at the schema level, while the current MVP UI operates on one active organization per session.
- **Synchronous Request-Driven Engine**: Workflow steps run inside request/decision handlers using MongoDB state persistence without an external message broker or background worker queue (e.g., BullMQ).
- **In-App Notifications Only**: Email, Slack, SMS, and WhatsApp notifications are intentionally excluded in the MVP.
- **Private Receipt Storage**: Optional expense receipt files are stored outside any static directory under `server/storage/receipts/` with extension, size (5 MB), and magic-byte validation, and served only via the authenticated `GET /api/requests/:id/attachment` endpoint.

---

## AI Development Tool Usage

### Code0 — Codebase Analysis and Engineering Investigation

Code0 was used as an AI-assisted codebase exploration and engineering investigation tool. I used it to understand existing application flows, trace implementation across different layers, and investigate potential issues. The sessions below describe the actual work performed with Code0.

#### Activity 1: Codebase Architecture and Leave Request Lifecycle Analysis

**Objective:** Understand the existing MERN application structure and trace how an employee's leave request moves through the system.

**How Code0 helped:**
- Explored the frontend, backend, models, routes, controllers, and service structure.
- Identified the main components responsible for leave request creation and processing.
- Generated an architecture overview showing how the frontend communicates with the backend and database.
- Traced the leave request lifecycle, including submission and approval-related operations.

**Independent verification:** I used the generated file references to inspect the corresponding source files and understand how the described frontend-to-backend flow is implemented.

**Outcome:** Gained a clearer understanding of the existing architecture and the relationships between the major application components. This was an analysis activity; Code0 did not modify application source files.

#### Activity 2: Graph-Based Workflow Execution and Rejection Handling Investigation

**Objective:** Investigate how FlowOps executes configurable graph-based workflows, particularly approval nodes, conditional branches, rejection paths, and execution resumption.

**How Code0 helped:**
- Traced workflow execution from trigger nodes through conditions, approvals, actions, and end nodes.
- Examined execution state persistence, workflow snapshots, pause/resume behaviour, and rejection handling.
- Investigated how outgoing graph edges are selected when an approval is rejected.
- Identified a potential gap: rejection handling appeared to rely on edge handles or labels without clearly considering the approval node's `rejectionBehavior` configuration.
- Generated an engineering plan proposing improvements to rejection branch selection and execution resumption.

**Independent verification:** I inspected the relevant workflow execution logic, particularly `resumeExecution()` and the outgoing-edge selection logic, to understand the potential issue and evaluate the proposed change.

**Outcome:** Produced a focused engineering plan for a possible workflow execution improvement. The plan was submitted for review in Code0, but it was not implemented during this session. No application source files were modified by this activity.

#### Activity 3: Initial AWS S3 Attachment Storage Exploration

**Objective:** Understand how FlowOps handles private request attachments using its local and AWS S3 storage providers.

**How Code0 helped:**
- Explored the storage service and the local and S3 storage provider implementations.
- Inspected how request attachments are associated with request records.
- Examined the configuration and storage-related code paths in the request controller.
- Helped identify the main files involved in the attachment storage process.

**Independent verification:** The S3 upload and download behaviour was tested separately from this Code0 session, including private object access and short-lived presigned download URLs.

**Outcome:** Gained an initial understanding of the storage-provider architecture and the files involved in attachment handling. This exploration was incomplete and should not be considered a full end-to-end security audit. Code0 did not modify application source files during this activity.

### Other AI-Assisted Development

**Antigravity** was used separately for implementation assistance, debugging, test development, and codebase improvements. Code0 was primarily used for codebase analysis and engineering investigation; implementation and testing work performed with Antigravity is not attributed to Code0.

---

## Antigravity Usage Note

Antigravity was used to scaffold and implement the FlowOps MERN architecture, including the 9 Mongoose models, Zod validators, Express security middleware, persisted workflow execution engine, React + Tailwind frontend pages, seed script, and automated Vitest + Supertest integration tests. All backend API workflows, authorization checks, frontend tests, and production builds were executed and verified locally after implementation.
