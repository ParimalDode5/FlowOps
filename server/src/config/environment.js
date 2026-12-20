import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const DEV_JWT_FALLBACK = 'flowops-dev-secret-change-before-production-32chars';
const TEST_JWT_FALLBACK = 'flowops-test-secret-key-at-least-32-characters-long';
const INSECURE_PLACEHOLDER_SECRETS = new Set([
  DEV_JWT_FALLBACK,
  TEST_JWT_FALLBACK,
  'replace-with-a-long-random-secret-at-least-32-chars',
  'changeme',
  'secret'
]);

/**
 * Validates and builds runtime environment configuration.
 * Production mode fails fast without falling back to localhost or dev secrets.
 */
export function buildEnvironmentConfig(sourceEnv = process.env) {
  const nodeEnv = sourceEnv.NODE_ENV || 'development';
  const isProduction = nodeEnv === 'production';
  const isTest = nodeEnv === 'test';

  const rawMongoUri = String(sourceEnv.MONGODB_URI || '').trim();
  const rawClientUrl = String(sourceEnv.CLIENT_URL || '').trim();
  const rawJwtSecret = String(sourceEnv.JWT_SECRET || '').trim();
  const rawStorageProvider = String(sourceEnv.STORAGE_PROVIDER || '').trim().toLowerCase();
  const rawAwsRegion = String(sourceEnv.AWS_REGION || '').trim();
  const rawAwsBucket = String(sourceEnv.AWS_S3_BUCKET || '').trim();

  if (isProduction) {
    if (!rawMongoUri) {
      throw new Error('MONGODB_URI environment variable is required when NODE_ENV=production.');
    }

    if (!rawClientUrl) {
      throw new Error('CLIENT_URL environment variable is required when NODE_ENV=production.');
    }
    let parsedClientUrl;
    try {
      parsedClientUrl = new URL(rawClientUrl);
    } catch {
      throw new Error('CLIENT_URL must be a valid http(s) origin URL when NODE_ENV=production.');
    }
    if (!['http:', 'https:'].includes(parsedClientUrl.protocol)) {
      throw new Error('CLIENT_URL must use http or https protocol when NODE_ENV=production.');
    }

    if (!rawJwtSecret) {
      throw new Error('JWT_SECRET environment variable is required when NODE_ENV=production.');
    }
    if (rawJwtSecret.length < 32 || INSECURE_PLACEHOLDER_SECRETS.has(rawJwtSecret)) {
      throw new Error(
        'JWT_SECRET must be a strong, non-default secret of at least 32 characters in production.'
      );
    }

    if (!rawStorageProvider || !['local', 's3'].includes(rawStorageProvider)) {
      throw new Error(
        'STORAGE_PROVIDER must be explicitly configured as "local" or "s3" when NODE_ENV=production.'
      );
    }

    if (rawStorageProvider === 's3') {
      if (!rawAwsRegion) {
        throw new Error('AWS_REGION is required when STORAGE_PROVIDER=s3 in production.');
      }
      if (!rawAwsBucket) {
        throw new Error('AWS_S3_BUCKET is required when STORAGE_PROVIDER=s3 in production.');
      }
    }
  }

  return {
    nodeEnv,
    isProduction,
    isTest,
    port: Number(sourceEnv.PORT) || 5000,
    mongodbUri: isProduction ? rawMongoUri : rawMongoUri || 'mongodb://127.0.0.1:27017/flowops',
    jwtSecret: isProduction
      ? rawJwtSecret
      : rawJwtSecret || (isTest ? TEST_JWT_FALLBACK : DEV_JWT_FALLBACK),
    jwtExpiresIn: sourceEnv.JWT_EXPIRES_IN || '7d',
    clientUrl: isProduction ? rawClientUrl : rawClientUrl || 'http://localhost:5173',
    useInMemoryDb: sourceEnv.USE_IN_MEMORY_DB === 'true',
    storageProvider: isTest ? 'local' : rawStorageProvider || 'local',
    aws: {
      region: rawAwsRegion,
      s3Bucket: rawAwsBucket,
      accessKeyId: sourceEnv.AWS_ACCESS_KEY_ID || '',
      secretAccessKey: sourceEnv.AWS_SECRET_ACCESS_KEY || '',
      presignExpiresSeconds: Math.min(
        Math.max(Number(sourceEnv.S3_PRESIGN_EXPIRES_SECONDS) || 90, 60),
        120
      )
    }
  };
}

const env = buildEnvironmentConfig(process.env);
export default env;
