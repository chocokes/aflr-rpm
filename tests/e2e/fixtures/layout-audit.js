// Looks for layout defects on the page as it is now and returns them as short sentences.
// Runs in the page (page.evaluate). It finds what a person would notice: things wider than the
// screen, text running over a button, buttons on top of each other or covered by something,
// labels spilling out of their button, words cut off without "…".
(() => {
  const CONTROLS = 'a[href],button,input,select,textarea,summary,[role="button"],[role="radio"],[role="switch"],[role="tab"]';
  const name = (el) => {
    const t = (el.getAttribute('aria-label') || el.innerText || el.getAttribute('placeholder') || el.id || el.className || el.tagName).toString().replace(/\s+/g, ' ').trim();
    return `${el.tagName.toLowerCase()}“${t.slice(0, 40)}”`;
  };
  const shown = (el) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  // The part of a box that is really on show, inside every scrolling or clipping parent.
  const clip = (r, el) => {
    let { left, top, right, bottom } = r;
    for (let p = el; p && p !== document.documentElement; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (s.overflowX !== 'visible' || s.overflowY !== 'visible') {
        const b = p.getBoundingClientRect();
        left = Math.max(left, b.left); right = Math.min(right, b.right); top = Math.max(top, b.top); bottom = Math.min(bottom, b.bottom);
      }
      if (s.position === 'fixed') break;
    }
    return right - left > 1 && bottom - top > 1 ? { left, top, right, bottom } : null;
  };
  // Content scrolling under a sticky or fixed bar is normal, so only things in the same layer are compared.
  const layer = (el) => { for (let p = el; p; p = p.parentElement) { const q = getComputedStyle(p).position; if (q === 'fixed' || q === 'sticky') return p; } return null; };
  const scrollsSideways = (el) => { for (let p = el.parentElement; p; p = p.parentElement) { const x = getComputedStyle(p).overflowX; if ((x === 'auto' || x === 'scroll') && p.scrollWidth > p.clientWidth + 1) return true; } return false; };
  const hits = (a, b, by) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > by && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > by;

  window.__layoutAudit = ({ hitTest = true } = {}) => {
    const out = new Set();
    const vw = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth > vw + 1) out.add(`page scrolls sideways (${document.documentElement.scrollWidth} > ${vw})`);
    const dialogs = [...document.querySelectorAll('[role="dialog"],dialog[open]')].filter(shown);
    const root = dialogs.at(-1) ?? document.body;

    // One entry per piece: a link inside a sentence can be split over two lines. The skip link shows only on focus.
    const controls = [...root.querySelectorAll(CONTROLS)].filter((el) => shown(el) && !el.matches('.sr-only-focusable')).flatMap((el) => {
      const inline = getComputedStyle(el).display === 'inline';
      return (inline ? [...el.getClientRects()] : [el.getBoundingClientRect()]).map((full) => ({ el, full, inline, box: full.width > 4 && full.height > 4 ? clip(full, el) : null, layer: layer(el) }));
    }).filter((c) => c.box);
    for (const c of controls) {
      if ((c.full.right > vw + 1 || c.full.left < -1) && !scrollsSideways(c.el)) out.add(`${name(c.el)} leaves the screen`);
      if (c.full.width < 24 || c.full.height < 24) { if (!c.el.matches('input[type="checkbox"],input[type="radio"],input[type="range"]') && !c.inline) out.add(`${name(c.el)} is too small to tap (${Math.round(c.full.width)}×${Math.round(c.full.height)})`); }
    }
    for (let i = 0; i < controls.length; i++) for (let j = i + 1; j < controls.length; j++) {
      const a = controls[i]; const b = controls[j];
      if (a.layer !== b.layer || a.el === b.el || a.el.contains(b.el) || b.el.contains(a.el)) continue;
      if (hits(a.box, b.box, 2)) out.add(`${name(a.el)} overlaps ${name(b.el)}`);
    }

    const lines = [];
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const el = n.parentElement;
      if (!n.data.trim() || !el || el.closest('script,style,option,svg,[aria-hidden="true"]') || !shown(el)) continue;
      range.selectNodeContents(n);
      const own = el.closest(CONTROLS);
      if (own?.matches('.sr-only-focusable')) continue;
      const lay = layer(el);
      for (const r of range.getClientRects()) {
        if (r.width < 2 || r.height < 2) continue;
        const b = clip(r, el);
        if (!b) continue;
        // Only the letters, not the space above and below them.
        const slack = (r.height - parseFloat(getComputedStyle(el).fontSize)) / 2;
        const ink = { left: b.left, right: b.right, top: b.top + Math.max(0, slack), bottom: b.bottom - Math.max(0, slack) };
        lines.push({ el, ink, own, lay });
        if ((r.right > vw + 1 || r.left < -1) && !scrollsSideways(el) && b.right > vw + 1) out.add(`text “${n.data.trim().slice(0, 40)}” leaves the screen`);
        if (own) { const o = own.getBoundingClientRect(); if (getComputedStyle(own).display !== 'inline' && (b.right > o.right + 1.5 || b.left < o.left - 1.5 || ink.bottom > o.bottom + 1.5 || ink.top < o.top - 1.5)) out.add(`the label of ${name(own)} spills out of it`); }
      }
    }
    for (const l of lines) for (const c of controls) {
      if (l.own === c.el || c.el.contains(l.el) || l.el.contains(c.el) || l.lay !== c.layer) continue;
      if (hits(l.ink, c.box, 2)) out.add(`text “${l.el.innerText.replace(/\s+/g, ' ').slice(0, 40)}” runs over ${name(c.el)}`);
    }
    for (const el of new Set(lines.map((l) => l.el))) {
      for (let p = el; p && p !== root; p = p.parentElement) {
        const s = getComputedStyle(p);
        if (s.overflowX === 'hidden' && s.textOverflow !== 'ellipsis' && s.webkitLineClamp === 'none' && p.scrollWidth > p.clientWidth + 2 && p.clientWidth > 8) {
          const r = el.getBoundingClientRect(); const b = p.getBoundingClientRect();
          if (r.right > b.right + 2 || r.left < b.left - 2) out.add(`text “${el.innerText.replace(/\s+/g, ' ').slice(0, 40)}” is cut off at the side`);
        }
        if (s.overflowX !== 'visible') break;
      }
    }

    if (hitTest) {
      for (const c of controls) {
        if (c.el.matches(':disabled') || getComputedStyle(c.el).pointerEvents === 'none') continue;
        c.el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
        const r = c.el.getClientRects()[0];
        if (!r) continue;
        const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        if (!top) { out.add(`${name(c.el)} cannot be brought into view`); continue; }
        const label = c.el.closest('label') ?? (c.el.id && document.querySelector(`label[for="${CSS.escape(c.el.id)}"]`));
        if (!(c.el.contains(top) || top.contains(c.el) && top.closest('label') || (label && label.contains(top)))) out.add(`${name(c.el)} is covered by ${name(top)}`);
      }
      // Scrolling to a control can shift a box a person could never scroll: put those back.
      for (const el of root.querySelectorAll('*')) if (el.scrollLeft && getComputedStyle(el).overflowX === 'hidden') el.scrollLeft = 0;
      // The end of the page must not stay hidden behind a fixed bar.
      window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
      const bar = document.querySelector('.mobile-bottom-nav');
      const main = document.querySelector('main');
      if (!dialogs.length && bar && main && shown(bar)) {
        const barTop = bar.getBoundingClientRect().top;
        const w = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
        for (let n = w.nextNode(); n; n = w.nextNode()) {
          if (!n.data.trim() || !shown(n.parentElement) || layer(n.parentElement)) continue;
          range.selectNodeContents(n);
          const r = range.getBoundingClientRect(); const b = r.height > 2 && clip(r, n.parentElement);
          if (b && b.bottom > barTop + 2) out.add(`“${n.data.trim().slice(0, 40)}” stays behind the bottom navigation`);
        }
      }
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
    return [...out];
  };
})();
