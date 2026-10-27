'use client'

import { useEffect, useState, type ComponentProps, type FocusEvent } from 'react'
import { Field, inputCls } from '@/components/ui'

type Common = { name: string; label: string; error?: string; hint?: string; required?: boolean }
type Control = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement

// Felet visas först när fältet lämnas och försvinner så fort man börjar rätta det.
// Serverns fel ligger kvar tills fältet ändras.
function blurMessage(el: Control, label: string, required?: boolean): string | undefined {
  const name = /^.[a-zåäö]/.test(label) ? label.charAt(0).toLowerCase() + label.slice(1) : label
  if (required && !el.value.trim()) return el instanceof HTMLSelectElement ? `Välj ${name}.` : `Fyll i ${name}.`
  if (!el.value) return undefined
  if (el.validity.typeMismatch && el.getAttribute('type') === 'email') return 'Skriv e-postadressen som namn@foretag.se.'
  if (el.validity.tooShort && 'minLength' in el) return `Använd minst ${el.minLength} tecken.`
  if (el.validity.badInput) return `Kontrollera ${name}.`
  return undefined
}

function useFieldError(serverError: string | undefined, label: string, required?: boolean) {
  const [local, setLocal] = useState<string>()
  const [edited, setEdited] = useState(false)
  useEffect(() => setEdited(false), [serverError])
  return {
    error: local ?? (edited ? undefined : serverError),
    onBlur: (e: FocusEvent<Control>) => setLocal(blurMessage(e.currentTarget, label, required)),
    onEdit: () => {
      setLocal(undefined)
      setEdited(true)
    },
  }
}

export function TextField({ name, label, error, hint, required, onBlur, onChange, ...props }: Common & ComponentProps<'input'>) {
  const f = useFieldError(error, label, required)
  return (
    <Field name={name} label={label} error={f.error} hint={hint} required={required}>
      <input
        id={name}
        name={name}
        aria-invalid={!!f.error}
        aria-required={required || undefined}
        aria-describedby={f.error ? `${name}-error` : undefined}
        className={inputCls}
        onBlur={(e) => {
          f.onBlur(e)
          onBlur?.(e)
        }}
        onChange={(e) => {
          f.onEdit()
          onChange?.(e)
        }}
        onInput={f.onEdit}
        {...props}
      />
    </Field>
  )
}

export function TextArea({ name, label, error, hint, required, onBlur, onChange, ...props }: Common & ComponentProps<'textarea'>) {
  const f = useFieldError(error, label, required)
  return (
    <Field name={name} label={label} error={f.error} hint={hint} required={required}>
      <textarea
        id={name}
        name={name}
        rows={3}
        aria-invalid={!!f.error}
        aria-required={required || undefined}
        aria-describedby={f.error ? `${name}-error` : undefined}
        className={inputCls}
        onBlur={(e) => {
          f.onBlur(e)
          onBlur?.(e)
        }}
        onChange={(e) => {
          f.onEdit()
          onChange?.(e)
        }}
        onInput={f.onEdit}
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
  onBlur,
  onChange,
  ...props
}: Common & ComponentProps<'select'> & { options: [string, string][]; placeholder?: string }) {
  const f = useFieldError(error, label, required)
  return (
    <Field name={name} label={label} error={f.error} hint={hint} required={required}>
      <select
        id={name}
        name={name}
        aria-invalid={!!f.error}
        aria-required={required || undefined}
        aria-describedby={f.error ? `${name}-error` : undefined}
        className={inputCls}
        onBlur={(e) => {
          f.onBlur(e)
          onBlur?.(e)
        }}
        onChange={(e) => {
          f.onEdit()
          onChange?.(e)
        }}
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
      </legend>
      <div className={`grid gap-2 ${cols}`}>
        {options.map(([v, text]) => (
          <label
            key={v}
            className={`flex min-h-12 cursor-pointer items-center justify-center rounded-lg border px-3 text-center text-sm font-semibold transition-colors ${
              value === v ? 'border-accent bg-accent/10 text-accent-dark' : 'border-line bg-surface hover:bg-canvas'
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

// Snabbval under ett fält. Fyller antingen ett vanligt fält (targetName) eller ett state (onSelect).
export function QuickChips({
  targetName,
  values,
  items,
  currentValue,
  onSelect,
}: {
  targetName?: string
  values?: string[]
  items?: string[]
  currentValue?: string
  onSelect?: (val: string) => void
}) {
  const list = values ?? items ?? []
  if (!list.length) return null

  function applyValue(val: string) {
    if (onSelect) {
      onSelect(val)
    }
    if (targetName) {
      const el = document.getElementById(targetName) as HTMLInputElement | HTMLTextAreaElement | null
      if (!el) return
      el.value = val
      el.dispatchEvent(new Event('input', { bubbles: true }))
      el.dispatchEvent(new Event('change', { bubbles: true }))
      el.focus()
    }
  }

  return (
    <div className="flex flex-wrap gap-1.5 pt-1">
      {list.map((v) => {
        const active = currentValue !== undefined && currentValue === v
        return (
          <button
            key={v}
            type="button"
            onClick={() => applyValue(v)}
            className={`min-h-11 rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors ${
              active
                ? 'border-accent bg-accent text-white'
                : 'border-line bg-canvas text-ink hover:border-accent hover:bg-accent/10 active:bg-accent active:text-white'
            }`}
          >
            {v}
          </button>
        )
      })}
    </div>
  )
}
