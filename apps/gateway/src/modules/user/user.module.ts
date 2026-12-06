import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UserService } from './user.service';
import { UserController } from './user.controller';
import { UserEntity } from '../../entities/user.entity';
import { AuthAttemptEntity } from '../../entities/auth-attempt.entity';
import { KeystrokeProfileEntity } from '../../entities/keystroke-profile.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([UserEntity, AuthAttemptEntity, KeystrokeProfileEntity]),
  ],
  controllers: [UserController],
  providers: [UserService],
  exports: [UserService],
})
export class UserModule {}