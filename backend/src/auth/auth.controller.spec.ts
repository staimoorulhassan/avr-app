import { Test, TestingModule } from '@nestjs/testing';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { AuditService } from '../audit/audit.service';

describe('AuthController', () => {
  let controller: AuthController;
  const authServiceMock = {
    validateUser: jest.fn(),
    login: jest.fn(),
  };
  const auditServiceMock = {
    record: jest.fn(),
    openSession: jest.fn(),
    closeSessionForActor: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        { provide: AuthService, useValue: authServiceMock },
        { provide: AuditService, useValue: auditServiceMock },
      ],
    }).compile();

    controller = module.get<AuthController>(AuthController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
