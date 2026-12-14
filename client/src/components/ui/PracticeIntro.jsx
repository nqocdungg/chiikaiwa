import { chiikawa } from '../../assets/mascots/mascots.js';
import studyFriends from '../../assets/mascots/study-friends.png';
import { StudyIcon } from './StudyIcon.jsx';

export function PracticeHero() {
  return (
    <header className="ck-match-entry__hero">
      <div>
        <p lang="ja">いっしょに話そう！</p>
        <h1>Luyện nói cùng bạn</h1>
        <p>Cùng một người bạn trò chuyện bằng tiếng Nhật nhé.</p>
      </div>
      <img src={studyFriends} alt="" width="300" height="200" />
    </header>
  );
}

export function PracticeAside() {
  return (
    <aside className="ck-match-entry__aside">
      <div aria-hidden="true" className="ck-match-entry__aside-art">
        <img src={chiikawa.src} alt="" width="148" height="145" />
        <span>こんにちは！</span>
      </div>
      <h2>Bạn sẽ làm gì?</h2>
      <p>Trò chuyện 1–1 bằng tiếng Nhật qua những tình huống thực tế.</p>
      <ul>
        <li>
          <StudyIcon name="chat" /> Luyện cùng một người bạn
        </li>
        <li>
          <StudyIcon name="invite" /> Cùng chọn tình huống
        </li>
        <li>
          <StudyIcon name="join" /> Tích lũy kinh nghiệm
        </li>
      </ul>
    </aside>
  );
}

/** @param {{active: 'match'|'invite', message: string, children?: import('react').ReactNode}} props */
export function PracticePending({ active, message, children }) {
  return (
    <div className="ck-match-entry">
      <PracticeHero />
      <div className="ck-match-entry__grid">
        <div className="ck-match-entry__left">
          <div className="ck-match-entry__tabs" aria-hidden="true">
            <span aria-current={active === 'match' ? 'page' : undefined}>
              Tìm bạn tự động
            </span>
            <span aria-current={active === 'invite' ? 'page' : undefined}>
              Dùng mã mời
            </span>
          </div>
          <section
            className="ck-practice-pending"
            role="status"
            aria-live="polite"
          >
            <span className="sr-only">{message}</span>
            <div
              className="ck-practice-pending__placeholder"
              aria-hidden="true"
            >
              <span />
              <span />
              <span />
            </div>
            {children}
          </section>
        </div>
        <PracticeAside />
      </div>
    </div>
  );
}
