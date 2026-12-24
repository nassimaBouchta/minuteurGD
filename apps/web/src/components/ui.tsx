// Shared controls, styled as SPEC.md "Buttons" says. Green and red appear only
// on Accept and Decline, so form errors use the accent colours, never red.
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from "react";

export type ButtonVariant = "primary" | "secondary" | "accept" | "later" | "decline";

const VARIANTS: Record<ButtonVariant, string> = {
  primary: "bg-ink text-on-ink border-ink",
  secondary: "bg-bg text-ink border-ink",
  accept: "bg-accept text-on-ink border-accept",
  later: "bg-accent text-ink border-accent",
  decline: "bg-decline text-on-ink border-decline",
};

/**
 * Tighter on a phone, so the bars and the popups keep their buttons on fewer
 * rows, but never under 12 px between a label and its border. `icon`: a
 * square button around an icon (the settings gear), 44 px or more.
 */
const SIZES = {
  sm: "px-4 py-1.5 text-sm max-sm:px-3",
  md: "px-4 py-2 text-base max-sm:px-3 max-sm:text-sm short:px-3 short:text-sm",
  lg: "px-6 py-3 text-xl",
  icon: "min-w-11 p-2 text-sm",
};

const FOCUS = "focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ink";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: keyof typeof SIZES };

/** At least 44 px tall on every screen. Disabled buttons are drawn at 40% opacity; write the reason beside them with <Reason>. */
export function Button({ variant = "secondary", size = "md", className = "", type = "button", ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center gap-2 rounded-lg border-2 font-semibold min-h-11 disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS} ${VARIANTS[variant]} ${SIZES[size]} ${className}`}
      {...rest}
    />
  );
}

/**
 * Why a control is disabled, written beside it (SPEC.md "Buttons"): in full
 * ink, never faded with the control, and large enough to read from the room.
 */
export function Reason({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <span className={`text-[clamp(1.125rem,2.2vmin,1.5rem)] leading-tight font-semibold text-ink ${className}`}>{children}</span>;
}

/** A field's error: ink text on the soft accent, never red. */
export function FieldError({ children }: { children: ReactNode }) {
  return <span className="w-fit rounded bg-accent-soft px-2 py-0.5 text-sm font-semibold text-ink">{children}</span>;
}

const control = (invalid: boolean) =>
  `w-full rounded-md border-2 border-ink px-3 py-2 text-base text-ink disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS} ${invalid ? "bg-accent-soft" : "bg-bg"}`;

export function TextInput({ invalid = false, className = "", ...rest }: InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }) {
  return <input type="text" aria-invalid={invalid} className={`${control(invalid)} ${className}`} {...rest} />;
}

export function Select({ className = "", ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={`${control(false)} ${className}`} {...rest} />;
}

/** A label above its control, with an optional hint, error or lock reason below. */
export function Field({
  label,
  htmlFor,
  error,
  note,
  children,
}: {
  label: ReactNode;
  htmlFor: string;
  error?: ReactNode;
  note?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={htmlFor} className="text-sm font-semibold">
        {label}
      </label>
      {children}
      {note !== undefined && <Reason>{note}</Reason>}
      {error !== undefined && <FieldError>{error}</FieldError>}
    </div>
  );
}

/** A name inside plain text, such as a <select> option, isolated with FSI/PDI marks like <bdi> does. */
export function isolate(name: string): string {
  return `\u2068${name}\u2069`;
}
