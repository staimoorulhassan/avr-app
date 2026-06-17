import { Injectable } from '@nestjs/common';
import { parsePhoneNumberFromString } from 'libphonenumber-js';

export interface PhoneValidationResult {
  accepted: string[];
  rejected: Array<{ input: string; reason: string }>;
}

export interface RowValidationResult {
  accepted: Array<{ phone: string; [key: string]: string }>;
  rejected: Array<{ row: Record<string, string>; reason: string }>;
}

@Injectable()
export class PhoneValidatorService {
  validate(input: string): string | null {
    const parsed = parsePhoneNumberFromString(input);
    if (parsed?.isValid()) {
      return parsed.format('E.164');
    }
    return null;
  }

  validateBatch(inputs: string[]): PhoneValidationResult {
    const accepted: string[] = [];
    const rejected: Array<{ input: string; reason: string }> = [];
    for (const input of inputs) {
      const e164 = this.validate(input);
      if (e164) {
        accepted.push(e164);
      } else {
        rejected.push({
          input,
          reason: 'Invalid or non-dialable phone number',
        });
      }
    }
    return { accepted, rejected };
  }

  validateRows(
    rows: Array<Record<string, string>>,
    phoneColumn = 'phone',
  ): RowValidationResult {
    const accepted: Array<{ phone: string; [key: string]: string }> = [];
    const rejected: Array<{ row: Record<string, string>; reason: string }> = [];
    for (const row of rows) {
      const rawPhone = row[phoneColumn];
      if (!rawPhone) {
        rejected.push({ row, reason: `Missing '${phoneColumn}' column` });
        continue;
      }
      const e164 = this.validate(rawPhone);
      if (e164) {
        accepted.push({ ...row, phone: e164 });
      } else {
        rejected.push({ row, reason: `Invalid phone: ${rawPhone}` });
      }
    }
    return { accepted, rejected };
  }
}
