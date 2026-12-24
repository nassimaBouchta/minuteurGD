import { writeFakeAudio } from "./fake-audio.ts";

export default function globalSetup(): void {
  writeFakeAudio();
}
