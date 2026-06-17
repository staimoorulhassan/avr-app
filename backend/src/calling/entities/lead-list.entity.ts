import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
} from 'typeorm';

@Entity('lead_lists')
export class LeadList {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 200 })
  name: string;

  @CreateDateColumn({ type: 'timestamptz' })
  importedAt: Date;

  @Column({ type: 'int' })
  totalRows: number;

  @Column({ type: 'int' })
  acceptedRows: number;

  @Column({ type: 'int' })
  rejectedRows: number;

  @Column({ type: 'int' })
  duplicateRows: number;

  @Column({ type: 'uuid' })
  organisationId: string;

  @Column({ type: 'uuid', nullable: true })
  importedBy: string | null;
}
