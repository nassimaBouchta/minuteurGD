// The admin device's copy of the round, in IndexedDB (SPEC.md "Components",
// Admin app): the log and the claim tokens, so a reload of the admin tab
// resumes the round. One round per device until rounds have codes (milestone 4).
import { openDB } from "idb";
import { readStoredRound } from "./host.ts";
import type { RoundStore } from "./host.ts";

const DB_NAME = "debate-timer";
const STORE = "round";
const KEY = "current";

export function indexedDbStore(): RoundStore {
  let db: ReturnType<typeof openDB> | null = null;
  const open = () => {
    db ??= openDB(DB_NAME, 1, {
      upgrade(database) {
        database.createObjectStore(STORE);
      },
    });
    return db;
  };
  return {
    async load() {
      return readStoredRound(await (await open()).get(STORE, KEY));
    },
    async save(round) {
      await (await open()).put(STORE, { log: round.log, tokens: round.tokens }, KEY);
    },
    async clear() {
      await (await open()).delete(STORE, KEY);
    },
  };
}
