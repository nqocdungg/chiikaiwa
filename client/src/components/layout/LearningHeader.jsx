import { Icon } from '../ui/controls.jsx';
import { ResponsiveMenu } from './ResponsiveMenu.jsx';
import { AccountMenu } from './AccountMenu.jsx';
import { Link, NavLink, useLocation, useNavigate } from 'react-router';
import chiiLogo from '../../assets/brand/chii-logo.svg';
import { AssetImage } from '../assets/AssetImage.jsx';
import { chiikawa } from '../../assets/mascots/mascots.js';
import { Mascot } from '../Mascot.jsx';
import { useAuth } from '../../features/auth/use-auth.js';
import { PillMotion } from '../ui/PillMotion.jsx';
import { Badge } from '../ui/surfaces.jsx';
import './learning-header.css';

/** @param {{to: string, icon: string, children: import('react').ReactNode, active?: boolean}} props */
function LearningLink({ to, icon, children, active }) {
  const content = (
    <>
      <AssetImage
        assetId="mascot_chiikawa_nav"
        alt=""
        className="ck-nav-tab-mascot"
        data-pill-icon=""
        width="28"
        height="28"
      />
      <Icon name={icon} className="ck-menu-icon" />
      {children}
    </>
  );
  if (active !== undefined)
    return (
      <Link
        to={to}
        className="ck-nav-tab-link"
        aria-current={active ? 'page' : undefined}
      >
        {content}
      </Link>
    );
  return (
    <NavLink to={to} className="ck-nav-tab-link">
      {content}
    </NavLink>
  );
}

/**
 * @param {{
 *   isHome: boolean,
 *   practiceDisabled: boolean,
 *   triggerRef: import('react').RefObject<HTMLButtonElement | null>,
 *   onLogout: () => void,
 * }} props
 */
export function LearningHeader({
  isHome,
  practiceDisabled,
  triggerRef,
  onLogout,
}) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { user, kind } = useAuth();
  const guestView = kind === 'guest';
  const displayName =
    user?.displayName || (guestView ? 'Khách dùng thử' : 'Người học');
  const level = user?.profile?.level;
  return (
    <header className="ck-learning-header">
      <div className="ck-learning-header__inner">
        <Link
          className="ck-brand"
          to={guestView ? '/invitation' : '/home'}
          aria-label={
            guestView ? 'Chiikaiwa, phòng mời' : 'Chiikaiwa, trang chính'
          }
        >
          <img
            src={chiiLogo}
            alt=""
            width="41"
            height="45"
            className="ck-learning-logo"
          />
          <span className="ck-brand-text">Chiikaiwa</span>
          <Mascot
            asset={chiikawa}
            alt=""
            width="36"
            height="35"
            className="ck-learning-wave"
          />
        </Link>

        <ResponsiveMenu>
          <nav
            aria-label="Điều hướng chính"
            className="ck-nav-pill-bar ck-motion-group"
          >
            <PillMotion />
            {!guestView && (
              <LearningLink icon="home" to="/home">
                Trang chủ
              </LearningLink>
            )}
            {isHome ? (
              <button
                type="button"
                className="ck-nav-tab-link"
                onClick={() => navigate('/match')}
                disabled={practiceDisabled}
              >
                <Icon name="mic" className="ck-menu-icon" />
                Luyện nói
              </button>
            ) : (
              <LearningLink
                icon="mic"
                to={guestView ? '/invitation' : '/match'}
              >
                Luyện nói
              </LearningLink>
            )}
            <LearningLink icon="book" to="/topics">
              Kho chủ đề
            </LearningLink>
            <LearningLink
              icon="cards"
              to="/saved"
              active={/^\/(?:saved|decks|study)(?:\/|$)/u.test(pathname)}
            >
              Ôn cá nhân
            </LearningLink>
            {!guestView && (
              <LearningLink icon="clock" to="/history">
                Lịch sử
              </LearningLink>
            )}
          </nav>
        </ResponsiveMenu>
        <div className="ck-learning-account">
          {level && (
            <Badge tone="accent" className="ck-learning-level">
              <span className="sr-only">Trình độ </span>
              {level}
            </Badge>
          )}
          <AccountMenu
            displayName={displayName}
            guestView={guestView}
            triggerRef={triggerRef}
            onLogout={onLogout}
          />
        </div>
      </div>
    </header>
  );
}
