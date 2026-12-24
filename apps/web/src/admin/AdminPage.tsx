// The admin's laptop (SPEC.md "Screens", Admin): resumes the round stored on
// this device, or shows setup. In single-device mode there are no phones to
// wait for, so setup leads straight to live control; the lobby with its QR
// code arrives with the phones (milestone 5).
import type { DebateConfig, Language, RejectionReason } from "@debate-timer/core";
import { useCallback, useEffect, useMemo, useState } from "react";
import { browserLanguage, LanguageScope } from "../i18n/index.tsx";
import { browserEnvironment } from "../round/browser.ts";
import { createRoundHost, openStoredRound } from "../round/host.ts";
import type { RoundHost } from "../round/host.ts";
import { indexedDbStore } from "../round/store.ts";
import { forgetTranscripts } from "../transcripts/forget.ts";
import { LiveScreen } from "./LiveScreen.tsx";
import { defaultForm } from "./setupModel.ts";
import { SetupFormView } from "./SetupForm.tsx";

type View = { kind: "loading" } | { kind: "setup" } | { kind: "live"; host: RoundHost };

export function AdminPage() {
  const env = useMemo(() => browserEnvironment(indexedDbStore()), []);
  const [view, setView] = useState<View>({ kind: "loading" });
  const [language, setLanguage] = useState<Language>(() => browserLanguage(navigator.languages));

  useEffect(() => {
    let cancelled = false;
    openStoredRound(env).then(
      (host) => {
        if (cancelled) host?.dispose();
        else setView(host === null ? { kind: "setup" } : { kind: "live", host });
        // No round open: no recording or transcript may stay on the laptop.
        if (host === null) forgetTranscripts();
      },
      // Storage unavailable (for example a private window): start a new round.
      () => cancelled || setView({ kind: "setup" }),
    );
    return () => {
      cancelled = true;
    };
  }, [env]);

  const closed = useCallback((roundLanguage: Language) => {
    forgetTranscripts();
    setLanguage(roundLanguage);
    setView({ kind: "setup" });
  }, []);

  if (view.kind === "loading") return null;

  if (view.kind === "live") return <LiveScreen host={view.host} onClosed={closed} />;

  const create = (config: DebateConfig): RejectionReason | null => {
    const host = createRoundHost(env);
    const rejection = host.send({ type: "CREATE_ROUND", config });
    if (rejection !== null) {
      host.dispose();
      return rejection;
    }
    setView({ kind: "live", host });
    return null;
  };

  return (
    <LanguageScope language={language}>
      <main className="min-h-dvh">
        <SetupFormView mode="create" initial={defaultForm(language)} onLanguageChange={setLanguage} onSubmit={create} />
      </main>
    </LanguageScope>
  );
}
