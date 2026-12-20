import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  HeadObjectCommand
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import ApiError from '../../../utils/ApiError.js';

export class S3StorageProvider {
  constructor({ region, bucket, accessKeyId, secretAccessKey, presignExpiresSeconds = 90, client = null }) {
    if (!bucket) {
      throw new ApiError(500, 'AWS_S3_BUCKET is required when STORAGE_PROVIDER=s3');
    }
    if (!region && !client) {
      throw new ApiError(500, 'AWS_REGION is required when STORAGE_PROVIDER=s3');
    }

    this.name = 's3';
    this.bucket = bucket;
    this.presignExpiresSeconds = Math.min(Math.max(Number(presignExpiresSeconds) || 90, 60), 120);

    if (client) {
      this.client = client;
    } else {
      const clientConfig = { region };
      // Rely on the default AWS SDK credential provider chain (IAM role / profile / env) unless explicit credentials are configured.
      if (accessKeyId && secretAccessKey) {
        clientConfig.credentials = { accessKeyId, secretAccessKey };
      }
      this.client = new S3Client(clientConfig);
    }
  }

  async upload({ objectKey, buffer, contentType, metadata = {} }) {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: objectKey,
        Body: buffer,
        ContentType: contentType,
        ServerSideEncryption: 'AES256',
        Metadata: metadata
      })
    );

    return {
      storageProvider: 's3',
      bucket: this.bucket,
      objectKey,
      fileSize: buffer.length
    };
  }

  async download({ objectKey }) {
    try {
      const response = await this.client.send(
        new GetObjectCommand({
          Bucket: this.bucket,
          Key: objectKey
        })
      );

      const chunks = [];
      for await (const chunk of response.Body) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      const buffer = Buffer.concat(chunks);
      return {
        buffer,
        contentType: response.ContentType,
        fileSize: buffer.length
      };
    } catch (err) {
      if (err?.name === 'NoSuchKey' || err?.$metadata?.httpStatusCode === 404) {
        throw new ApiError(404, 'Attachment object not found in S3');
      }
      throw err;
    }
  }

  async getSignedDownloadUrl({ objectKey, originalFilename, contentType, expiresInSeconds }) {
    const ttl = Math.min(
      Math.max(Number(expiresInSeconds || this.presignExpiresSeconds) || 90, 60),
      120
    );
    const safeFilename = String(originalFilename || 'attachment')
      .replace(/[^a-zA-Z0-9._-]/g, '_');

    const command = new GetObjectCommand({
      Bucket: this.bucket,
      Key: objectKey,
      ResponseContentDisposition: `inline; filename="${safeFilename}"`,
      ...(contentType ? { ResponseContentType: contentType } : {})
    });

    const url = await getSignedUrl(this.client, command, { expiresIn: ttl });
    return { url, expiresInSeconds: ttl };
  }

  async delete({ objectKey }) {
    await this.client.send(
      new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: objectKey
      })
    );
  }

  async headObject({ objectKey }) {
    try {
      const head = await this.client.send(
        new HeadObjectCommand({
          Bucket: this.bucket,
          Key: objectKey
        })
      );
      return {
        exists: true,
        fileSize: Number(head.ContentLength || 0),
        contentType: head.ContentType || null,
        checksum: head.Metadata?.sha256 || null,
        etag: head.ETag ? String(head.ETag).replace(/"/g, '') : null,
        serverSideEncryption: head.ServerSideEncryption || null
      };
    } catch (err) {
      if (err?.name === 'NotFound' || err?.$metadata?.httpStatusCode === 404) {
        return null;
      }
      throw err;
    }
  }

  async exists({ objectKey }) {
    const head = await this.headObject({ objectKey });
    return Boolean(head?.exists);
  }
}

export default S3StorageProvider;
