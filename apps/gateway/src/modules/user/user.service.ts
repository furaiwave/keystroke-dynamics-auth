import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { UserEntity } from '@entities/user.entity';
import { AuthAttemptEntity } from '@entities/auth-attempt.entity';
import { KeystrokeProfileEntity } from '@entities/keystroke-profile.entity';
import { ContinuousAuthSessionEntity } from '@entities/continuous-auth-session.entity';
import type { UserSettings } from '@keystroke-auth/shared';

@Injectable()
export class UserService {
  constructor(
    @InjectRepository(UserEntity)
    private userRepository: Repository<UserEntity>,
    @InjectRepository(AuthAttemptEntity)
    private authAttemptRepository: Repository<AuthAttemptEntity>,
    @InjectRepository(KeystrokeProfileEntity)
    private profileRepository: Repository<KeystrokeProfileEntity>,
  ) {}

  async getProfile(userId: string) {
    const user = await this.userRepository.findOne({
      where: { id: userId },
      relations: ['keystrokeProfile'],
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    const { id, username, email, createdAt, updatedAt, isActive, lastLoginAt, keystrokeProfile } = user;
    return {
      id, username, email, createdAt, updatedAt, isActive, lastLoginAt,
      keystrokeProfile: keystrokeProfile ? {
        id: keystrokeProfile.id,
        version: keystrokeProfile.version,
        qualityScore: keystrokeProfile.qualityScore,
        sampleCount: keystrokeProfile.sampleCount,
        createdAt: keystrokeProfile.createdAt,
        updatedAt: keystrokeProfile.updatedAt,
      } : null,
    };
  }

  async updateSettings(userId: string, settings: Partial<UserSettings>) {
    const defaultSettings: UserSettings = {
      authenticationMode: 'keystroke+password',
      sensitivity: 'medium',
      requireReenrollment: false,
      maxFailedAttempts: 5,
    };

    return { ...defaultSettings, ...settings };
  }

  async getAuthHistory(userId: string, page = 1, limit = 20) {
    if (!Number.isSafeInteger(page) || page < 1 || !Number.isInteger(limit) ||
        limit < 1 || limit > 100 || !Number.isSafeInteger((page - 1) * limit)) {
      throw new BadRequestException('Invalid history pagination');
    }
    const [attempts, total] = await Promise.all([
      this.authAttemptRepository.find({
        where: { userId },
        order: { timestamp: 'DESC', id: 'DESC' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.authAttemptRepository.count({ where: { userId } }),
    ]);

    return {
      items: attempts,
      total,
      page,
      pageSize: limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async getStats(userId: string) {
    const [totalAttempts, successfulAttempts, profile] = await Promise.all([
      this.authAttemptRepository.count({ where: { userId } }),
      this.authAttemptRepository.count({ where: { userId, success: true } }),
      this.profileRepository.findOne({ where: { userId } }),
    ]);

    const recentAttempts = await this.authAttemptRepository.find({
      where: { userId },
      order: { timestamp: 'DESC' },
      take: 100,
    });

    const avgScore = recentAttempts.length > 0
      ? recentAttempts.reduce((sum: number, a: AuthAttemptEntity) => sum + a.score, 0) / recentAttempts.length
      : 0;

    return {
      totalAttempts,
      successfulAttempts,
      successRate: totalAttempts > 0 ? successfulAttempts / totalAttempts : 0,
      avgScore,
      profile: profile ? {
        qualityScore: profile.qualityScore,
        sampleCount: profile.sampleCount,
        version: profile.version,
      } : null,
    };
  }

  async deactivateAccount(userId: string): Promise<void> {
    await this.userRepository.manager.transaction(async manager => {
      await manager.update(UserEntity, userId, { isActive: false });
      await manager.update(ContinuousAuthSessionEntity,
        { userId, status: In(['active', 'suspended', 'challenged']) },
        { status: 'terminated', lastActivityAt: () => 'last_activity_at' },
      );
    });
  }
}
