import { Outlet, useLocation } from 'react-router';
import { useAuth } from '../auth/use-auth.js';
import './library.css';
import { TopicStudyShell } from './TopicStudyShell.jsx';

export function LibraryLayout() {
  const { user, guest, kind } = useAuth();
  const { pathname } = useLocation();
  const versionId = /^\/topics\/([^/]+)(?:\/(?:flashcard|quiz))?$/.exec(
    pathname,
  )?.[1];

  return (
    <div
      className={`ck-library${pathname === '/saved' ? ' ck-library--saved' : ''}`}
      key={user?.id ?? guest?.sessionId ?? kind}
    >
      <div className="ck-library-content">
        {versionId ? (
          <TopicStudyShell
            key={versionId}
            versionId={decodeURIComponent(versionId)}
          >
            <Outlet />
          </TopicStudyShell>
        ) : (
          <Outlet />
        )}
      </div>
    </div>
  );
}
