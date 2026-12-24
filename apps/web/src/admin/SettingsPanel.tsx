// Change settings during the round (CONFIG_UPDATED, SPEC.md "Debate setup").
// The form disables what the authority would reject, using settingsLocks.
// The panel also leads to the event log (SPEC.md "Admin live screen on the
// projector"), which opens in its place; once the round is finished, the
// settings say why they can no longer change, and the log stays reachable.
import { settingsLocks } from "@debate-timer/core";
import type { Check, DebateConfig, RoundState } from "@debate-timer/core";
import { useState } from "react";
import { Button, Reason } from "../components/ui.tsx";
import { useT } from "../i18n/index.tsx";
import type { RoundHost } from "../round/host.ts";
import { formFromConfig } from "./setupModel.ts";
import { SetupFormView } from "./SetupForm.tsx";

export function SettingsPanel({
  host,
  state,
  config,
  now,
  settings,
  onDone,
  onLog,
}: {
  host: RoundHost;
  state: RoundState;
  config: DebateConfig;
  now: number;
  /** Whether the settings can change (not once the round is finished). */
  settings: Check;
  onDone: () => void;
  onLog: () => void;
}) {
  const t = useT();
  // The form starts from the config as it was when the panel opened.
  const [initial] = useState(() => formFromConfig(config));
  const log = (
    <Button size="sm" onClick={onLog} data-testid="open-log">
      {t.controls.log}
    </Button>
  );
  if (!settings.ok) {
    return (
      <section className="flex flex-col items-start gap-4 p-6">
        <div className="flex w-full flex-wrap items-center justify-between gap-3">
          <h1 className="text-3xl font-bold">{t.setup.settings}</h1>
          {log}
        </div>
        <Reason>{t.rejection[settings.reason]}</Reason>
      </section>
    );
  }
  return (
    <SetupFormView
      mode="edit"
      initial={initial}
      running={{ config, locks: settingsLocks(state, now) }}
      aside={log}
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
