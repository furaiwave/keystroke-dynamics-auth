import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ContinuousAuthService } from './continuous-auth.service';
import { ContinuousAuthController } from './continuous-auth.controller';
import { ContinuousAuthGateway } from './continuous-auth.gateway';
import { KeystrokeModule } from '../keystroke/keystroke.module';
import { AuthModule } from '../auth/auth.module';
import { ContinuousAuthSessionEntity } from '../../entities/continuous-auth-session.entity';

@Module({
  imports: [
    KeystrokeModule,
    AuthModule, // For JwtService
    TypeOrmModule.forFeature([ContinuousAuthSessionEntity]),
  ],
  controllers: [ContinuousAuthController],
  providers: [ContinuousAuthService, ContinuousAuthGateway],
  exports: [ContinuousAuthService],
})
export class ContinuousAuthModule {}