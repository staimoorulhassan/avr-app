import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity()
export class Trunk {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ unique: true })
  name: string;

  @Column()
  password: string;

  @Column({ default: 'udp' })
  transport: 'udp' | 'tcp' | 'tls' | 'wss';

  @Column({ default: 'ulaw,alaw' })
  codecs: string;

  @Column({ nullable: true })
  sip_server?: string;

  @Column({ nullable: true })
  username?: string;

  @Column({ nullable: true })
  caller_id_number?: string;

  @Column({ nullable: true })
  caller_id_name?: string;

  @Column({ default: 'peer' })
  trunk_type: 'peer' | 'registration';
}
