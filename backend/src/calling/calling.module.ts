import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { MulterModule } from '@nestjs/platform-express';
import { SnakeNamingStrategy } from 'typeorm-naming-strategies';
import { AuthModule } from '../auth/auth.module';

// Entities
import {
  Organisation,
  Lead,
  LeadList,
  Campaign,
  CallRecord,
  CallEvent,
  ComplianceLog,
  AgentCalling,
  AgentStateLog,
  Disposition,
  Callback,
} from './entities';

// Phase 2 — Foundational
import { DncGateService } from './compliance/dnc-gate.service';
import { AuditLoggerService } from './compliance/audit-logger.service';
import { PhoneValidatorService } from './leads/phone-validator.service';
import { S3Service } from './storage/s3.service';
import { AmiClientService } from './telephony/ami-client.service';
import { RealtimeModule } from './realtime/realtime.module';
import { PiiEncryptionSubscriber } from './security/pii-encryption.subscriber';

// Phase 3 — US1
import { CsvImporterService } from './leads/csv-importer.service';
import { LeadImportWorker } from './workers/lead-import.worker';
import { CampaignsService } from './campaigns/campaigns.service';
import { LaunchValidatorService } from './campaigns/launch-validator.service';
import { OptOutProcessorService } from './compliance/opt-out-processor.service';

// Phase 4 — US2
import { AriClientService } from './telephony/ari-client.service';
import { CallStateService } from './telephony/call-state.service';
import { AmdHandlerService } from './telephony/amd-handler.service';
import { VapiConnectorService } from './ai-agent/vapi-connector.service';
import { VapiOutboundService } from './ai-agent/vapi-outbound.service';
import { DialRatioService } from './dialing/dial-ratio.service';
import { DialingEngineService } from './dialing/dialing-engine.service';
import { RecordingUploadWorker } from './workers/recording-upload.worker';
import { DialingWorker } from './workers/dialing.worker';
import { DncImportWorker } from './workers/dnc-import.worker';

// Phase 4 additions
import { TransferService } from './telephony/transfer.service';

// Phase 5 — US3
import { AgentCallingService } from './campaigns/agent-calling.service';
import { ConferenceService } from './telephony/conference.service';

// Phase 6 — US4
import { KpiAggregatorService } from './campaigns/kpi-aggregator.service';
import { KpiEmitterService } from './realtime/kpi-emitter.service';

// Phase 7 — US5
import { CallbackService } from './callbacks/callbacks.service';
import { CallbackSchedulerWorker } from './workers/callback-scheduler.worker';

// Phase 8 — US6
import { ReportingService } from './reporting/reporting.service';
import { ReportExportWorker } from './workers/report-export.worker';
import { ReportsController } from './api/reports.controller';

// Controllers
import { HealthController } from './api/health.controller';
import { LeadsController } from './api/leads.controller';
import { CampaignsController } from './api/campaigns.controller';
import { CallsController } from './api/calls.controller';
import { ComplianceController } from './api/compliance.controller';
import { AgentsController } from './api/agents.controller';
import { WebhookController } from './api/webhook.controller';
import { MetricsController } from './api/metrics.controller';
import { IvrDetectionService } from './telephony/ivr-detection.service';
import { CallingAuthController } from './api/auth.controller';

const CALLING_ENTITIES = [
  Organisation,
  Lead,
  LeadList,
  Campaign,
  CallRecord,
  CallEvent,
  ComplianceLog,
  AgentCalling,
  AgentStateLog,
  Disposition,
  Callback,
];

@Module({
  imports: [
    ConfigModule,
    AuthModule,
    MulterModule.register({ limits: { fileSize: 500 * 1024 * 1024 } }),
    TypeOrmModule.forRootAsync({
      name: 'calling',
      imports: [ConfigModule],
      useFactory: (config: ConfigService) => ({
        type: 'postgres',
        url:
          config.get<string>('POSTGRES_URL') ??
          'postgresql://acs:changeme@localhost:5432/acs_calling',
        entities: CALLING_ENTITIES,
        namingStrategy: new SnakeNamingStrategy(),
        migrations: [__dirname + '/migrations/*{.ts,.js}'],
        migrationsRun: true,
        synchronize: false,
        logging: config.get<string>('NODE_ENV') === 'development',
        subscribers: [PiiEncryptionSubscriber],
        retryAttempts: 3,
        retryDelay: 3000,
        extra: { max: 20, connectionTimeoutMillis: 5000 },
      }),
      inject: [ConfigService],
    }),
    TypeOrmModule.forFeature(CALLING_ENTITIES, 'calling'),
    RealtimeModule,
  ],
  controllers: [
    HealthController,
    LeadsController,
    CampaignsController,
    CallsController,
    ComplianceController,
    AgentsController,
    ReportsController,
    WebhookController,
    MetricsController,
    CallingAuthController,
  ],
  providers: [
    // Phase 2 Foundational
    DncGateService,
    AuditLoggerService,
    PhoneValidatorService,
    S3Service,
    AmiClientService,
    PiiEncryptionSubscriber,
    // Phase 3 US1
    CsvImporterService,
    LeadImportWorker,
    CampaignsService,
    LaunchValidatorService,
    OptOutProcessorService,
    // Phase 4 US2
    AriClientService,
    CallStateService,
    AmdHandlerService,
    VapiConnectorService,
    VapiOutboundService,
    DialRatioService,
    DialingEngineService,
    RecordingUploadWorker,
    DialingWorker,
    DncImportWorker,
    TransferService,
    // Phase 5 US3
    AgentCallingService,
    ConferenceService,
    // Phase 6 US4
    KpiAggregatorService,
    KpiEmitterService,
    // Phase 7 US5
    CallbackService,
    CallbackSchedulerWorker,
    // Phase 8 US6
    ReportingService,
    ReportExportWorker,
    // Polish
    IvrDetectionService,
  ],
  exports: [
    DncGateService,
    AuditLoggerService,
    PhoneValidatorService,
    S3Service,
    AmiClientService,
    CampaignsService,
    DialingEngineService,
    RealtimeModule,
    TypeOrmModule,
  ],
})
export class CallingModule {}
