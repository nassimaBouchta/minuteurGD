// React bindings for the round host and the frame clock.
import { useEffect, useState, useSyncExternalStore } from "react";
import type { HostSnapshot, RoundHost } from "./host.ts";

/** The host's current snapshot; re-renders on every change. Catches up when the tab comes back into view. */
export function useHostSnapshot(host: RoundHost): HostSnapshot {
  const snapshot = useSyncExternalStore(host.subscribe, host.getSnapshot);
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") host.catchUp();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [host]);
  return snapshot;
}

/**
 * Authority time, refreshed on every animation frame (SPEC.md "Time sync"):
 * the screen derives time left from the state and this value, never from a
 * ticking counter. On the admin device, authority time is its own clock.
 */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let id = requestAnimationFrame(function frame() {
      setNow(Date.now());
      id = requestAnimationFrame(frame);
    });
    return () => cancelAnimationFrame(id);
  }, []);
  return now;
}
