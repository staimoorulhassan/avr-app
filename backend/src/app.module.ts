import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { ProvidersModule } from './providers/providers.module';
import { AgentsModule } from './agents/agents.module';
import { DockerModule } from './docker/docker.module';
import { PhonesModule } from './phones/phones.module';
import { NumbersModule } from './numbers/numbers.module';
import { TrunksModule } from './trunks/trunks.module';
import { WebhooksModule } from './webhooks/webhooks.module';
import { RecordingsModule } from './recordings/recordings.module';
// CallingModule temporarily disabled for admin-only integration test (needs PostgreSQL + Redis)
// import { CallingModule } from './calling/calling.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    // Primary DataSource — SQLite for existing admin entities
    TypeOrmModule.forRootAsync({
      useFactory: () => ({
        type: (process.env.DB_TYPE as 'sqlite') || 'sqlite',
        database: process.env.DB_DATABASE || '/app/data/data.db',
        synchronize: true,
        autoLoadEntities: true,
      }),
    }),
    // CallingModule, // re-enable once Docker Desktop (PostgreSQL + Redis) is running
    AuthModule,
    UsersModule,
    ProvidersModule,
    AgentsModule,
    DockerModule,
    PhonesModule,
    NumbersModule,
    TrunksModule,
    WebhooksModule,
    RecordingsModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}

