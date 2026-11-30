import './level-badge.css';

/** @param {{level: string, className?: string}} props */
export function LevelBadge({ level, className = '' }) {
  return (
    <span className={`ck-level-badge ${className}`.trim()} data-level={level}>
      <span className="ck-level-badge__label">{level}</span>
    </span>
  );
}
