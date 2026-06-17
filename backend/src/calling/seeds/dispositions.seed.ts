import { DataSource } from 'typeorm';
import {
  Disposition,
  DispositionCategory,
} from '../entities/disposition.entity';

const DEFAULT_DISPOSITIONS: Omit<Disposition, 'organisationId'>[] = [
  {
    code: 'ANS_QUALIFIED',
    label: 'Answered — Qualified',
    category: DispositionCategory.ANSWERED,
    isTerminal: true,
    requiresCallback: false,
  },
  {
    code: 'ANS_NOT_QUALIFIED',
    label: 'Answered — Not Qualified',
    category: DispositionCategory.ANSWERED,
    isTerminal: true,
    requiresCallback: false,
  },
  {
    code: 'ANS_CALLBACK',
    label: 'Answered — Callback',
    category: DispositionCategory.ANSWERED,
    isTerminal: false,
    requiresCallback: true,
  },
  {
    code: 'ANS_OPT_OUT',
    label: 'DNC — Opted Out',
    category: DispositionCategory.COMPLIANCE,
    isTerminal: true,
    requiresCallback: false,
  },
  {
    code: 'NO_ANSWER',
    label: 'No Answer',
    category: DispositionCategory.NO_CONTACT,
    isTerminal: false,
    requiresCallback: false,
  },
  {
    code: 'BUSY',
    label: 'Busy',
    category: DispositionCategory.NO_CONTACT,
    isTerminal: false,
    requiresCallback: false,
  },
  {
    code: 'VOICEMAIL',
    label: 'Voicemail',
    category: DispositionCategory.NO_CONTACT,
    isTerminal: false,
    requiresCallback: false,
  },
  {
    code: 'SYS_ERROR',
    label: 'System Error',
    category: DispositionCategory.SYSTEM,
    isTerminal: false,
    requiresCallback: false,
  },
];

export async function seedDispositions(dataSource: DataSource): Promise<void> {
  const repo = dataSource.getRepository(Disposition);
  for (const d of DEFAULT_DISPOSITIONS) {
    const existing = await repo.findOne({ where: { code: d.code } });
    if (!existing) {
      await repo.save({ ...d, organisationId: null });
    }
  }
}
