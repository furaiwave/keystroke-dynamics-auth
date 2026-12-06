import {
  Entity,
  PrimaryColumn,
  Column,
  UpdateDateColumn,
} from 'typeorm';

@Entity('system_settings')
export class SystemSettingsEntity {
  @PrimaryColumn({ default: 'global' })
  id: string;

  @Column({ type: 'json' })
  settings: Record<string, any>;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}