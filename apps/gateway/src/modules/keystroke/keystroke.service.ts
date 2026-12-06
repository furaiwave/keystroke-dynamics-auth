import { BadRequestException, ConflictException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { ProcessorService } from '../processor/processor.service';
import { KeystrokeProfileEntity } from '@entities/keystroke-profile.entity';
import { EnrollmentSessionEntity } from '@entities/enrollment-session.entity';
import { AuthAttemptEntity } from '@entities/auth-attempt.entity';
import { ContinuousAuthSessionEntity } from '@entities/continuous-auth-session.entity';
import { UserEntity } from '@entities/user.entity';
import type {
  KeystrokeSequence,
  KeystrokeProfile,
  AuthResponse,
  AuthDetails,
  AnomalyFlag,
  VerificationDecision,
  AuthStage,
  EnrollmentSession,
  EnrollmentStep,
} from '@keystroke-auth/shared';
import { v4 as uuidv4 } from 'uuid';

@Injectable()
export class KeystrokeService {
  constructor(
    @InjectRepository(KeystrokeProfileEntity)
    private profileRepository: Repository<KeystrokeProfileEntity>,
    @InjectRepository(EnrollmentSessionEntity)
    private enrollmentRepository: Repository<EnrollmentSessionEntity>,
    @InjectRepository(AuthAttemptEntity)
    private authAttemptRepository: Repository<AuthAttemptEntity>,
    private processor: ProcessorService,
  ) {}

  private readonly enrollmentSteps: EnrollmentStep[] = [
    { step: 1, totalSteps: 10, challengeText: 'the quick brown fox jumps over the lazy dog', instruction: 'Type the text naturally', minQuality: 0.3 },
    { step: 2, totalSteps: 10, challengeText: 'pack my box with five dozen liquor jugs', instruction: 'Maintain your normal typing rhythm', minQuality: 0.35 },
    { step: 3, totalSteps: 10, challengeText: 'how vexingly quick daft zebras jump', instruction: 'Focus on consistency', minQuality: 0.4 },
    { step: 4, totalSteps: 10, challengeText: 'bright vixens jump; dozy fowl quack', instruction: 'Keep steady pace', minQuality: 0.45 },
    { step: 5, totalSteps: 10, challengeText: 'quick wafting zephyrs vex bold jim', instruction: 'Natural typing speed', minQuality: 0.5 },
    { step: 6, totalSteps: 10, challengeText: 'the five boxing wizards jump quickly', instruction: 'Don\'t rush or slow down', minQuality: 0.5 },
    { step: 7, totalSteps: 10, challengeText: 'jaded zombies acted quaintly but kept driving their oxen forward', instruction: 'Longer text, stay consistent', minQuality: 0.55 },
    { step: 8, totalSteps: 10, challengeText: 'my girl wove six dozen plaid jackets before she quit', instruction: 'Almost there', minQuality: 0.55 },
    { step: 9, totalSteps: 10, challengeText: 'sixty zippers were quickly picked from the woven jute bag', instruction: 'Final stretch', minQuality: 0.6 },
    { step: 10, totalSteps: 10, challengeText: 'a quick movement of the enemy will jeopardize six gunboats', instruction: 'Last one - type carefully', minQuality: 0.6 },
  ];

  // ============================================
  // Enrollment
  // ============================================

  async startEnrollment(userId: string): Promise<EnrollmentSession> {
    return this.enrollmentRepository.manager.transaction(async manager => {
      const user = await manager.findOne(UserEntity, {
        where: { id: userId },
        select: { id: true, isActive: true },
        lock: { mode: 'pessimistic_write' },
      });
      if (!user?.isActive) throw new UnauthorizedException('User not found or inactive');
      if (await manager.existsBy(KeystrokeProfileEntity, { userId })) {
        throw new ConflictException('User already has a keystroke profile');
      }
      const existingSession = await manager.findOne(EnrollmentSessionEntity, {
        where: { userId, status: 'in_progress' },
        order: { startedAt: 'DESC' },
      });
      if (existingSession) return this.mapEnrollmentSession(existingSession);
      const session = manager.create(EnrollmentSessionEntity, {
        userId, currentStep: 0, totalSteps: this.enrollmentSteps.length,
        completedSequences: [], status: 'in_progress', startedAt: new Date(),
      });
      return this.mapEnrollmentSession(await manager.save(session));
    });
  }

  async getEnrollmentSession(userId: string): Promise<EnrollmentSession | null> {
    const session = await this.enrollmentRepository.findOne({
      where: { userId, status: 'in_progress' },
      order: { startedAt: 'DESC' },
    });

    return session ? this.mapEnrollmentSession(session) : null;
  }

  async submitEnrollmentSequence(
    userId: string,
    sequence: KeystrokeSequence,
  ): Promise<{ session: EnrollmentSession; stepResult: { success: boolean; quality: number; nextStep?: EnrollmentStep } }> {
    const session = await this.enrollmentRepository.findOne({
      where: { userId, status: 'in_progress' },
      order: { startedAt: 'DESC' },
    });

    if (!session) {
      throw new ConflictException('No active enrollment session');
    }

    const currentStep = this.enrollmentSteps[session.currentStep];
    if (!currentStep) throw new ConflictException('Enrollment step is unavailable');
    if (typeof sequence?.typedText !== 'string') throw new BadRequestException('Typed text is required');
    if (sequence.typedText !== currentStep.challengeText) {
      return { session: this.mapEnrollmentSession(session), stepResult: { success: false, quality: 0 } };
    }

    const analysis = await this.processor.analyzeSequence(sequence);
    const quality = this.calculateSequenceQuality(analysis);
    if (quality < currentStep.minQuality) {
      return { session: this.mapEnrollmentSession(session), stepResult: { success: false, quality } };
    }

    // Update session
    const completedSequences = [...session.completedSequences, sequence];
    const nextStepIndex = session.currentStep + 1;

    const complete = nextStepIndex === this.enrollmentSteps.length;
    const enrollment = complete ? await this.processor.enrollUser(userId, completedSequences) : null;

    await this.enrollmentRepository.manager.transaction(async (manager) => {
      const updated = await manager.update(EnrollmentSessionEntity,
        { id: session.id, currentStep: session.currentStep, status: 'in_progress' },
        {
          currentStep: nextStepIndex,
          completedSequences,
          status: complete ? 'completed' : 'in_progress',
          completedAt: complete ? new Date() : null,
        },
      );
      if (!updated.affected) throw new ConflictException('Enrollment step has changed. Reload the session.');

      if (enrollment) {
        const profile = manager.create(KeystrokeProfileEntity, {
          userId,
          version: enrollment.profile.version,
          profileData: enrollment.profile,
          qualityScore: enrollment.qualityScore,
          sampleCount: enrollment.profile.sampleCount,
        });
        await manager.save(profile);
        await manager.update(EnrollmentSessionEntity, session.id, { profileId: profile.id });
        session.profileId = profile.id;
      }
    });

    session.currentStep = nextStepIndex;
    session.completedSequences = completedSequences;
    session.status = complete ? 'completed' : 'in_progress';

    const nextStep = nextStepIndex < this.enrollmentSteps.length ? this.enrollmentSteps[nextStepIndex] : undefined;

    return {
      session: this.mapEnrollmentSession(session),
      stepResult: {
        success: true,
        quality,
        nextStep,
      },
    };
  }

  async cancelEnrollment(userId: string): Promise<void> {
    await this.enrollmentRepository.update(
      { userId, status: 'in_progress' },
      { status: 'cancelled' },
    );
  }

  // ============================================
  // Verification
  // ============================================

  async verifySequence(
    userId: string,
    sequence: KeystrokeSequence,
    stage: AuthStage = 'verification',
    challengeText?: string,
  ): Promise<AuthResponse> {
    if (challengeText && sequence.typedText !== challengeText) {
      throw new BadRequestException('Typed text does not match the challenge');
    }

    // Get user profile
    const profileRecord = await this.profileRepository.findOne({
      where: { userId },
    });

    if (!profileRecord) {
      return this.createAuthResponse({
        success: false,
        userId,
        stage,
        score: 0,
        threshold: 0.75,
        decision: 'reject',
        details: {
          holdTimeScore: 0,
          flightTimeScore: 0,
          pressPressScore: 0,
          releaseReleaseScore: 0,
          overallSimilarity: 0,
          anomalyFlags: [{
            type: 'insufficient_data',
            severity: 'high',
            description: 'No keystroke profile found for user',
          }],
          comparedSamples: 0,
        },
      });
    }

    const profile = profileRecord.profileData as unknown as KeystrokeProfile;
    const threshold = this.getThresholdForStage(stage, profile);

    // Verify with processor
    const result = await this.processor.verifySequence(userId, sequence, profile, threshold);

    // Record auth attempt
    await this.recordAuthAttempt({
      userId,
      stage,
      sequenceId: sequence.sessionId,
      success: result.decision === 'accept',
      score: result.score,
      decision: result.decision,
      anomalyFlags: result.details.anomalyFlags,
    });

    // If verification successful and profile quality allows, update profile adaptively
    if (result.decision === 'accept' && profile.statistics.consistency > 0.7) {
      await this.maybeUpdateProfile(userId, sequence, profile);
    }

    return this.createAuthResponse({
      success: result.decision === 'accept',
      userId,
      stage,
      score: result.score,
      threshold,
      decision: result.decision,
      details: result.details,
      sessionToken: result.decision === 'accept' ? uuidv4() : undefined,
      expiresAt: result.decision === 'accept' ? Date.now() + 24 * 60 * 60 * 1000 : undefined,
    });
  }

  // ============================================
  // Profile Management
  // ============================================

  async getProfile(userId: string): Promise<KeystrokeProfile | null> {
    const record = await this.profileRepository.findOne({
      where: { userId },
    });
    if (!record) return null;
    return { ...record.profileData, qualityScore: record.qualityScore } as KeystrokeProfile;
  }

  async deleteProfile(userId: string): Promise<void> {
    await this.profileRepository.manager.transaction(async manager => {
      await manager.delete(EnrollmentSessionEntity, { userId });
      await manager.delete(KeystrokeProfileEntity, { userId });
      await manager.update(ContinuousAuthSessionEntity,
        { userId, status: In(['active', 'suspended', 'challenged']) },
        { status: 'terminated', lastActivityAt: () => 'last_activity_at' },
      );
    });
  }

  // ============================================
  // Helper Methods
  // ============================================

  private calculateSequenceQuality(analysis: any): number {
    if (!analysis.timings || analysis.timings.length === 0) return 0;
    if (analysis.anomalies?.some((a: any) => a.severity === 'high')) return 0.2;
    return Math.min(1, analysis.statistics?.rhythmConsistency ?? 0);
  }

  private getThresholdForStage(stage: AuthStage, profile: KeystrokeProfile): number {
    const baseThreshold = 0.75;
    const qualityBonus = profile.statistics.consistency * 0.1;
    
    switch (stage) {
      case 'enrollment':
        return 0.6;
      case 'verification':
        return baseThreshold - qualityBonus;
      case 'continuous':
        return baseThreshold - qualityBonus - 0.05;
      case 're-enrollment':
        return 0.7;
      default:
        return baseThreshold;
    }
  }

  private async maybeUpdateProfile(
    userId: string,
    sequence: KeystrokeSequence,
    currentProfile: KeystrokeProfile,
  ): Promise<void> {
    try {
      const result = await this.processor.updateProfile(userId, [sequence], currentProfile);
      
      if (result.changed) {
        await this.profileRepository.update(
          { userId, version: currentProfile.version },
          {
            version: result.profile.version,
            profileData: result.profile as any,
            qualityScore: result.qualityScore,
            sampleCount: result.profile.sampleCount,
          },
        );
      }
    } catch (error) {
      console.error('Failed to update profile adaptively:', error);
    }
  }

  private async recordAuthAttempt(data: {
    userId: string;
    stage: AuthStage;
    sequenceId: string;
    success: boolean;
    score: number;
    decision: VerificationDecision;
    anomalyFlags: AnomalyFlag[];
  }): Promise<void> {
    const attempt = this.authAttemptRepository.create({
      userId: data.userId,
      timestamp: new Date(),
      stage: data.stage,
      sequenceId: data.sequenceId,
      success: data.success,
      score: data.score,
      decision: data.decision,
      anomalyFlags: data.anomalyFlags as any,
    });
    await this.authAttemptRepository.save(attempt);
  }

  private createAuthResponse(data: Partial<AuthResponse> & { success: boolean; userId: string; stage: AuthStage; score: number; threshold: number; decision: VerificationDecision }): AuthResponse {
    return {
      success: data.success,
      userId: data.userId,
      stage: data.stage,
      score: data.score,
      threshold: data.threshold,
      decision: data.decision,
      details: data.details || {
        holdTimeScore: 0,
        flightTimeScore: 0,
        pressPressScore: 0,
        releaseReleaseScore: 0,
        overallSimilarity: data.score,
        anomalyFlags: [],
        comparedSamples: 0,
      },
      sessionToken: data.sessionToken,
      expiresAt: data.expiresAt,
    };
  }

  private mapEnrollmentSession(session: EnrollmentSessionEntity): EnrollmentSession {
    return {
      id: session.id,
      userId: session.userId,
      currentStep: session.currentStep,
      totalSteps: session.totalSteps,
      completedSequences: session.completedSequences,
      startedAt: session.startedAt.getTime(),
      status: session.status,
    };
  }

  // Get challenge text for a step
  getChallengeText(step: number): string {
    const exercise = this.enrollmentSteps.find(item => item.step === step);
    if (!exercise) throw new NotFoundException('Enrollment step not found');
    return exercise.challengeText;
  }

  getEnrollmentSteps(): EnrollmentStep[] {
    return this.enrollmentSteps;
  }
}
