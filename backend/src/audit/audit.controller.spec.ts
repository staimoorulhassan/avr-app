import { Reflector } from '@nestjs/core';
import { Test, TestingModule } from '@nestjs/testing';
import { AuditController } from './audit.controller';
import { AuditService } from './audit.service';
import { ROLES_KEY } from '../auth/roles.decorator';
import { UserRole } from '../users/user.entity';
import { ActivityEventType } from './activity-log.entity';

describe('AuditController', () => {
  let controller: AuditController;
  const auditServiceMock = {
    listActivity: jest.fn().mockResolvedValue({ entries: [], total: 0 }),
    listSessions: jest.fn().mockResolvedValue({ sessions: [], total: 0 }),
    record: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [AuditController],
      providers: [{ provide: AuditService, useValue: auditServiceMock }],
    }).compile();

    controller = module.get<AuditController>(AuditController);
    jest.clearAllMocks();
  });

  it('is guarded by @Roles(ADMIN) (FR-006)', () => {
    const roles = new Reflector().get(ROLES_KEY, AuditController);
    expect(roles).toEqual([UserRole.ADMIN]);
  });

  it('GET activity lists entries and self-audits the view (FR-010)', async () => {
    const req = {
      user: { sub: 'admin-1', username: 'admin', role: UserRole.ADMIN },
      headers: { 'user-agent': 'jest' },
      ip: '127.0.0.1',
    } as never;
    const query = { page: 2, limit: 10 };

    await controller.activity(query, req);

    expect(auditServiceMock.listActivity).toHaveBeenCalledWith(query);
    expect(auditServiceMock.record).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: 'admin-1',
        eventType: ActivityEventType.AUDIT_VIEWED,
      }),
    );
  });

  it('GET sessions lists sessions without recording an activity entry', async () => {
    const query = { actor: 'someone' };
    await controller.sessions(query);
    expect(auditServiceMock.listSessions).toHaveBeenCalledWith(query);
    expect(auditServiceMock.record).not.toHaveBeenCalled();
  });
});
