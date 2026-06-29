import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CallRecord } from '../entities/call-record.entity';
import { CallEventService } from '../realtime/call-event.service';
import { CallEventType } from '../entities/call-event.entity';

@Injectable()
export class TransferService {
  private readonly logger = new Logger(TransferService.name);

  constructor(
    private readonly config: ConfigService,
    @InjectRepository(CallRecord, 'calling')
    private readonly callRecordRepo: Repository<CallRecord>,
    private readonly callEventService: CallEventService,
  ) {}

  /**
   * Initiate a ViciDial 3-way conference transfer from the webapp.
   * Flow: lookup active ViciDial session → conf_newcall to dial verifier.
   * Retries once on network failure.
   */
  async initiateTransfer(
    callRecordId: string,
    phoneNumber: string,
  ): Promise<{ success: boolean; message?: string }> {
    const record = await this.callRecordRepo.findOne({
      where: { id: callRecordId },
    });
    if (!record) {
      return { success: false, message: `Call record ${callRecordId} not found` };
    }

    let lastError: Error | null = null;
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const sessionId = await this.getVicidialSession();
        await this.vicidialConferenceCall(sessionId, phoneNumber);

        await this.callEventService.emit({
          callId: callRecordId,
          campaignId: record.campaignId,
          eventType: CallEventType.TRANSFER_INITIATED,
          metadata: { phoneNumber, attempt },
        });

        this.logger.log(
          `Transfer initiated for call ${callRecordId} → ${phoneNumber} (attempt ${attempt})`,
        );
        return { success: true };
      } catch (err) {
        lastError = err as Error;
        this.logger.warn(
          `Transfer attempt ${attempt} failed for call ${callRecordId}: ${lastError.message}`,
        );
      }
    }

    await this.callEventService.emit({
      callId: callRecordId,
      campaignId: record.campaignId,
      eventType: CallEventType.TRANSFER_FAILED,
      metadata: { phoneNumber, error: lastError?.message },
    });

    return { success: false, message: lastError?.message ?? 'Transfer failed' };
  }

  private async getVicidialSession(): Promise<string> {
    const url = this.config.get<string>('VICIDIAL_URL');
    const user = this.config.get<string>('VICIDIAL_USER', 'admin');
    const pass = this.config.get<string>('VICIDIAL_PASS', '');
    const agentUser = this.config.get<string>('VICIDIAL_AGENT_USER', '');

    if (!url || !agentUser) {
      throw new Error('VICIDIAL_URL and VICIDIAL_AGENT_USER must be configured');
    }

    const params = new URLSearchParams({
      source: 'acs',
      user,
      pass,
      function: 'agent_status',
      agent_user: agentUser,
      format: 'json',
    });

    const resp = await fetch(
      `${url}/vicidial/non_agent_api.php?${params.toString()}`,
      { signal: AbortSignal.timeout(10_000) },
    );

    if (!resp.ok) {
      throw new Error(`ViciDial agent_status HTTP ${resp.status}`);
    }

    const data = (await resp.json()) as
      | { session_id?: string }
      | Array<{ session_id?: string }>;

    const sessionId = Array.isArray(data)
      ? data[0]?.session_id
      : data?.session_id;

    if (!sessionId) {
      throw new Error(`No active ViciDial session for agent ${agentUser}`);
    }

    return sessionId;
  }

  private async vicidialConferenceCall(
    sessionId: string,
    phoneNumber: string,
  ): Promise<void> {
    const url = this.config.get<string>('VICIDIAL_URL');
    const agentUser = this.config.get<string>('VICIDIAL_AGENT_USER', '');
    const agentPass = this.config.get<string>('VICIDIAL_AGENT_PASS', '');

    const params = new URLSearchParams({
      action: 'conf_newcall',
      user: agentUser,
      pass: agentPass,
      session_id: sessionId,
      phone_number: phoneNumber,
      phone_code: '1',
    });

    const resp = await fetch(
      `${url}/vicidial/agc/api.php?${params.toString()}`,
      { signal: AbortSignal.timeout(15_000) },
    );

    if (!resp.ok) {
      throw new Error(`ViciDial conf_newcall HTTP ${resp.status}`);
    }

    const text = await resp.text();
    this.logger.log(`ViciDial conf_newcall response: ${text}`);
  }
}
