import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  PutBucketLifecycleConfigurationCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

@Injectable()
export class S3Service implements OnModuleInit {
  private readonly logger = new Logger(S3Service.name);
  private client: S3Client;
  private bucket: string;

  constructor(private readonly config: ConfigService) {}

  onModuleInit(): void {
    const endpoint = this.config.get<string>('MINIO_ENDPOINT');
    const port = this.config.get<string>('MINIO_PORT') ?? '9000';
    const useSSL = this.config.get<string>('MINIO_USE_SSL') === 'true';

    this.bucket = this.config.get<string>('MINIO_BUCKET') ?? 'acs-recordings';

    this.client = new S3Client({
      endpoint: endpoint
        ? `${useSSL ? 'https' : 'http'}://${endpoint}:${port}`
        : undefined,
      region: this.config.get<string>('AWS_REGION') ?? 'us-east-1',
      credentials: {
        accessKeyId: this.config.get<string>('MINIO_ACCESS_KEY') ?? '',
        secretAccessKey: this.config.get<string>('MINIO_SECRET_KEY') ?? '',
      },
      forcePathStyle: Boolean(endpoint),
    });
  }

  async uploadRecording(buffer: Buffer, key: string): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: buffer,
        ContentType: 'audio/wav',
      }),
    );
    this.logger.log(`Uploaded recording: ${key}`);
  }

  async getPresignedUrl(key: string, ttlSeconds = 900): Promise<string> {
    return getSignedUrl(
      this.client,
      new GetObjectCommand({ Bucket: this.bucket, Key: key }),
      { expiresIn: ttlSeconds },
    );
  }

  async configureLifecyclePolicy(): Promise<void> {
    await this.client.send(
      new PutBucketLifecycleConfigurationCommand({
        Bucket: this.bucket,
        LifecycleConfiguration: {
          Rules: [
            {
              ID: 'acs-recordings-lifecycle',
              Status: 'Enabled',
              Filter: { Prefix: '' },
              Transitions: [
                {
                  Days: 365,
                  StorageClass: 'GLACIER',
                },
              ],
              Expiration: {
                Days: 1461, // 4 years + 1 day
              },
            },
          ],
        },
      }),
    );
    this.logger.log(
      'S3 lifecycle policy configured: Glacier@1yr, delete@4yr+1d',
    );
  }
}
