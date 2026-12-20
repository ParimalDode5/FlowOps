import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';

let mongoServer;

export async function startTestDb() {
  mongoServer = await MongoMemoryServer.create({
    instance: { launchTimeout: 30000 }
  });
  const uri = mongoServer.getUri();
  mongoose.set('strictQuery', true);
  await mongoose.connect(uri);
}

export async function clearTestDb() {
  const collections = mongoose.connection.collections;
  for (const key of Object.keys(collections)) {
    await collections[key].deleteMany({});
  }
}

export async function stopTestDb() {
  await mongoose.disconnect();
  if (mongoServer) {
    await mongoServer.stop();
    mongoServer = null;
  }
}

export function extractCookieValue(setCookieHeaders = [], cookieName) {
  for (const header of setCookieHeaders) {
    if (header.startsWith(`${cookieName}=`)) {
      return header.slice(cookieName.length + 1).split(';')[0];
    }
  }
  return null;
}

export async function createAuthedAgent(app, email, password = 'DemoUser@123') {
  const agent = request.agent(app);
  const loginRes = await agent.post('/api/auth/login').send({ email, password });
  const csrfToken = extractCookieValue(loginRes.headers['set-cookie'], 'flowops_csrf');
  return {
    agent,
    csrfToken,
    data: loginRes.body.data,
    status: loginRes.status
  };
}
