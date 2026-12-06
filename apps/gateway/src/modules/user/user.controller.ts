import { Controller, Get, Put, Body, Delete, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { UserService } from './user.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { UserSettings } from '@keystroke-auth/shared';

@ApiTags('User')
@Controller('user')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class UserController {
  constructor(private userService: UserService) {}

  @Get('profile')
  @ApiOperation({ summary: 'Get user profile' })
  async getProfile(@CurrentUser('sub') userId: string) {
    return this.userService.getProfile(userId);
  }

  @Put('settings')
  @ApiOperation({ summary: 'Update user settings' })
  async updateSettings(
    @CurrentUser('sub') userId: string,
    @Body() settings: Partial<UserSettings>,
  ) {
    return this.userService.updateSettings(userId, settings);
  }

  @Get('auth-history')
  @ApiOperation({ summary: 'Get authentication history' })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  async getAuthHistory(
    @CurrentUser('sub') userId: string,
    @Query('page') page = 1,
    @Query('limit') limit = 20,
  ) {
    return this.userService.getAuthHistory(userId, Number(page), Number(limit));
  }

  @Get('stats')
  @ApiOperation({ summary: 'Get user statistics' })
  async getStats(@CurrentUser('sub') userId: string) {
    return this.userService.getStats(userId);
  }

  @Delete('account')
  @ApiOperation({ summary: 'Deactivate account' })
  async deactivateAccount(@CurrentUser('sub') userId: string) {
    await this.userService.deactivateAccount(userId);
    return { success: true, message: 'Account deactivated' };
  }
}