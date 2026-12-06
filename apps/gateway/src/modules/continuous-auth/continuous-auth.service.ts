import { BadRequestException, Injectable, NotFoundException, ConflictException, UnauthorizedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, LessThanOrEqual, MoreThan, Repository } from 'typeorm';
import { KeystrokeService } from '../keystroke/keystroke.service';
import { ContinuousAuthSessionEntity } from '@entities/continuous-auth-session.entity';
import { UserEntity } from '@entities/user.entity';
import type {
  ContinuousAuthSession,
  ContinuousAuthConfig,
  VerificationResult,
  KeystrokeSequence,
} from '@keystroke-auth/shared';
import { v4 as uuidv4 } from 'uuid';

@Injectable()
export class ContinuousAuthService {
  private readonly openStatuses = ['active', 'challenged', 'suspended'] as const;
  private readonly pendingSamples = new Map<string, Promise<{
    session: ContinuousAuthSession;
    verification: VerificationResult;
    duplicate: boolean;
  }>>();

  private readonly defaultConfig: ContinuousAuthConfig = {
    verificationInterval: 30000,
    minSequencesForDecision: 3,
    riskThreshold: 0.7,
    challengeThreshold: 0.4,
    sessionTimeout: 30 * 60 * 1000,
    maxRiskBeforeLockout: 0.9,
  };

  constructor(
    @InjectRepository(ContinuousAuthSessionEntity)
    private sessionRepository: Repository<ContinuousAuthSessionEntity>,
    private keystrokeService: KeystrokeService,
  ) {}

  async startSession(
    userId: string,
    config?: Partial<ContinuousAuthConfig>,
  ): Promise<ContinuousAuthSession> {
    const mergedConfig = { ...this.defaultConfig, ...config };
    if (!Number.isInteger(mergedConfig.minSequencesForDecision) ||
        mergedConfig.minSequencesForDecision < 1 || mergedConfig.minSequencesForDecision > 50 ||
        !Number.isFinite(mergedConfig.sessionTimeout) || mergedConfig.sessionTimeout <= 0 ||
        !Number.isFinite(mergedConfig.riskThreshold) || mergedConfig.riskThreshold <= 0 ||
        !Number.isFinite(mergedConfig.maxRiskBeforeLockout) || mergedConfig.maxRiskBeforeLockout > 1 ||
        mergedConfig.riskThreshold > mergedConfig.maxRiskBeforeLockout) {
      throw new BadRequestException('Invalid continuous authentication settings');
    }
    return this.sessionRepository.manager.transaction(async manager => {
      const user = await manager.findOne(UserEntity, {
        where: { id: userId },
        select: { id: true, isActive: true },
        lock: { mode: 'pessimistic_write' },
      });
      if (!user?.isActive) throw new UnauthorizedException('User not found or inactive');

      await manager.update(ContinuousAuthSessionEntity,
        { userId, status: In(this.openStatuses) },
        { status: 'terminated', lastActivityAt: () => 'last_activity_at' },
      );
      const now = new Date();
      const session = manager.create(ContinuousAuthSessionEntity, {
        id: uuidv4(), userId, status: 'active', riskScore: 0,
        startedAt: now, lastActivityAt: now,
        config: mergedConfig, verificationHistory: [],
      });
      return this.mapSession(await manager.save(session));
    });
  }

  async getSession(sessionId: string, userId: string): Promise<ContinuousAuthSession | null> {
    const session = await this.sessionRepository.findOne({
      where: { id: sessionId, userId },
    });
    return session ? this.mapSession(await this.expireSessionIfIdle(session)) : null;
  }

  async getActiveSession(userId: string): Promise<ContinuousAuthSession | null> {
    const session = await this.sessionRepository.findOne({
      where: { userId, status: 'active' },
      order: { startedAt: 'DESC' },
    });
    if (!session) return null;
    const current = await this.expireSessionIfIdle(session);
    return current.status === 'active' ? this.mapSession(current) : null;
  }

  async getCurrentSession(userId: string): Promise<ContinuousAuthSession | null> {
    const session = await this.sessionRepository.findOne({
      where: { userId, status: In(this.openStatuses) },
      order: { startedAt: 'DESC' },
    });
    if (!session) return null;
    const current = await this.expireSessionIfIdle(session);
    return this.isOpen(current) ? this.mapSession(current) : null;
  }

  async stopSession(sessionId: string, userId: string): Promise<void> {
    if (typeof sessionId !== 'string' || !sessionId) throw new BadRequestException('Session ID is required');
    const updated = await this.sessionRepository.update(
      { id: sessionId, userId, status: In(this.openStatuses) },
      { status: 'terminated', lastActivityAt: () => 'last_activity_at' },
    );
    if (!updated.affected && !await this.sessionRepository.existsBy({ id: sessionId, userId })) {
      throw new NotFoundException('Session not found');
    }
  }

  async processKeystroke(
    sessionId: string,
    sequence: KeystrokeSequence,
    userId: string,
  ): Promise<{ session: ContinuousAuthSession; verification: VerificationResult; duplicate: boolean }> {
    if (typeof sessionId !== 'string' || !sessionId || typeof sequence?.sessionId !== 'string' || !sequence.sessionId) {
      throw new BadRequestException('Session and sequence IDs are required');
    }
    const key = JSON.stringify([userId, sessionId, sequence.sessionId]);
    const existing = this.pendingSamples.get(key);
    if (existing) return { ...await existing, duplicate: true };
    const pending = this.verifyAndStore(sessionId, sequence, userId);
    this.pendingSamples.set(key, pending);
    try {
      return await pending;
    } finally {
      this.pendingSamples.delete(key);
    }
  }

  private async verifyAndStore(sessionId: string, sequence: KeystrokeSequence, userId: string) {
    const stored = await this.sessionRepository.findOne({
      where: { id: sessionId, userId },
    });
    if (!stored) throw new NotFoundException('Session not found');
    const session = await this.expireSessionIfIdle(stored);
    const previous = session.verificationHistory?.find(item => item.sequenceId === sequence.sessionId);
    if (previous) return { session: this.mapSession(session), verification: previous, duplicate: true };
    if (session.status === 'expired') throw new ConflictException('Session expired');
    if (session.status !== 'active') throw new ConflictException('Session is no longer active');

    const authResponse = await this.keystrokeService.verifySequence(
      session.userId,
      sequence,
      'continuous',
    );

    const verification: VerificationResult = {
      timestamp: Date.now(),
      sequenceId: sequence.sessionId,
      score: authResponse.score,
      decision: authResponse.decision,
      riskContribution: this.calculateRiskContribution(authResponse.score, authResponse.decision),
    };

    return this.sessionRepository.manager.transaction(async manager => {
      const current = await manager.findOne(ContinuousAuthSessionEntity, {
        where: { id: sessionId, userId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!current) throw new NotFoundException('Session not found');
      const duplicate = current.verificationHistory?.find(item => item.sequenceId === sequence.sessionId);
      if (duplicate) return { session: this.mapSession(current), verification: duplicate, duplicate: true };
      if (current.status !== 'active') throw new ConflictException('Session is no longer active');

      const config = { ...this.defaultConfig, ...current.config };
      const riskWindow = config.minSequencesForDecision * 2;
      const history = [...(current.verificationHistory ?? []), verification].slice(-Math.max(50, riskWindow));
      current.riskScore = this.calculateRiskScore(history.slice(-riskWindow));
      if (history.length >= config.minSequencesForDecision) {
        if (current.riskScore >= config.maxRiskBeforeLockout) current.status = 'suspended';
        else if (current.riskScore >= config.riskThreshold) current.status = 'challenged';
      }
      current.verificationHistory = history;
      current.lastActivityAt = new Date();
      await manager.save(current);
      return { session: this.mapSession(current), verification, duplicate: false };
    });
  }

  async getSessionStatus(sessionId: string, userId: string): Promise<{ sessionId: string; status: ContinuousAuthSession['status']; riskScore: number } | null> {
    const session = await this.getSession(sessionId, userId);
    if (!session) return null;

    return {
      sessionId: session.id,
      status: session.status,
      riskScore: session.riskScore,
    };
  }

  private isOpen(session: ContinuousAuthSessionEntity): boolean {
    return session.status === 'active' || session.status === 'challenged' || session.status === 'suspended';
  }

  private async expireSessionIfIdle(session: ContinuousAuthSessionEntity): Promise<ContinuousAuthSessionEntity> {
    const timeout = session.config?.sessionTimeout ?? this.defaultConfig.sessionTimeout;
    const now = new Date();
    const cutoff = new Date(now.getTime() - timeout);
    const isFuture = session.lastActivityAt > now;
    if (!this.isOpen(session) || (!isFuture && session.lastActivityAt > cutoff)) return session;

    const updated = await this.sessionRepository.update(
      {
        id: session.id, status: session.status,
        lastActivityAt: isFuture ? MoreThan(now) : LessThanOrEqual(cutoff),
      },
      { status: 'expired', lastActivityAt: () => 'last_activity_at' },
    );
    if (updated.affected) {
      session.status = 'expired';
      return session;
    }
    return this.sessionRepository.findOneByOrFail({ id: session.id, userId: session.userId });
  }

  private calculateRiskContribution(score: number, decision: string): number {
    if (decision === 'accept') return Math.max(0, 0.3 - score * 0.3);
    if (decision === 'challenge') return 0.3;
    return 1;
  }

  private calculateRiskScore(history: VerificationResult[]): number {
    if (history.length === 0) return 0;

    const weights = history.map((_, i) => Math.pow(0.8, history.length - 1 - i));
    const totalWeight = weights.reduce((a, b) => a + b, 0);
    
    const weightedSum = history.reduce((sum, v, i) => sum + v.riskContribution * weights[i], 0);
    return Math.min(1, weightedSum / totalWeight);
  }

  private mapSession(session: ContinuousAuthSessionEntity): ContinuousAuthSession {
    return {
      id: session.id,
      userId: session.userId,
      startedAt: session.startedAt.getTime(),
      lastActivityAt: session.lastActivityAt.getTime(),
      status: session.status,
      riskScore: session.riskScore,
      recentSequences: [],
      verificationHistory: session.verificationHistory ?? [],
    };
  }
}
