// A round driven through core, as the admin taps it, for the transcript tests.
import { createAuthority, createWsdConfig, handle, tick } from "@debate-timer/core";
import type { Authority, Command, DebateConfig } from "@debate-timer/core";

export const T0 = 1_000_000;

export function testConfig(recording = true): DebateConfig {
  return createWsdConfig({
    prop: { name: "Lycée Ibn Rochd", speakers: ["Sara", "Nadia", "Omar"] },
    opp: { name: "مدرسة الأطلس", speakers: ["علي", "Lina", "Karim"] },
    recording,
  });
}

export class Driver {
  authority: Authority = createAuthority();

  constructor(config: DebateConfig = testConfig(), at = T0) {
    this.send({ type: "CREATE_ROUND", config }, at);
  }

  send(command: Command, at: number): void {
    const result = handle(this.authority, { from: { role: "admin" }, command }, at);
    if (result.rejection !== null) throw new Error(`${command.type} rejected: ${result.rejection}`);
    this.authority = result.authority;
  }

  tick(at: number): void {
    this.authority = tick(this.authority, at).authority;
  }

  get log() {
    return this.authority.log;
  }

  get config(): DebateConfig {
    const config = this.authority.state.config;
    if (config === null) throw new Error("no round");
    return config;
  }

  /** The version of the latest SPEECH_STARTED. */
  get speech(): number {
    const started = [...this.log].reverse().find((e) => e.type === "SPEECH_STARTED");
    if (started === undefined) throw new Error("no speech");
    return started.version;
  }
}

/** A round the controller follows, as it follows the round host. */
export class Round extends Driver {
  private readonly listeners = new Set<() => void>();
  getSnapshot = () => ({ authority: this.authority });
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  override send(command: Command, at: number): void {
    super.send(command, at);
    this.listeners?.forEach((listener) => listener());
  }
}

/** Authority time and timers, moved by hand. */
export class Clock {
  now = T0;
  private timers: { at: number; fn: () => void; id: number }[] = [];
  private nextId = 0;
  setTimer = (delayMs: number, fn: () => void) => {
    const id = this.nextId++;
    this.timers.push({ at: this.now + delayMs, fn, id });
    return () => {
      this.timers = this.timers.filter((t) => t.id !== id);
    };
  };
  /** Moves time forward, firing every timer that falls due on the way. */
  advance(ms: number) {
    const target = this.now + ms;
    for (;;) {
      const due = this.timers.filter((t) => t.at <= target).sort((a, b) => a.at - b.at || a.id - b.id)[0];
      if (due === undefined) break;
      this.timers = this.timers.filter((t) => t !== due);
      this.now = due.at;
      due.fn();
    }
    this.now = target;
  }
}
