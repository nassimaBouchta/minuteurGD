import { formatClock } from "../format.ts";

/**
 * Time left as m:ss, rounded up to the whole second (SPEC.md "Clock display").
 * Always left-to-right with digits of equal width, so it reads the same and
 * does not jiggle on an Arabic screen.
 */
export function Countdown({ ms, className = "", testId }: { ms: number; className?: string; testId?: string }) {
  return (
    <span dir="ltr" data-testid={testId} className={`tabular-nums ${className}`}>
      {formatClock(ms)}
    </span>
  );
}
