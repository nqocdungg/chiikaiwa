import { useEffect, useState } from 'react';
import { api } from '../../services/api-client.js';

const VALID_COORDINATION_MODES = [
  'idle',
  'searching',
  'proposed',
  'inviting',
  'requestingInvite',
  'inSession',
];

/** @param {boolean} enabled */
export function useHomeCoordination(enabled) {
  const [coordination, setCoordination] = useState(
    /** @type {{ mode: string, resourceId?: string } | null} */ (null),
  );
  const [coordinationLoading, setCoordinationLoading] = useState(true);
  const [coordinationError, setCoordinationError] = useState(false);
  const [retryKey, setRetryKey] = useState(0);
  const [wasEnabled, setWasEnabled] = useState(enabled);

  if (wasEnabled !== enabled) {
    setWasEnabled(enabled);
    setCoordination(null);
    setCoordinationLoading(true);
    setCoordinationError(false);
  }

  const handleRetryCoordination = () => {
    setCoordinationLoading(true);
    setCoordinationError(false);
    setRetryKey((k) => k + 1);
  };

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();

    api
      .get('/me/coordination', { signal: controller.signal })
      .then((res) => {
        if (controller.signal.aborted) return;
        const data = /** @type {{ mode?: string, resourceId?: string }} */ (
          res.data
        );
        const mode = data?.mode;
        const resourceId =
          typeof data?.resourceId === 'string' ? data.resourceId.trim() : '';
        const isValidMode = Boolean(
          mode && VALID_COORDINATION_MODES.includes(mode),
        );
        const isValidSession = mode !== 'inSession' || Boolean(resourceId);

        if (isValidMode && isValidSession && mode) {
          setCoordination({
            mode,
            resourceId,
          });
        } else {
          setCoordinationError(true);
        }
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setCoordinationError(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setCoordinationLoading(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [enabled, retryKey]);

  const isBusy = Boolean(coordination && coordination.mode !== 'idle');
  const isStartDisabled = coordinationLoading || coordinationError || isBusy;

  return {
    coordination,
    coordinationLoading,
    coordinationError,
    handleRetryCoordination,
    isStartDisabled,
  };
}
