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
import type { KeystrokeSequence } from '@keystroke-auth/shared';
import { UserEntity } from './user.entity';

export type EnrollmentStatus = 'in_progress' | 'completed' | 'failed' | 'cancelled';

@Entity('enrollment_sessions')
@Index(['userId', 'status'])
export class EnrollmentSessionEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'user_id' })
  userId: string;

  @Column({ name: 'current_step', default: 0 })
  currentStep: number;

  @Column({ name: 'total_steps', default: 10 })
  totalSteps: number;

  @Column({ default: 'in_progress' })
  status: EnrollmentStatus;

  @Column({ type: 'json', name: 'completed_sequences' })
  completedSequences: KeystrokeSequence[];

  @Column({ name: 'profile_id', type: 'varchar', nullable: true })
  profileId: string | null;

  @CreateDateColumn({ name: 'started_at' })
  startedAt: Date;

  @UpdateDateColumn({ name: 'completed_at', type: 'datetime', nullable: true })
  completedAt: Date | null;

  @ManyToOne(() => UserEntity, (user) => user.enrollmentSessions)
  @JoinColumn({ name: 'user_id', referencedColumnName: 'id' })
  user: UserEntity;
}
