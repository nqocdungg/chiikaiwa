import { Button } from './controls.jsx';
import './topic-level-filter.css';

const topicLevels = ['N5', 'N4', 'N3', 'N2', 'N1'];

/** @param {{level: string, onChange: (level: string) => void}} props */
export function TopicLevelFilter({ level, onChange }) {
  return (
    <div className="ck-topic-levels" role="group" aria-label="Trình độ">
      {['', ...topicLevels].map((item) => (
        <Button
          key={item}
          size="compact"
          className="ck-topic-filter"
          aria-pressed={level === item}
          onClick={() => onChange(item)}
        >
          {item || 'Tất cả'}
        </Button>
      ))}
    </div>
  );
}
