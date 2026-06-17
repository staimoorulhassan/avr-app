import {
  EntitySubscriberInterface,
  EventSubscriber,
  InsertEvent,
} from 'typeorm';
import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';
import { ConfigService } from '@nestjs/config';
import { Injectable } from '@nestjs/common';
import { Lead } from '../entities/lead.entity';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;
const PII_COLUMNS: (keyof Lead)[] = ['firstName', 'lastName', 'email'];

function getKey(config: ConfigService): Buffer {
  const raw = config.get<string>('APP_ENCRYPTION_KEY') ?? '';
  if (!raw) return Buffer.alloc(32); // dev-only no-op
  return Buffer.from(raw, 'hex').subarray(0, 32);
}

function encrypt(plaintext: string, key: Buffer): string {
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();
  return Buffer.concat([iv, authTag, encrypted]).toString('base64');
}

function decrypt(ciphertext: string, key: Buffer): string {
  const data = Buffer.from(ciphertext, 'base64');
  const iv = data.subarray(0, IV_LENGTH);
  const authTag = data.subarray(IV_LENGTH, IV_LENGTH + AUTH_TAG_LENGTH);
  const encrypted = data.subarray(IV_LENGTH + AUTH_TAG_LENGTH);
  const decipher = createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);
  return decipher.update(encrypted) + decipher.final('utf8');
}

@Injectable()
@EventSubscriber()
export class PiiEncryptionSubscriber implements EntitySubscriberInterface<Lead> {
  constructor(private readonly config: ConfigService) {}

  listenTo(): typeof Lead {
    return Lead;
  }

  beforeInsert(event: InsertEvent<Lead>): void {
    const key = getKey(this.config);
    for (const col of PII_COLUMNS) {
      const val = event.entity[col] as string | null;
      if (val) {
        (event.entity as unknown as Record<string, unknown>)[col as string] =
          encrypt(val, key);
      }
    }
  }

  afterLoad(entity: Lead): void {
    const key = getKey(this.config);
    for (const col of PII_COLUMNS) {
      const val = entity[col] as string | null;
      if (val) {
        try {
          (entity as unknown as Record<string, unknown>)[col as string] =
            decrypt(val, key);
        } catch {
          // Value may not be encrypted yet (migration scenario); leave as-is
        }
      }
    }
  }
}
