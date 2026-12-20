import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import env from './config/environment.js';
import { verifyCsrf } from './middleware/csrf.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';

import authRoutes from './routes/auth.routes.js';
import organizationRoutes from './routes/organization.routes.js';
import dashboardRoutes from './routes/dashboard.routes.js';
import workflowRoutes from './routes/workflow.routes.js';
import requestRoutes from './routes/request.routes.js';
import approvalRoutes from './routes/approval.routes.js';
import notificationRoutes from './routes/notification.routes.js';
import executionRoutes from './routes/execution.routes.js';
import analyticsRoutes from './routes/analytics.routes.js';
import hrRoutes from './routes/hr.routes.js';
import financeRoutes from './routes/finance.routes.js';
import procurementRoutes from './routes/procurement.routes.js';

const app = express();

app.use(helmet());
app.use(
  cors({
    origin: env.clientUrl,
    credentials: true,
    allowedHeaders: ['Content-Type', 'X-CSRF-Token'],
    exposedHeaders: ['X-CSRF-Token']
  })
);
app.use(cookieParser());
app.use(express.json({ limit: '100kb' }));
app.use(express.urlencoded({ extended: true, limit: '100kb' }));

app.get('/api/health', (_req, res) => {
  res.json({
    success: true,
    message: 'FlowOps API is running',
    data: { status: 'ok', environment: env.nodeEnv }
  });
});

app.use('/api', verifyCsrf);

app.use('/api/auth', authRoutes);
app.use('/api/organizations', organizationRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/workflows', workflowRoutes);
app.use('/api/requests', requestRoutes);
app.use('/api/approvals', approvalRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/executions', executionRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/hr', hrRoutes);
app.use('/api/finance', financeRoutes);
app.use('/api/procurement', procurementRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

export default app;
