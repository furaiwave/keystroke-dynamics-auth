import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  OneToOne,
  JoinColumn,
} from 'typeorm';
import { UserEntity } from './user.entity';

@Entity('keystroke_profiles')
export class KeystrokeProfileEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'user_id', unique: true })
  userId: string;

  @Column({ default: 1 })
  version: number;

  @Column({ type: 'json', name: 'profile_data' })
  profileData: Record<string, any>;

  @Column({ name: 'quality_score', type: 'double', default: 0 })
  qualityScore: number;

  @Column({ name: 'sample_count', default: 0 })
  sampleCount: number;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  @OneToOne(() => UserEntity, (user) => user.keystrokeProfile)
  @JoinColumn({ name: 'user_id', referencedColumnName: 'id' })
  user: UserEntity;
}