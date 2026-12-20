import app from './app.js';
import env from './config/environment.js';
import { connectDatabase } from './config/database.js';

async function startServer() {
  try {
    await connectDatabase();
    console.log('[db] Connected to MongoDB');

    app.listen(env.port, () => {
      console.log(`[server] FlowOps API listening on http://localhost:${env.port}`);
    });
  } catch (error) {
    console.error('[server] Failed to start server:', error.message);
    process.exit(1);
  }
}

startServer();
