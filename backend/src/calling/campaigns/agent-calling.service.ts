import {
  Injectable,
  Logger,
  NotFoundException,
  ConflictException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcrypt';
import Redis from 'ioredis';
import {
  AgentCalling,
  AgentCallingState,
} from '../entities/agent-calling.entity';
import { AgentStateLog } from '../entities/agent-state-log.entity';

const VALID_TRANSITIONS: Record<AgentCallingState, AgentCallingState[]> = {
  [AgentCallingState.OFFLINE]: [AgentCallingState.READY],
  [AgentCallingState.READY]: [
    AgentCallingState.ON_CALL,
    AgentCallingState.BREAK,
    AgentCallingState.OFFLINE,
  ],
  [AgentCallingState.ON_CALL]: [AgentCallingState.WRAP_UP],
  [AgentCallingState.WRAP_UP]: [AgentCallingState.READY, AgentCallingState.OFFLINE],
  [AgentCallingState.BREAK]: [AgentCallingState.READY, AgentCallingState.OFFLINE],
};

const SESSION_TTL_S = 8 * 3600; // 8 hours — matches JWT expiry

@Injectable()
export class AgentCallingService {
  private readonly logger = new Logger(AgentCallingService.name);
  private readonly redis: Redis;

  constructor(
    @InjectRepository(AgentCalling, 'calling')
    private readonly agentRepo: Repository<AgentCalling>,
    @InjectRepository(AgentStateLog, 'calling')
    private readonly stateLogRepo: Repository<AgentStateLog>,
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,
  ) {
    this.redis = new Redis(
      config.get<string>('REDIS_URL') ?? 'redis://localhost:6379',
    );
  }

  async login(
    email: string,
    password: string,
  ): Promise<{ accessToken: string; agent: Omit<AgentCalling, 'passwordHash'> }> {
    const agent = await this.agentRepo.findOne({ where: { email } });
    if (!agent) throw new UnauthorizedException('Invalid credentials');

    const valid = await bcrypt.compare(password, agent.passwordHash);
    if (!valid) throw new UnauthorizedException('Invalid credentials');

    const payload = {
      sub: agent.id,
      email: agent.email,
      role: 'calling-agent',
      agentRole: agent.role,
      orgId: agent.organisationId,
    };
    const accessToken = this.jwtService.sign(payload, {
      secret: this.config.get<string>('JWT_SECRET', 'supersecret'),
      expiresIn: '8h',
    });

    await this.redis.setex(`session:calling:${agent.id}`, SESSION_TTL_S, 'active');
    await this.agentRepo.update(agent.id, { lastLoginAt: new Date() });

    const { passwordHash: _ph, ...safe } = agent;
    void _ph;
    this.logger.log(`Agent ${agent.email} logged in`);
    return { accessToken, agent: safe };
  }

  async logout(agentId: string): Promise<void> {
    await this.redis.del(`session:calling:${agentId}`);
    this.logger.log(`Agent ${agentId} logged out`);
  }

  async isSessionActive(agentId: string): Promise<boolean> {
    const val = await this.redis.get(`session:calling:${agentId}`);
    return val === 'active';
  }

  async transitionState(
    agentId: string,
    newState: AgentCallingState,
  ): Promise<AgentCalling> {
    const agent = await this.agentRepo.findOne({ where: { id: agentId } });
    if (!agent) throw new NotFoundException(`Agent ${agentId} not found`);

    const allowed = VALID_TRANSITIONS[agent.state];
    if (!allowed.includes(newState)) {
      throw new ConflictException(
        `Invalid state transition: ${agent.state} → ${newState}`,
      );
    }

    await this.agentRepo.update(agentId, { state: newState });
    await this.stateLogRepo.save({ agentId, fromState: agent.state, toState: newState });

    this.logger.log(`Agent ${agentId}: ${agent.state} → ${newState}`);
    return { ...agent, state: newState };
  }

  async findById(agentId: string): Promise<AgentCalling> {
    const agent = await this.agentRepo.findOne({ where: { id: agentId } });
    if (!agent) throw new NotFoundException(`Agent ${agentId} not found`);
    return agent;
  }

  async findAll(organisationId?: string): Promise<AgentCalling[]> {
    const where = organisationId ? { organisationId } : {};
    return this.agentRepo.find({ where });
  }

  async findOnline(): Promise<AgentCalling[]> {
    return this.agentRepo.find({
      where: [
        { state: AgentCallingState.READY },
        { state: AgentCallingState.ON_CALL },
        { state: AgentCallingState.WRAP_UP },
      ],
    });
  }

  async findStateLog(agentId: string): Promise<AgentStateLog[]> {
    return this.stateLogRepo.find({
      where: { agentId },
      order: { transitionAt: 'DESC' },
      take: 100,
    });
  }

  async createAgent(dto: {
    email: string;
    password: string;
    firstName: string;
    lastName: string;
    organisationId: string;
  }): Promise<AgentCalling> {
    const passwordHash = await bcrypt.hash(dto.password, 12);
    return this.agentRepo.save({ ...dto, passwordHash });
  }
}
