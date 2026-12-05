import { useEffect } from 'react';
import { createPortal } from 'react-dom';

/** @typedef {{id: number, x: number, y: number, targetX: number, targetY: number}} SaveFlight */

/** @param {{flight: SaveFlight, onFinish: (id: number) => void}} props */
export function KnowledgeSaveFlight({ flight, onFinish }) {
  useEffect(() => {
    const timer = setTimeout(() => onFinish(flight.id), 1100);
    return () => clearTimeout(timer);
  }, [flight.id, onFinish]);
  const { x, y, targetX, targetY } = flight;
  const controlX = (x + targetX) / 2 - Math.min(100, Math.abs(targetX - x) / 3);
  const controlY = Math.min(y, targetY) - 90;
  const path = `M ${x} ${y} Q ${controlX} ${controlY} ${targetX} ${targetY}`;
  return createPortal(
    <svg className="ck-save-flight" aria-hidden="true">
      {Array.from({ length: 20 }, (_, index) => {
        const t = index / 20;
        return (
          <circle
            key={index}
            className="ck-save-flight__dot"
            cx={(1 - t) ** 2 * x + 2 * (1 - t) * t * controlX + t * t * targetX}
            cy={(1 - t) ** 2 * y + 2 * (1 - t) * t * controlY + t * t * targetY}
            r="2.3"
            style={{ animationDelay: `${t * 700}ms` }}
          />
        );
      })}
      <circle className="ck-save-flight__ball" r="6">
        <animateMotion
          dur="700ms"
          path={path}
          fill="freeze"
          calcMode="linear"
        />
      </circle>
      <circle
        className="ck-save-flight__arrival"
        cx={targetX}
        cy={targetY}
        r="17"
      />
    </svg>,
    document.body,
  );
}
