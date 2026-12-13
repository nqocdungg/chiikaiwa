import { useEffect, useId, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { Avatar } from '../ui/surfaces.jsx';
/** @param {{displayName:string,guestView?:boolean,busy?:boolean,triggerRef:import('react').RefObject<HTMLButtonElement|null>,onProfile?:()=>void,onLogout:()=>void}} props */
export function AccountMenu({
  displayName,
  guestView = false,
  busy = false,
  triggerRef,
  onProfile,
  onLogout,
}) {
  const location = useLocation();
  const [menuLocation, setMenuLocation] = useState(
    /** @type {typeof location | null} */ (null),
  );
  const isDropdownOpen = menuLocation === location;
  const dropdownRef = useRef(/** @type {HTMLDivElement | null} */ (null));
  const menuId = useId();

  if (menuLocation && !isDropdownOpen) {
    setMenuLocation(null);
  }

  useEffect(() => {
    if (!isDropdownOpen) return;

    /** @param {MouseEvent} event */
    const handleClickOutside = (event) => {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(/** @type {Node} */ (event.target))
      ) {
        setMenuLocation(null);
      }
    };

    /** @param {KeyboardEvent} event */
    const handleKeyDown = (event) => {
      if (event.key !== 'Escape') return;
      const focusInside = dropdownRef.current?.contains(document.activeElement);
      setMenuLocation(null);
      if (focusInside) {
        triggerRef.current?.focus();
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isDropdownOpen, triggerRef]);

  const handleMenuLogout = () => {
    setMenuLocation(null);
    onLogout();
  };

  return (
    <div className="ck-profile-dropdown-container" ref={dropdownRef}>
      <button
        ref={triggerRef}
        type="button"
        className="ck-profile-pill"
        disabled={busy}
        onClick={() => setMenuLocation(isDropdownOpen ? null : location)}
        aria-expanded={isDropdownOpen}
        aria-controls={isDropdownOpen ? menuId : undefined}
        aria-label={`Menu tài khoản: ${displayName}`}
      >
        <Avatar name={displayName} size={32} />
        <span className="ck-profile-name font-semibold">{displayName}</span>
        <span className="text-xs text-muted" aria-hidden="true">
          ▾
        </span>
      </button>

      {isDropdownOpen && (
        <div id={menuId} className="ck-profile-dropdown">
          {onProfile ? (
            <button
              type="button"
              className="ck-profile-dropdown-item"
              onClick={() => {
                setMenuLocation(null);
                triggerRef.current?.focus();
                onProfile();
              }}
            >
              Hồ sơ của tôi
            </button>
          ) : (
            !guestView && (
              <>
                <Link
                  to="/profile"
                  className="ck-profile-dropdown-item"
                  onClick={() => setMenuLocation(null)}
                >
                  <span>Hồ sơ của tôi</span>
                </Link>
                <Link
                  to="/blocks"
                  className="ck-profile-dropdown-item"
                  onClick={() => setMenuLocation(null)}
                >
                  <span>Danh sách chặn</span>
                </Link>
              </>
            )
          )}
          <button
            type="button"
            className="ck-profile-dropdown-item ck-profile-dropdown-item--danger"
            onClick={handleMenuLogout}
          >
            <span>Đăng xuất</span>
          </button>
        </div>
      )}
    </div>
  );
}
