/** @param {{name: string, size?: number, className?: string}} props */
export function Icon({ name, size = 20, className }) {
  const paths = {
    home: 'm3 10 9-7 9 7v10H3Z M9 20v-7h6v7',
    book: 'M12 5C8 2 3 4 3 4v15s5-2 9 1c4-3 9-1 9-1V4s-5-2-9 1Zm0 0v15',
    chat: 'M4 4h16v12H9l-5 4Z M8 8h8 M8 12h5',
    cards: 'm8 3 13 3-4 15-13-3Z M3 5 1 18l3 1',
    folderPlus:
      'M2 5a2.5 2.5 0 0 1 2.5-2.5H9l3 3h7.5A2.5 2.5 0 0 1 22 8v11a2.5 2.5 0 0 1-2.5 2.5h-15A2.5 2.5 0 0 1 2 19Z M8.5 13.5h7 M12 10v7',
    diamond:
      'M12.3 2.8C14.8 6.3 18 9.4 21.2 11.6C18 14.1 14.3 17.5 11.7 21.2C9.3 17.8 6 14.4 2.9 12.2C6.1 9.8 9.6 6.2 12.3 2.8Z',
    arrow: 'M4 12h16 M14 6l6 6-6 6',
    mic: 'M9 4a3 3 0 0 1 6 0v8a3 3 0 0 1-6 0Zm-3 6v2a6 6 0 0 0 12 0v-2 M12 18v4 M8 22h8',
    micOff:
      'M9 4a3 3 0 0 1 6 0v8a3 3 0 0 1-6 0Zm-3 6v2a6 6 0 0 0 12 0v-2 M12 18v4 M8 22h8 M3 3l18 18',
    camera: 'M3 6h12v12H3Z m12 4 6-4v12l-6-4',
    cameraOff: 'M3 6h12v12H3Z m12 4 6-4v12l-6-4 M3 3l18 18',
    screen: 'M3 3h18v14H3Z M12 17v4 M7 21h10',
    exit: 'M9 4H3v16h6 M9 12h12 m-5-5 5 5-5 5',
    note: 'M5 3h14v18H5Z M8 8h8 M8 12h8 M8 16h5',
    plus: 'M12 5v14 M5 12h14',
    repeat: 'M20 4v7h-7 M20 11a8 8 0 1 0-2.4 6.6',
    edit: 'M4 20h4L19 9l-4-4L4 16v4Z M13 7l4 4',
    trash: 'M4 7h16 M9 7V4h6v3 M6 7l1 14h10l1-14 M10 11v6 M14 11v6',
    star: 'm12 3 2.8 5.7 6.3.9-4.6 4.5 1.1 6.3-5.6-3-5.6 3 1.1-6.3L2.9 9.6l6.3-.9Z',
    check: 'm5 12 4 4L19 6',
    lock: 'M5 10h14v11H5Z M8 10V6a4 4 0 0 1 8 0v4',
    clock: 'M12 8v5l3 2 M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',
    swap: 'M4 7h16 m-4-4 4 4-4 4 M20 17H4 m4-4-4 4 4 4',
    close: 'm5 5 14 14 M19 5 5 19',
    copy: 'M9 9h11v11H9Z M4 15H3V3h12v1',
    eye: 'M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
    eyeOff:
      'm3 3 18 18 M10.6 6.1A11 11 0 0 1 12 6c6.5 0 10 6 10 6a16 16 0 0 1-2.1 2.8 M6.7 6.7C3.6 8.4 2 12 2 12s3.5 6 10 6a11 11 0 0 0 4.2-.8 M9.9 9.9a3 3 0 0 0 4.2 4.2',
    search: 'm21 21-4.3-4.3 M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
    shield:
      'M12 3 5 6v6c0 5 3.5 8 7 9 3.5-1 7-4 7-9V6l-7-3Z M12 8v4 M12 16h.01',
    translate:
      'M3 5h12 M9 2v3 M5 8c1 4 4 7 8 9 M12 5c0 5-3 9-8 12 M14 21l4-11 4 11 M16 17h4',
  };
  return (
    <svg
      width={size}
      height={size}
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path
        d={paths[/** @type {keyof typeof paths} */ (name)] ?? paths.check}
      />
    </svg>
  );
}

/**
 * @param {{
 * children?: import('react').ReactNode,
 * onClick?: import('react').MouseEventHandler<HTMLButtonElement>,
 * onFocus?: import('react').FocusEventHandler<HTMLButtonElement>,
 * variant?: 'primary'|'secondary'|'ghost'|'danger',
 * appearance?: 'default'|'sticker',
 * size?: 'compact'|'default'|'hero',
 * disabled?: boolean,
 * loading?: boolean,
 * leadingIcon?: import('react').ReactNode,
 * trailingIcon?: import('react').ReactNode,
 * fullWidth?: boolean,
 * type?: 'button'|'submit'|'reset',
 * form?: string,
 * className?: string,
 * 'aria-label'?: string,
 * 'aria-pressed'?: boolean,
 * 'aria-expanded'?: boolean,
 * 'aria-controls'?: string,
 * buttonRef?: import('react').Ref<HTMLButtonElement>,
 * }} props
 */
export function Button({
  children,
  onClick,
  onFocus,
  variant = 'secondary',
  appearance = 'default',
  size = 'default',
  disabled = false,
  loading = false,
  leadingIcon,
  trailingIcon,
  fullWidth = false,
  type = 'button',
  form,
  className = '',
  'aria-label': ariaLabel,
  'aria-pressed': ariaPressed,
  'aria-expanded': ariaExpanded,
  'aria-controls': ariaControls,
  buttonRef,
}) {
  const classes = [
    'ck-button',
    `ck-button--${variant}`,
    appearance === 'sticker' && variant !== 'ghost' ? 'ck-button--sticker' : '',
    size !== 'default' ? `ck-button--${size}` : '',
    fullWidth ? 'ck-button--full' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <button
      ref={buttonRef}
      type={type}
      form={form}
      className={classes}
      onClick={onClick}
      onFocus={onFocus}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      aria-label={ariaLabel}
      title={ariaLabel}
      aria-pressed={ariaPressed}
      aria-expanded={ariaExpanded}
      aria-controls={ariaControls}
      data-loading={loading || undefined}
    >
      {loading ? (
        <span className="ck-button__spinner" aria-hidden="true" />
      ) : null}
      <span
        className={`ck-button__content${loading ? ' ck-button__content--loading' : ''}`}
      >
        {leadingIcon}
        {children}
        {trailingIcon}
      </span>
    </button>
  );
}

/** @param {{name: string, label: string, title?: string, onClick?: import('react').MouseEventHandler<HTMLButtonElement>, pressed?: boolean, disabled?: boolean, type?: 'button'|'submit'|'reset', className?: string, buttonRef?: import('react').Ref<HTMLButtonElement>}} props */
export function IconButton({
  name,
  label,
  title = label,
  onClick,
  pressed,
  disabled,
  type = 'button',
  className = '',
  buttonRef,
}) {
  return (
    <button
      ref={buttonRef}
      type={type}
      className={`ck-icon-button ${className}`.trim()}
      aria-label={label}
      title={title}
      aria-pressed={typeof pressed === 'boolean' ? pressed : undefined}
      onClick={onClick}
      disabled={disabled}
    >
      <Icon name={name} />
    </button>
  );
}
