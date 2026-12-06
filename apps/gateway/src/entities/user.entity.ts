import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  OneToOne,
  OneToMany,
} from 'typeorm';
import { KeystrokeProfileEntity } from './keystroke-profile.entity';
import { AuthAttemptEntity } from './auth-attempt.entity';
import { ContinuousAuthSessionEntity } from './continuous-auth-session.entity';
import { EnrollmentSessionEntity } from './enrollment-session.entity';

@Entity('users')
export class UserEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ unique: true })
  email: string;

  @Column({ unique: true })
  username: string;

  @Column({ name: 'password_hash' })
  passwordHash: string;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  @Column({ name: 'is_active', default: true })
  isActive: boolean;

  @Column({ name: 'last_login_at', nullable: true })
  lastLoginAt: Date;

  @OneToOne(() => KeystrokeProfileEntity, (profile) => profile.user, { cascade: true })
  keystrokeProfile: KeystrokeProfileEntity;

  @OneToMany(() => AuthAttemptEntity, (attempt) => attempt.user)
  authAttempts: AuthAttemptEntity[];

  @OneToMany(() => ContinuousAuthSessionEntity, (session) => session.user)
  continuousSessions: ContinuousAuthSessionEntity[];

  @OneToMany(() => EnrollmentSessionEntity, (session) => session.user)
  enrollmentSessions: EnrollmentSessionEntity[];
}
