import { Entity, PrimaryColumn, Column } from 'typeorm';

export enum DispositionCategory {
  ANSWERED = 'answered',
  NO_CONTACT = 'no-contact',
  SYSTEM = 'system',
  COMPLIANCE = 'compliance',
}

@Entity('dispositions')
export class Disposition {
  @PrimaryColumn({ type: 'varchar', length: 50 })
  code: string;

  @Column({ type: 'varchar', length: 200 })
  label: string;

  @Column({ type: 'varchar' })
  category: DispositionCategory;

  @Column({ type: 'boolean' })
  isTerminal: boolean;

  @Column({ type: 'boolean' })
  requiresCallback: boolean;

  @Column({ type: 'uuid', nullable: true })
  organisationId: string | null;
}
