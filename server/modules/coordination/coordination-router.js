import express from 'express';
import { requireAuth } from '../../middleware/auth.js';
import {
  getActorCoordination,
  projectCoordination,
} from './coordination-service.js';

import { reconcileMatching } from '../matching/matching-service.js';

export function createCoordinationRouter() {
  const router = express.Router();

  router.get(
    '/me/coordination',
    requireAuth(['U', 'G']),
    async (_request, response, next) => {
      try {
        const { actorKey } = response.locals.identity;
        const state = await reconcileMatching(actorKey);
        const data =
          state === undefined || state?.mode === 'inSession'
            ? await getActorCoordination(actorKey)
            : projectCoordination(state);
        response.status(200).json({ data, meta: response.locals.meta });
      } catch (error) {
        next(error);
      }
    },
  );

  return router;
}
