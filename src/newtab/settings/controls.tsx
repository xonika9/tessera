import { type ReactNode, useId } from "react";
import { Button as UiButton } from "#app/components/ui/button";
import { Label } from "#app/components/ui/label";
import {
  SelectContent,
  SelectGroup,
  SelectItem,
  Select as SelectRoot,
  SelectTrigger,
  SelectValue,
} from "#app/components/ui/select";
import { Separator } from "#app/components/ui/separator";
import { Slider as UiSlider } from "#app/components/ui/slider";
import { Switch } from "#app/components/ui/switch";
import { Tabs, TabsList, TabsTrigger } from "#app/components/ui/tabs";

/** Building blocks of the settings pane, composed from shadcn/ui (docs/DESIGN_TOKENS.md). */
export function SectionTitle({ children }: { children: ReactNode }) {
  return <h2 className="font-heading font-semibold text-xl tracking-tight">{children}</h2>;
}

export function Group({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      {title && (
        <>
          <Separator />
          <h3 className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
            {title}
          </h3>
        </>
      )}
      {children}
    </section>
  );
}

/** Label on the left, control on the right. */
export function Row({
  label,
  children,
  htmlFor,
  labelId,
  disabled,
}: {
  label: string;
  children: ReactNode;
  htmlFor?: string;
  labelId?: string;
  disabled?: boolean;
}) {
  return (
    <div className="flex min-h-8 items-center gap-4" data-disabled={disabled || undefined}>
      <Label
        id={labelId}
        htmlFor={htmlFor}
        className="w-44 shrink-0 font-normal leading-snug text-foreground data-disabled:opacity-50"
        data-disabled={disabled || undefined}
      >
        {label}
      </Label>
      <div className="flex min-w-0 flex-1 items-center gap-3">{children}</div>
    </div>
  );
}

export function Hint({ children }: { children: ReactNode }) {
  return <p className="text-muted-foreground text-xs leading-relaxed">{children}</p>;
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
  const labelId = useId();
  return (
    <Row label={label} labelId={labelId} disabled={disabled}>
      <UiSlider
        className="max-w-64"
        aria-labelledby={labelId}
        value={[value]}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        data-testid={testId}
        onValueChange={(next) => onChange(Array.isArray(next) ? (next[0] ?? min) : next)}
      />
      <output className="w-14 shrink-0 text-right text-muted-foreground text-sm tabular-nums">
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
  const id = useId();
  return (
    <div className="flex min-h-8 items-center gap-3">
      <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onChange} />
      <Label htmlFor={id} className="font-normal">
        {label}
      </Label>
    </div>
  );
}

/** Segmented control (shadcn `Tabs` without panels) for 2–4 mutually exclusive options. */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled,
  testId,
}: {
  /** Accessible name of the tab list. */
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  disabled?: boolean;
  testId?: string;
}) {
  return (
    <Tabs value={value} onValueChange={(next) => onChange(next as T)} data-testid={testId}>
      <TabsList aria-label={label}>
        {options.map((option) => (
          <TabsTrigger key={option.value} value={option.value} disabled={disabled} className="px-3">
            {option.label}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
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
    <Row label={label} htmlFor={id} disabled={disabled}>
      <ColorInput id={id} value={value} disabled={disabled} onChange={onChange} />
      <span className="font-mono text-muted-foreground text-xs">{value.toUpperCase()}</span>
    </Row>
  );
}

/** Native color picker in a shadcn-sized swatch (shadcn/ui has no color input). */
export function ColorInput({
  id,
  value,
  onChange,
  disabled,
  label,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  label?: string;
}) {
  return (
    <input
      id={id}
      type="color"
      aria-label={label}
      className="h-8 w-10 shrink-0 cursor-pointer rounded-lg border border-input bg-transparent p-1 outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded-md [&::-webkit-color-swatch]:border-0"
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

export function Select<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled,
  testId,
}: {
  label: string;
  value: T;
  /** `depth` indents nested folders. */
  options: { value: T; label: string; depth?: number }[];
  onChange: (value: T) => void;
  disabled?: boolean;
  testId?: string;
}) {
  const id = useId();
  return (
    <Row label={label} htmlFor={id} disabled={disabled}>
      <SelectRoot
        items={options}
        value={value}
        disabled={disabled}
        onValueChange={(next) => {
          if (next !== null) onChange(next as T);
        }}
      >
        <SelectTrigger id={id} className="min-w-52" data-testid={testId}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent alignItemWithTrigger={false}>
          <SelectGroup>
            {options.map((option) => (
              <SelectItem
                key={option.value}
                value={option.value}
                style={{ paddingLeft: `${6 + (option.depth ?? 0) * 12}px` }}
              >
                {option.label}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </SelectRoot>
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
    <UiButton type="button" variant={primary ? "default" : "outline"} onClick={onClick}>
      {children}
    </UiButton>
  );
}
