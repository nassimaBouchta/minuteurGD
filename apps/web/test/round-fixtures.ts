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
