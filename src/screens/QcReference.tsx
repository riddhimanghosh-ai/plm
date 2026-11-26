/* 26 Nov 2026 (user: "QC also sees the requirement and fabric info, otherwise how will he analyse"): on the QC step, QC sees
   what to check the garment against, read-only: the ask, the sizes, the cloth, the tech pack and the trim card. */
import type { ProductionOrder } from '../domain/types';
import { TECH_PACK_ITEMS } from '../domain/reference';
import { Section } from '../ui';

const faint = { color: 'var(--ink-faint)' } as const;
export function QcReference({ o, onOpenRequirement }: { o: ProductionOrder; onOpenRequirement?: () => void }) {
  const p = o.pack; const f = p?.fabric; const tp = TECH_PACK_ITEMS.filter(t => p?.techPack?.[t.key as keyof typeof p.techPack]);
  const row = (k: string, v: React.ReactNode) => <div className="qcr-row"><span>{k}</span><b>{v ?? <span style={faint}>—</span>}</b></div>;
  return <Section title="What to check against" collapsible={false} right={onOpenRequirement ? <button type="button" className="vlink text-[12px]" onClick={onOpenRequirement}>open the full requirement →</button> : undefined}>
    <div className="qcr">
      <div className="qcr-col"><div className="cap">The style</div>
        {row('Style', o.styleName)}{row('Category', o.category)}
        {row('Colours', p?.colours?.length ? p.colours.join(', ') : null)}
        {row('Sizes', o.sizeBreakup.filter(s => s.qty > 0).map(s => `${s.size} ${s.qty}`).join(' · ') || null)}
        {row('Pieces', `${(o.cutQty ?? o.orderQty).toLocaleString('en-IN')} pcs`)}
        {p?.brief ? row('Brief', <span style={{ fontWeight: 400 }}>{p.brief}</span>) : null}
      </div>
      <div className="qcr-col"><div className="cap">The cloth</div>
        {row('Fabric', f?.description)}{row('Content', f?.content)}
        {row('Width', f?.widthIn != null ? `${f.widthIn}"` : null)}
        {row('Vendor code', f?.vendorFabricCode)}
        {row('Swatch', f?.image ? <span className="vlink">{f.image}</span> : null)}
        {f?.swatchAnalyser ? row('Swatch analyser', <span className="vlink">{f.swatchAnalyser}</span>) : null}
      </div>
      <div className="qcr-col"><div className="cap">Tech pack · trim card</div>
        {tp.length ? tp.map(t => row(t.label, <span className="vlink">{String(p!.techPack[t.key as keyof NonNullable<typeof p>["techPack"]])}</span>)) : <div className="text-[12px]" style={faint}>No tech pack files.</div>}
        {row('Trim card', p?.trimCard ? <span className="vlink">{p.trimCard}</span> : null)}
        {(p?.trimLines ?? []).length > 0 && <div className="text-[11.5px] pt-1" style={faint}>{p!.trimLines!.map(t => `${t.colour}: ${t.item}${t.supplierCode ? ` (${t.supplierCode})` : ''}`).join(' · ')}</div>}
      </div>
    </div>
  </Section>;
}
