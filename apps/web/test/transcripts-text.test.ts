// The made-up phrase filter, the overlap removal and the order of captions,
// gaps included (SPEC.md "Made-up phrases", "Captions", "The round's
// transcript"), with fake chunks and fake transcription answers.
import { describe, expect, it } from "vitest";
import { MESSAGES } from "../src/i18n/index.tsx";
import { transcriptText } from "../src/transcripts/exportText.ts";
import { filterMadeUp, normalize } from "../src/transcripts/phrases.ts";
import type { Segment } from "../src/transcripts/phrases.ts";
import { buildTranscript, keptWords } from "../src/transcripts/transcript.ts";
import type { TranscriptChunk } from "../src/transcripts/transcript.ts";
import { Driver, T0 } from "./round-fixtures.ts";

/** A segment from words at the given times (seconds). */
function seg(...words: [string, number, number][]): Segment {
  return { text: words.map((w) => w[0]).join(""), start: words[0]?.[1] ?? 0, end: words.at(-1)?.[2] ?? 0, words: words.map(([word, start, end]) => ({ word, start, end })) };
}

function chunk(speech: number, seq: number, at: number, fields: Partial<TranscriptChunk> = {}): TranscriptChunk {
  return {
    id: `${speech}-${seq}`,
    speech,
    slotId: "prop-1st",
    seq,
    pieces: [{ offset: 0, at, length: 6 }],
    duration: 6,
    overlapS: seq === 0 ? 0 : 1,
    cutAt: at + 6_000,
    status: "done",
    late: false,
    segments: [seg([` mot${seq}`, 2, 2.5])],
    ...fields,
  };
}

const texts = (items: ReturnType<typeof buildTranscript>["items"]) =>
  items.filter((i) => i.kind !== "speech").map((i) => (i.kind === "text" ? i.text : i.kind === "gap" ? `[${i.reason}]` : `[poi ${i.mark}]`));

describe("made-up phrases", () => {
  it("drops a segment whose whole text is a known phrase, ignoring case, punctuation and Arabic short vowels", () => {
    const segments = [seg([" Bonjour à tous.", 0, 1]), seg([" sous-titrage ST'501", 1, 2]), seg([" اشْتَرِكُوا فِي القَناة!", 2, 3]), seg([" Thanks for watching!", 3, 4])];
    expect(filterMadeUp(segments, "fr").map((s) => s.text)).toEqual([" Bonjour à tous."]);
  });

  it("keeps a sentence that only contains a known phrase", () => {
    const segments = [seg([" Merci d'avoir regardé cette vidéo, disait-il, mais le débat continue.", 0, 3])];
    expect(filterMadeUp(segments, "fr")).toHaveLength(1);
  });

  it("keeps a segment repeated three or more times in a row once, and keeps a repeat said twice", () => {
    const loop = Array.from({ length: 4 }, (_, i) => seg([" The water is not the same.", i, i + 1]));
    const twice = [seg([" No, no.", 5, 6]), seg([" No, no.", 6, 7])];
    expect(filterMadeUp([...loop, ...twice], "en").map((s) => s.text)).toEqual([" The water is not the same.", " No, no.", " No, no."]);
  });

  it("compares text the same way in every language", () => {
    expect(normalize("  Sous-Titrage  ST’ 501 ")).toBe(normalize("sous titrage st' 501"));
    expect(normalize("ترجمة نانسي قنقر")).toBe(normalize("تَرْجَمَة نانسي قنقر"));
  });
});

describe("overlap removal", () => {
  const first = chunk(5, 0, T0, { segments: [seg([" et", 4.6, 5.0], [" non", 5.0, 5.4], [" dirigeant.", 5.4, 5.9])] });
  const second = chunk(5, 1, T0 + 5_000, { segments: [seg([" non", 0.0, 0.4], [" dirigeant.", 0.4, 0.9], [" Ensuite", 1.2, 1.6])] });

  it("keeps a word heard in two chunks from the chunk whose half of the overlap holds its middle", () => {
    expect(keptWords(first, undefined, second).map((w) => w.text)).toEqual([" et", " non"]);
    expect(keptWords(second, first, undefined).map((w) => w.text)).toEqual([" dirigeant.", " Ensuite"]);
  });

  it("keeps every word of a chunk while the other one's text is not back", () => {
    expect(keptWords(first, undefined, { ...second, status: "waiting", segments: undefined }).map((w) => w.text)).toEqual([" et", " non", " dirigeant."]);
    expect(keptWords(second, { ...first, status: "lost", segments: undefined }, undefined)).toHaveLength(3);
  });
});

describe("captions in order", () => {
  const round = () => {
    const d = new Driver();
    d.send({ type: "START_SPEECH", slotId: "prop-1st" }, T0);
    return d;
  };

  it("a chunk still on its way holds back the ones after it", () => {
    const d = round();
    const chunks = [chunk(d.speech, 0, T0), chunk(d.speech, 1, T0 + 6_000, { status: "waiting", segments: undefined }), chunk(d.speech, 2, T0 + 12_000)];
    const transcript = buildTranscript(d.log, d.config, chunks);
    expect(texts(transcript.items)).toEqual(["mot0"]);
    expect(transcript.pending).toBe(true);
  });

  it("a late chunk is a marked gap, and the chunks after it still appear in order", () => {
    const d = round();
    const chunks = [chunk(d.speech, 0, T0), chunk(d.speech, 1, T0 + 6_000, { status: "waiting", late: true, segments: undefined }), chunk(d.speech, 2, T0 + 12_000)];
    const transcript = buildTranscript(d.log, d.config, chunks);
    expect(texts(transcript.items)).toEqual(["mot0", "[late]", "mot2"]);
    expect(transcript.pending).toBe(false);
  });

  it("when the late text arrives, it replaces the gap", () => {
    const d = round();
    const chunks = [chunk(d.speech, 0, T0), chunk(d.speech, 1, T0 + 6_000), chunk(d.speech, 2, T0 + 12_000)];
    expect(texts(buildTranscript(d.log, d.config, chunks).items)).toEqual(["mot0 mot1 mot2"]);
  });

  it("a chunk whose audio was deleted before its text came back stays a gap", () => {
    const d = round();
    const chunks = [chunk(d.speech, 0, T0, { status: "lost", segments: undefined }), chunk(d.speech, 1, T0 + 6_000)];
    expect(texts(buildTranscript(d.log, d.config, chunks).items)).toEqual(["[lost]", "mot1"]);
  });

  it("labels each passage with its speaker, the asker during question time, with the POI markers from the log", () => {
    const d = round();
    d.send({ type: "REQUEST_POI", askerId: "opp-2" }, T0 + 70_000);
    d.send({ type: "ACCEPT_POI", askerId: "opp-2" }, T0 + 72_000);
    d.tick(T0 + 87_000); // question time over at T0 + 87 s
    const words = chunk(d.speech, 0, T0 + 65_000, {
      pieces: [{ offset: 0, at: T0 + 65_000, length: 30 }],
      duration: 30,
      segments: [seg([" Je", 1, 1.5], [" continue.", 1.5, 2]), seg([" Pourquoi", 10, 11], [" donc", 11, 12]), seg([" Parce", 25, 25.5], [" que.", 25.5, 26])],
    });
    const transcript = buildTranscript(d.log, d.config, [words]);
    expect(transcript.items[0]).toMatchObject({ kind: "speech", slotId: "prop-1st", speakerId: "prop-1" });
    expect(transcript.items.slice(1).map((i) => (i.kind === "text" ? `${i.speakerId}: ${i.text}` : i.kind === "poi" ? `[${i.askerId} ${i.mark}]` : i.kind))).toEqual([
      "prop-1: Je continue.",
      "[opp-2 requested]",
      "[opp-2 accepted]",
      "opp-2: Pourquoi donc",
      "prop-1: Parce que.",
    ]);
  });

  it("leaves out the chunks of a Start that was undone", () => {
    const d = round();
    const undone = d.speech;
    d.send({ type: "UNDO" }, T0 + 5_000);
    d.send({ type: "START_SPEECH", slotId: "prop-1st" }, T0 + 10_000);
    const chunks = [chunk(undone, 0, T0), chunk(d.speech, 0, T0 + 10_000, { segments: [seg([" Bonsoir", 1, 2])] })];
    expect(texts(buildTranscript(d.log, d.config, chunks).items)).toEqual(["Bonsoir"]);
  });

  it("shows the speeches in order, each with its heading", () => {
    const d = round();
    const first = d.speech;
    d.send({ type: "END_SPEECH", slotId: "prop-1st" }, T0 + 60_000);
    d.send({ type: "START_SPEECH", slotId: "opp-1st" }, T0 + 90_000);
    const chunks = [chunk(d.speech, 0, T0 + 90_000, { slotId: "opp-1st" }), chunk(first, 0, T0)];
    const items = buildTranscript(d.log, d.config, chunks).items;
    expect(items.filter((i) => i.kind === "speech").map((i) => (i.kind === "speech" ? i.slotId : ""))).toEqual(["prop-1st", "opp-1st"]);
  });
});

describe("the text export", () => {
  it("holds the date, the teams and speakers, then each speech's transcript with its markers and gaps", () => {
    const d = new Driver();
    d.send({ type: "START_SPEECH", slotId: "prop-1st" }, T0);
    d.send({ type: "REQUEST_POI", askerId: "opp-1" }, T0 + 70_000);
    d.send({ type: "DECLINE_POI", askerId: "opp-1" }, T0 + 71_000);
    const chunks = [
      chunk(d.speech, 0, T0 + 60_000, { pieces: [{ offset: 0, at: T0 + 60_000, length: 6 }], segments: [seg([" Bonsoir.", 1, 2])] }),
      chunk(d.speech, 1, T0 + 80_000, { pieces: [{ offset: 0, at: T0 + 80_000, length: 6 }], status: "lost", segments: undefined }),
    ];
    const { items } = buildTranscript(d.log, d.config, chunks);
    const text = transcriptText({ config: d.config, items, t: MESSAGES.fr, at: new Date(2026, 11, 24, 19, 30).getTime() });
    expect(text).toBe(
      [
        "Transcription (brouillon automatique, peut contenir des erreurs)",
        "Date: 2026-12-24 19:30",
        "Proposition: Lycée Ibn Rochd (Sara, Nadia, Omar)",
        "Opposition: مدرسة الأطلس (علي, Lina, Karim)",
        "",
        "== 1er orateur de la Proposition · Sara ==",
        "Sara: Bonsoir.",
        "[علي demande un point d'information]",
        "[علي\u00a0: point d'information refusé]",
        "[Non transcrit]",
        "",
      ].join("\n"),
    );
  });
});
