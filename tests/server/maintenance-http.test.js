import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../server/app.js';
import { reconcileMaintenance } from '../../server/modules/maintenance/maintenance-service.js';
import { readOpenApiDocument } from '../../server/openapi.js';

vi.mock('../../server/modules/maintenance/maintenance-service.js', () => ({
  reconcileMaintenance: vi.fn(async () => ({ processed: 2, remaining: 3 })),
}));
const secret = 'maintenance-test-secret-only-123456789';
const cronSecret = 'cron-test-secret-only-123456789012345';
const app = createApp();
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe('BE-033 maintenance authentication', () => {
  it('requires a configured dedicated secret and never falls back to JWT', async () => {
    vi.stubEnv('MAINTENANCE_SECRET', '');
    expect(
      (await request(app).post('/api/v1/maintenance/reconcile')).status,
    ).toBe(503);
    vi.stubEnv('MAINTENANCE_SECRET', secret);
    vi.stubEnv('JWT_SECRET', secret);
    expect(
      (
        await request(app)
          .post('/api/v1/maintenance/reconcile')
          .set('Authorization', `Bearer ${secret}`)
      ).status,
    ).toBe(503);
    vi.stubEnv('JWT_SECRET', 'different-jwt-secret-at-least-32-chars');
    vi.stubEnv('MAINTENANCE_SECRET', ' '.repeat(32));
    expect(
      (
        await request(app)
          .post('/api/v1/maintenance/reconcile')
          .set('Authorization', `Bearer ${' '.repeat(32)}`)
      ).status,
    ).toBe(503);
    vi.stubEnv('MAINTENANCE_SECRET', secret);
    vi.stubEnv('CRON_SECRET', secret);
    expect(
      (
        await request(app)
          .post('/api/v1/maintenance/reconcile')
          .set('Authorization', `Bearer ${secret}`)
      ).status,
    ).toBe(503);
    expect(
      (
        await request(app)
          .get('/api/v1/maintenance/cron')
          .set('Authorization', `Bearer ${secret}`)
      ).status,
    ).toBe(503);
    expect(reconcileMaintenance).not.toHaveBeenCalled();
  });
  it('rejects cookie, query, wrong, oversized and malformed credentials before service access', async () => {
    vi.stubEnv('MAINTENANCE_SECRET', secret);
    for (const authorization of [
      '',
      'Bearer wrong',
      `Basic ${secret}`,
      `Bearer ${'a'.repeat(5000)}`,
    ]) {
      const result = await request(app)
        .post(`/api/v1/maintenance/reconcile?secret=${secret}`)
        .set('Cookie', 'ck_session=admin-cookie; ck_guest=guest-cookie')
        .set('Authorization', authorization);
      expect(result.status).toBe(401);
      expect(result.body.error.code).toBe('AUTH_REQUIRED');
    }
    expect(reconcileMaintenance).not.toHaveBeenCalled();
  });
  it('allows authenticated POST and cron without browser CSRF, using the same service', async () => {
    vi.stubEnv('MAINTENANCE_SECRET', secret);
    vi.stubEnv('CRON_SECRET', cronSecret);
    const post = await request(app)
      .post('/api/v1/maintenance/reconcile')
      .set('Authorization', `Bearer ${secret}`);
    expect(post.status).toBe(200);
    expect(post.body.data).toEqual({ processed: 2, remaining: 3 });
    expect(post.headers['cache-control']).toBe('no-store');
    expect(
      (
        await request(app)
          .get('/api/v1/maintenance/cron')
          .set('Authorization', `Bearer ${secret}`)
      ).status,
    ).toBe(401);
    expect(
      (
        await request(app)
          .get('/api/v1/maintenance/cron')
          .set('Authorization', `Bearer ${cronSecret}`)
      ).status,
    ).toBe(200);
    expect(reconcileMaintenance).toHaveBeenCalledTimes(2);
  });
  it('documents only server-to-server auth and the shared bounded result', () => {
    const spec = /** @type {any} */ (readOpenApiDocument());
    expect(spec.paths['/maintenance/reconcile'].post.security).toEqual([
      { maintenanceBearer: [] },
    ]);
    expect(spec.paths['/maintenance/cron'].get.security).toEqual([
      { cronBearer: [] },
    ]);
    expect(
      spec.paths['/maintenance/reconcile'].post.responses['200'].content[
        'application/json'
      ].schema.$ref,
    ).toBe('#/components/schemas/MaintenanceResponse');
    expect(
      spec.components.schemas.MaintenanceResponse.properties.data.properties
        .processed.maximum,
    ).toBe(100);
  });
  it('returns a retryable service error without exposing database failure details', async () => {
    vi.stubEnv('MAINTENANCE_SECRET', secret);
    vi.mocked(reconcileMaintenance).mockRejectedValueOnce(
      new Error('private database details'),
    );
    const result = await request(app)
      .post('/api/v1/maintenance/reconcile')
      .set('Authorization', `Bearer ${secret}`);
    expect(result.status).toBe(503);
    expect(result.body.error.code).toBe('SERVICE_UNAVAILABLE');
    expect(JSON.stringify(result.body)).not.toContain(
      'private database details',
    );
  });
});
