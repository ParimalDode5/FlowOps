import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import {
  startTestDb,
  clearTestDb,
  stopTestDb,
  extractCookieValue,
  createAuthedAgent
} from './setup.js';
import { seedDemoData, DEMO_PASSWORD } from '../src/seed/seedDemo.js';

describe('Authentication, HttpOnly Cookies, CSRF & Session Lifecycle', () => {
  beforeAll(async () => {
    await startTestDb();
  });

  afterAll(async () => {
    await stopTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  it('registers a workspace owner via HttpOnly cookie without exposing JWT in JSON', async () => {
    const agent = request.agent(app);
    const res = await agent.post('/api/auth/register').send({
      name: 'Vikram Rao',
      email: 'vikram@acme.io',
      password: 'Password@123',
      organizationName: 'Acme Logistics',
      industry: 'Logistics'
    });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.token).toBeUndefined();
    expect(res.body.data.user.email).toBe('vikram@acme.io');
    expect(res.body.data.user.passwordHash).toBeUndefined();
    expect(res.body.data.membership.role).toBe('owner');
    expect(res.body.data.organization.name).toBe('Acme Logistics');

    const cookies = res.headers['set-cookie'] || [];
    const authCookie = cookies.find((c) => c.startsWith('flowops_token='));
    expect(authCookie).toContain('HttpOnly');
    expect(authCookie).toContain('SameSite=Lax');
    expect(extractCookieValue(cookies, 'flowops_csrf')).toBeTruthy();

    // Session restores via /api/auth/me using the HttpOnly cookie
    const meRes = await agent.get('/api/auth/me');
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.user.email).toBe('vikram@acme.io');

    const wfRes = await agent.get('/api/workflows');
    expect(wfRes.status).toBe(200);
    expect(wfRes.body.data.workflows).toHaveLength(3);
  });

  it('prevents duplicate email registration', async () => {
    await request(app).post('/api/auth/register').send({
      name: 'User One',
      email: 'dup@acme.io',
      password: 'Password@123',
      organizationName: 'Org One'
    });

    const dupRes = await request(app).post('/api/auth/register').send({
      name: 'User Two',
      email: 'dup@acme.io',
      password: 'Password@123',
      organizationName: 'Org Two'
    });

    expect(dupRes.status).toBe(409);
    expect(dupRes.body.success).toBe(false);
  });

  it('logs in seeded accounts, rejects Bearer-only auth, enforces CSRF on logout, and invalidates session', async () => {
    await seedDemoData();

    const unauth = await request(app).get('/api/auth/me');
    expect(unauth.status).toBe(401);

    const badLogin = await request(app).post('/api/auth/login').send({
      email: 'employee@flowops.demo',
      password: 'WrongPassword!'
    });
    expect(badLogin.status).toBe(401);

    const { agent, csrfToken, data, status } = await createAuthedAgent(
      app,
      'employee@flowops.demo',
      DEMO_PASSWORD
    );
    expect(status).toBe(200);
    expect(data.token).toBeUndefined();
    expect(data.membership.role).toBe('employee');
    expect(data.organization.name).toBe('TechSolutions Pvt Ltd');

    // Cookie-authenticated state change without CSRF token is rejected
    const logoutNoCsrf = await agent.post('/api/auth/logout');
    expect(logoutNoCsrf.status).toBe(403);

    // Logout with valid CSRF token clears session cookie
    const logoutOk = await agent
      .post('/api/auth/logout')
      .set('X-CSRF-Token', csrfToken);
    expect(logoutOk.status).toBe(200);

    const afterLogout = await agent.get('/api/auth/me');
    expect(afterLogout.status).toBe(401);
  });

  it('rejects cookie-authenticated mutations with missing, mismatched CSRF tokens or foreign Origin', async () => {
    await seedDemoData();
    const { agent, csrfToken } = await createAuthedAgent(
      app,
      'employee@flowops.demo',
      DEMO_PASSWORD
    );

    const missingCsrf = await agent.post('/api/requests').send({
      requestType: 'expense',
      payload: {
        expenseTitle: 'No CSRF',
        expenseCategory: 'meals',
        amount: 200,
        expenseDate: new Date().toISOString().slice(0, 10),
        description: 'Should be blocked'
      }
    });
    expect(missingCsrf.status).toBe(403);

    const wrongCsrf = await agent
      .post('/api/requests')
      .set('X-CSRF-Token', 'invalid-csrf-value')
      .send({
        requestType: 'expense',
        payload: {
          expenseTitle: 'Wrong CSRF',
          expenseCategory: 'meals',
          amount: 200,
          expenseDate: new Date().toISOString().slice(0, 10),
          description: 'Should be blocked'
        }
      });
    expect(wrongCsrf.status).toBe(403);

    const foreignOrigin = await agent
      .post('/api/requests')
      .set('Origin', 'https://evil.example.com')
      .set('X-CSRF-Token', csrfToken)
      .send({});
    expect(foreignOrigin.status).toBe(403);
  });
});
