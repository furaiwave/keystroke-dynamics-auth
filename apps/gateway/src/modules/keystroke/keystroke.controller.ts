import { Controller, Post, Get, Body, Param, UseGuards, HttpCode, HttpStatus, ParseIntPipe } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiParam } from '@nestjs/swagger';
import { KeystrokeService } from './keystroke.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { KeystrokeSequence, AuthStage, EnrollmentSession, EnrollmentStep } from '@keystroke-auth/shared';

@ApiTags('Keystroke Authentication')
@Controller('keystroke')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class KeystrokeController {
  constructor(private keystrokeService: KeystrokeService) {}

  // ============================================
  // Enrollment
  // ============================================

  @Post('enrollment/start')
  @ApiOperation({ summary: 'Start new enrollment session' })
  async startEnrollment(@CurrentUser('sub') userId: string): Promise<EnrollmentSession> {
    return this.keystrokeService.startEnrollment(userId);
  }

  @Get('enrollment/session')
  @ApiOperation({ summary: 'Get current enrollment session' })
  async getEnrollmentSession(@CurrentUser('sub') userId: string): Promise<EnrollmentSession | null> {
    return this.keystrokeService.getEnrollmentSession(userId);
  }

  @Post('enrollment/submit')
  @ApiOperation({ summary: 'Submit keystroke sequence for enrollment' })
  async submitEnrollmentSequence(
    @CurrentUser('sub') userId: string,
    @Body() sequence: KeystrokeSequence,
  ) {
    return this.keystrokeService.submitEnrollmentSequence(userId, sequence);
  }

  @Post('enrollment/cancel')
  @ApiOperation({ summary: 'Cancel enrollment session' })
  @HttpCode(HttpStatus.NO_CONTENT)
  async cancelEnrollment(@CurrentUser('sub') userId: string): Promise<void> {
    return this.keystrokeService.cancelEnrollment(userId);
  }

  @Get('enrollment/steps')
  @ApiOperation({ summary: 'Get enrollment steps configuration' })
  getEnrollmentSteps(): EnrollmentStep[] {
    return this.keystrokeService.getEnrollmentSteps();
  }

  @Get('enrollment/challenge/:step')
  @ApiOperation({ summary: 'Get challenge text for enrollment step' })
  @ApiParam({ name: 'step', type: 'number' })
  getChallengeText(@Param('step', ParseIntPipe) step: number): { challengeText: string } {
    return { challengeText: this.keystrokeService.getChallengeText(step) };
  }

  // ============================================
  // Verification
  // ============================================

  @Post('verify')
  @ApiOperation({ summary: 'Verify keystroke sequence' })
  async verifySequence(
    @CurrentUser('sub') userId: string,
    @Body() body: { sequence: KeystrokeSequence; stage?: AuthStage; challengeText?: string },
  ) {
    return this.keystrokeService.verifySequence(
      userId,
      body.sequence,
      body.stage || 'verification',
      body.challengeText,
    );
  }

  // ============================================
  // Profile
  // ============================================

  @Get('profile')
  @ApiOperation({ summary: 'Get user keystroke profile' })
  async getProfile(@CurrentUser('sub') userId: string) {
    const profile = await this.keystrokeService.getProfile(userId);
    return { profile };
  }

  @Post('profile/delete')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete user keystroke profile (requires re-enrollment)' })
  async deleteProfile(@CurrentUser('sub') userId: string): Promise<void> {
    return this.keystrokeService.deleteProfile(userId);
  }
}
