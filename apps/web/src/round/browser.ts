// The host's environment in the browser: the laptop's clock and setTimeout.
import type { HostEnvironment, RoundStore } from "./host.ts";

export function browserEnvironment(store: RoundStore): HostEnvironment {
  return {
    now: () => Date.now(),
    setTimer(delayMs, fn) {
      const id = setTimeout(fn, delayMs);
      return () => clearTimeout(id);
    },
    store,
  };
}
