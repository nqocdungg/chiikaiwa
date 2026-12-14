import { useEffect } from 'react';
import { useLocation } from 'react-router';
import { Dialog } from '../ui/Dialog.jsx';
import { useCompactDialog } from '../ui/use-compact-dialog.js';
import chiiLogo from '../../assets/brand/chii-logo.svg';
import './responsive-menu.css';

/** @param {{children: import('react').ReactNode}} props */
export function ResponsiveMenu({ children }) {
  const { key } = useLocation();
  const { compact, open, setOpen } = useCompactDialog('(width < 1080px)');
  useEffect(() => {
    setOpen(false);
  }, [key, setOpen]);
  if (!compact) return children;
  return (
    <>
      <button
        type="button"
        className="ck-menu-toggle"
        aria-label="Mở menu"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <svg
          width="23"
          height="23"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="M3 5h18M3 12h18M3 19h13" />
        </svg>
      </button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        className="ck-menu-drawer"
        title="Chiikaiwa"
        headingAdornment={<img src={chiiLogo} alt="" width="34" height="38" />}
        closeLabel="Đóng menu"
      >
        {children}
      </Dialog>
    </>
  );
}
