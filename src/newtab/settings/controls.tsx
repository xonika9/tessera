import { type ReactNode, useId } from "react";

/** Building blocks of the settings pane (docs/DESIGN_TOKENS.md → Settings window). */
export function SectionTitle({ children }: { children: ReactNode }) {
  return <h2 className="settings-heading">{children}</h2>;
}

export function Group({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="settings-group">
      {title && <h3 className="settings-subheading">{title}</h3>}
      {children}
    </section>
  );
}

export function Row({
  label,
  children,
  htmlFor,
}: {
  label: string;
  children: ReactNode;
  htmlFor?: string;
}) {
  return (
    <div className="settings-row">
      <label className="settings-label" htmlFor={htmlFor}>
        {label}
      </label>
      <div className="settings-control">{children}</div>
    </div>
  );
}

export function Hint({ children }: { children: ReactNode }) {
  return <p className="settings-hint">{children}</p>;
}

interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  format?: (value: number) => string;
  onChange: (value: number) => void;
  testId?: string;
  disabled?: boolean;
}

export function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  format,
  onChange,
  testId,
  disabled,
}: SliderProps) {
  const id = useId();
  return (
    <Row label={label} htmlFor={id}>
      <input
        id={id}
        className="settings-slider"
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        data-testid={testId}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <output className="settings-value" htmlFor={id}>
        {format ? format(value) : value}
      </output>
    </Row>
  );
}

export function Toggle({
  label,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className="settings-toggle" data-disabled={disabled || undefined}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>{label}</span>
    </label>
  );
}

export function RadioGroup<T extends string>({
  name,
  value,
  options,
  onChange,
  inline,
  disabled,
}: {
  name: string;
  value: T;
  /** `extra` renders next to the option (e.g. the file picker of "From file"). */
  options: { value: T; label: string; extra?: ReactNode }[];
  onChange: (value: T) => void;
  inline?: boolean;
  disabled?: boolean;
}) {
  return (
    <div className={`settings-radios${inline ? " settings-radios--inline" : ""}`} role="radiogroup">
      {options.map((option) => (
        <div key={option.value} className="settings-radio-row">
          <label className="settings-radio" data-disabled={disabled || undefined}>
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              disabled={disabled}
              onChange={() => onChange(option.value)}
            />
            <span>{option.label}</span>
          </label>
          {option.extra}
        </div>
      ))}
    </div>
  );
}

export function ColorField({
  label,
  value,
  onChange,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <Row label={label} htmlFor={id}>
      <input
        id={id}
        className="settings-color"
        type="color"
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      />
      <span className="settings-value settings-value--mono">{value.toUpperCase()}</span>
    </Row>
  );
}

export function Select<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <Row label={label} htmlFor={id}>
      <select
        id={id}
        className="settings-select"
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value as T)}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </Row>
  );
}

export function Button({
  children,
  onClick,
  primary,
}: {
  children: ReactNode;
  onClick: () => void;
  primary?: boolean;
}) {
  return (
    <button
      type="button"
      className={`dialog-button ${primary ? "dialog-button--primary" : "dialog-button--outline"}`}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
