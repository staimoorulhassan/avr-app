/**
 * T077 — Auth API integration test stubs
 * These are integration tests requiring a running NestJS app + DB.
 * Marked .skip so they don't fail in CI where no DB is available.
 * Remove .skip and configure TEST_DB_URL to run locally.
 */
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import * as supertest from 'supertest';

const request = supertest.default;

describe.skip('Auth API (integration)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    // TODO: import AppModule or a minimal CallingModule test harness
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [
        /* AppModule */
      ],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('GET /api/v1/calls + valid JWT => 200', async () => {
    // 1. Obtain a token via POST /auth/login
    // 2. GET /api/v1/calls with Bearer token
    // 3. Expect 200
    return request(app.getHttpServer())
      .get('/api/v1/calls')
      .set('Authorization', 'Bearer <valid-token>')
      .expect(200);
  });

  it('GET /api/v1/calls + no JWT => 401', () => {
    return request(app.getHttpServer())
      .get('/api/v1/calls')
      .expect(401);
  });

  it('POST /api/v1/auth/login + wrong password => 401', () => {
    return request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'admin@agentvoiceresponse.com', password: 'wrongpassword' })
      .expect(401);
  });

  it('POST /api/v1/auth/login + correct creds => JWT token', async () => {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({
        email: 'admin@agentvoiceresponse.com',
        password: process.env.ADMIN_PASSWORD ?? 'agentvoiceresponse',
      })
      .expect(200);

    expect(res.body).toHaveProperty('access_token');
    expect(typeof res.body.access_token).toBe('string');
  });
});
