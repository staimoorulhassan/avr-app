/**
 * T078 — Calls + Transfer integration test stubs
 * Requires running DB, ViciDial, and VAPI mock.
 * Marked .skip — run locally by removing .skip and providing real env.
 *
 * Test cases:
 *   TC-7  : Transfer success
 *   TC-11 : Filter calls by campaignId
 *   TC-35 : Transfer failed => retry
 */
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import * as supertest from 'supertest';

const request = supertest.default;

describe.skip('Calls API (integration)', () => {
  let app: INestApplication;
  let authToken: string;
  const TEST_CALL_ID = 'replace-with-seeded-call-uuid';
  const TEST_CAMPAIGN_ID = 'replace-with-seeded-campaign-uuid';

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [
        /* AppModule */
      ],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();

    // Obtain auth token
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({
        email: 'admin@agentvoiceresponse.com',
        password: process.env.ADMIN_PASSWORD ?? 'agentvoiceresponse',
      });
    authToken = res.body.access_token as string;
  });

  afterAll(async () => {
    await app?.close();
  });

  /** TC-7: Transfer success */
  it('TC-7: POST /:id/transfer with valid phone => 200 success', () => {
    return request(app.getHttpServer())
      .post(`/api/v1/calls/${TEST_CALL_ID}/transfer`)
      .set('Authorization', `Bearer ${authToken}`)
      .send({ phoneNumber: '+15005550006' })
      .expect(200)
      .expect((res) => {
        expect(res.body.success).toBe(true);
      });
  });

  /** TC-11: Filter calls by campaignId */
  it('TC-11: GET /api/v1/calls?campaignId=X returns only matching records', async () => {
    const res = await request(app.getHttpServer())
      .get(`/api/v1/calls?campaignId=${TEST_CAMPAIGN_ID}`)
      .set('Authorization', `Bearer ${authToken}`)
      .expect(200);

    const { data } = res.body as { data: Array<{ campaignId: string }> };
    expect(Array.isArray(data)).toBe(true);
    for (const record of data) {
      expect(record.campaignId).toBe(TEST_CAMPAIGN_ID);
    }
  });

  /** TC-35: Transfer failed => service returns success: false */
  it('TC-35: POST /:id/transfer to unreachable number => success false or 4xx', async () => {
    const res = await request(app.getHttpServer())
      .post(`/api/v1/calls/${TEST_CALL_ID}/transfer`)
      .set('Authorization', `Bearer ${authToken}`)
      .send({ phoneNumber: '+10000000000' }); // unreachable

    // Either the transfer service returns {success: false} with 200,
    // or a 4xx if the call is not in a transferable state.
    expect([200, 400, 422, 503]).toContain(res.status);
    if (res.status === 200) {
      expect(res.body.success).toBe(false);
    }
  });
});
