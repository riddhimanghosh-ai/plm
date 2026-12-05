/* Design opens the order: what, how many, in which sizes, by when,
   at what cost. This is the requirement Sourcing quotes against. Today it is
   the first ~12 columns of the tracker plus a phone call. */
import { useState, useRef, useMemo, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useApp } from '../store';
import { GARMENT_CATEGORIES, SUB_CATEGORIES, SIZE_SETS, TECH_PACK_ITEMS } from '../domain/reference';
import { draftFromBrief } from '../domain/rtwPack';
import type { GarmentCategory, ProductionOrder, TechPackKey } from '../domain/types';
import { fmtDate, fmtMoney, daysAgo, TODAY, addDays, iso } from '../domain/engines';
import { Page, Card, Pill, Field, Input, Select, Button, Drawer, KV, Section, Note, Seg, dateInput, fromDateInput, useExamples, useFlagEmpty } from '../ui';
import { FabricBriefSection } from './Sourcing';
import { VendorLink } from './Vendors';
import { SampleSection, ProtoSection, MaterialsCoverSection, FactoryFinalisationSection, FabricFinalisationSection, DocsChecklist, SizeGrid } from './RtwGates';
import { Files } from './Files';
import { sourcingStateOf, designFlowOf, sourcingModeOf, sendReadinessOf, type DesignStepKey } from '../domain/engines';
import type { SourcingMode } from '../domain/types';
import { Stepper, StepFlow } from './Flow';
import { RtwRequirement } from './RtwRequirement';
import { ROLE_LABEL } from '../domain/reference';
import { RecordTail } from './RecordTail';
import { FILE_LABELS } from '../domain/reference';

import { BomSection } from './Costing';
import { BomEditor } from './BomEditor';
import { defaultBom } from '../domain/engines';
import { CopyBomPicker } from './BomVendors';
import type { BomLine } from '../domain/types';
import { ORDER_STEPS } from '../domain/reference';
import { ActsBy, OwnerPill } from './Who';
import { FlowHeader, isMyTurn } from './Flow';

const TONE: Record<ProductionOrder['status'], 'neutral' | 'info' | 'warn' | 'good' | 'accent'> = { Requirement:'warn', Quoting:'info', Allocated:'info', Open:'accent', Closed:'good', Cancelled:'neutral' };

export function Requirements() {
  const { db, role, myRole } = useApp();
  const [params, setParams] = useSearchParams();
  const openId = params.get('open');
  const creating = params.get('new') === '1';
  const set = (k: string, v: string | null) => { const n = new URLSearchParams(params); v ? n.set(k, v) : n.delete(k); setParams(n, { replace:true }); };
  const active = db.orders.find(o => o.id === openId) ?? null;
  const mine = role === 'design' || role === 'planning' || role === 'owner';   // design writes the style, planning says how many
  const orders = [...db.orders].sort((a, b) => b.styleHandover.localeCompare(a.styleHandover));
  // one example per status so the demo shows a requirement, a quote, an allocation and a live PO side by side
  const ex = useExamples(orders, o => o.status, { noun: 'requirements', score: o => (o.poNo ? 2 : 0) + (o.fabricBrief ? 1 : 0) + (o.bom?.length ? 1 : 0), done: o => o.status === 'Closed' && (o.deliveredQty ?? 0) > 0 });

  return (
    <Page title="RTW requirements" lede="One requirement per style, written once — sourcing, production and the warehouse all work from it."
      replaces="the first twelve columns of the tracker, typed by planning and re-typed by everyone after"
      actions={!mine ? <ActsBy role={['design', 'planning']} does="raises a new RTW requirement" inline /> : <div className="flex gap-2 items-center"><span className="text-[11.5px]" style={{ color:'var(--ink-faint)' }}>RTW bulk · for an MTM fabric or construction use <a className="vlink" href="#/concepts">Concepts</a></span><Button variant="primary" onClick={() => set('new', '1')}>+ New requirement</Button></div>}>

      {ex.strip && <div className="flex justify-end mb-2">{ex.strip}</div>}
      <Card>
        <table className="t">
          <thead><tr><th>Style</th><th>Category</th><th className="num">Qty</th><th>Target inhouse</th><th className="num">Target cost</th><th>Where it is</th><th>Next</th></tr></thead>
          <tbody>
            {ex.rows.map(o => (
              <tr key={o.id} className="row" onClick={() => set('open', o.id)}>
                <td><div className="font-medium">{o.styleName}</div><div className="text-[11.5px]" style={{ color:'var(--ink-faint)' }}>{o.subCategory}{o.poNo ? ` · ${o.poNo}` : ''}</div></td>
                <td className="text-[12.5px]">{o.category}</td>
                <td className="num">{o.orderQty}</td>
                <td>{fmtDate(o.targetInhouse)}</td>
                <td className="num">{fmtMoney(o.targetCost)}</td>
                <td><Stepper steps={designFlowOf(db, { kind:'order', o }).steps} compact /></td>
                <td className="text-[12.5px]" style={{ maxWidth: 260, whiteSpace:'normal' }}>{(() => { const f = designFlowOf(db, { kind:'order', o }); const mine = f.now.state === 'now' && (f.now.owner === myRole || myRole === 'owner');
                  return f.now.state === 'done' ? <Pill tone="good">live</Pill> : <>
                    <div style={{ fontWeight: mine ? 600 : 400 }}>{f.now.action ?? f.now.label}</div>
                    <div className="text-[11px]" style={{ color:'var(--ink-faint)' }}>{mine ? 'your turn' : `with ${ROLE_LABEL[f.now.owner] ?? f.now.owner}`} · {f.now.note}</div></>; })()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <Drawer open={!!active} onClose={() => set('open', null)} title={active?.styleName ?? ''} subtitle={active && <><Pill tone={TONE[active.status]}>{active.status}</Pill><span>{active.category} · {active.subCategory}</span></>}>
        {active && <RtwRequirement key={active.id} o={active} />}
      </Drawer>

      <Drawer open={creating} onClose={() => set('new', null)} title="New requirement" subtitle="Design writes it, planning says how many. Sourcing takes it from here.">
        <NewRequirement initialMode={(params.get('mode') as SourcingMode | null) ?? null} onDone={id => { const n = new URLSearchParams(params); n.delete('new'); n.delete('mode'); n.set('open', id); setParams(n, { replace:true }); }} />
      </Drawer>
    </Page>
  );
}

export function RequirementDetail({ o, editable, editableAlloc }: { o: ProductionOrder; editable: boolean; editableAlloc: boolean }) {
  const { db, role, updateRequirement, handToSourcing, setSourcingMode, markFobEmailed } = useApp();
  const readiness = sendReadinessOf(db, o);
  const isSourcing = role === 'sourcing' || role === 'owner';
  const canLogProto = role === 'production' || role === 'warehouse' || role === 'owner';
  const [qty, setQty] = useState(String(o.orderQty));
  const mode = sourcingModeOf(o);
  const [fobSupplier, setFobSupplier] = useState(o.fobNomination?.supplierVendorId ?? '');
  const mills = db.vendors.filter(v => v.kind.endsWith('mill'));
  const [target, setTarget] = useState(dateInput(o.targetInhouse));
  const [cost, setCost] = useState(String(o.targetCost));
  const total = o.sizeBreakup.reduce((s, x) => s + x.qty, 0);
  /* The drawer is the stepper, unfolded: the same six steps the row shows, in
     the same order, each holding only what belongs to it. The call sits open
     at the top and names the step that is live; the steps stay folded. */
  const f = designFlowOf(db, { kind:'order', o });
  const at = (k: DesignStepKey) => f.steps.find(x => x.key === k)!;
  const no = (k: DesignStepKey) => f.steps.findIndex(x => x.key === k) + 1;
  const title = (k: DesignStepKey) => `Step ${no(k)} · ${at(k).label}`;
  const state = (k: DesignStepKey) => at(k).state === 'done' ? <Pill tone="good">done</Pill> : <Pill tone={at(k).state === 'now' ? 'warn' : 'neutral'}>pending</Pill>;
  const owner = (k: DesignStepKey) => <OwnerPill owner={ROLE_LABEL[at(k).owner]} />;
  /* open the live step from the call — the drawer's own index does the same on click */
  /* one step on screen at a time: the live one until a block in the flow is clicked */
  const [picked, setPicked] = useState<DesignStepKey | null>(null);
  const shown: DesignStepKey = picked ?? f.now.key;
  const jump = (k: DesignStepKey) => { setPicked(k); setTimeout(() => { const el = document.querySelector(`[data-section="${title(k)}"]`) as HTMLElement | null; el?.scrollIntoView({ behavior:'smooth', block:'start' }); }, 0); };
  const chosen = o.fabricQuotes.find(q => q.selected);
  const nameOf = (id: string | null | undefined) => db.vendors.find(v => v.id === id)?.name ?? '—';
  const fabricLine = (o.materials ?? []).find(m => o.bom[m.bomIndex]?.kind === 'fabric');
  const launch = (db.launches ?? []).find(l => l.orderId === o.id) ?? null;
  const faint = { color:'var(--ink-faint)' } as const;

  return <>
    {/* ── the call: where it is, whose move, and the way to that step ── */}
    <div className="card mb-3"><div className="px-4 py-3">
      <div className="py-1"><StepFlow steps={f.steps} onJump={jump} active={shown} /></div>
      {f.now.state !== 'done' && <div className="flex items-baseline gap-2 flex-wrap pt-3 text-[12.5px]">
        <span style={faint}>Next:</span>
        <b>{f.now.action ?? f.now.label}</b>
        <span style={faint}>{f.now.note}</span>
        <button type="button" className="cta" onClick={() => jump(f.now.key)}>open step {no(f.now.key)} →</button>
      </div>}
      <div className="pt-2 text-[11.5px]" style={faint}>{o.orderQty} pcs · in-house by {fmtDate(o.targetInhouse)} · target {fmtMoney(o.targetCost)} · handed over {fmtDate(o.styleHandover)}{o.fabricNominated ? ' · fabric nominated by BSC' : ' · factory sources the cloth'}</div>
    </div></div>

    {/* ── 1 · what design asked for: the numbers, the sizes, the cloth, the BOM ── */}
    {/* the live step is open; every other step is one folded line — the drawer
       shows one thing to do, not six accordions with two pills each */}
    {(() => { const bodies: Record<DesignStepKey, ReactNode> = {
      'request': <>
      {!editable && <ActsBy role={['design', 'planning']} does="edits the quantity, target date and cost, and hands it to sourcing" />}
      <div className="cap">Order</div>
      {editable ? (
        <div className="grid gap-2.5 py-1" style={{ gridTemplateColumns:'repeat(3,1fr)' }}>
          <Field label="Order qty"><Input type="number" value={qty} onChange={e => setQty(e.target.value)} /></Field>
          <Field label="Target inhouse"><Input type="date" value={target} onChange={e => setTarget(e.target.value)} /></Field>
          <Field label="Target cost / pc"><Input type="number" value={cost} onChange={e => setCost(e.target.value)} /></Field>
        </div>
      ) : <>
        <KV k="Order qty" v={o.orderQty} />
        <KV k="Target inhouse" v={fmtDate(o.targetInhouse)} note={`${-daysAgo(o.targetInhouse)}d from now`} />
        <KV k="Target cost" v={fmtMoney(o.targetCost)} />
      </>}
      <KV k="Style handover" v={fmtDate(o.styleHandover)} note={`lead time clock started ${daysAgo(o.styleHandover)}d ago`} />
      <KV k="Cloth" v={mode === 'bsc-buys' ? 'BSC buys it — sourcing puts a vendor against the cloth, design pushes the fabric PO, sourcing sends it to the factory' : mode === 'fob-nominated' ? 'FOB — BSC names the cloth vendor, the factory buys and makes' : 'Factory sources its own cloth'} note={mode === 'fob-nominated' ? 'BSC buys finished garments; labels and trims BSC sends are charged through the BOM' : undefined} />
      {o.fit && <KV k="Fit" v={o.fit} />}
      {o.program && <KV k="Program" v={o.program} />}
      {editable && <div className="flex gap-2 pt-3">
        <Button variant="primary" onClick={() => updateRequirement(o.id, { orderQty: Number(qty), targetInhouse: fromDateInput(target) ?? o.targetInhouse, targetCost: Number(cost) })}>Save</Button>
      </div>}

      <div className="cap">Order qty break-up · {total} pcs</div>
      <SizeGrid breakup={o.sizeBreakup} />

      <div className="pt-3"><ProtoSection o={o} canReview={editable && o.status === 'Requirement'} canLog={canLogProto && o.status === 'Requirement'} /></div>
      {o.fabricNominated && <div className="pt-3">{editable && o.status === 'Requirement' ? <BriefEditor o={o} /> : <FabricBriefSection o={o} />}</div>}
      <div className="pt-3"><BomSection o={o} editable={editable} /></div>
      <div className="pt-3"><div className="label">Job card · trim card · BOM · tech pack</div><DocsChecklist o={o} editable={editable} /></div>
      {o.status === 'Requirement' && <div className="pt-3" style={{ borderTop:'1px solid var(--line-soft)' }}>
        <div className="flex gap-2 items-center flex-wrap pt-2">
          {editable ? <Button variant="primary" disabled={!readiness.ready} onClick={() => handToSourcing(o.id)}>Send to production →</Button> : <ActsBy role={['design', 'planning']} does="sends it to production once the prototype, BOM and tech pack are on it" inline />}
          {readiness.ready ? <span className="text-[11.5px]" style={faint}>prototype {readiness.proto.state === 'skipped' ? 'not needed' : 'approved'} · tech pack on · cloth briefed{(o.fabricShortlist?.length ?? 0) > 1 ? ` · ${o.fabricShortlist!.length} candidates for sourcing to choose from` : ''}</span>
            : <span className="text-[11.5px]" style={{ color:'var(--warn)' }}>before it can go: {readiness.blockers.join(' · ')}</span>}
        </div>
      </div>}
</>,
      'vendors': <>
      {mode === 'fob-nominated' ? <>
          <div className="text-[12.5px] pb-2" style={{ color:'var(--ink-soft)' }}><b>FOB.</b> BSC finalises the cloth and names its vendor; the factory buys it from there, funds the run and makes the garment. The nomination goes to the factory by email — this is the record of it.</div>
          {o.fobNomination?.emailedOn ? <>
            <KV k="Nominated supplier" v={<VendorLink id={o.fobNomination.supplierVendorId} />} note={`emailed to the vendor ${fmtDate(o.fobNomination.emailedOn)} by ${o.fobNomination.by}`} />
            {o.fobNomination.note && <KV k="Terms" v={o.fobNomination.note} />}
            {o.vendorId && <KV k="Factory" v={<VendorLink id={o.vendorId} />} note="buys the nominated cloth and makes the garment" />}
          </> : (editable || editableAlloc) ? <div className="flex items-end gap-2 flex-wrap">
            <div style={{ minWidth: 260, flex:'1 1 260px' }}><Field label="Supplier the vendor must buy from"><Select value={fobSupplier} onChange={setFobSupplier} options={[{ value:'', label:'Pick the mill…' }, ...mills.map(m => ({ value:m.id, label:m.name }))]} /></Field></div>
            <Button size="sm" disabled={!fobSupplier} onClick={() => setSourcingMode(o.id, 'fob-nominated', fobSupplier, o.fobNomination?.note ?? 'buy the nominated cloth; BSC sends labels and trims, charged through the BOM')}>Save supplier</Button>
            <Button size="sm" variant="primary" disabled={!(o.fobNomination?.supplierVendorId)} onClick={() => markFobEmailed(o.id)}>Nomination emailed to the vendor</Button>
          </div> : <ActsBy role={['design', 'planning']} does="names the supplier and emails the vendor the nomination" />}
        </>
        : <FactoryFinalisationSection o={o} />}
</>,
      'po': <>
      {mode === 'fob-nominated' ? <div className="py-2 text-[12.5px]" style={faint}>Not needed — the factory buys the nominated cloth and BSC buys finished garments.</div>
        : o.poNo ? <><KV k="PO" v={<b>{o.poNo}</b>} note={`raised ${fmtDate(o.poDate)}${o.factoryPo ? ` by ${o.factoryPo.by}` : ''}`} /><KV k="Factory" v={<VendorLink id={o.vendorId} />} note={o.finalFob != null ? `₹${o.finalFob}/pc agreed` : undefined} />{o.factoryPo && <KV k="Documents with the PO" v={o.factoryPo.docsSent.join(', ') || 'none'} note={o.factoryPo.docsMissing.length ? `owed: ${o.factoryPo.docsMissing.join(', ')}` : undefined} />}</>
        : <div className="py-2 text-[12.5px]" style={faint}>{at('po').note} — <button type="button" className="vlink" onClick={() => jump('vendors')}>step {no('vendors')}</button></div>}
</>,
      'fabric-po': <>
      <div className="text-[12.5px] pb-2" style={{ color:'var(--ink-soft)' }}>Sourcing's part, the same as for an MTM fabric: from the day the request is sent, sourcing puts one vendor against the cloth; design pushes the fabric PO, rejects the vendor or asks for more time. It runs beside the factory step.</div>
      {o.status === 'Requirement' ? <div className="py-1 text-[12.5px]" style={faint}>Starts when the request is sent.</div> : <FabricFinalisationSection o={o} bare part="sourcing" />}
</>,
      'fabric-in': <>
      {!o.sourcing?.fabricPo && o.fabricNominated ? <div className="py-1 text-[12.5px]" style={faint}>After the fabric PO and the factory PO: sourcing sends the cloth to the factory, the factory counts it in, and short cloth comes back to design for a cut ratio.</div> : <FabricFinalisationSection o={o} bare part="factory" />}
</>,
      'sampling': <>
      {!o.poNo ? <div className="py-2 text-[12.5px]" style={faint}>The factory samples the bulk cloth once the PO is raised and the fabric has landed with it.</div> : <SampleSection o={o} editable={editable} />}
</>,
      'live': <>
      {launch ? <>
        <KV k="Drop" v={launch.dropMonth} note={launch.launchedOn ? `launched ${fmtDate(launch.launchedOn)}` : launch.launchOn ? `launch ${fmtDate(launch.launchOn)}` : 'no date yet'} />
        <KV k="At head office" v={launch.receivedAtHo ? fmtDate(launch.receivedAtHo) : `expected ${fmtDate(launch.expectedAtHo)}`} />
        {launch.marketingName && <KV k="Marketing name" v={launch.marketingName} />}
        <div className="pt-1"><a className="cta" href={`#/launches?open=${launch.id}`}>the launch · gates, stores, marketing →</a></div>
      </> : <><div className="py-2 text-[12.5px]" style={faint}>{at('live').note}</div><PutInDrop o={o} /></>}
</>
    };
      /* one flat list: Step 1, Step 2 … each done or pending; the live step opens, the rest stay folded */
      const nowKey = f.now.state === 'done' ? null : f.now.key;
      void nowKey;
      const x = f.steps.find(s => s.key === shown)!; const i = f.steps.findIndex(s => s.key === shown);
      return <Section key={x.key} title={title(x.key)} collapsible={false} right={<span className="flex items-center gap-2">{state(x.key)}
          {i > 0 && <button type="button" className="cta" onClick={() => jump(f.steps[i - 1].key)}>← step {i}</button>}
          {i < f.steps.length - 1 && <button type="button" className="cta" onClick={() => jump(f.steps[i + 1].key)}>step {i + 2} →</button>}</span>}
        ownerRole={x.state === 'now' ? x.owner : null} pending={false}>{bodies[x.key]}</Section>; })()}

    {/* ── the style sheet: today typed by hand per style; here it prints off the record ── */}
    <Section title="Style sheet · job card" pending={false} ownerRole="design" right={<Pill tone="neutral">prints off the record</Pill>}>
      <div className="text-[12.5px] pb-2" style={{ color:'var(--ink-soft)' }}>Style, category, fit, quantity and sizes, the cloth and how it is bought, the BOM lines and the dates — one page for the factory, generated from what is on this record. Change the record and the sheet follows.</div>
      <div className="flex items-center gap-3 flex-wrap">
        <Button size="sm" variant="primary" onClick={() => {
          const bom = o.bom.map(l => `<tr><td>${l.kind}</td><td>${l.item}${l.spec ? ` <span class="k">· ${l.spec}</span>` : ''}</td><td class="n">${l.qtyPerPc ?? '—'} ${l.unit}</td></tr>`).join('');
          const sizes = o.sizeBreakup.map(x => `<td class="n"><div class="k">${x.size}</div>${x.qty}</td>`).join('');
          const w = window.open('', '_blank', 'width=820,height=1000'); if (!w) return;
          w.document.write(`<!doctype html><title>Style sheet · ${o.styleName}</title><style>@page{size:A4;margin:16mm}body{font-family:-apple-system,Helvetica,Arial,sans-serif;color:#1f1f16;margin:0}h1{font-size:22px;margin:0 0 2px}.sub{color:#666;font-size:12px;margin-bottom:14px}table{border-collapse:collapse;width:100%;font-size:12.5px;margin-top:8px}td,th{border:1px solid #ccc;padding:5px 8px;text-align:left;vertical-align:top}th{background:#f3f2ec;font-size:10.5px;letter-spacing:.05em;text-transform:uppercase}.n{text-align:right;font-family:ui-monospace,Menlo,monospace}.k{font-size:10px;color:#666}h2{font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:#666;margin:18px 0 4px}</style>
            <h1>${o.styleName}</h1><div class="sub">${o.category} · ${o.subCategory}${o.fit ? ` · ${o.fit}` : ''} · ${o.poNo ?? 'no PO yet'}</div>
            <table><tr><th>Order qty</th><th>Target in-house</th><th>Target cost</th><th>Cloth</th><th>Factory</th></tr>
            <tr><td class="n">${o.orderQty} pcs</td><td>${fmtDate(o.targetInhouse)}</td><td class="n">${fmtMoney(o.targetCost)}</td><td>${mode === 'bsc-buys' ? 'BSC buys' : mode === 'fob-nominated' ? `FOB · from ${db.vendors.find(v => v.id === o.fobNomination?.supplierVendorId)?.name ?? 'nominated supplier'}` : 'vendor sources'}</td><td>${db.vendors.find(v => v.id === o.vendorId)?.name ?? '—'}</td></tr></table>
            <h2>Size breakup</h2><table><tr>${sizes}</tr></table>
            <h2>Fabric</h2><table><tr><th>Cloth</th><th>Composition</th><th>Colour</th><th>Vendor · article</th></tr><tr><td>${o.fabricBrief?.look ?? '—'}</td><td>${o.fabricBrief?.composition ?? '—'}</td><td>${o.fabricBrief?.colour ?? '—'}</td><td>${db.vendors.find(v => v.id === o.fabricVendorId)?.name ?? '—'}${o.vendorFabricCode ? ` · ${o.vendorFabricCode}` : ''}${o.enigmaCode ? ` · ${o.enigmaCode}` : ''}</td></tr></table>
            <h2>Bill of materials</h2><table><tr><th>Kind</th><th>Item</th><th>Per piece</th></tr>${bom}</table>
            <h2>Notes</h2><div style="font-size:12.5px;min-height:60px;border:1px solid #ccc;padding:8px">${o.remarks || ''}</div>
            <script>window.onload=()=>window.print()</script>`); w.document.close(); }}>Print style sheet</Button>
        <span className="text-[11.5px]" style={faint}>{o.bom.length} BOM lines · {o.sizeBreakup.length} sizes · {mode === 'fob-nominated' ? 'FOB terms on the sheet' : mode === 'bsc-buys' ? 'BSC-bought cloth' : 'vendor-sourced cloth'}</span>
      </div>
    </Section>

    {/* ── the record's tail: money, files, talk, history ── */}
    <RecordTail kind="order" subjectId={o.id} labels={FILE_LABELS.order} editable steps={ORDER_STEPS} activity={o.activity} />
  </>;
}

export function NewRequirement({ onDone, initialMode }: { onDone: (id: string) => void; initialMode?: SourcingMode | null }) {
  const { db, createRequirement, setSourcingMode, updatePack, attachFiles, addToEnigma } = useApp();
  const [category, setCategory] = useState<GarmentCategory>('RTW CMT shirts');
  /* 5 Dec 2026: a requirement can be for an existing style (a reorder). The style list comes from Enigma; in the prototype it is the
     styles already added to Enigma plus BSC's merchandise master (the planning sheets' options) */
  type Existing = { key: string; code: string; name: string; category: GarmentCategory | null; sub: string | null; mrp: number | null; colour: string | null; ros: number | null; sizes: string[]; from: ProductionOrder | null };
  const existing = useMemo<Existing[]>(() => { const seen = new Set<string>(); const out: Existing[] = [];
    db.orders.filter(o => o.enigmaProduct).forEach(o => { const p = o.enigmaProduct!; const k = p.name.toLowerCase(); if (seen.has(k)) return; seen.add(k);
      out.push({ key: `o-${o.id}`, code: p.code, name: p.name, category: o.category, sub: o.subCategory, mrp: p.mrp, colour: p.colour, ros: o.rateOfSale ?? null, sizes: p.skus.map(x => x.size), from: o }); });
    (db.options ?? []).forEach(x => { const k = x.styleName.toLowerCase(); if (seen.has(k)) return; seen.add(k);
      const cat = (GARMENT_CATEGORIES as readonly string[]).includes(x.subCat1) ? x.subCat1 as GarmentCategory : null; const last = x.weeklySales.slice(-4);
      out.push({ key: `x-${x.id}`, code: (x.sku ?? x.id).split(/\s+/)[0], name: x.styleName, category: cat, sub: x.subCat2 || null, mrp: x.mrp ?? null, colour: null, ros: last.length ? Math.round(last.reduce((a, b) => a + b, 0) / last.length) : null, sizes: x.sizes, from: null }); });
    return out.sort((a, b) => a.name.localeCompare(b.name)); }, [db.orders, db.options]);
  const [kind, setKind] = useState<'new' | 'existing'>('new'); const [pick, setPick] = useState<Existing | null>(null); const [eq, setEq] = useState('');
  const [mode, setMode] = useState<SourcingMode>(initialMode ?? 'bsc-buys');
  const [sub, setSub] = useState(SUB_CATEGORIES['RTW CMT shirts'][0]);
  const [style, setStyle] = useState('');
  const [colours, setColours] = useState('');
  const [qty, setQty] = useState('300');
  const [target, setTarget] = useState(dateInput(iso(addDays(TODAY, 60))));
  const [cost, setCost] = useState('450'); const [ros, setRos] = useState(''); const [semi, setSemi] = useState(false); const [deliverTo, setDeliverTo] = useState<'3PL warehouse' | 'Vasai · in-house' | null>(null);
  const dest = deliverTo ?? (semi ? 'Vasai · in-house' : '3PL warehouse');
  const [brief, setBrief] = useState('');
  const [askFiles, setAskFiles] = useState<File[]>([]);
  const [briefDrafted, setBriefDrafted] = useState(false);   // anything that says the ask: the size sheet, a reference, the style sheet
  const nominated = mode === 'bsc-buys';
  /* fabric information — category's part; sourcing adds the vendor, code, blocked quantity and readiness on the record */
  const [fab, setFab] = useState({ description: '', content: '100% cotton', swatchAnalyser: '', cpm: '', rate: '', widthIn: '58' });
  const [src, setSrc] = useState({ vendorId: '', code: '', blocked: '', readiness: '' as '' | 'available' | 'date', readyOn: '', trimVendorId: '' });   // 5 Dec 2026: category can fill sourcing's part
  const [fabPhoto, setFabPhoto] = useState<File | null>(null);
  const [clothBy, setClothBy] = useState<'bsc' | 'bsc-vendor' | 'factory' | null>(null);   // who supplies the cloth: we send it, we give the vendor, or factory-held
  /* tech pack — one PDF (2 Dec 2026); the AI draft leaves notes on what the PDF should cover */
  const [tp, setTp] = useState<Partial<Record<TechPackKey, string>>>({});
  const [tpFile, setTpFile] = useState<File | null>(null);
  /* trim card — the file, and colour-wise trim references */
  const [trimFile, setTrimFile] = useState<File | null>(null); const [trimName, setTrimName] = useState('');
  const [trimLines, setTrimLines] = useState<{ colour: string; item: string; supplierCode: string; image: string }[]>([]);
  const [tl, setTl] = useState({ colour: '', item: '', supplierCode: '', image: '' });
  const sizes = SIZE_SETS[category];
  const mid = (sizes.length - 1) / 2; const w = sizes.map((_, i) => 1 / (1 + Math.abs(i - mid))); const sum = w.reduce((a, b) => a + b, 0);
  const spread = sizes.map((size, i) => ({ size, qty: Math.max(1, Math.round((w[i] / sum) * Number(qty || 0))) }));
  const [typed, setTyped] = useState<Record<string, number> | null>(null);
  const choose = (x: Existing) => { setPick(x); setEq(''); setStyle(x.name); if (x.category) { setCategory(x.category); setSub(x.sub && (SUB_CATEGORIES[x.category] as readonly string[]).includes(x.sub) ? x.sub : SUB_CATEGORIES[x.category][0]); }
    if (x.colour) setColours(x.colour); if (x.ros != null) setRos(String(x.ros));
    if (x.from) { setBom(x.from.bom.map(l => ({ ...l, options: [], chosen: null }))); const f = x.from.pack?.fabric; if (f) setFab(v => ({ ...v, description: f.description ?? v.description, content: f.content ?? v.content, cpm: f.cpm != null ? String(f.cpm) : v.cpm, widthIn: f.widthIn != null ? String(f.widthIn) : v.widthIn })); } };
  const [bom, setBom] = useState<BomLine[]>(() => defaultBom('RTW CMT shirts', 'new style', true).map(l => l.kind === 'trim' && l.qtyPerPc == null ? { ...l, qtyPerPc: l.item === 'Button' ? 12 : 1 } : l));
  const curve = typed ? Object.entries(typed).filter(([, n]) => n > 0).map(([size, q]) => ({ size, qty: q })) : spread;
  const pcs = typed ? curve.reduce((a, x) => a + x.qty, 0) : Number(qty) || 0;

  /* 18 Nov 2026: one part at a time, picked from the toggles; the stacked and blocks layouts are gone */
  const view = 'tabs' as 'stacked' | 'blocks' | 'tabs';
  const [bomFrom, setBomFrom] = useState<string | null>(null);
  const tpDone = tpFile ? 1 : 0;
  const PARTS = [
    { k:'ask', label:'Style and production ask', ok: !!style.trim() && !!Number(qty) },
    { k:'fabric', label:'Fabric information', ok: !!clothBy && !!fab.description.trim() && !!fab.cpm && !!(fabPhoto || fab.swatchAnalyser) },
    { k:'tech', label:'Tech pack', ok: !!tpFile },
    { k:'trim', label:'Trim card', ok: !!(trimFile || trimName.trim()) },
    { k:'bom', label:'BOM / consumption', ok: bom.length > 0 },
    { k:'delivery', label:'Delivery instruction', ok: true },
  ];
  const [tab, setTab] = useState('ask');
  /* 19 Nov 2026: the fields the form needs before it can be sent show in amber until filled */
  const formRef = useRef<HTMLDivElement>(null);
  useFlagEmpty(formRef, ['Style / design', 'Order qty', 'Fabric description', 'CPM', ...(fabPhoto || fab.swatchAnalyser.trim() ? [] : ['Photo of the physical fabric', 'Option / phase']), 'Trim card', 'Tech pack PDF']);
  const show = (k: string) => view !== 'tabs' || tab === k;
  const tabIndex = PARTS.findIndex(x => x.k === tab);
  const fileBtn = (label: string, file: File | null | undefined, onFile: (f: File | null) => void) => <label className="file-btn"><input type="file" accept=".pdf,.doc,.docx,image/*" onChange={e => onFile(e.target.files?.[0] ?? null)} />{file ? <span className="file-on">📎 {file.name}</span> : <span>{label}</span>}</label>;
  const faint = { color:'var(--ink-faint)' } as const;

  const create = async () => {
    const id = createRequirement({
      category, subCategory: sub, styleName: style.trim(), program: null, launchMonth: null, fit: category.includes('hirt') ? 'Tailored Fit' : null,
      orderQty: Number(qty) || pcs, sizeBreakup: [], targetInhouse: fromDateInput(target)!, targetCost: Number(cost), rateOfSale: ros === '' ? null : Number(ros), styleHandover: iso(TODAY), fabricNominated: nominated, remarks: kind === 'existing' && pick ? `Reorder of an existing style · Enigma ${pick.code}` : '', semiStitched: semi, deliverTo: dest,
      fabricBrief: { look: fab.description.trim() || style.trim(), composition: fab.content.trim() || null, colour: colours.split(/[,;]/)[0]?.trim() || null, weightGsm: null, referenceFabricId: null, notes: brief.trim() },
      bom: bom.map(l => l.kind === 'fabric' ? { ...l, item: (fab.description.trim() || style.trim()) } : l).filter(l => l.item.trim()),
    });
    if (kind === 'existing' && pick) { const p = pick.from?.enigmaProduct;
      addToEnigma(id, p ? { code: p.code, name: p.name, mrp: p.mrp, category: p.category, fit: p.fit, colour: p.colour, description: p.description, skus: p.skus.map(x => ({ ...x, qty: 0 })) }
        : { code: pick.code, name: pick.name, mrp: pick.mrp ?? 0, category: pick.category ?? category, fit: null, colour: pick.colour, description: null, skus: pick.sizes.map(sz => ({ size: sz, sku: `${pick.code}-${sz}`, qty: 0 })) }); }
    const techPack: Partial<Record<TechPackKey, string>> = {}; TECH_PACK_ITEMS.forEach(it => { const v = (tp[it.key] ?? '').trim(); if (v) techPack[it.key] = v; });
    updatePack(id, { techPack, techPackFile: tpFile?.name ?? null, fabric: { description: fab.description.trim() || null, content: fab.content.trim() || null, image: fabPhoto?.name ?? null, swatchAnalyser: fab.swatchAnalyser.trim() || null, cpm: fab.cpm === '' ? null : Number(fab.cpm), rate: fab.rate === '' ? null : Number(fab.rate), widthIn: fab.widthIn === '' ? null : Number(fab.widthIn) , ...(src.vendorId ? { vendorId: src.vendorId } : {}), ...(src.code.trim() ? { vendorFabricCode: src.code.trim() } : {}), ...(src.blocked ? { blockedMetres: Number(src.blocked) } : {}), ...(src.readiness ? { readiness: src.readiness, readyOn: src.readiness === 'date' ? fromDateInput(src.readyOn) : null } : {}), ...(src.trimVendorId ? { trimVendorId: src.trimVendorId } : {}) },
      trimCard: trimFile?.name ?? (trimName.trim() || null), trimLines: trimLines.map(x => ({ colour: x.colour, item: x.item, supplierCode: x.supplierCode || null, image: x.image || null })), colours: colours.split(/[,;]/).map(x => x.trim()).filter(Boolean), brief: brief.trim() || null, clothBy });
    /* the files ride on the record under the label of the part they belong to */
    const jobs: Promise<void>[] = [];
    if (tpFile) jobs.push(attachFiles('order', id, 'Tech pack', null, [tpFile]));
    if (fabPhoto) jobs.push(attachFiles('order', id, 'Fabric photo', null, [fabPhoto]));
    if (trimFile) jobs.push(attachFiles('order', id, 'Trim card', null, [trimFile]));
    if (askFiles.length) jobs.push(attachFiles('order', id, 'Style sheet', 'Style and production ask', askFiles));
    await Promise.all(jobs);
    onDone(id);
  };

  return <div ref={formRef}>
    <div className="flex items-center justify-between gap-3 flex-wrap mb-3">
      {view === 'tabs' ? <div className="form-tabs" role="tablist" ref={el => { el?.querySelector('[aria-selected="true"]')?.scrollIntoView({ inline: 'nearest', block: 'nearest' }); }}>{PARTS.map((p, i) => <button type="button" key={p.k} role="tab" aria-selected={tab === p.k} className={tab === p.k ? 'on' : p.ok ? 'done' : ''} onClick={() => setTab(p.k)}><span className="n">{p.ok && tab !== p.k ? '✓' : i + 1}</span>{p.label}</button>)}</div> : <span />}
    </div>
    <div className={`rtw-form${view === 'blocks' ? ' rtw-blocks' : ''}`}>
    {show('ask') && <Section title="Style and production ask" collapsible={false}>
      <div className="flex gap-2 flex-wrap pb-2">{([['new', 'A new style'], ['existing', 'An existing style · reorder from Enigma']] as const).map(([k, l]) => <button key={k} type="button" className={`dest-opt${kind === k ? ' on' : ''}`} onClick={() => { setKind(k); if (k === 'new') setPick(null); }}><span className="dest-dot" />{l}</button>)}</div>
      {kind === 'existing' && <div className="ex-pick">
        {pick ? <div className="flex items-center gap-2 flex-wrap"><span className="pill">Enigma</span><span className="mono text-[12.5px]">{pick.code}</span><b className="text-[13.5px]">{pick.name}</b>
            <span className="text-[12px]" style={faint}>{[pick.category, pick.sub, pick.mrp ? `MRP ${fmtMoney(pick.mrp)}` : null, pick.sizes.length ? `${pick.sizes.length} sizes` : null, pick.ros != null ? `selling ${pick.ros} a week` : null].filter(Boolean).join(' · ')}</span>
            <button type="button" className="vlink text-[12px] ml-auto" onClick={() => setPick(null)}>change</button>
            <div className="text-[11.5px] w-full" style={faint}>Filled from the style{pick.from ? ': name, category, colour, rate of sale, the BOM and the cloth' : ': name, category, rate of sale'}. Check and change anything below. It is already in Enigma, so the Enigma step is ticked.</div></div>
          : <><Field label="Find the style in Enigma"><Input autoFocus value={eq} onChange={e => setEq(e.target.value)} placeholder={`style name or code · ${existing.length} styles`} /></Field>
            <div className="ex-list">{existing.filter(x => !eq.trim() || `${x.name} ${x.code}`.toLowerCase().includes(eq.trim().toLowerCase())).slice(0, 8).map(x => <button key={x.key} type="button" className="ex-row" onClick={() => choose(x)}>
              <span className="mono">{x.code}</span><span>{x.name}</span><span style={faint}>{[x.category ?? x.sub, x.mrp ? fmtMoney(x.mrp) : null].filter(Boolean).join(' · ')}</span></button>)}</div></>}
      </div>}
      <div className="grid gap-2.5 py-1" style={{ gridTemplateColumns:'1fr 1fr' }}>
        <Field label="Category (decides the milestone template)"><Select value={category} onChange={v => { setCategory(v as GarmentCategory); setSub(SUB_CATEGORIES[v as GarmentCategory][0]); }} options={GARMENT_CATEGORIES.map(c => ({ value:c, label:c }))} /></Field>
        <Field label="Sub-category"><Select value={sub} onChange={setSub} options={SUB_CATEGORIES[category].map(s => ({ value:s, label:s }))} /></Field>
        <div style={{ gridColumn:'1 / -1' }}><label className="flex items-center gap-2 text-[12.5px]"><input type="checkbox" checked={semi} onChange={e => setSemi(e.target.checked)} /> Semi-stitched product</label></div>
        <Field label="Style / design"><Input value={style} onChange={e => setStyle(e.target.value)} placeholder="2-Ply Egyptian Cotton White Twill Shirt" /></Field>
        <Field label="Colour options" hint="comma-separated; each becomes a fabric line on the PO"><Input value={colours} onChange={e => setColours(e.target.value)} placeholder="White, Navy, Ecru" /></Field>
      </div>
      <div className="grid gap-2.5 py-1" style={{ gridTemplateColumns:'repeat(3,1fr)' }}>
        <Field label="Order qty · about" hint="planning sets the sizes"><Input type="number" value={qty} onChange={e => setQty(e.target.value)} /></Field>
        <Field label="Target in-house / delivery date"><Input type="date" value={target} onChange={e => setTarget(e.target.value)} /></Field>
        <Field label="Target cost / pc (₹)"><Input type="number" value={cost} onChange={e => setCost(e.target.value)} /></Field>
        <Field label={ros ? 'Rate of sale · pcs a week' : 'Rate of sale · pcs a week · to fill'} hint="expected sale; HOD and finance see it at approval"><Input type="number" min={0} value={ros} onChange={e => setRos(e.target.value)} placeholder="e.g. 18" style={!ros ? { borderColor: 'var(--risk)', background: 'color-mix(in srgb, var(--risk) 5%, #fff)' } : undefined} /></Field>
      </div>
      <div className="early-q text-[12.5px] mt-2 flex gap-2 items-center flex-wrap"><span className="pill role-planning">Planning · Charanjeet</span><span>adds the quantity for each size once this is created. You can start counter sourcing before that; only the PO waits for the sizes.</span></div>
      <div className="mt-3">
        <div className="cap pb-1">Files</div>
        <label className="drop-zone" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); const fs = [...e.dataTransfer.files]; if (fs.length) setAskFiles(x => [...x, ...fs]); }}>
          <input type="file" multiple accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,image/*" onChange={e => { const fs = [...(e.target.files ?? [])]; if (fs.length) setAskFiles(x => [...x, ...fs]); e.target.value = ''; }} />
          <span>📎 Drop files here or <u>browse</u> · pdf, doc, sheet or image</span>
        </label>
        {askFiles.length > 0 && <div className="flex gap-1.5 flex-wrap pt-1.5">{askFiles.map((f, i) => <span key={i} className="pill" style={{ fontSize: 12 }}>{f.name}<button type="button" className="ml-1" style={{ color:'var(--ink-faint)' }} onClick={() => setAskFiles(x => x.filter((_, k) => k !== i))} aria-label={`remove ${f.name}`}>×</button></span>)}</div>}
      </div>
      <div className="mt-3 p-3 rounded-[8px]" style={{ background:'var(--surface-2)', border:'1px dashed var(--line)' }}>
        <div className="flex items-center gap-2 flex-wrap"><b className="text-[13px]">Design brief</b><span className="pill ai-pill">✦ AI</span></div>
        <textarea className="input" rows={3} value={brief} onChange={e => setBrief(e.target.value)} placeholder="Relaxed oxford shirt, button-down collar, single chest pocket, mother-of-pearl buttons, box-pleat back, folded in a kraft box…" style={{ fontFamily:'inherit', fontSize:12.5, lineHeight:1.4, width:'100%' }} />
        <div className="pt-1 flex items-center gap-2"><Button size="sm" variant="primary" disabled={brief.trim().length < 10} onClick={() => { const d = draftFromBrief(brief, style || 'the style');
          setTp(x => { const n = { ...x }; TECH_PACK_ITEMS.forEach(it => { if (!(n[it.key] ?? '').trim()) n[it.key] = d.techPack[it.key]; }); return n; });
          setFab(x => ({ ...x, description: x.description || d.fabric.description, content: x.content && x.content !== '100% cotton' ? x.content : d.fabric.content }));
          setTrimName(n => n || 'drafted trim card'); setTrimLines(l => l.length ? l : d.trimLines.map(t => ({ colour: t.colour, item: t.item, supplierCode: '', image: '' })));
          setBriefDrafted(true); }}>✦ Draft tech pack, fabric and trim card</Button>{briefDrafted && <span className="text-[12px]" style={{ color:'var(--good)' }}>Drafted. Check the tabs.</span>}</div>
      </div>
    </Section>}
    {show('fabric') && <Section title="Fabric information" collapsible={false}>
      <div className="cap">Who supplies the cloth</div>
      <div className="flex gap-2 flex-wrap pb-3">{([['bsc', 'We send it'], ['bsc-vendor', 'We add vendors'], ['factory', 'Factory-held']] as const).map(([k, l]) => <button key={k} type="button" className={`dest-opt${clothBy === k ? ' on' : ''}`} onClick={() => setClothBy(k)}><span className="dest-dot" />{l}</button>)}</div>
      <div className="grid gap-2.5 py-1" style={{ gridTemplateColumns:'repeat(auto-fit, minmax(200px, 1fr))' }}>
        <Field label="Fabric description"><Input value={fab.description} onChange={e => setFab(x => ({ ...x, description: e.target.value }))} placeholder="Oxford, 2-ply poplin, brushed twill" /></Field>
        <Field label="Fabric content"><Input value={fab.content} onChange={e => setFab(x => ({ ...x, content: e.target.value }))} placeholder="100% cotton" /></Field>
        <Field label="Photo of the physical fabric"><div>{fileBtn('Attach photo (image)', fabPhoto, setFabPhoto)}</div></Field>
        <Field label="Option / phase · swatch analyser"><Input value={fab.swatchAnalyser} onChange={e => setFab(x => ({ ...x, swatchAnalyser: e.target.value }))} placeholder="Option 2 · phase 1" /></Field>
        <Field label="CPM (₹ / m)"><Input type="number" value={fab.cpm} onChange={e => setFab(x => ({ ...x, cpm: e.target.value }))} /></Field>
        <Field label="Fabric rate (₹ / m, vendor's)"><Input type="number" value={fab.rate} onChange={e => setFab(x => ({ ...x, rate: e.target.value }))} /></Field>
        <Field label="Fabric width (in)"><Input type="number" value={fab.widthIn} onChange={e => setFab(x => ({ ...x, widthIn: e.target.value }))} /></Field>
      </div>
      <div className="cap pt-2 flex items-center gap-2">Sourcing adds <span className="pill role-sourcing">Sreekanth</span><span className="text-[11.5px]" style={{ ...faint, textTransform: 'none', letterSpacing: 0 }}>· optional here: fill it if sourcing has not</span></div>
      <div className="grid gap-2.5 py-1" style={{ gridTemplateColumns:'repeat(auto-fit, minmax(180px, 1fr))' }}>
        <Field label="Cloth vendor"><select className="input" value={src.vendorId} onChange={e => setSrc(x => ({ ...x, vendorId: e.target.value }))}><option value="">sourcing adds</option>{db.vendors.filter(v => v.kind.endsWith('mill')).map(v => <option key={v.id} value={v.id}>{v.name}</option>)}</select></Field>
        <Field label="Vendor fabric code"><Input value={src.code} onChange={e => setSrc(x => ({ ...x, code: e.target.value }))} placeholder="SOK#24310" /></Field>
        <Field label="Blocked with the vendor (m)"><Input type="number" min={0} value={src.blocked} onChange={e => setSrc(x => ({ ...x, blocked: e.target.value }))} /></Field>
        <Field label="Readiness"><select className="input" value={src.readiness} onChange={e => setSrc(x => ({ ...x, readiness: e.target.value as typeof x.readiness }))}><option value="">sourcing adds</option><option value="available">available now</option><option value="date">under manufacture · date</option></select></Field>
        {src.readiness === 'date' && <Field label="Ready on"><Input type="date" value={src.readyOn} onChange={e => setSrc(x => ({ ...x, readyOn: e.target.value }))} /></Field>}
        <Field label="Trim vendor"><select className="input" value={src.trimVendorId} onChange={e => setSrc(x => ({ ...x, trimVendorId: e.target.value }))}><option value="">sourcing adds</option>{db.vendors.filter(v => !v.kind.endsWith('mill') && !/factory/i.test(v.kind)).map(v => <option key={v.id} value={v.id}>{v.name}</option>)}</select></Field>
      </div>
    </Section>}
    {show('tech') && <Section title="Tech pack" collapsible={false} right={<span className="text-[11.5px]" style={faint}>one PDF</span>}>
      <Field label="Tech pack PDF" hint="one PDF with every page of the tech pack"><div className="flex gap-2 items-center flex-wrap"><label className="file-btn"><input type="file" accept=".pdf" onChange={e => setTpFile(e.target.files?.[0] ?? null)} />{tpFile ? <span className="file-on">📎 {tpFile.name}</span> : 'Upload PDF'}</label>{tpFile && <button type="button" className="vlink text-[12px]" onClick={() => setTpFile(null)}>remove</button>}</div></Field>
      <div className="text-[12px] pt-1" style={faint}>The PDF covers {TECH_PACK_ITEMS.map(t => t.label.toLowerCase()).join(', ')}.</div>
      {TECH_PACK_ITEMS.some(it => (tp[it.key] ?? '').trim()) && <details className="pt-2 text-[12px]" open><summary className="vlink">✦ AI draft notes for the PDF</summary>
        <div className="pt-1">{TECH_PACK_ITEMS.filter(it => (tp[it.key] ?? '').trim()).map(it => <div key={it.key}><b>{it.label}</b> <span style={{ color:'var(--ink-soft)' }}>{tp[it.key]}</span></div>)}</div></details>}
    </Section>}
    {show('trim') && <Section title="Trim card" collapsible={false}>
      <div className="flex gap-2 items-center flex-wrap pb-2">{fileBtn('Attach the trim card (pdf, doc or image)', trimFile, setTrimFile)}<span className="text-[12px]" style={faint}>or</span><Input value={trimName} onChange={e => setTrimName(e.target.value)} placeholder="file name / note" style={{ width: 220 }} /></div>
      {trimLines.length > 0 && <table className="t compact mb-2"><thead><tr><th>Colour</th><th>Trim</th><th>Supplier item code</th><th>Reference image</th><th></th></tr></thead>
        <tbody>{trimLines.map((x, i) => <tr key={i}><td>{x.colour}</td><td>{x.item}</td><td className="mono text-[12px]">{x.supplierCode || '—'}</td><td className="text-[12px]">{x.image || '—'}</td><td><button type="button" className="vlink text-[11.5px]" onClick={() => setTrimLines(l => l.filter((_, k) => k !== i))}>remove</button></td></tr>)}</tbody></table>}
      <div className="grid gap-2 items-end" style={{ gridTemplateColumns:'1fr 1.4fr 1fr 1fr auto' }}>
        <Field label="Colour"><Input value={tl.colour} onChange={e => setTl(x => ({ ...x, colour: e.target.value }))} placeholder="White" /></Field>
        <Field label="Trim"><Input value={tl.item} onChange={e => setTl(x => ({ ...x, item: e.target.value }))} placeholder="MOP button 18L" /></Field>
        <Field label="Supplier item code"><Input value={tl.supplierCode} onChange={e => setTl(x => ({ ...x, supplierCode: e.target.value }))} placeholder="SB-18L-MOP" /></Field>
        <Field label="Reference image"><Input value={tl.image} onChange={e => setTl(x => ({ ...x, image: e.target.value }))} placeholder="file name" /></Field>
        <Button size="sm" disabled={!tl.colour.trim() || !tl.item.trim()} onClick={() => { setTrimLines(l => [...l, { ...tl }]); setTl({ colour:'', item:'', supplierCode:'', image:'' }); }}>Add</Button>
      </div>
    </Section>}
    {show('bom') && <Section title="BOM / consumption" collapsible={false}>
      <CopyBomPicker category={category} onPick={(lines, from) => { setBom(lines); setBomFrom(from); }} />
      {bomFrom && <div className="text-[12px] pb-2" style={{ color: 'var(--good)' }}>Copied from {bomFrom}. Change any line below; sourcing confirms the vendors.</div>}
      <BomEditor lines={bom} onChange={setBom} orderQty={pcs} sourcingCols />
    </Section>}
    {show('delivery') && <Section title="Delivery instruction" collapsible={false}>
      <div className="flex gap-2 py-1">{(['3PL warehouse', 'Vasai · in-house'] as const).map(l => <button key={l} type="button" className={`dest-opt${dest === l ? ' on' : ''}`} onClick={() => setDeliverTo(l)}><span className="dest-dot" />{l}</button>)}</div>
    </Section>}
    {view === 'tabs' && <div className="flex gap-2 pt-2">{tabIndex > 0 && <Button size="sm" variant="ghost" onClick={() => setTab(PARTS[tabIndex - 1].k)}>← {PARTS[tabIndex - 1].label}</Button>}{tabIndex < PARTS.length - 1 && <Button size="sm" onClick={() => setTab(PARTS[tabIndex + 1].k)}>{PARTS[tabIndex + 1].label} →</Button>}</div>}
    </div>
    <div className="flex gap-2 pt-3 items-center"><Button variant="primary" disabled={!style.trim() || !Number(qty)} onClick={() => void create()}>Create requirement</Button><span className="text-[11.5px]" style={faint}>{PARTS.filter(p => p.ok).length} of {PARTS.length} parts filled</span></div>
  </div>;
}

/* Design edits the brief while the requirement is still theirs. Once it is
   handed over, sourcing shops against the frozen text. */
export function BriefEditor({ o }: { o: ProductionOrder }) {
  const { db, updateRequirement, updateShortlist } = useApp();
  const b = o.fabricBrief;
  const [list, setList] = useState<NonNullable<ProductionOrder['fabricShortlist']>>(o.fabricShortlist ?? []);
  const [cLook, setCLook] = useState(''); const [cComp, setCComp] = useState(''); const [cColour, setCColour] = useState(''); const [cNote, setCNote] = useState('');
  const addCand = () => { if (!cLook.trim()) return; setList(l => [...l, { id:`sl-${Date.now().toString(36)}`, look: cLook.trim(), composition: cComp.trim() || null, colour: cColour.trim() || null, referenceFabricId: null, note: cNote.trim() }]); setCLook(''); setCComp(''); setCColour(''); setCNote(''); };
  const [look, setLook] = useState(b?.look ?? ''); const [comp, setComp] = useState(b?.composition ?? ''); const [colour, setColour] = useState(b?.colour ?? '');
  const [refId, setRefId] = useState(b?.referenceFabricId ?? ''); const [notes, setNotes] = useState(b?.notes ?? '');
  return <Section title="What fabric — the brief sourcing shops against" collapsible={false} right={<OwnerPill editable owner="Design" />}>
    <div className="grid gap-2.5 py-1" style={{ gridTemplateColumns:'1fr 1fr 1fr' }}>
      <Field label="Cloth / weave"><Input value={look} onChange={e => setLook(e.target.value)} placeholder="Oxford, 2-ply poplin" /></Field>
      <Field label="Composition"><Input value={comp} onChange={e => setComp(e.target.value)} placeholder="100% cotton" /></Field>
      <Field label="Colour"><Input value={colour} onChange={e => setColour(e.target.value)} placeholder="Ecru" /></Field>
      <div style={{ gridColumn:'1 / -1' }}><Field label="Close to an MTM fabric we already carry?"><Select value={refId} onChange={setRefId} options={[{ value:'', label:'No — new cloth' }, ...db.fabrics.filter(f => !look.trim() || `${f.name} ${f.composition ?? ''} ${f.family}`.toLowerCase().includes(look.trim().toLowerCase())).slice(0, 40).map(f => ({ value:f.id, label:`${f.name} · ${db.vendors.find(v => v.id === f.vendorId)?.name ?? ''}` }))]} /></Field></div>
      <div style={{ gridColumn:'1 / -1' }}><Field label="Notes for sourcing"><Input value={notes} onChange={e => setNotes(e.target.value)} /></Field></div>
    </div>
    <div className="pt-3" style={{ borderTop:'1px solid var(--line-soft)' }}>
      <div className="label">Or a shortlist — sourcing picks one</div>
      <div className="text-[11.5px] pb-1" style={{ color:'var(--ink-faint)' }}>Send two or three candidates and let sourcing finalise the cloth internally: they pick one, record why, and add the vendor for that one.</div>
      {list.map((c, i) => <div key={c.id} className="kv"><span className="k"><b style={{ color:'var(--ink)' }}>{i + 1}. {c.look}</b>{c.composition ? ` · ${c.composition}` : ''}{c.colour ? ` · ${c.colour}` : ''}{c.note ? <div className="text-[11px]">{c.note}</div> : null}</span><span className="v">{o.fabricPick?.shortlistId === c.id ? <Pill tone="good">sourcing's pick</Pill> : <Button size="sm" variant="ghost" onClick={() => setList(l => l.filter(x => x.id !== c.id))}>remove</Button>}</span></div>)}
      <div className="grid gap-2 py-1 items-end" style={{ gridTemplateColumns:'1.4fr 1fr 1fr 1.4fr auto' }}>
        <Input value={cLook} onChange={e => setCLook(e.target.value)} placeholder="cloth / weave" />
        <Input value={cComp} onChange={e => setCComp(e.target.value)} placeholder="composition" />
        <Input value={cColour} onChange={e => setCColour(e.target.value)} placeholder="colour" />
        <Input value={cNote} onChange={e => setCNote(e.target.value)} placeholder="note" onKeyDown={e => e.key === 'Enter' && addCand()} />
        <Button size="sm" disabled={!cLook.trim()} onClick={addCand}>+ candidate</Button>
      </div>
      {(list.length !== (o.fabricShortlist?.length ?? 0) || list.some((c, i) => c.id !== o.fabricShortlist?.[i]?.id)) && <div className="pt-1"><Button size="sm" variant="primary" onClick={() => updateShortlist(o.id, list)}>Save shortlist · {list.length}</Button></div>}
    </div>
    <div className="pt-2"><Button size="sm" onClick={() => updateRequirement(o.id, { fabricBrief: { look: look.trim() || o.styleName, composition: comp.trim() || null, colour: colour.trim() || null, weightGsm: b?.weightGsm ?? null, referenceFabricId: refId || null, notes: notes.trim() } })}>Save brief</Button></div>
  </Section>;
}


/* "Add to a drop", from the requirement's own Go live step — so the launch is
   linked to THIS requirement, not guessed from a style name. Planning's move:
   the drop month, when the goods reach head office, the launch date, and the
   pointers marketing will need. The same launch then runs on RTW launches. */
export function PutInDrop({ o }: { o: ProductionOrder }) {
  const { db, role, createLaunch } = useApp();
  const canPlan = role === 'planning' || role === 'owner';
  const months = Array.from({ length: 5 }, (_, i) => { const d = new Date(TODAY); d.setMonth(d.getMonth() + i + 1); return d.toLocaleDateString('en-GB', { month:'short', year:'2-digit' }).replace(' ', ' '); });
  const [drop, setDrop] = useState(months[0]);
  const [expected, setExpected] = useState(dateInput(o.targetInhouse));
  const [launchOn, setLaunchOn] = useState(dateInput(iso(addDays(new Date(o.targetInhouse), 14))));
  const [pointers, setPointers] = useState(o.fabricBrief ? `${o.fabricBrief.look}${o.fabricBrief.composition ? ` · ${o.fabricBrief.composition}` : ''}` : '');
  const opt = db.options.find(x => x.styleName === o.styleName) ?? null;
  const save = () => { const id = createLaunch({ optionId: opt?.id ?? `pending-${o.id}`, styleName: o.styleName, dropMonth: drop, orderId: o.id, expectedAtHo: fromDateInput(expected) ?? o.targetInhouse, launchOn: fromDateInput(launchOn), hero: false, keyPointers: pointers.trim() }); void id; };
  if (!canPlan) return <ActsBy role="planning" does="puts the style into a drop — the month, the head-office date, the launch date" />;
  return <div className="mt-2 px-3 py-2" style={{ background:'var(--surface-2)', borderRadius: 6 }}>
    <div className="cap" style={{ margin:'0 0 6px' }}>Put it in a drop · planning</div>
    <div className="vgrid">
      <div style={{ gridColumn:'span 3' }}><Field label="Drop"><Select value={drop} onChange={setDrop} options={months.map(m => ({ value:m, label:m }))} /></Field></div>
      <div style={{ gridColumn:'span 3' }}><Field label="At head office by" hint="the Monthly Drops sheet's Expected Date — defaults to the target in-house date" hintOn="label"><Input type="date" value={expected} onChange={e => setExpected(e.target.value)} /></Field></div>
      <div style={{ gridColumn:'span 3' }}><Field label="Launch on" hint="displays out, POS and online switched on" hintOn="label"><Input type="date" value={launchOn} onChange={e => setLaunchOn(e.target.value)} /></Field></div>
      <div style={{ gridColumn:'span 3' }}><Field label="Option in the book" hint="the RTW option this style becomes; matched by name, or created when the goods land" hintOn="label"><div className="input" style={{ background:'var(--surface)', color: opt ? undefined : 'var(--ink-faint)' }}>{opt ? opt.styleName : 'new option · on arrival'}</div></Field></div>
      <div style={{ gridColumn:'1 / -1' }}><Field label="Pointers for marketing"><Input value={pointers} onChange={e => setPointers(e.target.value)} placeholder="100% cotton, soft & breathable — say it in the first sentence" /></Field></div>
    </div>
    <div className="flex items-center gap-2 pt-2 flex-wrap"><Button size="sm" variant="primary" onClick={save}>Add to drop</Button><span className="text-[11.5px]" style={{ color:'var(--ink-faint)' }}>creates the launch, linked to this requirement · the gates start ticking on RTW launches</span></div>
  </div>;
}
