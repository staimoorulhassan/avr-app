import { DataSource } from 'typeorm';
import * as dotenv from 'dotenv';

dotenv.config();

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
import { CreateCallingSchema1749513600000 } from './migrations/1749513600000-CreateCallingSchema';
import { ComplianceAppendOnly1749513700000 } from './migrations/1749513700000-ComplianceAppendOnly';

export default new DataSource({
  type: 'postgres',
  url:
    process.env.POSTGRES_URL ??
    'postgresql://acs:changeme@localhost:5432/acs_calling',
  entities: [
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
  ],
  migrations: [
    CreateCallingSchema1749513600000,
    ComplianceAppendOnly1749513700000,
  ],
  synchronize: false,
  logging: true,
});
