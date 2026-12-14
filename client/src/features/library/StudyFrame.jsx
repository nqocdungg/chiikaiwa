import { useRef, useLayoutEffect } from 'react';
import { Icon } from '../../components/ui/controls.jsx';
import { Link } from 'react-router';
import './topic-classroom.css';

/**
 * @param {{
 * backTo:import('react-router').To,
 * backLabel:string,
 * backState?:unknown,
 * title:string,
 * icon:import('react').ReactNode,
 * level?:import('react').ReactNode,
 * actions:import('react').ReactNode,
 * children:import('react').ReactNode,
 * fixed?:boolean,
 * quizLocked?:boolean,
 * screenId?:string
 * }} props
 */
export function StudyFrame({
  backTo,
  backLabel,
  backState,
  title,
  icon,
  level,
  actions,
  children,
  fixed = false,
  quizLocked = false,
  screenId,
}) {
  const frame = useRef(/** @type {HTMLElement|null} */ (null));
  useLayoutEffect(() => {
    const update = () => {
      const el = frame.current;
      if (el)
        el.style.setProperty(
          '--classroom-top',
          Math.max(0, el.getBoundingClientRect().top + window.scrollY) + 'px',
        );
    };
    const observer =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    const header = document.querySelector('.ck-learning-header');
    if (header) observer?.observe(header);
    window.addEventListener('resize', update);
    update();
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', update);
    };
  }, []);

  return (
    <section
      className={'ck-classroom' + (fixed ? ' ck-classroom--fixed' : '')}
      ref={frame}
      data-screen-id={screenId}
      onClickCapture={(event) => {
        if (
          quizLocked &&
          event.target instanceof Element &&
          event.target.closest('a')
        )
          event.preventDefault();
      }}
    >
      <nav className="ck-classroom__breadcrumb" aria-label="Đường dẫn">
        <Link to={backTo} state={backState}>
          <Icon name="home" size={26} />
          <span>{backLabel}</span>
        </Link>
        <span>/</span>
        <strong>{title}</strong>
      </nav>
      <header className="ck-classroom__header">
        <div className="ck-classroom__title">
          {icon}
          <h1>{title}</h1>
          {level}
        </div>
        {actions}
      </header>
      <div className="ck-classroom__body">{children}</div>
    </section>
  );
}
