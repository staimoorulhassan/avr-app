import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DockerService } from '../docker/docker.service';
import { AppSettingsService } from '../app-settings/app-settings.service';

export interface StsProviderCatalogEntry {
  /** Stable provider key used in STS_PROVIDER env and API. */
  name: string;
  /** Human label for the UI. */
  label: string;
  /** Short description of the underlying service. */
  description: string;
  /** Docker container name (`avr-sts-<name>`). */
  container: string;
  /** Default image reference for documentation / deploy guidance. */
  image: string;
  /** Env var names that MUST be present (non-empty) for the provider to work. Values never leave the server. */
  requiredEnv: string[];
  /** Whether this provider supports the 3-way `transferCall` tool flow. */
  supportsTransfer: boolean;
}

export interface StsProviderStatusItem extends StsProviderCatalogEntry {
  deployed: boolean;
  running: boolean;
  configured: boolean;
  /** Required env var names that are missing/empty on the container (names only — never values). */
  missingKeys: string[];
  active: boolean;
}

export interface StsProviderStatus {
  active: string;
  stored: string | null;
  envDefault: string | null;
  dockerAvailable: boolean;
  providers: StsProviderStatusItem[];
}

export interface SwitchResult {
  success: boolean;
  message: string;
  active: string;
}

/**
 * Manages the active AI voice provider (the `avr-sts-<provider>` bridge container).
 *
 * Per the ACS constitution (Principle VII), the backend contains NO provider-specific
 * conversation logic. It only: (a) reports which provider container is running and
 * whether its credentials are present, and (b) swaps the running container on request.
 * All STT/LLM/TTS work happens inside the selected `avr-sts-*` container.
 */
@Injectable()
export class StsProviderService {
  private readonly logger = new Logger(StsProviderService.name);
  private static readonly SETTING_KEY = 'sts_provider';

  private static readonly CATALOG: StsProviderCatalogEntry[] = [
    {
      name: 'vapi',
      label: 'VAPI',
      description: 'VAPI Cloud — full voice agent (STT + LLM + TTS). Default ACS provider; supports 3-way transfer.',
      container: 'avr-sts-vapi',
      image: 'agentvoiceresponse/avr-sts-vapi:latest',
      requiredEnv: ['VAPI_PRIVATE_KEY', 'VAPI_ASSISTANT_ID'],
      supportsTransfer: true,
    },
    {
      name: 'openai',
      label: 'OpenAI Realtime',
      description: 'OpenAI GPT-4o Realtime speech-to-speech API. Low latency.',
      container: 'avr-sts-openai',
      image: 'agentvoiceresponse/avr-sts-openai:latest',
      requiredEnv: ['OPENAI_API_KEY'],
      supportsTransfer: false,
    },
    {
      name: 'gemini',
      label: 'Gemini Live',
      description: 'Google Gemini 2.0 Flash Live speech-to-speech API.',
      container: 'avr-sts-gemini',
      image: 'agentvoiceresponse/avr-sts-gemini:latest',
      requiredEnv: ['GEMINI_API_KEY'],
      supportsTransfer: false,
    },
    {
      name: 'elevenlabs',
      label: 'ElevenLabs',
      description: 'ElevenLabs Conversational AI with voice cloning.',
      container: 'avr-sts-elevenlabs',
      image: 'agentvoiceresponse/avr-sts-elevenlabs:latest',
      requiredEnv: ['ELEVENLABS_API_KEY', 'ELEVENLABS_AGENT_ID'],
      supportsTransfer: false,
    },
    {
      name: 'deepgram',
      label: 'Deepgram',
      description: 'Deepgram Voice Agent API (STT + TTS + LLM).',
      container: 'avr-sts-deepgram',
      image: 'agentvoiceresponse/avr-sts-deepgram:latest',
      requiredEnv: ['DEEPGRAM_API_KEY'],
      supportsTransfer: false,
    },
  ];

  constructor(
    private readonly docker: DockerService,
    private readonly appSettings: AppSettingsService,
    private readonly config: ConfigService,
  ) {}

  getCatalog(): StsProviderCatalogEntry[] {
    return StsProviderService.CATALOG;
  }

  private providerFromNames(names: string[] | undefined): string | null {
    for (const raw of names ?? []) {
      const n = raw.replace(/^\//, '');
      const match = StsProviderService.CATALOG.find((p) => p.container === n);
      if (match) return match.name;
    }
    return null;
  }

  private envHasValue(env: string[] | undefined, key: string): boolean {
    if (!env) return false;
    const entry = env.find((e) => e.startsWith(`${key}=`));
    if (!entry) return false;
    return entry.slice(key.length + 1).trim().length > 0;
  }

  async getStatus(): Promise<StsProviderStatus> {
    const stored = await this.appSettings.get(StsProviderService.SETTING_KEY);
    const envDefault = this.config.get<string>('STS_PROVIDER') ?? null;

    let dockerAvailable = true;
    let containers: Awaited<ReturnType<DockerService['listAllContainers']>> = [];
    try {
      containers = await this.docker.listAllContainers();
    } catch (err) {
      dockerAvailable = false;
      this.logger.warn(`Docker not reachable for STS status: ${String(err)}`);
    }

    const stsContainers = containers.filter((c) =>
      (c.Names ?? []).some((n) => n.includes('avr-sts-')),
    );
    const runningContainer = stsContainers.find((c) => c.State === 'running');
    const runningProvider = runningContainer
      ? this.providerFromNames(runningContainer.Names)
      : null;

    const active = runningProvider ?? stored ?? envDefault ?? 'vapi';

    const providers: StsProviderStatusItem[] = [];
    for (const entry of StsProviderService.CATALOG) {
      const container = stsContainers.find((c) =>
        (c.Names ?? []).some((n) => n.replace(/^\//, '') === entry.container),
      );
      const deployed = !!container;
      const running = container?.State === 'running';
      let configured = false;
      let missingKeys = [...entry.requiredEnv];

      if (container) {
        try {
          const inspect = await this.docker.getContainerInspect(container.Id);
          const env = inspect.Config?.Env ?? [];
          missingKeys = entry.requiredEnv.filter((k) => !this.envHasValue(env, k));
          configured = missingKeys.length === 0;
        } catch {
          /* keep defaults */
        }
      }

      providers.push({
        ...entry,
        deployed,
        running: !!running,
        configured,
        missingKeys,
        active: entry.name === active,
      });
    }

    return { active, stored, envDefault, dockerAvailable, providers };
  }

  async switchProvider(name: string): Promise<SwitchResult> {
    const target = StsProviderService.CATALOG.find((p) => p.name === name);
    if (!target) {
      throw new BadRequestException(`Unknown provider '${name}'`);
    }

    let containers: Awaited<ReturnType<DockerService['listAllContainers']>>;
    try {
      containers = await this.docker.listAllContainers();
    } catch (err) {
      this.logger.warn(`Docker not reachable for switch: ${String(err)}`);
      // Persist the preference even if we cannot act on it right now.
      await this.appSettings.set(StsProviderService.SETTING_KEY, name);
      return {
        success: false,
        message:
          'Docker is not reachable from the backend. Preference saved; start the container manually.',
        active: name,
      };
    }

    const stsContainers = containers.filter((c) =>
      (c.Names ?? []).some((n) => n.includes('avr-sts-')),
    );
    const targetContainer = stsContainers.find((c) =>
      (c.Names ?? []).some((n) => n.replace(/^\//, '') === target.container),
    );

    if (!targetContainer) {
      await this.appSettings.set(StsProviderService.SETTING_KEY, name);
      return {
        success: false,
        message: `Container '${target.container}' is not deployed. Add it to docker-compose-acs.yml (image ${target.image}) and deploy it, then switch. Preference saved.`,
        active: name,
      };
    }

    // Stop every other running avr-sts container so only the target answers.
    for (const c of stsContainers) {
      if (c.Id !== targetContainer.Id && c.State === 'running') {
        await this.docker.stopContainerById(c.Id).catch((e) =>
          this.logger.warn(`Failed to stop ${String(c.Names)}: ${String(e)}`),
        );
      }
    }

    try {
      await this.docker.startContainer(targetContainer.Id);
    } catch (err) {
      this.logger.error(`Failed to start ${target.container}: ${String(err)}`);
      return {
        success: false,
        message: `Failed to start '${target.container}': ${String(err)}`,
        active: name,
      };
    }

    await this.appSettings.set(StsProviderService.SETTING_KEY, name);
    this.logger.log(`Switched active AI voice provider to '${name}'`);
    return {
      success: true,
      message: `Switched active AI voice provider to ${target.label}.`,
      active: name,
    };
  }
}
