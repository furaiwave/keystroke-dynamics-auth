import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { UserEntity } from './user.entity';
import type { ContinuousAuthConfig, VerificationResult } from '@keystroke-auth/shared';

export type ContinuousAuthStatus = 'active' | 'suspended' | 'terminated' | 'expired' | 'challenged';

@Entity('continuous_auth_sessions')
@Index(['userId', 'status'])
export class ContinuousAuthSessionEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'user_id' })
  userId: string;

  @CreateDateColumn({ name: 'started_at' })
  startedAt: Date;

  @UpdateDateColumn({ name: 'last_activity_at' })
  lastActivityAt: Date;

  @Column({ default: 'active' })
  status: ContinuousAuthStatus;

  @Column({ name: 'risk_score', type: 'double', default: 0 })
  riskScore: number;

  @Column({ type: 'json', nullable: true })
  config: ContinuousAuthConfig | null;

  @Column({ type: 'json', name: 'verification_history' })
  verificationHistory: VerificationResult[];

  @ManyToOne(() => UserEntity, (user) => user.continuousSessions)
  @JoinColumn({ name: 'user_id', referencedColumnName: 'id' })
  user: UserEntity;
}
