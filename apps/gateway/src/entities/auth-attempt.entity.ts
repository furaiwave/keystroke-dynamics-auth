import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { UserEntity } from './user.entity';

@Entity('auth_attempts')
@Index(['userId', 'timestamp'])
export class AuthAttemptEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'user_id' })
  userId: string;

  @CreateDateColumn({ name: 'timestamp' })
  timestamp: Date;

  @Column()
  stage: string;

  @Column({ default: false })
  success: boolean;

  @Column({ type: 'double' })
  score: number;

  @Column()
  decision: string;

  @Column({ name: 'ip_address', nullable: true })
  ipAddress: string;

  @Column({ name: 'user_agent', nullable: true })
  userAgent: string;

  @Column({ name: 'anomaly_flags', type: 'json' })
  anomalyFlags: Record<string, any>[];

  @Column({ name: 'sequence_id', nullable: true })
  sequenceId: string;

  @ManyToOne(() => UserEntity, (user) => user.authAttempts)
  @JoinColumn({ name: 'user_id', referencedColumnName: 'id' })
  user: UserEntity;
}