import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from './modules/auth/auth.module';
import { KeystrokeModule } from './modules/keystroke/keystroke.module';
import { UserModule } from './modules/user/user.module';
import { ProcessorModule } from './modules/processor/processor.module';
import { ContinuousAuthModule } from './modules/continuous-auth/continuous-auth.module';
import {
  UserEntity,
  KeystrokeProfileEntity,
  AuthAttemptEntity,
  ContinuousAuthSessionEntity,
  EnrollmentSessionEntity,
  SystemSettingsEntity,
} from './entities';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env.local', '.env'],
    }),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: (configService: ConfigService) => ({
        type: 'mysql',
        host: configService.get<string>('DB_HOST') || 'localhost',
        port: configService.get<number>('DB_PORT') || 3306,
        username: configService.get<string>('DB_USERNAME') || 'root',
        password: configService.get<string>('DB_PASSWORD') || 'password',
        database: configService.get<string>('DB_DATABASE') || 'keystroke_auth',
        entities: [
          UserEntity,
          KeystrokeProfileEntity,
          AuthAttemptEntity,
          ContinuousAuthSessionEntity,
          EnrollmentSessionEntity,
          SystemSettingsEntity,
        ],
        synchronize: configService.get<string>('NODE_ENV') !== 'production',
        logging: configService.get<string>('NODE_ENV') === 'development',
        timezone: 'Z',
        extra: {
          allowPublicKeyRetrieval: true,
        },
      }),
      inject: [ConfigService],
    }),
    AuthModule,
    KeystrokeModule,
    UserModule,
    ProcessorModule,
    ContinuousAuthModule,
  ],
})
export class AppModule {}
