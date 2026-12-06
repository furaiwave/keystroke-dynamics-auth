import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { KeystrokeService } from './keystroke.service';
import { KeystrokeController } from './keystroke.controller';
import { ProcessorModule } from '../processor/processor.module';
import { KeystrokeProfileEntity } from '../../entities/keystroke-profile.entity';
import { EnrollmentSessionEntity } from '../../entities/enrollment-session.entity';
import { AuthAttemptEntity } from '../../entities/auth-attempt.entity';

@Module({
  imports: [
    ProcessorModule,
    TypeOrmModule.forFeature([KeystrokeProfileEntity, EnrollmentSessionEntity, AuthAttemptEntity]),
  ],
  controllers: [KeystrokeController],
  providers: [KeystrokeService],
  exports: [KeystrokeService],
})
export class KeystrokeModule {}