import {
  useId,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type RefObject,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";

/** Minimal, accessible building blocks. Styling lives in styles.css (logical properties, RTL first). */

type ButtonVariant = "primary" | "secondary" | "quiet" | "danger";

export function Button({
  variant = "secondary",
  busy = false,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; busy?: boolean }) {
  return (
    <button
      type="button"
      {...rest}
      className={`sp-button sp-button--${variant}${className ? ` ${className}` : ""}`}
      disabled={rest.disabled || busy}
      aria-busy={busy || undefined}
    >
      {busy ? <span className="sp-spinner" aria-hidden="true" /> : null}
      {children}
    </button>
  );
}

interface FieldProps {
  label: string;
  hint?: string;
  error?: string | undefined;
  optionalLabel?: string;
  children: (ids: { id: string; describedBy: string | undefined; invalid: boolean }) => ReactNode;
}

/** Label + control + hint + error, wired for screen readers. */
export function Field({ label, hint, error, optionalLabel, children }: FieldProps) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;
  return (
    <div className="sp-field">
      <label className="sp-field__label" htmlFor={id}>
        {label}
        {optionalLabel ? <span className="sp-muted"> ({optionalLabel})</span> : null}
      </label>
      {children({ id, describedBy, invalid: !!error })}
      {hint ? (
        <span className="sp-field__hint" id={hintId}>
          {hint}
        </span>
      ) : null}
      {error ? (
        <span className="sp-field__error" id={errorId}>
          {error}
        </span>
      ) : null}
    </div>
  );
}

type Common = { label: string; hint?: string; error?: string | undefined; optionalLabel?: string };

export function TextField({
  label,
  hint,
  error,
  optionalLabel,
  ...input
}: Common & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <Field
      label={label}
      {...(hint ? { hint } : {})}
      error={error}
      {...(optionalLabel ? { optionalLabel } : {})}
    >
      {({ id, describedBy, invalid }) => (
        <input
          className="sp-input"
          id={id}
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
          {...input}
        />
      )}
    </Field>
  );
}

export function SelectField({
  label,
  hint,
  error,
  optionalLabel,
  options,
  ...select
}: Common & SelectHTMLAttributes<HTMLSelectElement> & { options: { value: string; label: string }[] }) {
  return (
    <Field
      label={label}
      {...(hint ? { hint } : {})}
      error={error}
      {...(optionalLabel ? { optionalLabel } : {})}
    >
      {({ id, describedBy, invalid }) => (
        <select
          className="sp-select"
          id={id}
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
          {...select}
        >
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

export function TextAreaField({
  label,
  hint,
  error,
  optionalLabel,
  ...area
}: Common & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <Field
      label={label}
      {...(hint ? { hint } : {})}
      error={error}
      {...(optionalLabel ? { optionalLabel } : {})}
    >
      {({ id, describedBy, invalid }) => (
        <textarea
          className="sp-textarea"
          id={id}
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
          {...area}
        />
      )}
    </Field>
  );
}

export function Checkbox({
  label,
  hint,
  ...input
}: { label: string; hint?: string } & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  return (
    <div className="sp-field">
      <label className="sp-check" htmlFor={id}>
        <input type="checkbox" id={id} aria-describedby={hint ? `${id}-hint` : undefined} {...input} />
        <span>{label}</span>
      </label>
      {hint ? (
        <span className="sp-field__hint" id={`${id}-hint`}>
          {hint}
        </span>
      ) : null}
    </div>
  );
}

export type BadgeTone = "neutral" | "ok" | "peak" | "warn" | "danger" | "estimate";

export function Badge({ tone = "neutral", children }: { tone?: BadgeTone; children: ReactNode }) {
  return <span className={`sp-badge${tone === "neutral" ? "" : ` sp-badge--${tone}`}`}>{children}</span>;
}

/** Number with tabular digits, isolated from the surrounding right-to-left text. */
export function Num({ children }: { children: ReactNode }) {
  return <bdi className="sp-num">{children}</bdi>;
}

export function PageHeader({ title, lead, action }: { title: string; lead?: string; action?: ReactNode }) {
  return (
    <header className="sp-page-header">
      <div>
        <h1>{title}</h1>
        {lead ? <p className="sp-page-header__lead">{lead}</p> : null}
      </div>
      {action ?? null}
    </header>
  );
}

export function Section({
  title,
  children,
  action,
  headingRef,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
  /** Focuses the heading (a wizard step), so a screen reader announces the new step. */
  headingRef?: RefObject<HTMLHeadingElement | null>;
}) {
  const id = useId();
  return (
    <section className="sp-section" aria-labelledby={id}>
      <div
        className="sp-cluster"
        style={{ justifyContent: "space-between", marginBlockEnd: "var(--sp-space-4)" }}
      >
        <h2 id={id} ref={headingRef} tabIndex={headingRef ? -1 : undefined} style={{ margin: 0 }}>
          {title}
        </h2>
        {action ?? null}
      </div>
      {children}
    </section>
  );
}

export function Figures({ items }: { items: { label: string; value: ReactNode; note?: ReactNode }[] }) {
  return (
    <dl className="sp-figures">
      {items.map((it) => (
        <div className="sp-figure" key={it.label}>
          <dt>{it.label}</dt>
          <dd>{it.value}</dd>
          {it.note ? <dt className="sp-muted">{it.note}</dt> : null}
        </div>
      ))}
    </dl>
  );
}

export function EmptyState({
  title,
  children,
  action,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="sp-empty">
      <h3>{title}</h3>
      {children}
      {action ?? null}
    </div>
  );
}

export function Alert({
  tone = "error",
  title,
  children,
}: {
  tone?: "error" | "warn" | "info";
  title: string;
  children?: ReactNode;
}) {
  return (
    <div
      className={`sp-alert${tone === "info" ? "" : ` sp-alert--${tone}`}`}
      role={tone === "error" ? "alert" : "status"}
    >
      <strong>{title}</strong>
      {children}
    </div>
  );
}

/**
 * Horizontal scroll container for a wide table. Named and focusable, so keyboard users can scroll it
 * (axe scrollable-region-focusable, WCAG 2.1.1).
 */
export function TableScroll({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="sp-table-wrap" role="region" aria-label={label} tabIndex={0}>
      {children}
    </div>
  );
}

export function Loading({ label }: { label: string }) {
  return (
    <div className="sp-cluster" role="status">
      <span className="sp-spinner" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}
