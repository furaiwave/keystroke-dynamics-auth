import { Controller, Post, Get, Body, Param, UseGuards, HttpCode, HttpStatus } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiParam } from '@nestjs/swagger';
import { ContinuousAuthService } from './continuous-auth.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { ContinuousAuthConfig, KeystrokeSequence } from '@keystroke-auth/shared';

@ApiTags('Continuous Authentication')
@Controller('continuous-auth')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class ContinuousAuthController {
  constructor(private continuousAuthService: ContinuousAuthService) {}

  @Post('start')
  @ApiOperation({ summary: 'Start continuous authentication session' })
  async startSession(
    @CurrentUser('sub') userId: string,
    @Body() config?: Partial<ContinuousAuthConfig>,
  ) {
    return this.continuousAuthService.startSession(userId, config);
  }

  @Get('session/:sessionId')
  @ApiOperation({ summary: 'Get continuous auth session' })
  @ApiParam({ name: 'sessionId', type: 'string' })
  async getSession(@Param('sessionId') sessionId: string, @CurrentUser('sub') userId: string) {
    return this.continuousAuthService.getSession(sessionId, userId);
  }

  @Get('active')
  @ApiOperation({ summary: 'Get active continuous auth session for current user' })
  async getActiveSession(@CurrentUser('sub') userId: string) {
    return this.continuousAuthService.getActiveSession(userId);
  }

  @Post('session/:sessionId/stop')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Stop continuous authentication session' })
  @ApiParam({ name: 'sessionId', type: 'string' })
  async stopSession(@Param('sessionId') sessionId: string, @CurrentUser('sub') userId: string) {
    return this.continuousAuthService.stopSession(sessionId, userId);
  }

  @Post('session/:sessionId/keystroke')
  @ApiOperation({ summary: 'Process keystroke sequence in continuous auth session' })
  @ApiParam({ name: 'sessionId', type: 'string' })
  async processKeystroke(
    @Param('sessionId') sessionId: string,
    @Body() sequence: KeystrokeSequence,
    @CurrentUser('sub') userId: string,
  ) {
    const { session, verification } = await this.continuousAuthService.processKeystroke(sessionId, sequence, userId);
    return { session, verification };
  }

  @Get('session/:sessionId/status')
  @ApiOperation({ summary: 'Get session status (lightweight)' })
  @ApiParam({ name: 'sessionId', type: 'string' })
  async getSessionStatus(@Param('sessionId') sessionId: string, @CurrentUser('sub') userId: string) {
    return this.continuousAuthService.getSessionStatus(sessionId, userId);
  }
}
