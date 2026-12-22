// The layout rules of SPEC.md "Ergonomics" as a check that runs in the page:
// nothing overlaps, nothing overflows the window, and nothing essential is cut
// off, and the clock is at least 32 px tall. It returns the problems it
// finds, in words; an empty list means the screen is fine.
//
// Text is measured line by line (a Range over each text node), not by element
// boxes, so text that spills out of its box is caught. Each line is the line
// box the text sits in: the font's extra space above and below the glyphs is
// trimmed to the line height. Parts of the page marked `data-zone` (the band,
// the content, the speech, a side panel, the two bars, the clock's cell) must
// hold their own text and stay clear of each other's. Text inside a scrolling area (the popup list, a
// side panel) counts only where it is visible; the band, the speech, the clock
// and the bars must be visible in full.

/** Runs in the page: passed to page.evaluate, so it must not use anything from outside its own body. */
export function findLayoutProblems(): string[] {
  type Box = { l: number; t: number; r: number; b: number };
  const TOLERANCE = 1;
  const boxOf = (r: DOMRect): Box => ({ l: r.left, t: r.top, r: r.right, b: r.bottom });
  const intersect = (a: Box, b: Box): Box => ({ l: Math.max(a.l, b.l), t: Math.max(a.t, b.t), r: Math.min(a.r, b.r), b: Math.min(a.b, b.b) });
  const isEmpty = (a: Box) => a.r - a.l <= TOLERANCE || a.b - a.t <= TOLERANCE;
  const overlap = (a: Box, b: Box) => !isEmpty(intersect(a, b));
  const inside = (a: Box, b: Box) => a.l >= b.l - TOLERANCE && a.t >= b.t - TOLERANCE && a.r <= b.r + TOLERANCE && a.b <= b.b + TOLERANCE;
  const show = (a: Box) => `${Math.round(a.l)},${Math.round(a.t)}–${Math.round(a.r)},${Math.round(a.b)}`;

  const problems: string[] = [];
  const doc = document.documentElement;
  const view: Box = { l: 0, t: 0, r: doc.clientWidth, b: doc.clientHeight };
  if (doc.scrollWidth > doc.clientWidth) problems.push(`the window scrolls sideways: ${doc.scrollWidth} px wide for ${doc.clientWidth}`);
  if (doc.scrollHeight > doc.clientHeight) problems.push(`the window scrolls down: ${doc.scrollHeight} px tall for ${doc.clientHeight}`);

  /** What the element's scrolling or clipping ancestors let through (not counting the window). */
  const clipOf = (el: Element): Box => {
    let clip: Box = { l: -Infinity, t: -Infinity, r: Infinity, b: Infinity };
    for (let a = el.parentElement; a !== null && a !== doc; a = a.parentElement) {
      const style = getComputedStyle(a);
      if (style.overflowX === "visible" && style.overflowY === "visible") continue;
      const r = a.getBoundingClientRect();
      const l = r.left + a.clientLeft;
      const t = r.top + a.clientTop;
      clip = intersect(clip, { l, t, r: l + a.clientWidth, b: t + a.clientHeight });
    }
    return clip;
  };

  const ESSENTIAL = "[data-zone=band], [data-zone=requests], [data-zone=controls], [data-testid=speech], [data-testid=speaker], [data-testid=clock]";
  const zones = [...document.querySelectorAll("[data-zone]")].map((el) => ({ el, box: boxOf(el.getBoundingClientRect()) }));

  interface Line {
    text: string;
    owner: Node;
    el: Element;
    box: Box;
  }
  const lines: Line[] = [];

  const label = (text: string, el: Element) => {
    const where = el.closest("[data-testid], [data-zone]");
    const name = where?.getAttribute("data-testid") ?? where?.getAttribute("data-zone");
    return `"${text.trim().slice(0, 40)}"${name ? ` (${name})` : ""}`;
  };

  const measure = (text: string, owner: Node, el: Element, rects: Box[]) => {
    const clip = clipOf(el);
    const essential = el.closest(ESSENTIAL) !== null;
    const zone = el.closest("[data-zone]");
    for (const full of rects) {
      const shown = intersect(full, clip);
      if (essential && !inside(full, clip)) problems.push(`${label(text, el)} is cut off at ${show(full)}`);
      if (isEmpty(shown)) continue; // scrolled out of its area
      if (!inside(shown, view)) problems.push(`${label(text, el)} overflows the window at ${show(shown)}`);
      if (zone !== null) {
        const own = boxOf(zone.getBoundingClientRect());
        if (!inside(shown, own)) problems.push(`${label(text, el)} spills out of ${zone.getAttribute("data-zone")} at ${show(shown)}`);
        for (const other of zones) {
          if (other.el === zone || other.el.contains(zone) || zone.contains(other.el)) continue;
          if (overlap(shown, other.box)) problems.push(`${label(text, el)} runs into ${other.el.getAttribute("data-zone")} at ${show(shown)}`);
        }
      }
      lines.push({ text, owner, el, box: shown });
    }
  };

  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const text = node.textContent ?? "";
    const el = node.parentElement;
    if (text.trim() === "" || el === null || el.closest("option, script, style") !== null) continue;
    const style = getComputedStyle(el);
    if (style.visibility !== "visible") continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const lineHeight = Number.parseFloat(style.lineHeight); // NaN for "normal"
    const rects = [...range.getClientRects()]
      .filter((r) => r.width > 0 && r.height > 0)
      .map((r) => {
        const box = boxOf(r);
        if (!Number.isFinite(lineHeight) || r.height <= lineHeight) return box;
        const trim = (r.height - lineHeight) / 2;
        return { ...box, t: box.t + trim, b: box.b - trim };
      });
    measure(text, node, el, rects);
  }
  // Form fields hold their text in their own box.
  for (const field of document.querySelectorAll("input:not([type=radio]):not([type=checkbox]), select, textarea")) {
    const r = field.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) measure((field as HTMLInputElement).value || field.tagName, field, field, [boxOf(r)]);
  }

  // The essentials are on screen, and the clock is large enough to read.
  for (const id of ["speech", "speaker", "clock"]) {
    const el = document.querySelector(`[data-testid=${id}]`);
    if (el !== null && !lines.some((line) => el.contains(line.owner))) problems.push(`${id} is not shown`);
  }
  const clock = document.querySelector("[data-testid=clock]")?.getBoundingClientRect();
  if (clock !== undefined && clock.height < 32) problems.push(`the clock is only ${Math.round(clock.height)} px tall`);

  for (let i = 0; i < lines.length; i++) {
    for (let j = i + 1; j < lines.length; j++) {
      const a = lines[i]!;
      const b = lines[j]!;
      if (a.owner === b.owner || a.owner.contains(b.owner) || b.owner.contains(a.owner)) continue;
      if (overlap(a.box, b.box)) problems.push(`${label(a.text, a.el)} overlaps ${label(b.text, b.el)} at ${show(intersect(a.box, b.box))}`);
    }
  }
  return [...new Set(problems)];
}
