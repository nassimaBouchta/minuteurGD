// The layout rules of SPEC.md "Ergonomics" as a check that runs in the page:
// nothing overlaps, nothing overflows the window, nothing essential is cut
// off, the clock's digits are between 12% and 22% of the window's height (or
// fill its width on a narrow phone), the first popup is whole without any
// scrolling, and End speech and Close round (and a confirmation's buttons)
// are whole without any scrolling and keep their distance from the other
// buttons. It returns the problems it finds, in words; an empty list means
// the screen is fine.
//
// Text is measured line by line (a Range over each text node), not by element
// boxes, so text that spills out of its box is caught. Each line is the line
// box the text sits in: the font's extra space above and below the glyphs is
// trimmed to the line height. Parts of the page marked `data-zone` (the band,
// the content, the speech, the panel slot, a panel, the two bars, the clock's
// cell) must hold their own text and stay clear of each other's. Text inside
// a scrolling or clipping area (the popup list, a panel) counts only where it
// is visible; the band, the speech, the clock, the POI heading and the bars
// must be visible in full. Buttons are checked as boxes too: no two overlap.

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

  const ESSENTIAL =
    "[data-zone=band], [data-zone=requests], [data-zone=controls], [data-testid=speech], [data-testid=speaker], [data-testid=clock], [data-testid=popups-heading]";
  // A zone is where it can be seen: a panel scrolled partly out of the slot takes only the slot's room.
  const zoneBox = (el: Element) => intersect(boxOf(el.getBoundingClientRect()), clipOf(el));
  const zones = [...document.querySelectorAll("[data-zone]")].map((el) => ({ el, box: zoneBox(el) }));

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

  /** Inside an essential part of the screen, and not in an area of it that scrolls (such as the Request POI buttons on a phone). */
  const isEssential = (el: Element) => {
    const root = el.closest(ESSENTIAL);
    if (root === null) return false;
    for (let a = el.parentElement; a !== null && root.contains(a); a = a.parentElement) {
      const style = getComputedStyle(a);
      if (/auto|scroll/.test(style.overflowX) || /auto|scroll/.test(style.overflowY)) return false;
    }
    return true;
  };

  const measure = (text: string, owner: Node, el: Element, rects: Box[]) => {
    const clip = clipOf(el);
    const essential = isEssential(el);
    const zone = el.closest("[data-zone]");
    for (const full of rects) {
      const shown = intersect(full, clip);
      if (essential && !inside(full, clip)) problems.push(`${label(text, el)} is cut off at ${show(full)}`);
      if (isEmpty(shown)) continue; // scrolled out of its area
      if (!inside(shown, view)) problems.push(`${label(text, el)} overflows the window at ${show(shown)}`);
      if (zone !== null) {
        const own = zoneBox(zone);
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

  // The essentials are on screen.
  // (The speech's name and speaker may give way to the clock in a very short area: display: none.)
  for (const id of ["speech", "speaker", "clock", "popups-heading"]) {
    const el = document.querySelector(`[data-testid=${id}]`);
    if (el !== null && getComputedStyle(el).display !== "none" && !lines.some((line) => el.contains(line.owner))) problems.push(`${id} is not shown`);
  }

  // The clock's digits, as tall as a flat digit of its font (Inter's "1"), are between 12% and 22% of the window's height,
  // whatever the zoom: readable from the back of a 10 m room, and never filling the screen. Half a point either way for rounding.
  // Below 12% only on a phone held upright that is too narrow for it: a portrait window, the clock's cell about as wide as the
  // window, and the widest time of the round filling that width.
  const clock = document.querySelector("[data-testid=clock]");
  const cell = document.querySelector("[data-zone=clock]");
  if (clock !== null && cell !== null) {
    const style = getComputedStyle(clock);
    const context = document.createElement("canvas").getContext("2d");
    if (context === null) throw new Error("no canvas");
    context.font = `${style.fontWeight} 1000px ${style.fontFamily}`;
    const size = Number.parseFloat(style.fontSize);
    const digit = (size * context.measureText("1").actualBoundingBoxAscent) / 1000;
    const share = (100 * digit) / doc.clientHeight;
    const widest = Number.parseFloat(getComputedStyle(cell).getPropertyValue("--clock-em")) * 1.04;
    const narrowPhone = doc.clientHeight > doc.clientWidth && cell.clientWidth >= 0.85 * doc.clientWidth && size * widest >= cell.clientWidth - 1;
    if (share < 11.5 && !narrowPhone) problems.push(`the clock's digits are only ${share.toFixed(1)}% of the window's height`);
    if (share > 22.5) problems.push(`the clock's digits are ${share.toFixed(1)}% of the window's height`);
  }

  // The first popup, its buttons included, is whole as the screen first shows it, before anyone scrolls.
  const firstPopup = document.querySelector("[data-testid=popups] li");
  if (firstPopup !== null) {
    const full = boxOf(firstPopup.getBoundingClientRect());
    if (!inside(full, clipOf(firstPopup)) || !inside(full, view)) problems.push(`the first popup is cut off at ${show(full)}`);
  }

  // Buttons, as boxes: each in the window and in its zone where it is visible, and no two overlapping.
  const buttons: { el: Element; box: Box }[] = [];
  for (const el of document.querySelectorAll("button")) {
    const full = boxOf(el.getBoundingClientRect());
    const shown = intersect(full, clipOf(el));
    if (isEmpty(full) || isEmpty(shown)) continue;
    const name = label(el.textContent ?? "", el);
    if (isEssential(el) && !inside(full, clipOf(el))) problems.push(`the button ${name} is cut off at ${show(full)}`);
    if (!inside(shown, view)) problems.push(`the button ${name} overflows the window at ${show(shown)}`);
    const zone = el.closest("[data-zone]");
    if (zone !== null && !inside(shown, zoneBox(zone))) problems.push(`the button ${name} spills out of ${zone.getAttribute("data-zone")} at ${show(shown)}`);
    for (const other of buttons) if (overlap(shown, other.box)) problems.push(`the button ${name} overlaps ${label(other.el.textContent ?? "", other.el)}`);
    buttons.push({ el, box: shown });
  }

  // End speech and Close round, and a confirmation's buttons, never need a scroll: whole in the window and in every area that
  // clips them as the screen first shows it, and never inside an area that scrolls.
  for (const el of document.querySelectorAll("[data-testid=ending] button, [data-testid=confirm] button")) {
    const full = boxOf(el.getBoundingClientRect());
    const name = label(el.textContent ?? "", el);
    if (isEmpty(full) || !inside(full, clipOf(el)) || !inside(full, view)) problems.push(`the button ${name} is not whole without scrolling`);
    for (let a = el.parentElement; a !== null && a !== doc; a = a.parentElement) {
      const style = getComputedStyle(a);
      const scrollsX = /auto|scroll/.test(style.overflowX) && a.scrollWidth > a.clientWidth + TOLERANCE;
      const scrollsY = /auto|scroll/.test(style.overflowY) && a.scrollHeight > a.clientHeight + TOLERANCE;
      if (scrollsX || scrollsY) problems.push(`the button ${name} is inside an area that scrolls`);
    }
  }

  // End speech and Close round: at least 24 px from every other button in the control bar. (The Request POI row is set apart by its own rule.)
  const MIN_GAP = 24;
  const distance = (a: Box, b: Box) => Math.hypot(Math.max(0, b.l - a.r, a.l - b.r), Math.max(0, b.t - a.b, a.t - b.b));
  const ending = buttons.filter((b) => b.el.closest("[data-testid=ending]") !== null);
  const frequent = buttons.filter((b) => b.el.closest("[data-zone=controls]") !== null && !ending.includes(b));
  for (const a of ending) {
    for (const b of frequent) {
      const gap = distance(a.box, b.box);
      if (gap < MIN_GAP) problems.push(`${label(a.el.textContent ?? "", a.el)} is only ${Math.round(gap)} px from ${label(b.el.textContent ?? "", b.el)}`);
    }
  }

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

/**
 * Runs in the page: every button is one a person can see whole and tap. Each
 * is first brought into view the way a person would, by scrolling the lists
 * and panels that scroll (never an area that only clips). It must then lie
 * fully inside the window and inside every area that clips it, be the topmost
 * element at its centre (so nothing covers it), and be at least 44 px tall.
 * Every scroll position is put back afterwards. Returns the problems, in words.
 */
export function findUnreachableButtons(): string[] {
  const TOLERANCE = 1;
  const MIN_HEIGHT = 44;
  const doc = document.documentElement;
  const problems: string[] = [];
  const moved = new Map<Element, { left: number; top: number }>();
  const describe = (el: Element | null) => {
    if (el === null) return "nothing";
    const where = el.closest("[data-testid], [data-zone]");
    return where?.getAttribute("data-testid") ?? where?.getAttribute("data-zone") ?? el.tagName.toLowerCase();
  };
  /** The part of an element that shows its content: inside its borders, without its scroll bars. */
  const clientBox = (el: Element) => {
    const r = el.getBoundingClientRect();
    const l = r.left + el.clientLeft;
    const t = r.top + el.clientTop;
    return { l, t, r: l + el.clientWidth, b: t + el.clientHeight };
  };

  for (const button of document.querySelectorAll("button")) {
    const style = getComputedStyle(button);
    const first = button.getBoundingClientRect();
    if (style.visibility !== "visible" || first.width === 0 || first.height === 0) continue;
    const name = `the button "${(button.textContent ?? "").trim().slice(0, 30)}" (${describe(button)})`;

    // Scroll it into view as a person would: each scrolling area around it, the innermost first.
    for (let a = button.parentElement; a !== null && a !== doc; a = a.parentElement) {
      const s = getComputedStyle(a);
      const scrollsY = /auto|scroll/.test(s.overflowY) && a.scrollHeight > a.clientHeight;
      const scrollsX = /auto|scroll/.test(s.overflowX) && a.scrollWidth > a.clientWidth;
      if (!scrollsY && !scrollsX) continue;
      if (!moved.has(a)) moved.set(a, { left: a.scrollLeft, top: a.scrollTop });
      const area = clientBox(a);
      let r = button.getBoundingClientRect();
      if (scrollsY && r.bottom > area.b) a.scrollTop += r.bottom - area.b;
      r = button.getBoundingClientRect();
      if (scrollsY && r.top < area.t) a.scrollTop -= area.t - r.top;
      r = button.getBoundingClientRect();
      if (scrollsX && r.right > area.r) a.scrollLeft += r.right - area.r;
      r = button.getBoundingClientRect();
      if (scrollsX && r.left < area.l) a.scrollLeft -= area.l - r.left;
    }

    const r = button.getBoundingClientRect();
    if (r.height < MIN_HEIGHT - 0.5) problems.push(`${name} is only ${Math.round(r.height)} px tall`);
    if (r.left < -TOLERANCE || r.top < -TOLERANCE || r.right > doc.clientWidth + TOLERANCE || r.bottom > doc.clientHeight + TOLERANCE) {
      problems.push(`${name} is not fully inside the window`);
    }
    for (let a = button.parentElement; a !== null && a !== doc; a = a.parentElement) {
      const s = getComputedStyle(a);
      if (s.overflowX === "visible" && s.overflowY === "visible") continue;
      const area = clientBox(a);
      if (r.left < area.l - TOLERANCE || r.top < area.t - TOLERANCE || r.right > area.r + TOLERANCE || r.bottom > area.b + TOLERANCE) {
        problems.push(`${name} is cut off by ${describe(a)}`);
        break;
      }
    }
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (hit === null || !(hit === button || button.contains(hit))) problems.push(`${name} is covered by ${describe(hit)}`);
  }

  for (const [a, { left, top }] of moved) {
    a.scrollLeft = left;
    a.scrollTop = top;
  }
  return [...new Set(problems)];
}
