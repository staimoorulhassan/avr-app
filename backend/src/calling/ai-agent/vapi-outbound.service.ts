import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { VapiConfig } from '../entities/campaign.entity';
import { AppSettingsService } from '../../app-settings/app-settings.service';

export interface VapiCallPayload {
  phone: string;
  assistantId: string;
  phoneNumberId?: string;
  callerName?: string;
  apiKey?: string;
}

interface VapiCallResponse {
  id: string;
  status: string;
}

@Injectable()
export class VapiOutboundService {
  private readonly logger = new Logger(VapiOutboundService.name);
  private readonly vapiBaseUrl = 'https://api.vapi.ai';

  constructor(
    private readonly config: ConfigService,
    private readonly appSettings: AppSettingsService,
  ) {}

  async dialFromCampaign(
    phone: string,
    campaign: { vapiConfig: VapiConfig; callerId: string },
    callerName?: string,
  ): Promise<string> {
    const apiKey = await this.resolveApiKey(campaign.vapiConfig.apiKeyEnvVar);
    const { assistantId, phoneNumberId } = campaign.vapiConfig as VapiConfig & {
      phoneNumberId?: string;
    };

    return this.dial({
      phone,
      assistantId,
      phoneNumberId,
      callerName,
      apiKey,
    });
  }

  async dial(payload: VapiCallPayload): Promise<string> {
    const apiKey = payload.apiKey ?? (await this.resolveGlobalApiKey());
    if (!apiKey)
      throw new Error(
        'VAPI_API_KEY is not configured — set it in Admin → Settings or in .env',
      );
    if (!payload.assistantId) throw new Error('VAPI assistantId is required');

    const body: Record<string, unknown> = {
      assistantId: payload.assistantId,
      customer: {
        number: payload.phone,
        ...(payload.callerName ? { name: payload.callerName } : {}),
      },
    };

    const phoneNumberId =
      payload.phoneNumberId ?? this.config.get<string>('VAPI_PHONE_NUMBER_ID');
    if (phoneNumberId) {
      body.phoneNumberId = phoneNumberId;
    }

    this.logger.log(
      `Initiating VAPI outbound call to ${payload.phone} via assistant ${payload.assistantId}`,
    );

    const response = await fetch(`${this.vapiBaseUrl}/call`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const text = await response.text();
      throw new Error(`VAPI API error ${response.status}: ${text}`);
    }

    const data = (await response.json()) as VapiCallResponse;
    this.logger.log(`VAPI call initiated: id=${data.id} status=${data.status}`);
    return data.id;
  }

  private async resolveGlobalApiKey(): Promise<string | null> {
    // DB value (set via admin Settings UI) takes priority over env var
    const dbKey = await this.appSettings.get('VAPI_API_KEY');
    return dbKey || this.config.get<string>('VAPI_API_KEY') || null;
  }

  private async resolveApiKey(envVar: string): Promise<string> {
    const key =
      this.config.get<string>(envVar) ?? (await this.resolveGlobalApiKey());
    if (!key)
      throw new Error(
        `API key env var '${envVar}' not set and VAPI_API_KEY is also missing`,
      );
    return key;
  }
}
