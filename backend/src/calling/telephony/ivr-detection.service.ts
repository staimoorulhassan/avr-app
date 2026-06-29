import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export interface IvrDetectionResult {
  isIvr: boolean;
  matchedPhrase: string | null;
}

// Default IVR patterns (Constitution Principle III / plan.md v2 AD-3)
const DEFAULT_IVR_PATTERNS: RegExp[] = [
  /press \d+/i,
  /para español/i,
  /if you know your party/i,
  /please hold/i,
  /your call is important/i,
  /all (our )?agents are/i,
  /dial \d+ (for|to)/i,
  /enter your/i,
  /leave a message/i,
];

@Injectable()
export class IvrDetectionService {
  private readonly patterns: RegExp[];

  constructor(private readonly config: ConfigService) {
    const override = this.config.get<string>('IVR_KEYWORD_LIST');
    if (override?.trim()) {
      // Env override: comma-separated literal keyword phrases (case-insensitive)
      this.patterns = override
        .split(',')
        .map((kw) => kw.trim())
        .filter((kw) => kw.length > 0)
        .map((kw) => new RegExp(kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'));
    } else {
      this.patterns = DEFAULT_IVR_PATTERNS;
    }
  }

  detect(transcript: string): IvrDetectionResult {
    for (const pattern of this.patterns) {
      const match = transcript.match(pattern);
      if (match) {
        return { isIvr: true, matchedPhrase: match[0] };
      }
    }
    return { isIvr: false, matchedPhrase: null };
  }
}
