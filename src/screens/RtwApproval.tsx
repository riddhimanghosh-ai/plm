/* PO approval (17 Nov 2026): Nitin drafts the PO on a factory's reply and sends it for approval — HOD, finance or
   both — with an approve-by date. The approvers see the PO itself, every reply, and what factories priced for the
   category before. On the last approval the PO is raised and mailed by itself; production has no send step.
   A raised PO is locked: to change it Nitin asks for edit access, edits it, and it goes for approval again. */
import { useState, useEffect, useRef } from 'react';
import { useApp } from '../store';
import type { ProductionOrder, FabricBy, ApproverRole } from '../domain/types';
import { fmtDate, fmtMoney, daysAgo } from '../domain/engines';
import { poGroupOf, poDiffOf, poMailOf, approvalOf, poEditOf, poTotalsOf, replyFlagsOf, similarPricesOf, APPROVER_LABEL, approvalCommercialsOf, termsOf } from '../domain/rtwPack';
import { prefOf, Section, Pill, Button, Field, Input, Select, KV, Seg } from '../ui';
import { ActsBy } from './Who';
import { PoForm, PoDocView } from './RtwChain';
import { MailPreviewButton } from './MailPreview';

const faint = { color: 'var(--ink-faint)' } as const;
const soft = { color: 'var(--ink-soft)' } as const;
const NEEDS: { id: string; label: string; needs: ApproverRole[] }[] = [
  { id: 'both', label: 'Both HOD and finance', needs: ['hod', 'finance'] },
  { id: 'hod', label: 'Only HOD', needs: ['hod'] },
  { id: 'finance', label: 'Only finance', needs: ['finance'] },
];

export function ApprovalSection({ o, prod, preset, onGo }: { o: ProductionOrder; prod: boolean; preset?: { vendorId: string; fabricBy: FabricBy } | null; onGo?: (step: string) => void }) {
  const { db, role, myRole, demoAll, askPoApproval, decidePoApproval } = useApp();
  const ap = approvalOf(o); const a = ap.a; const replies = o.costQuery?.replies ?? [];
  const nameOf = (id: string) => db.vendors.find(v => v.id === id)?.name ?? id;
  const [pick, setPick] = useState<{ vendorId: string; fabricBy: FabricBy } | null>(preset ?? null);
  const [view, setView] = useState<'po' | 'replies' | 'before'>(() => { const v = prefOf<'po' | 'replies' | 'before'>('approval.view'); return v === 'replies' ? 'replies' : 'po'; });
  const [vendorId, setVendorId] = useState([...replies].sort((x, y) => x.cost - y.cost)[0]?.vendorId ?? '');
  const [comment, setComment] = useState(''); const [again, setAgain] = useState(false);
  const similar = similarPricesOf(db, o);
  const canDecide = (r: ApproverRole) => (demoAll || role === 'owner' || myRole === r) && ap.pending.includes(r) && ap.state === 'pending';

  if (o.poNo && !a) return <Section title="PO approval" collapsible={false}><div className="text-[12.5px] py-1" style={faint}>Raised before approvals were on PLM.</div></Section>;
  if (!replies.length) return <Section title="PO approval" collapsible={false}><div className="text-[12.5px] py-1" style={faint}>After a factory reply.</div></Section>;
  if (!o.enigmaProduct) return <Section title="PO draft" collapsible={false}><div className="text-[12.5px] py-1" style={{ color: 'var(--warn)' }}>The PO cannot be drafted until the SKUs are in Enigma. <button type="button" className="vlink" onClick={() => onGo?.('launch')}>Add them →</button></div></Section>;

  /* drafting: the PO form, ending in "send for approval" */
  const redo = again && ap.state === 'rejected';
  if (!a || redo) {
    if (!prod) return <Section title="PO draft" collapsible={false}><ActsBy role="design" does="drafts the PO on a factory reply and sends it for approval" /></Section>;
    const cur = pick ?? (redo ? { vendorId: a!.vendorId, fabricBy: a!.fabricBy } : null);
    /* 26 Nov 2026: production selects the factory; category drafts the PO on that one */
    const fp = o.factoryPick && replies.find(r => r.vendorId === o.factoryPick!.vendorId) ? o.factoryPick : null;
    if (!cur) return <Section title="PO draft" collapsible={false} right={<span className="pill role-design">Category</span>}>
      {!fp ? <div className="text-[12.5px] py-1" style={{ color: 'var(--warn)' }}>Production selects the factory from the replies first; then the PO is drafted on it. <button type="button" className="vlink" onClick={() => onGo?.('query')}>See the replies →</button></div>
      : <div className="flex gap-3 items-end flex-wrap">
        <Field label="Draft the PO on · selected by production"><div className="text-[13px] py-1.5"><b>{nameOf(fp.vendorId)}</b> · {fmtMoney(replies.find(r => r.vendorId === fp.vendorId)!.cost)}/pc · {replies.find(r => r.vendorId === fp.vendorId)!.leadDays} d<span className="block text-[11.5px]" style={{ color: 'var(--ink-faint)' }}>{fp.by} · {fmtDate(fp.on)}{fp.why ? ` · ${fp.why}` : ''}</span></div></Field>
        <Button variant="primary" onClick={() => setPick({ vendorId: fp.vendorId, fabricBy: o.pack?.clothBy ?? 'bsc-vendor' })}>Draft the PO →</Button>
      </div>}
    </Section>;
    const rp = replies.find(r => r.vendorId === cur.vendorId)!;
    return <Section title="PO draft" collapsible={false} right={<button type="button" className="vlink text-[12px]" onClick={() => onGo?.('query')}>← back to the replies</button>}>
      <PoForm key={cur.vendorId + cur.fabricBy} o={o} vendorId={cur.vendorId} rate={rp.cost} fabricBy={cur.fabricBy} initialDoc={redo && a!.vendorId === cur.vendorId ? a!.doc : null}
        onCancel={() => { setPick(null); setAgain(false); onGo?.('query'); }}
        onRaise={(d, ask) => { askPoApproval(o.id, cur.vendorId, cur.fabricBy, ask.needs, ask.deadline, ask.note, d); setAgain(false); setPick(null); }} />
    </Section>;
  }

  const rp = replies.find(r => r.vendorId === a.vendorId); const fl = rp ? replyFlagsOf(o, rp) : null; const t = a.doc ? poTotalsOf(a.doc) : null;
  const revision = a.kind === 'revision';
  return <>
    <Section title={revision ? `Revised ${o.poNo} · approval` : 'PO approval'} collapsible={false} right={<Pill tone={ap.state === 'approved' ? 'good' : ap.state === 'rejected' || ap.late ? 'risk' : 'warn'}>{ap.line}{ap.late ? ' · past the date' : ''}</Pill>}>
      <div className="grid gap-x-6" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))' }}>
        <KV k="Style" v={o.styleName} note={`${o.category} · ${o.enigmaProduct?.code ?? ''}`} />
        <KV k="Factory" v={<b>{nameOf(a.vendorId)}</b>} note={rp ? `quoted ${fmtMoney(rp.cost)}/pc · ${rp.leadDays} days` : undefined} />
        <KV k="PO value" v={<b>{t ? fmtMoney(Math.round(t.total)) : rp ? fmtMoney(rp.cost * o.orderQty) : '—'}</b>} note={t ? `${t.pcs} pcs · average ${fmtMoney(Math.round(t.avgRate))}/pc · incl. GST` : undefined} />
        <KV k="Against target" v={<b style={{ color: fl?.flagged ? 'var(--risk)' : 'var(--good)' }}>{fl?.flagged ? [fl.costOver > 0 ? `${fmtMoney(fl.costOver)} over` : null, fl.lateDays > 0 ? `${fl.lateDays}d late` : null].filter(Boolean).join(' · ') : 'fits'}</b>} note={`target ${fmtMoney(o.targetCost)}/pc · in-house ${fmtDate(o.targetInhouse)}`} />
        <KV k="Sent by" v={a.by} note={`${fmtDate(a.askedOn)} · approve by ${fmtDate(a.deadline)}`} />
        {revision && o.poDoc && <KV k="PO now" v={fmtMoney(Math.round(poTotalsOf(o.poDoc).total))} note={`revision ${o.poDoc.revision ?? 1} · ${poTotalsOf(o.poDoc).pcs} pcs`} />}
      </div>
      {(() => { const k = approvalCommercialsOf(o); const pc = (x: number) => `${Math.round(x * 100)}%`; const doc = a.doc ?? o.poDoc;
        return <div className="appr-numbers">
          <div className="appr-cogs"><span>Direct cost (COGS) / pc</span><b>{fmtMoney(k.cost)} / pc</b>
            <ul>{k.lines.map(l => <li key={l.key}><i>{l.key === 'make' ? `Factory's price · ${k.costFrom}` : l.label}</i><s>{fmtMoney(Math.round(l.amount))}</s></li>)}</ul>
            <em>the factory's quote plus what BSC pays on top</em></div>
          <div><span>MRP</span><b>{k.mrp != null ? fmtMoney(k.mrp) : '—'}</b><em>{k.mrpInEnigma ? 'as added to Enigma' : 'by the multiplier · not in Enigma yet'}</em></div>
          <div className={k.gap != null && k.gap < 0 ? 'bad' : 'ok'}><span>Intake margin</span><b>{k.margin != null ? pc(k.margin) : '—'}</b><em title="(MRP − cost) ÷ MRP; the 60% norm is an example to confirm">(MRP − cost) ÷ MRP · norm {pc(k.norm)}{k.gap != null ? ` · ${k.gap < 0 ? `${Math.round(-k.gap * 100)} points under` : k.gap > 0 ? `${Math.round(k.gap * 100)} points over` : 'at the norm'}` : ''}</em></div>
          <div className={k.ros == null ? 'bad' : ''}><span>Rate of sale</span><b>{k.ros != null ? `${k.ros} pcs / week` : 'not given'}</b><em>category's expected sale</em></div>
          {doc && <div className={doc.termsDeviation ? 'warn' : ''}><span>Payment terms</span><b>{termsOf(doc).effective}</b><em>{doc.termsDeviation ? `deviation from ${doc.paymentTerms} · ${doc.termsDeviation.why}` : 'the default'}</em></div>}
          {doc && (() => { const tt = poTotalsOf(doc); const adv = doc.advancePct ?? 0; return <div className={adv ? 'warn' : ''}><span>Up front</span><b>{adv ? `${fmtMoney(Math.round(tt.total * adv / 100))} · ${adv}%` : 'nothing up front'}</b><em>{adv ? `due ${doc.advanceWhen ?? 'with the PO'} · balance ${fmtMoney(Math.round(tt.total * (100 - adv) / 100))} on the terms` : `all ${fmtMoney(Math.round(tt.total))} on the terms`}</em></div>; })()}
        </div>; })()}
      {revision && o.poDoc && a.doc && ap.state === 'pending' && (() => { const ch = poDiffOf(o.poDoc!, a.doc!); const t0 = poTotalsOf(o.poDoc!), t1 = poTotalsOf(a.doc!); const dv = t1.total - t0.total;
        return <div className="po-diff">
          <div className="po-diff-h"><b>What changed in this revision</b><span>{ch.length} change{ch.length === 1 ? '' : 's'}</span>
            <span className={`po-diff-tot ${dv > 0 ? 'up' : dv < 0 ? 'down' : ''}`}>PO total {fmtMoney(Math.round(t0.total))} → <b>{fmtMoney(Math.round(t1.total))}</b>{dv ? ` · ${dv > 0 ? '+' : '−'}${fmtMoney(Math.abs(Math.round(dv)))}` : ' · no change'}</span></div>
          {ch.length === 0 ? <div className="po-diff-row same">Nothing on the PO changed except the revision number.</div>
            : <div className="po-diff-grid">{ch.map((c, k) => <div key={k} className={`po-diff-row ${c.kind}`}>
              <span className="po-diff-tag">{c.kind === 'added' ? '+ Added' : c.kind === 'removed' ? '− Removed' : '✎ Changed'}</span>
              <span className="po-diff-area">{c.area}</span><span className="po-diff-what">{c.what}</span>
              {c.kind === 'changed' && c.was != null && <span className="po-diff-was"><s>{c.was}</s> → <b>{c.now}</b></span>}
            </div>)}</div>}
        </div>; })()}
      {revision && a.doc && o.poDoc && (() => { const g: Record<string, number> = {}; a.doc.lines.forEach(l => l.sizes.forEach(x => { g[x.size] = (g[x.size] ?? 0) + x.qty; })); return <RatioCompare o={o} given={Object.entries(g).map(([size, qty]) => ({ size, qty }))} label="Sizes on the revised PO" />; })()}
      {(() => { const g = poGroupOf(db, o); if (!g.many) return null; return <div className="po-group">
        <div className="po-group-h"><b>One PO · {g.rows.length} styles</b><span>{g.pcs.toLocaleString('en-IN')} pcs · {fmtMoney(Math.round(g.total))} incl. GST</span><em>one approval covers every style on it</em></div>
        <table className="t compact"><thead><tr><th>Style</th><th className="num">Pcs</th><th className="num">₹ / pc</th><th className="num">Value</th><th>Against target</th></tr></thead>
          <tbody>{g.rows.map(x => { const r2 = x.o.costQuery?.replies.find(r => r.vendorId === a.vendorId); const f2 = r2 ? replyFlagsOf(x.o, r2) : null; return <tr key={x.o.id} style={x.o.id === o.id ? { background: 'color-mix(in srgb, var(--accent) 6%, transparent)' } : undefined}>
            <td className="font-medium" style={{ whiteSpace: 'normal' }}>{x.o.styleName}{x.o.id === o.id && <span className="pill ml-2">open here</span>}<div className="text-[11px]" style={faint}>{x.o.category}</div></td><td className="num">{x.pcs}</td><td className="num">{fmtMoney(Math.round(x.rate))}</td><td className="num">{fmtMoney(Math.round(x.total))}</td>
            <td className="text-[12px]" style={{ color: f2?.flagged ? 'var(--risk)' : 'var(--good)' }}>{f2?.flagged ? [f2.costOver > 0 ? `${fmtMoney(f2.costOver)} over` : null, f2.lateDays > 0 ? `${f2.lateDays}d late` : null].filter(Boolean).join(' · ') : 'fits'}</td></tr>; })}</tbody></table>
      </div>; })()}
      {rp?.breakdown && rp.breakdown.length > 0 && <div className="text-[12px] pt-1" style={soft}>Quote made up of: {rp.breakdown.map(b => `${b.head} ${fmtMoney(b.amount)}`).join(' · ')}</div>}
      {a.note && <div className="text-[12.5px] pt-2"><span style={faint}>Note </span>{a.note}</div>}

      <div className="cap pt-3">Approvals</div>
      {a.needs.map(r => { const d = [...a.decisions].reverse().find(x => x.role === r);
        return <div key={r} className="appr-row">
          <span className={`pill role-${r === 'hod' ? 'owner' : 'finance'}`}>{APPROVER_LABEL[r]}</span>
          {d ? <span className="text-[12.5px]"><Pill tone={d.approved ? 'good' : 'risk'}>{d.approved ? 'approved' : 'not approved'}</Pill> <span style={soft}>{d.by} · {fmtDate(d.on)}{d.comment ? ` · ${d.comment}` : ''}</span></span>
            : canDecide(r) ? <span className="flex gap-2 items-center flex-wrap" style={{ flex: 1 }}><Input value={comment} onChange={e => setComment(e.target.value)} placeholder="remarks (needed if not approved)" style={{ flex: '1 1 200px' }} /><Button size="sm" variant="primary" onClick={() => { decidePoApproval(o.id, r, true, comment.trim() || null); setComment(''); }}>Approve</Button><Button size="sm" disabled={!comment.trim()} onClick={() => { decidePoApproval(o.id, r, false, comment.trim()); setComment(''); }}>Not approved</Button></span>
            : <span className="text-[12.5px]" style={{ color: ap.late ? 'var(--risk)' : 'var(--warn)' }}>pending{ap.late ? ` · ${daysAgo(a.deadline)}d past the date` : ` · by ${fmtDate(a.deadline)}`}</span>}
        </div>; })}
      {ap.state === 'approved' && o.poNo && <div className="text-[12.5px] pt-2" style={{ color: 'var(--good)' }}>{revision ? 'Revised PO' : o.poNo} mailed to the factory and the merchandiser{o.poMail?.sentOn ? ` on ${fmtDate(o.poMail.sentOn)}` : ''}. <button type="button" className="vlink" onClick={() => onGo?.('po')}>See the PO →</button> · <MailPreviewButton mail={{ ...poMailOf(db, o), ...(o.poMail?.mail ?? {}), to: o.poMail?.to ?? poMailOf(db, o).to, cc: o.poMail?.cc ?? poMailOf(db, o).cc }} sentOn={o.poMail?.sentOn ?? null} /></div>}
      {ap.state === 'rejected' && (prod ? <div className="pt-3"><Button onClick={() => setAgain(true)}>Change the PO and send again</Button></div> : null)}
    </Section>

    {/* one panel at a time instead of three stacked: the PO, the replies on this style, what the category cost before */}
    <div className="py-2"><Seg remember="approval.view" value={view} onChange={v => setView(v as typeof view)} options={[{ id: 'po', label: revision ? 'The revised PO' : 'The PO as drafted' }, { id: 'replies', label: 'Every reply on this style', count: replies.length }, { id: 'before', label: 'What factories priced before', count: similar.length }]} /></div>
    {view === 'po' && ((a.doc ?? o.poDoc) ? <Section title={revision ? 'The revised PO' : a.doc ? 'The PO as drafted' : 'The PO as raised'} collapsible={false}><PoDocView o={o} doc={a.doc ?? o.poDoc} /></Section> : <div className="text-[12.5px] py-2" style={faint}>No PO document on this request.</div>)}

    {view === 'replies' && <Section title="Every reply on this style" collapsible={false}>
      <table className="t compact"><thead><tr><th>Factory</th><th className="num">₹ / pc</th><th>Lead · in-house</th><th>Against target</th></tr></thead>
        <tbody>{replies.map(r => { const f = replyFlagsOf(o, r); return <tr key={r.vendorId} style={{ background: r.vendorId === a.vendorId ? 'color-mix(in srgb, var(--accent) 6%, transparent)' : undefined }}>
          <td className="font-medium">{nameOf(r.vendorId)}{r.vendorId === a.vendorId && <span className="pill ml-2">this PO</span>}</td><td className="num">{fmtMoney(r.cost)}</td><td className="text-[12px]">{r.leadDays} d · {fmtDate(f.inhouseOn)}</td>
          <td className="text-[12px]" style={{ color: f.flagged ? 'var(--risk)' : 'var(--good)' }}>{f.flagged ? [f.costOver > 0 ? `${fmtMoney(f.costOver)} over` : null, f.lateDays > 0 ? `${f.lateDays}d late` : null].filter(Boolean).join(' · ') : 'fits'}</td></tr>; })}</tbody></table>
    </Section>}

    {view === 'before' && <Section title={`What factories priced before · ${o.category}`} collapsible={false} right={<span className="text-[11.5px]" style={faint}>from POs raised on PLM</span>}>
      {similar.length === 0 ? <div className="text-[12.5px] py-1" style={faint}>No earlier PO in this category yet. It builds up as POs are raised.</div>
        : <table className="t compact"><thead><tr><th>Style</th><th>Factory</th><th>Basis</th><th className="num">Pcs</th><th className="num">₹ / pc</th><th>PO date</th></tr></thead>
          <tbody>{similar.map(x => <tr key={x.id}><td className="font-medium" style={{ whiteSpace: 'normal' }}>{x.style}</td><td>{x.factory}</td><td className="text-[12px]" style={soft}>{x.basis}</td><td className="num">{x.qty}</td><td className="num">{fmtMoney(x.rate)}</td><td className="text-[12px]">{fmtDate(x.on)}</td></tr>)}</tbody></table>}
      {similar.length > 0 && rp && <div className="text-[12px] pt-2" style={soft}>Average before: {fmtMoney(Math.round(similar.reduce((s, x) => s + x.rate, 0) / similar.length))}/pc · this PO: {fmtMoney(t ? Math.round(t.avgRate) : rp.cost)}/pc</div>}
    </Section>}
  </>;
}

/* a raised PO is changed directly (a new cut ratio, a date, a rate) and goes for approval again; approved, the
   revised PO is mailed by itself. There is no separate edit access (17 Nov 2026). */
/* the sizes on the PO against the cut ratio category gave after it: what HOD and finance are being asked to let through */
function RatioCompare({ o, given, by, label = 'New cut ratio suggested' }: { o: ProductionOrder; given: { size: string; qty: number }[]; by?: string | null; label?: string }) {
  const was: Record<string, number> = {}; (o.poDoc?.lines ?? []).forEach(l => l.sizes.forEach(x => { was[x.size] = (was[x.size] ?? 0) + x.qty; }));
  const sizes = [...new Set([...Object.keys(was), ...given.map(g => g.size)])]; const now = (sz: string) => given.find(g => g.size === sz)?.qty ?? 0;
  const tw = sizes.reduce((a, z) => a + (was[z] ?? 0), 0); const tn = sizes.reduce((a, z) => a + now(z), 0); const rate = o.poDoc ? poTotalsOf(o.poDoc).avgRate : 0;
  return <div className="py-2"><div className="cap">{label}{by ? ` · ${by}` : ''}</div>
    <div style={{ overflowX: 'auto' }}><table className="t compact inv-lines"><thead><tr><th></th>{sizes.map(z => <th key={z} className="num">{z}</th>)}<th className="num">Total</th></tr></thead>
      <tbody><tr><td style={soft}>On the PO now</td>{sizes.map(z => <td key={z} className="num">{was[z] ?? 0}</td>)}<td className="num font-semibold">{tw}</td></tr>
        <tr><td className="font-medium" style={{ color: 'var(--good)' }}>{label.startsWith('New') ? 'Suggested' : 'Revised'}</td>{sizes.map(z => <td key={z} className="num" style={now(z) !== (was[z] ?? 0) ? { color: 'var(--risk)', fontWeight: 700 } : undefined}>{now(z)}</td>)}<td className="num font-semibold">{tn}</td></tr></tbody></table></div>
    <div className="text-[12px] pt-1" style={soft}>{tn === tw ? 'Same pieces, different sizes.' : `${Math.abs(tn - tw)} pcs ${tn < tw ? 'fewer' : 'more'}`}{tn !== tw && rate ? ` · about ${fmtMoney(Math.round(Math.abs(tn - tw) * rate))} ${tn < tw ? 'off' : 'on'} the PO before GST` : ''}</div></div>;
}
export function PoEditSection({ o, prod, design, onGo }: { o: ProductionOrder; prod: boolean; design?: boolean; onGo?: (step: string) => void }) {
  const { askPoApproval } = useApp();
  const ap = approvalOf(o); const revPending = ap.a?.kind === 'revision' && ap.state !== 'approved';
  /* a cut ratio given after the PO that the PO does not carry yet */
  const onPo: Record<string, number> = {}; (o.poDoc?.lines ?? []).forEach(l => l.sizes.forEach(x => { onPo[x.size] = (onPo[x.size] ?? 0) + x.qty; }));
  const last = (o.cutRatios ?? []).filter(c => c.given && (c.given.on ?? '') > (o.poDate ?? '')).slice(-1)[0] ?? null;
  const ratio = last && last.given!.breakup.some(b => (onPo[b.size] ?? 0) !== b.qty) ? last : null;
  const canEdit = prod || (!!design && !!ratio);   // category changes it too when it is its own new cut ratio
  const [editing, setEditing] = useState(!!ratio && canEdit && !revPending);
  /* arriving from a new cut ratio: bring the change form into view instead of leaving it below the PO */
  const box = useRef<HTMLDivElement>(null); const jump = !!ratio && canEdit && !revPending;
  useEffect(() => { if (jump) setTimeout(() => box.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 150); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  if (!o.poNo || !o.poDoc) return null;

  if (revPending) return <Section title="PO change" collapsible={false} right={<Pill tone={ap.state === 'rejected' ? 'risk' : 'warn'}>revised PO · {ap.line}</Pill>}>
    <div className="text-[12.5px]" style={soft}>The revised PO is with the approvers. This PO stays as it is until they approve. <button type="button" className="vlink" onClick={() => onGo?.('approval')}>See the approval →</button></div>
  </Section>;

  /* the PO opens with the new cut ratio already on it: one line takes the new sizes; with several colours each keeps its share */
  const lines0 = o.poDoc.lines; const share: Record<string, number[]> = {};
  (ratio?.given?.breakup ?? []).forEach(b => { const was = onPo[b.size] ?? 0; const mine = lines0.map(l => l.sizes.find(x => x.size === b.size)?.qty ?? 0);
    /* each colour keeps its share of the size, and the shares add up to exactly what category gave */
    const raw = mine.map(m => was ? m * b.qty / was : b.qty / lines0.length); const out = raw.map(Math.floor); let left = b.qty - out.reduce((a, n) => a + n, 0);
    raw.map((r, k) => ({ k, f: r - Math.floor(r) })).sort((x, y) => y.f - x.f).forEach(x => { if (left > 0) { out[x.k]++; left--; } }); share[b.size] = out; });
  const start = ratio?.given ? { ...o.poDoc, lines: lines0.map((l, k) => ({ ...l, sizes: ratio.given!.breakup.map(b => ({ size: b.size, qty: share[b.size][k] })) })) } : o.poDoc;
  const why = ratio ? 'New cut ratio from category' : 'PO changed';
  return <div ref={box} style={{ scrollMarginTop: 70 }}><Section title="PO change" collapsible={false} right={<span className="text-[11.5px]" style={faint}>revision {o.poDoc.revision ?? 1} · a change goes for approval again</span>}>
    {ratio && <div className="text-[12.5px]" style={{ color: 'var(--warn)' }}>Category gave a new cut ratio on {fmtDate(ratio.given!.on)}. The PO still carries the earlier sizes; change the PO and send it for approval.</div>}
    {ratio && <RatioCompare o={o} given={ratio.given!.breakup} by={ratio.given!.by} />}
    {!canEdit ? <ActsBy role="design" does="changes the PO and sends it for approval again" />
      : !editing ? <Button onClick={() => setEditing(true)}>Change the PO</Button>
      : <PoForm o={o} vendorId={o.vendorId!} rate={o.finalFob ?? 0} fabricBy={o.poMail?.fabricBy ?? 'factory'} initialDoc={start} title={`${o.poNo} · revision ${(o.poDoc.revision ?? 1) + 1} · ${why}`}
          onCancel={() => setEditing(false)} onRaise={(d, ask) => askPoApproval(o.id, o.vendorId!, o.poMail?.fabricBy ?? 'factory', ask.needs, ask.deadline, ask.note ?? why, d)} />}
  </Section></div>;
}
