// The lab Worker's entry point. Only the default export: Workers treats every
// named export of this module as an entry point, so the logic and its
// constants live in transcribe.ts.
import { handle } from "./transcribe.ts";

export default { fetch: handle };
