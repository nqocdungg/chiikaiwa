import { useId } from 'react';
import { FormField } from '../../../components/ui/forms.jsx';

/**
 * Accessible multiline text input bound to shared FormField semantics.
 *
 * @param {import('react').TextareaHTMLAttributes<HTMLTextAreaElement> & {
 *   label: string,
 *   helperText?: string,
 *   error?: string,
 * }} props
 */
export function TextareaField({
  id: providedId,
  label,
  helperText,
  error,
  required,
  className = '',
  ...props
}) {
  const generatedId = useId();
  const id = providedId ?? `ck-textarea-${generatedId}`;
  const describedBy = error
    ? `${id}-error`
    : helperText
      ? `${id}-helper`
      : undefined;

  return (
    <FormField
      label={label}
      htmlFor={id}
      helperText={helperText}
      error={error}
      required={required}
    >
      <textarea
        {...props}
        id={id}
        required={required}
        className={`ck-input ck-admin-textarea ${className}`.trim()}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={describedBy}
      />
    </FormField>
  );
}
