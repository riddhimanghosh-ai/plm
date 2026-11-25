/* A step with several sections opens as a row of blocks at the top (26 Nov 2026, user: "where there are scrolls inside the
   drawer, make it separate toggles at the top; I click on each and that opens"). Only the chosen block shows, so a step
   never becomes one long scroll. It reads the sections the step already renders: every card is a block, named by its
   heading; anything between cards (a tab bar, a note) travels with the card after it. A step with one card shows as is. */
import { useLayoutEffect, useRef, useState } from 'react';

type Block = { label: string; tone: 'risk' | 'warn' | null; els: HTMLElement[] };
const isCard = (e: Element) => /(^|\s)(card|dv2-card|dv2-fold)(\s|$)/.test(e.className?.toString() ?? '') || !!e.querySelector(':scope > .sec-head');
const hasCard = (e: Element) => isCard(e) || !!e.querySelector('.card, .dv2-card');
const labelOf = (els: HTMLElement[]) => {
  for (const e of [...els].reverse()) { const h = e.querySelector('.sec-head h3, .dv2-card-h h3, h3, h2'); let t = h?.textContent?.trim(); if (!t) continue; if (t.length > 26 && t.includes(' · ')) t = t.split(' · ')[0]; if (t.length > 26 && t.includes(', ')) t = t.split(', ')[0]; return t.length > 34 ? t.slice(0, 32) + '…' : t; }
  return 'More';
};
const toneOf = (els: HTMLElement[]) => els.some(e => e.querySelector('.pill.risk:not([data-pending-badge]), .note.risk')) ? 'risk' : els.some(e => e.querySelector('.pill.warn:not([data-pending-badge]), .note.warn')) ? 'warn' : null;

/* walk down wrappers until cards appear; group each card with the non-card bits right before it */
function blocksIn(root: HTMLElement): Block[] {
  const out: Block[] = []; let pending: HTMLElement[] = [];
  const visit = (parent: Element) => {
    for (const k of Array.from(parent.children) as HTMLElement[]) {
      if (k.dataset.blockTabs !== undefined) continue;
      if (!k.textContent?.trim() && !k.querySelector('img,svg,canvas')) continue;
      if (k.classList.contains('dv2') || isCard(k)) { out.push({ label: '', tone: null, els: [...pending, k] }); pending = []; continue; }
      if (hasCard(k)) { visit(k); continue; }
      pending.push(k);
    }
  };
  visit(root);
  if (pending.length) { if (out.length) out[out.length - 1].els.push(...pending); else out.push({ label: '', tone: null, els: pending }); }
  return out.map(b => ({ ...b, label: labelOf(b.els), tone: toneOf(b.els) }));
}

export function StepBlocks({ stepKey, className, children, prefer }: { stepKey: string; className?: string; children: React.ReactNode; prefer?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [tabs, setTabs] = useState<{ label: string; tone: Block['tone'] }[]>([]);
  const [active, setActive] = useState(0); const [forStep, setForStep] = useState(stepKey);
  const [picked, setPicked] = useState(false);   // the person chose a block on this step; until then the preferred one opens
  if (forStep !== stepKey) { setForStep(stepKey); setActive(0); setPicked(false); }
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return;
    const apply = () => {
      const bs = blocksIn(el); const on = bs.length > 1;
      const pref = !picked && prefer ? bs.findIndex(b => b.label === prefer) : -1;
      if (pref >= 0 && pref !== active) { setActive(pref); }
      const idx = pref >= 0 ? pref : Math.min(active, Math.max(0, bs.length - 1));
      bs.forEach((b, i) => b.els.forEach(e => { e.style.display = !on || i === idx ? '' : 'none'; }));
      const next = on ? bs.map(b => ({ label: b.label, tone: b.tone })) : [];
      setTabs(prev => JSON.stringify(prev) === JSON.stringify(next) ? prev : next);
    };
    apply();
    const mo = new MutationObserver(muts => { if (muts.some(m => m.type === 'childList' || m.type === 'characterData')) apply(); });
    mo.observe(el, { childList: true, subtree: true, characterData: true });
    return () => mo.disconnect();
  });
  return <div ref={ref} className={className}>
    {tabs.length > 1 && <div className="step-blocks" data-block-tabs="" role="tablist">
      {tabs.map((t, i) => <button key={i} type="button" role="tab" aria-selected={i === active} className={`step-block${i === active ? ' on' : ''}`} onClick={() => { setActive(i); setPicked(true); }}>
        {t.tone && <span className={`step-block-dot ${t.tone}`} aria-hidden />}{t.label}</button>)}
    </div>}
    {children}
  </div>;
}
