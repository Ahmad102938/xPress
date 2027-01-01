/**
 * Layout check for browser tests: `expect(await page.evaluate(layoutIssues)).toEqual([])`.
 * Runs inside the page, so it must not use anything from outside the function. It looks at the cards of <main> (a box with a
 * border, ring or shadow, or its own background, and rounded corners) and reports:
 * - cards side by side whose tops are nearly but not exactly level;
 * - cards whose left or right edges are nearly but not exactly in line;
 * - content that reaches past the edge of its card;
 * - a page wider than the screen.
 * An intended offset is marked with data-layout-offset on the card or a parent.
 */
export function layoutIssues() {
  const NEAR = 28;
  const out = [];
  const main = document.querySelector("main") ?? document.body;
  const clear = (c) => c === "transparent" || /,\s*0\)$|\/\s*0\)$/.test(c);
  const seen = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 120 && r.height > 48 && el.checkVisibility({ visibilityProperty: true });
  };
  const isCard = (el) => {
    const s = getComputedStyle(el);
    if (parseFloat(s.borderTopLeftRadius) < 8 || s.position === "fixed") return false;
    const shadow = s.boxShadow !== "none" && !/^(rgba\(0, 0, 0, 0\)[^,]*,?\s*)+$/.test(s.boxShadow);
    return (
      parseFloat(s.borderTopWidth) > 0 ||
      shadow ||
      !clear(s.backgroundColor) ||
      s.backgroundImage !== "none"
    );
  };
  const cards = [];
  const walk = (el) => {
    for (const c of el.children) {
      if (c.matches("input, select, textarea, label, dialog, svg, [role=dialog]")) continue;
      if (c.closest("[data-layout-offset], [aria-hidden=true]")) continue;
      // Rows that scroll sideways, and things laid over others, are placed on purpose.
      const s = getComputedStyle(c);
      if (s.overflowX === "auto" || s.overflowX === "scroll") {
        if (!isCard(c)) continue;
      }
      if (seen(c) && isCard(c)) cards.push(c);
      else walk(c);
    }
  };
  walk(main);
  const name = (el) =>
    `"${(el.getAttribute("aria-label") || el.querySelector("h1,h2,h3,legend,dt")?.textContent || el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 40)}"`;
  const boxes = cards.map((el) => ({ el, r: el.getBoundingClientRect() }));
  const near = (a, b) => Math.abs(a - b) > 1.5 && Math.abs(a - b) < NEAR;
  // The card straight above, if any. Two columns that each stack their own cards may drift apart after the first one.
  const above = (b) =>
    boxes
      .filter(
        (o) =>
          o !== b &&
          o.r.bottom <= b.r.top + 2 &&
          o.r.left < b.r.right - 1 &&
          b.r.left < o.r.right - 1,
      )
      .sort((x, y) => y.r.bottom - x.r.bottom)[0];
  const sameRow = (a, b) => {
    const p = above(a);
    const q = above(b);
    return !p || !q || p === q || Math.abs(p.r.bottom - q.r.bottom) < 2;
  };
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i];
      const b = boxes[j];
      const beside = a.r.right <= b.r.left + 1 || b.r.right <= a.r.left + 1;
      const rows = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top) > 16;
      if (beside && rows && near(a.r.top, b.r.top) && sameRow(a, b))
        out.push(`tops ${name(a.el)} / ${name(b.el)}: ${Math.round(b.r.top - a.r.top)}px`);
      if (!beside && near(a.r.left, b.r.left))
        out.push(`left ${name(a.el)} / ${name(b.el)}: ${Math.round(b.r.left - a.r.left)}px`);
      if (!beside && near(a.r.right, b.r.right))
        out.push(`right ${name(a.el)} / ${name(b.el)}: ${Math.round(b.r.right - a.r.right)}px`);
    }
  for (const { el, r } of boxes) {
    const past = (c) => {
      const s = getComputedStyle(c);
      if (s.position === "absolute" || s.overflowX !== "visible" || c.matches(".sr-only, svg"))
        return null;
      const b = c.getBoundingClientRect();
      if (b.width > 0 && b.right > r.right + 1.5) return c;
      for (const k of c.children) {
        const hit = past(k);
        if (hit) return hit;
      }
      return null;
    };
    const s = getComputedStyle(el);
    const hit = s.overflowX === "visible" ? [...el.children].map(past).find(Boolean) : null;
    if (hit) out.push(`${name(hit)} sticks out of ${name(el)}`);
  }
  if (document.documentElement.scrollWidth > window.innerWidth) out.push("scrolls sideways");
  return out;
}
