import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { AuditService } from './audit.service';
import { ActivityLog, ActivityEventType } from './activity-log.entity';
import { LoginSession } from './login-session.entity';

describe('AuditService', () => {
  let service: AuditService;
  const logsMock = {
    create: jest.fn((entry) => entry),
    save: jest.fn((entry) => Promise.resolve({ id: 'log-1', createdAt: new Date(), ...entry })),
    findAndCount: jest.fn().mockResolvedValue([[], 0]),
  };
  const sessionsMock = {
    create: jest.fn((entry) => entry),
    save: jest.fn((entry) => Promise.resolve({ id: 'session-1', startedAt: new Date(), ...entry })),
    findAndCount: jest.fn().mockResolvedValue([[], 0]),
    findOne: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuditService,
        { provide: getRepositoryToken(ActivityLog), useValue: logsMock },
        { provide: getRepositoryToken(LoginSession), useValue: sessionsMock },
      ],
    }).compile();

    service = module.get<AuditService>(AuditService);
  });

  it('is defined', () => {
    expect(service).toBeDefined();
  });

  // FR-011: never drop an entry for missing IP/device — mark as "unknown" instead.
  it('records an entry with "unknown" ip/device when neither is derivable', async () => {
    await service.record({
      eventType: ActivityEventType.LOGIN_FAILED,
      description: 'Failed login attempt for "ghost"',
    });

    expect(logsMock.create).toHaveBeenCalledWith(
      expect.objectContaining({ ipAddress: 'unknown', device: 'unknown' }),
    );
  });

  it('preserves a provided ip/device instead of overwriting with "unknown"', async () => {
    await service.record({
      eventType: ActivityEventType.LOGIN_SUCCESS,
      description: 'ok',
      ipAddress: '10.0.0.5',
      device: 'Chrome / Windows',
    });

    expect(logsMock.create).toHaveBeenCalledWith(
      expect.objectContaining({ ipAddress: '10.0.0.5', device: 'Chrome / Windows' }),
    );
  });

  // Append-only / best-effort: a persistence failure must not throw into the caller's flow.
  it('swallows a repository error instead of throwing (best-effort logging)', async () => {
    logsMock.save.mockRejectedValueOnce(new Error('disk full'));
    await expect(
      service.record({ eventType: ActivityEventType.ACTION, description: 'x' }),
    ).resolves.toBeUndefined();
  });
});
