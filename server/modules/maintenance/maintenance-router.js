import { Router } from 'express';
import { createHash, timingSafeEqual } from 'node:crypto';
import { AppError } from '../../middleware/http-error.js';
import { reconcileMaintenance } from './maintenance-service.js';

/** @param {{reconcile?: typeof reconcileMaintenance}} [options] */
export function createMaintenanceRouter({
  reconcile = reconcileMaintenance,
} = {}) {
  const router = Router();
  /** @param {'MAINTENANCE_SECRET' | 'CRON_SECRET'} variable */
  const handle = (variable) =>
    /** @type {import('express').RequestHandler} */ (
      async (request, response) => {
        const secret = process.env[variable];
        if (
          !secret ||
          secret.length < 32 ||
          secret === process.env.JWT_SECRET
        ) {
          throw new AppError({
            status: 503,
            code: 'SERVICE_UNAVAILABLE',
            message: 'Dịch vụ bảo trì chưa sẵn sàng.',
          });
        }
        const authorization = request.get('Authorization') ?? '';
        const digest = (/** @type {string} */ value) =>
          createHash('sha256').update(value).digest();
        if (
          !timingSafeEqual(digest(authorization), digest(`Bearer ${secret}`))
        ) {
          throw new AppError({
            status: 401,
            code: 'AUTH_REQUIRED',
            message: 'Cần thông tin xác thực bảo trì hợp lệ.',
          });
        }
        try {
          const data = await reconcile();
          response.json({ data, meta: response.locals.meta });
        } catch {
          throw new AppError({
            status: 503,
            code: 'SERVICE_UNAVAILABLE',
            message: 'Chưa hoàn tất lượt bảo trì. Hãy thử lại.',
          });
        }
      }
    );
  router.post('/reconcile', handle('MAINTENANCE_SECRET'));
  router.get('/cron', handle('CRON_SECRET'));
  return router;
}
