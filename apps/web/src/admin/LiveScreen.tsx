// Live control (SPEC.md "Screens", Admin 3). Filled in by the next commit.
import { useHostSnapshot } from "../round/useRound.ts";
import type { RoundHost } from "../round/host.ts";
import { LanguageScope } from "../i18n/index.tsx";

export function LiveScreen({ host }: { host: RoundHost }) {
  const { authority } = useHostSnapshot(host);
  const language = authority.state.config?.language ?? "en";
  return (
    <LanguageScope language={language}>
      <main className="min-h-dvh" />
    </LanguageScope>
  );
}
