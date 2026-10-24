import type { ComponentProps } from 'react'
import { Field, inputCls } from '@/components/ui'

type Common = { name: string; label: string; error?: string; hint?: string; required?: boolean }

export function TextField({ name, label, error, hint, required, ...props }: Common & ComponentProps<'input'>) {
  return (
    <Field name={name} label={label} error={error} hint={hint} required={required}>
      <input
        id={name}
        name={name}
        aria-invalid={!!error}
        aria-describedby={error ? `${name}-error` : undefined}
        className={inputCls}
        {...props}
      />
    </Field>
  )
}

export function TextArea({ name, label, error, hint, required, ...props }: Common & ComponentProps<'textarea'>) {
  return (
    <Field name={name} label={label} error={error} hint={hint} required={required}>
      <textarea
        id={name}
        name={name}
        rows={3}
        aria-invalid={!!error}
        aria-describedby={error ? `${name}-error` : undefined}
        className={inputCls}
        {...props}
      />
    </Field>
  )
}

export function SelectField({
  name,
  label,
  error,
  hint,
  required,
  options,
  placeholder,
  ...props
}: Common & ComponentProps<'select'> & { options: [string, string][]; placeholder?: string }) {
  return (
    <Field name={name} label={label} error={error} hint={hint} required={required}>
      <select
        id={name}
        name={name}
        aria-invalid={!!error}
        aria-describedby={error ? `${name}-error` : undefined}
        className={inputCls}
        {...props}
      >
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options.map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </select>
    </Field>
  )
}

// Stora knappar för statusval – lättare att träffa med handske än en select.
export function StatusChoice({
  name,
  label,
  options,
  value,
  onChange,
  error,
  required,
}: {
  name: string
  label: string
  required?: boolean
  options: [string, string][]
  value: string
  onChange: (v: string) => void
  error?: string
}) {
  const cols = options.length === 3 ? 'grid-cols-3' : 'grid-cols-2 sm:grid-cols-4'
  return (
    <fieldset className="space-y-1.5">
      <legend className="mb-1.5 text-sm font-medium">
        {label}
        {required && <span className="text-bad"> *</span>}
      </legend>
      <div className={`grid gap-2 ${cols}`}>
        {options.map(([v, text]) => (
          <label
            key={v}
            className={`flex min-h-12 cursor-pointer items-center justify-center rounded-lg border px-3 text-center text-sm font-semibold ${
              value === v ? 'border-accent bg-accent/10 text-accent-dark' : 'border-line bg-surface'
            }`}
          >
            <input
              type="radio"
              name={name}
              value={v}
              checked={value === v}
              onChange={() => onChange(v)}
              className="sr-only"
            />
            {text}
          </label>
        ))}
      </div>
      {error && <p className="text-sm font-medium text-bad">{error}</p>}
    </fieldset>
  )
}

export function Suggestions({ id, values }: { id: string; values: string[] }) {
  if (!values.length) return null
  return (
    <datalist id={id}>
      {values.map((v) => (
        <option key={v} value={v} />
      ))}
    </datalist>
  )
}
