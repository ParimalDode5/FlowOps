import path from 'path';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';
import { describe, it, expect, afterEach } from 'vitest';
import { buildEnvironmentConfig } from '../src/config/environment.js';
import { seedDemoData, assertDemoSeedAllowed } from '../src/seed/seedDemo.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SERVER_ROOT = path.resolve(__dirname, '..');

describe('Production Environment Validation & Seed Guards', () => {
  const originalNodeEnv = process.env.NODE_ENV;

  afterEach(() => {
    process.env.NODE_ENV = originalNodeEnv;
  });

  it('preserves development and test defaults outside production', () => {
    const devCfg = buildEnvironmentConfig({ NODE_ENV: 'development' });
    expect(devCfg.mongodbUri).toBe('mongodb://127.0.0.1:27017/flowops');
    expect(devCfg.clientUrl).toBe('http://localhost:5173');
    expect(devCfg.storageProvider).toBe('local');
    expect(devCfg.jwtSecret.length).toBeGreaterThanOrEqual(32);

    const testCfg = buildEnvironmentConfig({ NODE_ENV: 'test', STORAGE_PROVIDER: 's3' });
    expect(testCfg.storageProvider).toBe('local');
  });

  it('requires MONGODB_URI, valid CLIENT_URL, strong non-placeholder JWT_SECRET, and explicit STORAGE_PROVIDER in production', () => {
    expect(() =>
      buildEnvironmentConfig({
        NODE_ENV: 'production',
        CLIENT_URL: 'https://app.flowops.example',
        JWT_SECRET: 'A_Very_Strong_Random_Production_Secret_Key_987654',
        STORAGE_PROVIDER: 'local'
      })
    ).toThrow(/MONGODB_URI/i);

    expect(() =>
      buildEnvironmentConfig({
        NODE_ENV: 'production',
        MONGODB_URI: 'mongodb://db.internal:27017/flowops',
        JWT_SECRET: 'A_Very_Strong_Random_Production_Secret_Key_987654',
        STORAGE_PROVIDER: 'local'
      })
    ).toThrow(/CLIENT_URL/i);

    expect(() =>
      buildEnvironmentConfig({
        NODE_ENV: 'production',
        MONGODB_URI: 'mongodb://db.internal:27017/flowops',
        CLIENT_URL: 'not-a-valid-url',
        JWT_SECRET: 'A_Very_Strong_Random_Production_Secret_Key_987654',
        STORAGE_PROVIDER: 'local'
      })
    ).toThrow(/CLIENT_URL/i);

    const weakSecret = 'short-secret';
    expect(() =>
      buildEnvironmentConfig({
        NODE_ENV: 'production',
        MONGODB_URI: 'mongodb://db.internal:27017/flowops',
        CLIENT_URL: 'https://app.flowops.example',
        JWT_SECRET: weakSecret,
        STORAGE_PROVIDER: 'local'
      })
    ).toThrow(/JWT_SECRET/i);

    // Must never echo secret value in thrown error
    try {
      buildEnvironmentConfig({
        NODE_ENV: 'production',
        MONGODB_URI: 'mongodb://db.internal:27017/flowops',
        CLIENT_URL: 'https://app.flowops.example',
        JWT_SECRET: weakSecret,
        STORAGE_PROVIDER: 'local'
      });
    } catch (err) {
      expect(err.message).not.toContain(weakSecret);
    }

    expect(() =>
      buildEnvironmentConfig({
        NODE_ENV: 'production',
        MONGODB_URI: 'mongodb://db.internal:27017/flowops',
        CLIENT_URL: 'https://app.flowops.example',
        JWT_SECRET: 'replace-with-a-long-random-secret-at-least-32-chars',
        STORAGE_PROVIDER: 'local'
      })
    ).toThrow(/JWT_SECRET/i);

    expect(() =>
      buildEnvironmentConfig({
        NODE_ENV: 'production',
        MONGODB_URI: 'mongodb://db.internal:27017/flowops',
        CLIENT_URL: 'https://app.flowops.example',
        JWT_SECRET: 'A_Very_Strong_Random_Production_Secret_Key_987654'
      })
    ).toThrow(/STORAGE_PROVIDER/i);
  });

  it('requires AWS_REGION and AWS_S3_BUCKET when STORAGE_PROVIDER=s3 in production', () => {
    expect(() =>
      buildEnvironmentConfig({
        NODE_ENV: 'production',
        MONGODB_URI: 'mongodb://db.internal:27017/flowops',
        CLIENT_URL: 'https://app.flowops.example',
        JWT_SECRET: 'A_Very_Strong_Random_Production_Secret_Key_987654',
        STORAGE_PROVIDER: 's3'
      })
    ).toThrow(/AWS_REGION/i);

    expect(() =>
      buildEnvironmentConfig({
        NODE_ENV: 'production',
        MONGODB_URI: 'mongodb://db.internal:27017/flowops',
        CLIENT_URL: 'https://app.flowops.example',
        JWT_SECRET: 'A_Very_Strong_Random_Production_Secret_Key_987654',
        STORAGE_PROVIDER: 's3',
        AWS_REGION: 'ap-south-1'
      })
    ).toThrow(/AWS_S3_BUCKET/i);

    const validProd = buildEnvironmentConfig({
      NODE_ENV: 'production',
      MONGODB_URI: 'mongodb://db.internal:27017/flowops',
      CLIENT_URL: 'https://app.flowops.example',
      JWT_SECRET: 'A_Very_Strong_Random_Production_Secret_Key_987654',
      STORAGE_PROVIDER: 's3',
      AWS_REGION: 'ap-south-1',
      AWS_S3_BUCKET: 'my-prod-private-bucket'
    });
    expect(validProd.isProduction).toBe(true);
    expect(validProd.storageProvider).toBe('s3');
    expect(validProd.aws.s3Bucket).toBe('my-prod-private-bucket');
  });

  it('blocks programmatic and CLI demo seeding/reset when NODE_ENV=production', async () => {
    process.env.NODE_ENV = 'production';
    expect(() => assertDemoSeedAllowed()).toThrow(/disabled when NODE_ENV=production/i);
    await expect(seedDemoData({ reset: false })).rejects.toThrow(/disabled when NODE_ENV=production/i);
    await expect(seedDemoData({ reset: true })).rejects.toThrow(/disabled when NODE_ENV=production/i);

    let cliFailed = false;
    let stderrOut = '';
    try {
      execFileSync(process.execPath, ['src/seed/seedDemo.js', '--reset'], {
        cwd: SERVER_ROOT,
        env: {
          ...process.env,
          NODE_ENV: 'production',
          MONGODB_URI: 'mongodb://127.0.0.1:27017/nonexistent_prod_guard_test',
          CLIENT_URL: 'https://app.flowops.example',
          JWT_SECRET: 'A_Very_Strong_Random_Production_Secret_Key_987654',
          STORAGE_PROVIDER: 'local'
        },
        stdio: 'pipe'
      });
    } catch (err) {
      cliFailed = true;
      stderrOut = String(err.stderr || err.stdout || '');
    }
    expect(cliFailed).toBe(true);
    expect(stderrOut).toMatch(/disabled when NODE_ENV=production/i);
  });
});
