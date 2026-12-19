// Change settings during the round (CONFIG_UPDATED, SPEC.md "Debate setup").
// The form disables what the authority would reject, using settingsLocks.
import { settingsLocks } from "@debate-timer/core";
import type { DebateConfig, RoundState } from "@debate-timer/core";
import { useState } from "react";
import type { RoundHost } from "../round/host.ts";
import { formFromConfig } from "./setupModel.ts";
import { SetupFormView } from "./SetupForm.tsx";

export function SettingsPanel({
  host,
  state,
  config,
  now,
  onDone,
}: {
  host: RoundHost;
  state: RoundState;
  config: DebateConfig;
  now: number;
  onDone: () => void;
}) {
  // The form starts from the config as it was when the panel opened.
  const [initial] = useState(() => formFromConfig(config));
  return (
    <SetupFormView
      mode="edit"
      initial={initial}
      running={{ config, locks: settingsLocks(state, now) }}
      onCancel={onDone}
      onSubmit={(next) => {
        // Saving without a change adds nothing to the log.
        if (JSON.stringify(next) === JSON.stringify(config)) {
          onDone();
          return null;
        }
        const rejection = host.send({ type: "UPDATE_CONFIG", config: next });
        if (rejection === null) onDone();
        return rejection;
      }}
    />
  );
}
