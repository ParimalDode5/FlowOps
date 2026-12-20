import dns from 'dns';
import mongoose from 'mongoose';
import env from './environment.js';

let memoryServer = null;

function ensureSrvDnsResolvers(uri) {
  if (!uri.startsWith('mongodb+srv://')) {
    return;
  }
  const currentServers = dns.getServers();
  const onlyLoopback =
    currentServers.length === 0 ||
    currentServers.every((s) => s === '127.0.0.1' || s === '::1');
  if (onlyLoopback) {
    // Node c-ares defaults to 127.0.0.1:53 on some Windows setups, breaking Atlas SRV lookups
    dns.setServers(['8.8.8.8', '1.1.1.1']);
  }
}

/**
 * Connect to MongoDB using MONGODB_URI, or an explicit local in-memory MongoDB instance
 * when USE_IN_MEMORY_DB=true for isolated development/testing without a local mongod service.
 */
export async function connectDatabase(customUri) {
  let uri = customUri || env.mongodbUri;

  if (!customUri && env.useInMemoryDb) {
    const { MongoMemoryServer } = await import('mongodb-memory-server');
    memoryServer = await MongoMemoryServer.create();
    uri = memoryServer.getUri();
    console.log('[db] Connected to in-memory MongoDB instance');
  }

  ensureSrvDnsResolvers(uri);

  mongoose.set('strictQuery', true);
  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 10000
  });
  console.log('[db] Connected to MongoDB:', {
    host: mongoose.connection.host,
    database: mongoose.connection.name
  });
  return mongoose.connection;
}

export async function disconnectDatabase() {
  await mongoose.disconnect();
  if (memoryServer) {
    await memoryServer.stop();
    memoryServer = null;
  }
}
