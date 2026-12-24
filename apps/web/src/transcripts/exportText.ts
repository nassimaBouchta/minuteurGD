// Export of the transcript as a text file (SPEC.md "Export and deletion"):
// the round's date, teams and speakers, then each speech's transcript. It
// never holds audio, the access code, device ids or claim tokens. Pure.
import type { DebateConfig } from "@debate-timer/core";
import { fillText } from "../i18n/index.tsx";
import type { Messages, SlotId } from "../i18n/index.tsx";
import { speakerName } from "../live/view.ts";
import type { TranscriptItem } from "./transcript.ts";

/** YYYY-MM-DD HH:MM in local time, Western digits. */
export function formatDateTime(at: number): string {
  const d = new Date(at);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
}

export function transcriptText(input: { config: DebateConfig; items: readonly TranscriptItem[]; t: Messages; at: number }): string {
  const { config, items, t, at } = input;
  const name = (id: string) => speakerName(config, id);
  const lines: string[] = [t.transcript.file.heading, `${t.transcript.file.date}: ${formatDateTime(at)}`];
  for (const side of ["prop", "opp"] as const) {
    const team = config.teams[side];
    lines.push(`${t.side[side]}: ${team.name} (${team.speakers.map((s) => s.name).join(", ")})`);
  }
  for (const item of items) {
    switch (item.kind) {
      case "speech":
        lines.push("", `== ${t.slot[item.slotId as SlotId] ?? item.slotId} · ${name(item.speakerId)} ==`);
        break;
      case "text":
        lines.push(`${name(item.speakerId)}: ${item.text}`);
        break;
      case "poi":
        lines.push(fillText(t.transcript.file.poi, { text: fillText(t.transcript.poi[item.mark], { name: name(item.askerId) }) }));
        break;
      case "gap":
        lines.push(fillText(t.transcript.file.gap, { text: t.transcript.gap[item.reason] }));
        break;
    }
  }
  return `${lines.join("\n")}\n`;
}

/** The file's name: transcript-2026-12-24-1930.txt */
export function transcriptFileName(at: number): string {
  return `transcript-${formatDateTime(at).replace(" ", "-").replace(":", "")}.txt`;
}
