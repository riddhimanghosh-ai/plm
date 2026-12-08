/* The RTW chain BSC set on 14 Nov 2026, as rules every screen reads from:
   is the five-part requirement complete; which factories to recommend for a cost query; where the
   goods are delivered; which QC point is open on a PO; and the mails PLM composes (the cost query,
   the PO, the invoice to the warehouse). */
import type { Db, ProductionOrder, QcCheck, QcPoint, RequirementPack, Vendor, CostReply, PoDoc, PoLine, FabricBy, BomLine, TransferNote, MarketingDetails, SuppliedBy, FactoryBuy, FactoryCompliance } from './types';
import { TECH_PACK_ITEMS, QC_POINTS, DELIVERY_LOCATIONS, PEOPLE } from './reference';
import { fmtDate, daysAgo, addDays, iso, daysBetween, costingOf, receiptOf, netOf, TODAY, bomQtyOf } from './engines';

export const EMPTY_PACK: RequirementPack = { techPack: {}, techPackFile: null, fabric: { description: null, content: null, image: null, swatchAnalyser: null, cpm: null, widthIn: null, vendorId: null, vendorFabricCode: null, blockedMetres: null, readiness: null, readyOn: null }, trimCard: null, trimLines: [], colours: [], brief: null, sentOn: null, sentBy: null };
export const packOf = (o: ProductionOrder): RequirementPack => o.pack ?? EMPTY_PACK;

/* the five parts and what each still needs; the requirement goes to Production RTW only when every list is empty */
export type PackPart = { key: 'techPack' | 'fabric' | 'trimCard' | 'sizes' | 'bom' | 'vendors'; label: string; who: 'design' | 'sourcing' | 'planning'; missing: string[]; total: number; done: number; na?: boolean };
/* 18 Nov 2026: a BOM line is done once it says who supplies it (an option picked, or set on the line). Requirements filled
   the earlier way (cloth choice plus sourcing's cloth fields) count as done. Until every line is done nothing moves on:
   the requirement cannot be sent and no invoice is generated. */
export function bomOpenOf(o: ProductionOrder) {
  const p = packOf(o); const f = p.fabric; const clothBy = p.clothBy ?? null;
  const sourcingFab = [!!f.vendorId, !!f.vendorFabricCode, f.blockedMetres != null, f.readiness === 'available' || (f.readiness === 'date' && !!f.readyOn), !!f.trimVendorId];
  const legacyDone = !!clothBy && (clothBy === 'factory' || sourcingFab.every(Boolean));
  const open = legacyDone ? [] : o.bom.filter(l => !l.suppliedBy);
  return { legacyDone, open };
}
/* 2 Dec 2026: one tech pack is one PDF. Older records that had every item filled count as having it. */
export const techPackFileOf = (p: RequirementPack): string | null => p.techPackFile !== undefined ? (p.techPackFile || null) : TECH_PACK_ITEMS.every(x => p.techPack[x.key]?.trim()) ? 'tech-pack.pdf' : null;
export function packReadyOf(o: ProductionOrder): { ready: boolean; parts: PackPart[]; missing: string[]; sourcingMissing: string[]; categoryReady: boolean; sizesMissing: boolean } {
  const p = packOf(o);
  const tp = techPackFileOf(p) ? [] : ['tech pack PDF'];
  const f = p.fabric;
  const designFab: [string, boolean][] = [['fabric description', !!f.description], ['fabric content', !!f.content], ['photo of the physical fabric', !!f.image], ['option / phase · swatch analyser', !!f.swatchAnalyser], ['CPM', f.cpm != null], ['fabric width', f.widthIn != null]];
  const sourcingFab: [string, boolean][] = [['cloth vendor', !!f.vendorId], ['vendor fabric code', !!f.vendorFabricCode], ['blocked quantity with the vendor', f.blockedMetres != null], ['fabric readiness', f.readiness === 'available' || (f.readiness === 'date' && !!f.readyOn)], ['trim vendor', !!f.trimVendorId]];
  const clothBy = p.clothBy ?? null;
  const fabMissing = designFab.filter(x => !x[1]).map(x => x[0]);
  /* sourcing's part is needed only when BSC is involved in the cloth: BSC sends it, or hands the factory its vendor */
  void sourcingFab; void clothBy;
  const { open } = bomOpenOf(o);
  const toFill = open.filter(l => !(l.options ?? []).length).map(l => `${l.item || 'a line'}: vendor options (sourcing)`);
  const toPick = open.filter(l => (l.options ?? []).length).map(l => `${l.item || 'a line'}: pick an option (category)`);
  const srcMissing = !o.bom.length ? ['BOM lines first (category)'] : [...toFill, ...toPick];
  const sizesOk = o.sizeBreakup.reduce((a, x) => a + x.qty, 0) > 0;
  const parts: PackPart[] = [
    { key: 'techPack', label: 'Tech pack', who: 'design', missing: tp, total: 1, done: 1 - tp.length },
    { key: 'fabric', label: 'Fabric info', who: 'design', missing: fabMissing, total: designFab.length, done: designFab.length - fabMissing.length },
    { key: 'trimCard', label: 'Trim card', who: 'design', missing: p.trimCard?.trim() ? [] : ['trim card'], total: 1, done: p.trimCard?.trim() ? 1 : 0 },
    /* 19 Nov 2026: the sizes are planning's half (Charanjeet), added after category's */
    { key: 'sizes', label: 'Size · qty · planning', who: 'planning', missing: sizesOk ? [] : ['size-wise quantities (planning)'], total: 1, done: sizesOk ? 1 : 0 },
    /* the BOM and its vendors are one part: category adds the lines, sourcing adds vendors against each, category picks */
    { key: 'bom', label: 'BOM · vendors', who: 'design', missing: o.bom.length ? srcMissing : ['at least one BOM line'], total: Math.max(o.bom.length, 1), done: o.bom.length ? o.bom.length - open.length : 0 },
  ];
  const missing = parts.flatMap(x => x.missing);
  return { ready: missing.length === 0, parts, missing, sourcingMissing: toFill, categoryReady: parts.filter(x => x.key !== 'sizes').every(x => !x.missing.length), sizesMissing: !sizesOk };
}

/* the factory database: factories that specialise in this category first, then the rest, by region */
export function recommendFactories(db: Db, o: ProductionOrder): { fit: Vendor[]; others: Vendor[] } {
  const factories = db.vendors.filter(v => v.kind === 'CMT factory' || v.kind === 'MTM factory');
  const fit = factories.filter(v => (v.specialising ?? []).includes(o.category)).sort((a, b) => b.onTimeRate - a.onTimeRate);
  const others = factories.filter(v => !fit.includes(v)).sort((a, b) => a.region.localeCompare(b.region) || a.name.localeCompare(b.name));
  return { fit, others };
}

/* a semi-stitched product (hemming in-house) goes to Vasai; everything else to the 3PL warehouse. Category marks it on the requirement (BSC, 15 Nov 2026). */
export const deliveryLocationOf = (needsHemming: boolean) => needsHemming ? DELIVERY_LOCATIONS.hem : DELIVERY_LOCATIONS.plain;
export const needsHemmingOf = (o: ProductionOrder) => o.semiStitched ?? false;   // set by category on the requirement

/* the QC points on a PO: due once the TNA block before it is logged, closed when QC passes it */
export type QcPointState = { key: QcPoint; label: string; hint: string; closes: string; due: string | null; sinceDays: number | null; last: QcCheck | null; state: 'later' | 'due' | 'failed' | 'passed' | 'na' };
export function qcPointsOf(o: ProductionOrder): QcPointState[] {
  const ms = (k: string) => o.milestones.find(m => m.key === k);
  return QC_POINTS.map(p => {
    const before = ms(p.after); const own = ms(p.closes);
    const checks = (o.qcChecks ?? []).filter(c => c.point === p.key && c.result !== 'note'); const last = checks[checks.length - 1] ?? null;
    const na = !own || !!own.skipped;
    const due = before?.actual ?? null;
    const state: QcPointState['state'] = na ? 'na' : (last?.result === 'pass' || !!own?.actual) ? 'passed' : last?.result === 'fail' ? 'failed' : due ? 'due' : 'later';
    return { key: p.key, label: p.label, hint: p.hint, closes: p.closes, due, sinceDays: due && state === 'due' ? daysAgo(due) : null, last, state };
  });
}
export const openQcOf = (o: ProductionOrder) => qcPointsOf(o).filter(x => x.state === 'due' || x.state === 'failed');

/* a factory's reply against the targets: cost over the target cost, or lead time landing past the target in-house date */
export function replyFlagsOf(o: ProductionOrder, r: CostReply): { costOver: number; inhouseOn: string; lateDays: number; flagged: boolean } {
  const costOver = Math.max(0, r.cost - o.targetCost);
  const inhouseOn = iso(addDays(r.repliedOn, r.leadDays));
  const lateDays = Math.max(0, daysBetween(o.targetInhouse, inhouseOn));
  return { costOver, inhouseOn, lateDays, flagged: costOver > 0 || lateDays > 0 };
}
/* every reply over target and no PO yet: category has to revise the target date or cost (or Nitin picks a reply that fits) */
export function targetReviseOpenOf(o: ProductionOrder): { open: boolean; flagged: CostReply[]; fits: CostReply[] } {
  const rs = o.costQuery?.replies ?? [];
  const flagged = rs.filter(r => replyFlagsOf(o, r).flagged); const fits = rs.filter(r => !replyFlagsOf(o, r).flagged);
  return { open: !o.poNo && rs.length > 0 && fits.length === 0, flagged, fits };
}

/* ---- the mails PLM composes; nobody types them ---- */
export type Mail = { to: string[]; cc: string[]; subject: string; body: string; attachments: string[]; html?: string | null };   // html (2 Dec 2026): the formatted body when someone edited it
const merch = (db: Db, o: ProductionOrder) => { const m = o.merchant ?? 'Nitin Singh'; const p = PEOPLE.find(x => x.name === m); return `${(p?.id ?? m.toLowerCase().replace(/\s+/g, '.'))}@merchandiser.example`; };
export const vendorMail = (v: Vendor | undefined) => v?.email ?? `${(v?.id ?? 'factory')}@factory.example`;

/* the requirement's files Nitin can share with each factory on the counter-sourcing mail */
export const QUERY_FILES = ['Style and production ask', 'Fabric info', 'Tech pack', 'Trim card', 'Size break-up', 'BOM', 'Delivery instruction'] as const;
const SIGN = '\n\nRegards,\nBombay Shirt Company';
const money = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const tidy = (t: string) => t.replace(/\s+-(?=,|\.|$)/g, '');
export function costQueryMail(db: Db, o: ProductionOrder, factoryIds: string[], deadline: string, files?: Record<string, string[]> | null): Mail {
  const p = packOf(o);
  const sent = (id: string) => files?.[id] ?? [...QUERY_FILES];
  const union = QUERY_FILES.filter(f => factoryIds.some(id => sent(id).includes(f)));
  const differ = factoryIds.some(id => sent(id).length !== union.length);
  const perFactory = differ ? `\n\nFILES FOR EACH FACTORY\n${factoryIds.map(id => `• ${db.vendors.find(v => v.id === id)?.name ?? id}: ${sent(id).join(', ') || 'none'}`).join('\n')}` : '';
  const fab = [p.fabric.description ?? '—', p.fabric.content, p.fabric.widthIn ? `${p.fabric.widthIn}"` : null].filter(Boolean).join(' · ');
  return {
    to: factoryIds.map(id => vendorMail(db.vendors.find(v => v.id === id))), cc: [merch(db, o)],
    subject: `Factory counter sourcing · ${o.styleName} · ${o.orderQty} pcs · reply by ${fmtDate(deadline)}`,
    body: `Hello,\n\nPlease quote for the style below by ${fmtDate(deadline)}.\n\nTHE STYLE\n• Style: ${o.styleName}\n• Category: ${o.category} · ${o.subCategory}\n• Quantity: ${o.orderQty} pcs\n• Fabric: ${fab}\n\nHOW TO REPLY\nFill your quote on this form, no login needed: cost per piece, your lead time (when you can deliver in-house) and any note. It reaches BSC directly.\nhttps://plm.bombayshirts.com/quote/${o.id}${perFactory}${SIGN}`,
    attachments: union,
  };
}
export function poMailOf(db: Db, o: ProductionOrder): Mail {
  const v = db.vendors.find(x => x.id === o.vendorId); const pm = o.poMail; const p = packOf(o); const d = o.poDoc;
  const vd = `${db.vendors.find(x => x.id === p.fabric.vendorId)?.name ?? '—'}${p.fabric.vendorFabricCode ? ` · ${p.fabric.vendorFabricCode}` : ''}${p.fabric.blockedMetres != null ? ` · ${p.fabric.blockedMetres} m blocked` : ''}`;
  const cloth = pm?.fabricBy === 'bsc' ? `• BSC sends the cloth: ${vd}\n• Sourcing ships it to you. Count it in on arrival.` : pm?.fabricBy === 'bsc-vendor' ? `• Buy the cloth from BSC's vendor: ${vd}\n• Raise your fabric PO on them and share the PO and receipt details. Both are on the TNA.` : '• You source the cloth. Share your fabric PO and receipt details; both are on the TNA.';
  const t = d ? poTotalsOf(d) : null; const invs = supplyInvoicesOf(o); const vs = poVendorsOf(db, o);
  const order = d && t ? [`• Quantity: ${t.pcs} pcs in ${d.lines.length} colour${d.lines.length === 1 ? '' : 's'}`, ...d.lines.map(l => `    – ${l.colour}: ${l.sizes.reduce((a, x) => a + x.qty, 0)} pcs at ₹${l.rate} / pc`), `• Total: ${money(t.total)} incl. ${d.gstPct}% GST`, `• Basis: ${d.priceBasis}`, `• Payment: ${termsOf(d).line}`].join('\n')
    : `• Quantity: ${o.orderQty} pcs\n• Rate: ₹${o.finalFob ?? '—'} / pc`;
  const raw = tidy(d?.rawMaterialTerms ?? rawMaterialsOf(db, o).text).split('\n').filter(Boolean).map(x => `• ${x}`).join('\n');
  const att = [`• PO, tech pack, trim card, size break-up and BOM`, `• TNA form: fill the planned date for every step and return it through your merchandiser`,
    ...(vs.length ? [`• Vendor details (PDF): who supplies each material, with address and contact${vs.some(x => x.nominated) ? ', and the vendors you raise your own PO on' : ''}`] : []),
    ...(invs.length || supplyLinesOf(o).length ? ['• BSC sends some materials itself: each one comes with its own invoice when Desai sends it, and comes off what we pay on this PO.'] : [])].join('\n');
  return {
    to: [vendorMail(v)], cc: [merch(db, o)],
    subject: `${o.poNo ?? 'PO'} · ${o.styleName} · ${o.orderQty} pcs · deliver to ${pm?.deliveryLocation ?? '—'}`,
    body: `Dear ${v?.name ?? 'factory'} team,\n\nPlease find our purchase order ${o.poNo ?? ''} for ${o.styleName}.\n\nORDER\n${order}\n\nDELIVERY\n• Deliver to: ${pm?.deliveryLocation ?? '—'}${pm?.needsHemming ? ' (hemming / semi-stitching in-house)' : ''}\n• In-house by: ${fmtDate(o.targetInhouse)}${d?.goodsExpectedBy ? `\n• Goods expected by: ${fmtDate(d.goodsExpectedBy)}` : ''}\n\nCLOTH\n${cloth}\n\nRAW MATERIALS\n${raw}\n\nATTACHED\n${att}\n\nPlease confirm you have received this PO.${SIGN}`,
    attachments: ['PO', 'Tech pack', 'Trim card', 'Size break-up', 'BOM', 'TNA form · planned dates', ...(vs.length ? ['Vendor details · PDF'] : [])],
  };
}
export function invoiceMailOf(db: Db, o: ProductionOrder): Mail {
  const v = db.vendors.find(x => x.id === o.vendorId); const inv = o.invoice;
  const pcs = inv ? (inv.packedPcs ?? inv.packingList.reduce((a, x) => a + x.qty, 0)) : 0;
  return {
    to: ['prince@bombayshirts.example'], cc: [merch(db, o), 'nitin@bombayshirts.example'],
    subject: `Invoice ${inv?.no ?? ''} · ${o.poNo ?? ''} · ${o.styleName} · ${pcs} pcs dispatched`,
    body: `Hi Prince,\n\n${v?.name ?? 'The factory'} has dispatched goods against ${inv?.poNo ?? o.poNo ?? 'the PO'}${(inv?.part ?? 1) > 1 ? ` (part shipment ${inv?.part})` : ''}.\n\nDISPATCH\n• PO: ${inv?.poNo ?? o.poNo ?? '—'}\n• Style: ${o.styleName}\n• Pieces: ${pcs}\n• To: ${o.poMail?.deliveryLocation ?? 'the warehouse'}\n• Invoice: ${inv?.no ?? '—'} for ₹${inv?.amount?.toLocaleString('en-IN') ?? '—'}\n• E-way bill: ${inv?.eway?.no ?? '—'}${inv?.eway?.validTill ? `, valid till ${fmtDate(inv.eway.validTill)}` : ''}\n\nATTACHED\n• The invoice, the packing list and the e-way bill\n\nPlease receive against the packing list on Enigma.${SIGN}`,
    attachments: [inv?.file ?? 'Invoice', inv?.packingFile ?? 'Packing list · PDF', inv?.eway?.file ?? 'E-way bill'],
  };
}

/* the factory PO's item lines: one per colour, the requirement's size break-up split across the colours, at the reply's rate */
export function poDraftOf(o: ProductionOrder, rate: number, quoted?: { colour: string; rate: number }[] | null): PoDoc {
  const cols = (o.pack?.colours?.length ? o.pack.colours : (o.poFabrics ?? []).map(f => f.colour));
  const colours = cols.length ? cols : [o.fabricBrief?.colour ?? 'Main colour'];
  const base = o.sizeBreakup?.length ? o.sizeBreakup : [{ size: 'Free size', qty: o.orderQty }];
  const lines = colours.map((c, k) => ({ id: `pl-${k}`, colour: c, hsn: '6205', rate: quoted?.find(q => q.colour === c)?.rate ?? rate,
    sizes: base.map(b => { const each = Math.floor(b.qty / colours.length); return { size: b.size, qty: each + (k === 0 ? b.qty - each * colours.length : 0) }; }) }));
  const bsc = o.fabricNominated || o.pack?.clothBy === 'bsc';
  const code = taxCodeOf(o, bsc); lines.forEach(l => { l.hsn = code; });
  const cons = o.fabricMetres && o.orderQty ? Math.round(o.fabricMetres / o.orderQty * 100) / 100 : 1.6;
  return { goodsExpectedBy: o.targetInhouse, rawMaterialTerms: null, lines, charges: [], gstPct: 5, priceBasis: bsc ? 'CMT · BSC supplies the cloth' : 'FOB · cloth and trims by the factory', paymentTerms: '45 days from receipt at the warehouse', shipBy: o.targetInhouse, notes: null,
    advancePct: 0, advanceWhen: 'with the PO', revision: 1, deliveryBasis: 'in-house', tolerancePct: 3, aql: AQL_LEVELS[1], lateDeduction: '1% of the PO value per week late, up to 5%',
    cloth: bsc ? { metresIssued: o.fabricMetres ?? Math.ceil(o.orderQty * cons * 1.03), consumptionPerPc: cons, wastagePct: 3, leftover: 'Returned to BSC with the goods' } : null };
}
/* ── 17 Nov 2026: approval before the PO, who supplies each BOM line, and the payments ledger ── */
export const APPROVER_LABEL = { hod: 'HOD', finance: 'Finance' } as const;
export function approvalOf(o: ProductionOrder) {
  const a = o.poApproval ?? null;
  if (!a) return { a: null, state: 'none' as const, pending: [] as ('hod' | 'finance')[], approved: false, rejected: null, late: false, withDesai: false, line: 'not sent for approval' };
  const last = (r: 'hod' | 'finance') => [...a.decisions].reverse().find(d => d.role === r) ?? null;
  const rejected = a.needs.map(last).find(d => d && !d.approved) ?? null;
  const pending = a.needs.filter(r => !last(r));
  const approved = !rejected && pending.length === 0;
  const late = !approved && !rejected && daysAgo(a.deadline) > 0;
  const need = !a.needs.length ? 'no one' : a.needs.length === 2 ? 'HOD and finance' : APPROVER_LABEL[a.needs[0]];
  /* 20 Nov 2026 (user): a drafted PO goes to Desai first; he confirms or updates the BOM lines BSC supplies, then it moves to the approvers */
  const withDesai = !!o.stockCheck && !o.stockCheck.checkedOn && !rejected;
  return { a, state: (rejected ? 'rejected' : approved && !withDesai ? 'approved' : 'pending') as 'rejected' | 'approved' | 'pending', pending: withDesai ? [] as ('hod' | 'finance')[] : pending, approved: approved && !withDesai, rejected, late, need, withDesai,
    line: rejected ? `not approved by ${APPROVER_LABEL[rejected.role]}` : withDesai ? `with Desai to confirm the BOM · then ${a.needs.length ? need : 'raised'}` : !a.needs.length ? `approval skipped by ${a.by}` : approved ? `approved by ${need}` : `with ${pending.map(r => APPROVER_LABEL[r]).join(' and ')} · by ${fmtDate(a.deadline)}` };
}
export function poEditOf(o: ProductionOrder) {
  const e = o.poEdit ?? null; if (!e) return { e: null, state: 'none' as const, pending: [] as ('hod' | 'finance')[] };
  const last = (r: 'hod' | 'finance') => [...e.grants].reverse().find(g => g.role === r) ?? null;
  const declined = e.needs.map(last).find(g => g && !g.granted) ?? null; const pending = e.needs.filter(r => !last(r));
  return { e, state: (declined ? 'declined' : pending.length ? 'pending' : 'granted') as 'declined' | 'pending' | 'granted', pending, declined };
}
/* who gets a BOM line to the factory: the cloth follows category's cloth choice unless set on the line; trims default to the factory */
export function suppliedByOf(o: ProductionOrder, l: { kind: string; suppliedBy?: 'bsc' | 'nominated' | 'factory' }, clothBy?: FabricBy | null): 'bsc' | 'nominated' | 'factory' {
  if (l.suppliedBy) return l.suppliedBy;
  const by = clothBy ?? o.poMail?.fabricBy ?? o.pack?.clothBy ?? (o.fabricNominated ? 'bsc' : 'factory');
  /* CMT: the factory only makes; cloth, trims and packaging are all sent by BSC unless a line says otherwise */
  if (by === 'bsc') return 'bsc';
  if (l.kind !== 'fabric') return 'factory';
  return by === 'bsc-vendor' ? 'nominated' : 'factory';
}
/* raw material terms for the PO: what BSC sends, what the factory buys from vendors BSC nominates (named, so the factory knows), what the factory arranges */
export function rawMaterialsOf(db: Db, o: ProductionOrder, clothBy?: FabricBy | null) {
  const vend = (l: ProductionOrder['bom'][number], by: string) => l.vendor ?? (by === 'factory' ? null : db.vendors.find(v => v.id === (l.kind === 'fabric' ? o.pack?.fabric.vendorId : o.pack?.fabric.trimVendorId))?.name ?? null);
  const rows = o.bom.map(l => { const by = suppliedByOf(o, l, clothBy); return { item: l.item, kind: l.kind, by, vendor: vend(l, by) }; });
  const of = (b: string) => rows.filter(r => r.by === b);
  const text = [
    of('bsc').length ? `Sent by BSC: ${of('bsc').map(r => r.item).join(', ')}. Count in on arrival; return or account for the balance.` : null,
    of('nominated').length ? `Nominated by BSC, the factory raises its own PO: ${of('nominated').map(r => `${r.item}${r.vendor ? ` from ${r.vendor}` : ' (vendor to be named)'}`).join('; ')}.` : null,
    of('factory').length ? `By the factory: ${of('factory').map(r => r.item).join(', ')}.` : null,
  ].filter(Boolean).join('\n');
  return { rows, text, nominated: of('nominated') };
}
/* 18 Nov 2026: the vendors on a PO, one entry each, with what they supply and how to reach them; this goes to the factory as its own PDF */
export function poVendorsOf(db: Db, o: ProductionOrder, clothBy?: FabricBy | null) {
  const rm = rawMaterialsOf(db, o, clothBy);
  const byName = new Map<string, { name: string; how: Set<string>; kinds: Set<string>; items: string[]; codes: Set<string>; state: string | null }>();
  rm.rows.forEach((r, i) => { if (!r.vendor || r.by === 'factory') return; const l = o.bom[i]; const key = r.vendor.trim().toLowerCase();
    const e = byName.get(key) ?? { name: r.vendor.trim(), how: new Set<string>(), kinds: new Set<string>(), items: [], codes: new Set<string>(), state: null };
    e.how.add(r.by === 'bsc' ? 'BSC buys it and sends it to you' : 'Nominated by BSC: raise your PO on this vendor'); e.kinds.add(r.kind === 'fabric' ? 'Fabric' : r.kind === 'trim' ? 'Trims' : 'Packaging'); e.items.push(r.item);
    const op = l?.options?.find(x => x.id === l.chosen); if (op?.code) e.codes.add(op.code); if (r.kind === 'fabric' && o.pack?.fabric.vendorFabricCode) e.codes.add(o.pack.fabric.vendorFabricCode);
    e.state = e.state ?? l?.vendorState ?? op?.state ?? null; byName.set(key, e); });
  return [...byName.values()].map(e => { const v = db.vendors.find(x => x.name.toLowerCase() === e.name.toLowerCase());
    return { name: e.name, supplies: [...e.kinds].join(', '), items: e.items, how: [...e.how].join('; '), nominated: [...e.how].some(h => h.startsWith('Nominated')),
      address: v?.enigma?.address ?? v?.location ?? null, location: v?.location ?? null, phone: v?.enigma?.officePhone ?? null, email: v?.enigma?.officeEmail ?? v?.email ?? null,
      state: e.state, code: [...e.codes].join(', ') || v?.enigma?.vendorCode || null, known: !!v }; });
}
export const SUPPLIED_LABEL = { bsc: 'Sent by BSC', nominated: 'Nominated by BSC · factory raises the PO', factory: 'By the factory' } as const;
/* the invoices BSC generated for what it sends on this style; they ride with the PO mail */
export const supplyInvoicesOf = (o: ProductionOrder) => (o.poInvoices ?? []).filter(i => i.lines?.length && i.direction === 'bsc-to-factory');
/* what BSC sends the factory, priced: the lines of the invoice BSC raises on the factory */
export function supplyLinesOf(o: ProductionOrder, clothBy?: FabricBy | null) {
  const pcs = o.poDoc ? poTotalsOf(o.poDoc).pcs : o.orderQty;
  return o.bom.filter(l => suppliedByOf(o, l, clothBy) === 'bsc' && l.qtyPerPc != null).map(l => {
    const qty = bomQtyOf(l, pcs)!;
    const rate = l.rate ?? (l.kind === 'fabric' ? (o.pack?.fabric.rate ?? o.pack?.fabric.cpm ?? 0) : 0);
    return { item: l.item, qty, unit: l.unit, rate, amount: Math.round(qty * rate) };
  });
}
/* the BOM costed for the order: each line's quantity for the pieces on the PO (or the requirement), its rate and cost, and who supplies it */
export function bomCostOf(db: Db, o: ProductionOrder) {
  const pcs = o.poDoc ? poTotalsOf(o.poDoc).pcs : o.orderQty;
  const rows = o.bom.map((l, i) => { const by = suppliedByOf(o, l);
    const rate = l.rate ?? (l.kind === 'fabric' ? (o.pack?.fabric.rate ?? o.pack?.fabric.cpm ?? null) : null);
    const qty = l.qtyPerPc != null ? Math.round(l.qtyPerPc * (1 + (l.wastagePct ?? 0) / 100) * pcs * 100) / 100 : null;   // the wastage sits on top of the consumption
    const vendor = l.vendor ?? (l.kind === 'fabric' && by !== 'factory' ? (db.vendors.find(v => v.id === o.pack?.fabric.vendorId)?.name ?? null) : l.kind !== 'fabric' && by !== 'factory' ? (db.vendors.find(v => v.id === o.pack?.fabric.trimVendorId)?.name ?? null) : null);
    return { l, i, by, rate, qty, vendor, cost: qty != null && rate != null ? Math.round(qty * rate) : null }; });
  const total = rows.reduce((a, r) => a + (r.cost ?? 0), 0);
  const sum = (b: string) => rows.filter(r => r.by === b).reduce((a, r) => a + (r.cost ?? 0), 0);
  return { pcs, rows, total, perPc: pcs ? total / pcs : 0, bsc: sum('bsc'), nominated: sum('nominated'), factory: sum('factory'), unpriced: rows.filter(r => r.rate == null).length };
}
/* 18 Nov 2026: start a BOM from another style, any category. Trims and packaging come with who supplies them, the vendor
   and the rate; the cloth line comes with its consumption only, since the new style's cloth is its own. */
export function bomCopyOf(db: Db, src: ProductionOrder): BomLine[] {
  const bc = bomCostOf(db, src);
  return src.bom.map((l, i) => { const r = bc.rows[i];
    if (l.kind === 'fabric') return { kind: 'fabric', item: l.item, spec: null, qtyPerPc: l.qtyPerPc, unit: l.unit };
    return { kind: l.kind, item: l.item, spec: l.spec, qtyPerPc: l.qtyPerPc, unit: l.unit, suppliedBy: r?.by ?? l.suppliedBy, vendor: r?.vendor ?? l.vendor ?? null, rate: r?.rate ?? l.rate ?? null, gstPct: l.gstPct ?? null, vendorState: l.vendorState ?? null }; });
}
/* the styles to copy from: the same category first, newest first, then every other category */
export function bomSourcesOf(db: Db, category: string, excludeId?: string | null) {
  const all = db.orders.filter(x => x.id !== excludeId && x.bom.length > 1).sort((a, b) => (b.poDate ?? b.styleHandover ?? '').localeCompare(a.poDate ?? a.styleHandover ?? ''));
  return { same: all.filter(x => x.category === category), other: all.filter(x => x.category !== category) };
}
/* the PO's money: what the PO is worth, less what BSC invoiced the factory (material it sent, debit notes), what is paid and what is left */
export function poLedgerOf(o: ProductionOrder) {
  const t = o.poDoc ? poTotalsOf(o.poDoc) : null;
  const poTotal = t ? t.total : (o.finalFob ?? 0) * o.orderQty;
  const inv = o.poInvoices ?? [];
  const bscInvoiced = inv.filter(r => r.direction === 'bsc-to-factory').reduce((a, r) => a + r.amount, 0);
  const factoryInvoiced = inv.filter(r => r.direction === 'factory-to-bsc').reduce((a, r) => a + r.amount, 0);
  /* Prince's count: pieces not received, or received damaged, come off the payable at the PO's average rate with GST */
  const lots = o.receipts ?? []; const poPcs = t ? t.pcs : o.orderQty;
  const receivedPcs = lots.reduce((a, l) => a + l.qty, 0); const rejectedPcs = lots.reduce((a, l) => a + l.rejected, 0);
  const shortPcs = lots.length ? Math.max(0, poPcs - receivedPcs) : 0;
  const perPc = poPcs ? (t ? (t.value * (1 + (o.poDoc!.gstPct ?? 0) / 100)) / poPcs : poTotal / poPcs) : 0;
  const shortValue = Math.round(shortPcs * perPc);
  const payable = poTotal - bscInvoiced - shortValue;
  const paid = (o.poPayments ?? []).reduce((a, x) => a + x.amount, 0);
  const advancePct = o.poDoc?.advancePct ?? 0; const advanceDue = Math.round((poTotal - bscInvoiced) * advancePct / 100);
  return { poTotal, bscInvoiced, factoryInvoiced, payable, paid, remaining: payable - paid, advancePct, advanceDue, advancePending: Math.max(0, advanceDue - paid), advanceWhen: o.poDoc?.advanceWhen ?? null,
    counted: lots.length > 0, poPcs, receivedPcs, rejectedPcs, shortPcs, shortValue };
}
/* finance's queue: what of a PO is due now and what comes later. The up-front part falls due on its trigger (with the PO,
   cloth in-house, PP sample approved); the balance on the payment terms (N days from receipt, or on dispatch). */
export function payDueOf(o: ProductionOrder) {
  const l = poLedgerOf(o); const terms = o.poDoc ? termsOf(o.poDoc).effective : ''; const when = l.advanceWhen ?? 'with the PO';
  const lastIn = (o.receipts ?? []).map(x => x.at).sort().slice(-1)[0] ?? null;
  const dispatched = (o.dispatches?.[0] ?? o.invoice)?.uploadedOn ?? o.shipping?.shippedOn ?? null;
  const days = Number(/(\d+) days from receipt/.exec(terms)?.[1] ?? NaN);
  const advOn = when === 'with the PO' ? o.poDate : when === 'on PP sample approval' ? (o.sampleCycle?.approvedOn ?? null) : (o.factoryCloth?.receivedOn ?? null);
  const balance = Math.max(0, l.remaining - l.advancePending);
  const balOn = !isNaN(days) ? (lastIn ? addDays(lastIn, days).toISOString() : null) : dispatched;
  const balWhen = !isNaN(days) ? `${days} days after the warehouse receives it` : 'on dispatch, against the invoice';
  const isDue = (d: string | null) => !!d && new Date(d).getTime() <= TODAY.getTime();
  const parts = [
    { key: 'advance' as const, label: `${l.advancePct}% up front`, when, amount: l.advancePending, dueOn: advOn, due: isDue(advOn) },
    { key: 'balance' as const, label: 'Balance', when: balWhen, amount: balance, dueOn: balOn, due: isDue(balOn) },
  ].filter(x => x.amount > 0);
  const dueParts = parts.filter(x => x.due); const dueNow = dueParts.reduce((a, x) => a + x.amount, 0);
  const dueOn = dueParts.map(x => x.dueOn!).sort()[0] ?? null;
  return { l, parts, dueParts, laterParts: parts.filter(x => !x.due), dueNow, later: Math.max(0, l.remaining - dueNow), dueOn, lateDays: dueOn ? Math.max(0, daysAgo(dueOn)) : 0,
    bucket: (l.remaining < 1 ? 'paid' : dueNow > 0 ? 'due' : 'later') as 'paid' | 'due' | 'later' };
}
/* what factories priced for the same category before: the approver's reference */
export function similarPricesOf(db: Db, o: ProductionOrder) {
  return db.orders.filter(x => x.id !== o.id && x.category === o.category && x.poNo && x.finalFob != null)
    .sort((a, b) => (b.poDate ?? '').localeCompare(a.poDate ?? '')).slice(0, 8)
    .map(x => ({ id: x.id, style: x.styleName, factory: db.vendors.find(v => v.id === x.vendorId)?.name ?? '—', rate: x.finalFob!, qty: x.orderQty, on: x.poDate, basis: x.poDoc?.priceBasis?.split(' · ')[0] ?? (x.fabricNominated ? 'CMT' : 'FOB') }));
}

/* CMT is job work (a service): it carries a SAC code; FOB is the garment itself: an HSN by what it is */
export const isCmt = (d: { priceBasis: string }) => d.priceBasis.startsWith('CMT');
export function taxCodeOf(o: ProductionOrder, cmt: boolean) {
  if (cmt) return '9988';
  const c = `${o.category} ${o.subCategory ?? ''} ${o.styleName}`.toLowerCase();
  return /knit|polo|t-shirt|tee|jersey/.test(c) ? '6105' : /pant|trouser|chino|short/.test(c) ? '6203' : '6205';
}
export const AQL_LEVELS = ['1.5 major · 2.5 minor', '2.5 major · 4.0 minor', '4.0 major · 6.5 minor'];
export function clothNeedOf(d: PoDoc, pcs: number) {
  const c = d.cloth; if (!c || !c.consumptionPerPc) return null;
  const need = pcs * c.consumptionPerPc * (1 + (c.wastagePct ?? 0) / 100);
  return { need: Math.round(need * 10) / 10, short: c.metresIssued != null ? Math.round((need - c.metresIssued) * 10) / 10 : null };
}
export function poTotalsOf(d: PoDoc | null | undefined) {
  if (!d) return { pcs: 0, value: 0, charges: 0, taxable: 0, gst: 0, total: 0, avgRate: 0 };
  const pcs = d.lines.reduce((a, l) => a + l.sizes.reduce((b, s) => b + (s.qty || 0), 0), 0);
  const value = d.lines.reduce((a, l) => a + l.rate * l.sizes.reduce((b, s) => b + (s.qty || 0), 0), 0);
  const charges = d.charges.reduce((a, c) => a + (c.amount || 0), 0); const taxable = value + charges; const gst = Math.round(taxable * d.gstPct) / 100;
  return { pcs, value, charges, taxable, gst, total: taxable + gst, avgRate: pcs ? value / pcs : 0 };
}

/* the fabrics on a PO as one line: how many in, checked, on hold, dropped */
export function poFabricsOf(o: ProductionOrder) {
  const fs = o.poFabrics ?? [];
  const held = fs.filter(f => f.qc === 'failed' && f.decision?.kind === 'hold' && !f.resumedOn); const dropped = fs.filter(f => f.decision?.kind === 'drop');
  const failedOpen = fs.filter(f => f.qc === 'failed' && !f.decision); const toCheck = fs.filter(f => f.receivedOn && f.qc === 'pending');
  const toCome = fs.filter(f => !f.receivedOn && f.decision?.kind !== 'drop');
  const live = fs.filter(f => f.decision?.kind !== 'drop');
  const running = live.filter(f => f.qc === 'passed' || !!f.resumedOn);
  return { all: fs, held, dropped, failedOpen, toCheck, toCome, live, running, livePcs: live.reduce((a, f) => a + f.qty, 0), heldPcs: held.reduce((a, f) => a + f.qty, 0),
    line: !fs.length ? null : failedOpen.length ? `${failedOpen.map(f => f.colour).join(', ')} failed QC · hold or drop?` : held.length ? `${held.map(f => f.colour).join(', ')} on hold · replacement${held[0].decision?.kind === 'hold' && held[0].decision.replacementBy ? ` by ${fmtDate(held[0].decision.replacementBy)}` : ''}` : toCheck.length ? `${toCheck.map(f => f.colour).join(', ')} to check` : toCome.length ? `${toCome.length} of ${live.length} colours to come` : `${running.length} colour${running.length === 1 ? '' : 's'} in and passed`,
    tone: (failedOpen.length ? 'risk' : held.length ? 'warn' : toCheck.length ? 'warn' : toCome.length ? 'info' : 'good') as 'risk' | 'warn' | 'info' | 'good' };
}

/* ✦ AI (prototype): draft the requirement from what category writes in its own words. The build sends the text and
   any attached files to the model; here it is drafted from keywords so the walkthrough shows the shape of it. */
export function draftFromBrief(text: string, styleName: string) {
  const t = text.toLowerCase();
  const pick = (opts: [RegExp, string][], d: string) => opts.find(([r]) => r.test(t))?.[1] ?? d;
  const cloth = pick([[/oxford/, 'Oxford'], [/poplin/, 'Poplin'], [/linen/, 'Linen'], [/twill/, 'Twill'], [/denim/, 'Denim'], [/corduroy/, 'Corduroy'], [/flannel/, 'Flannel'], [/knit|jersey/, 'Jersey knit'], [/seersucker/, 'Seersucker'], [/dobby/, 'Dobby']], 'Plain weave');
  const content = pick([[/linen/, '100% linen'], [/wool/, '100% wool'], [/stretch|elastane/, '98% cotton 2% elastane'], [/blend/, 'cotton blend']], '100% cotton');
  const collar = pick([[/button.?down/, 'button-down collar'], [/mandarin|band|bandhgala/, 'mandarin collar'], [/cuban|camp/, 'camp collar'], [/spread/, 'spread collar']], 'classic collar');
  const button = pick([[/mother.?of.?pearl|mop/, 'mother-of-pearl buttons 18L'], [/horn/, 'horn buttons 18L'], [/wood/, 'wooden buttons 18L']], 'tonal buttons 18L');
  const pack = pick([[/kraft/, 'kraft box'], [/poly|bag/, 'recycled poly bag'], [/box/, 'branded box']], 'folded in the standard BSC pack');
  const pocket = /pocket/.test(t) ? (/no pocket|without pocket/.test(t) ? 'no pocket' : 'single chest pocket') : 'no pocket';
  const back = pick([[/box.?pleat/, 'box-pleat back'], [/side.?pleat/, 'side pleats'], [/darts?/, 'back darts']], 'plain back');
  const fit = pick([[/relaxed/, 'Relaxed Fit'], [/slim/, 'Slim Fit'], [/tailored/, 'Tailored Fit'], [/regular/, 'Regular Fit']], 'Tailored Fit');
  return {
    techPack: { sketch: `drafted: front and back of ${styleName}`, styling: `${fit}; ${collar}; ${pocket}; ${back}`, stitching: '12 SPI; 1 cm seam allowance; topstitch 0.6 cm at collar and placket',
      fabricColours: 'as in the colour options', specSheet: `drafted: measurements per size for ${fit}`, howToMeasure: 'standard BSC measuring guide', folding: `${pack}; folded on the 30 × 22 cm board`,
      trimCard: `${button}; main label at the neck; size label; wash-care at the left side seam`, labelImage: 'BSC main woven label', tagImage: 'BSC hang tag with MRP', barcoding: 'one EAN per size from the design code', packaging: pack },
    fabric: { description: cloth, content },
    trimLines: [{ colour: 'all', item: button, supplierCode: null, image: null }, { colour: 'all', item: 'BSC main label', supplierCode: null, image: null }],
    fit,
  };
}

/* COGS per piece for an RTW style, from the costing sheet with the actuals laid over it (the record's COGS step and the
   category's COGS dashboard read the same numbers) */
/* 19 Nov 2026 (Parag): direct COGS only. The PO's FOB cost per piece, plus the fixed packaging, shipping and process costs.
   That cost × the multiplier is the MRP category puts in Enigma. Indirect COGS is out of scope for now. */
export function directCostOf(o: ProductionOrder) {
  const c = o.costing; const rc = receiptOf(o); const pcs = rc.received || o.cutQty || o.orderQty;
  const replies = o.costQuery?.replies ?? [];
  const drafted = o.poApproval ? replies.find(r => r.vendorId === o.poApproval!.vendorId) ?? null : null;
  const low = replies.length ? [...replies].sort((a, b) => a.cost - b.cost)[0] : null;
  const fob = o.finalFob ?? drafted?.cost ?? low?.cost ?? c.cmp ?? o.targetCost ?? 0;
  const fobFrom = o.finalFob != null ? (o.poNo ? `the PO · ${o.poNo}` : 'the agreed price') : drafted ? 'the quote the PO is drafted on' : low ? 'the lowest quote so far' : 'the target cost · no quote yet';
  /* the PO's price is the cost: what BSC sends the factory (cloth, trims) it invoices the factory for, so it is inside that price */
  const make = fob;
  const pc = o.poCosts ?? { logistics: null, other: [] }; const poSum = (pc.logistics ?? 0) + pc.other.reduce((a, x) => a + x.amount, 0);
  const poExtra = poSum / (pcs || 1);
  const packaging = c.trimsPackaging || 0; const shipping = (c.shipping || 0) + (c.transportation || 0); const process = (c.factoryOverheads || 0) + (c.hemming || 0);
  const rs = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
  const lines: { key: 'fabric' | 'make' | 'poExtra' | 'packaging' | 'shipping' | 'process'; label: string; amount: number; from: string; fixed?: boolean }[] = [
    { key: 'make', label: 'PO cost · FOB', amount: make, from: fobFrom },
    ...(poExtra ? [{ key: 'poExtra' as const, label: 'Other charges on the PO', amount: poExtra, from: `${rs(poSum)} over ${pcs} pcs` }] : []),
    { key: 'packaging', label: 'Packaging', amount: packaging, from: 'fixed per piece', fixed: true },
    { key: 'shipping', label: 'Shipping', amount: shipping, from: 'fixed per piece', fixed: true },
    { key: 'process', label: 'Process costs', amount: process, from: 'fixed per piece', fixed: true },
  ];
  const total = lines.reduce((a, l) => a + (l.amount || 0), 0); const fixed = packaging + shipping + process;
  const multiple = c.multiple || 0; const mrpRaw = total * multiple; const mrpBy = mrpRaw ? Math.ceil(mrpRaw / 100) * 100 - 10 : null;   // rounded as the costing sheet rounds: 3,965 → 3,990
  return { lines, total, fixed, fob, fobFrom, pcs, multiple, mrpRaw, mrpBy, final: o.finalFob != null && !!o.poNo };
}
export function rtwCogsOf(db: Db, o: ProductionOrder) {
  const plan = costingOf(o); const rc = receiptOf(o); const dc = directCostOf(o);
  const amt = (k: string) => dc.lines.find(l => l.key === k)?.amount ?? 0;
  const parts = { fabric: 0, make: amt('make'), packaging: amt('packaging'), shipping: amt('shipping'), process: amt('process'), poExtra: amt('poExtra') };
  const cogs = dc.total; const pcs = dc.pcs;
  const opt = db.options.find(x => x.styleName === o.styleName) ?? null;
  const launch = (db.launches ?? []).find(l => l.orderId === o.id);
  const mrp = o.enigmaProduct?.mrp ?? launch?.designCodes?.[0]?.mrp ?? opt?.mrp ?? plan.finalMrp ?? null;
  const net = mrp != null ? netOf(mrp) : null; const margin = net != null && cogs ? (net - cogs) / net : null;
  const planned = plan.cogs ?? null;
  const delivered = rc.lots.length > 0 && !rc.partial;
  const closedOn = o.cogsClosedOn ?? (o.status === 'Closed' ? (rc.lots[rc.lots.length - 1]?.at ?? null) : null);
  return { parts, cogs, pcs, total: cogs * pcs, mrp, net, margin, planned, diff: planned != null ? cogs - planned : null, delivered, closedOn, target: o.targetCost, multiple: dc.multiple, mrpBy: dc.mrpBy };
}

/* one PO, several requirements: every style that shares the PO, and what the PO adds up to */
export function poGroupOf(db: Db, o: ProductionOrder) {
  const g = o.poGroup ?? o.poApproval?.group ?? null;
  const all = g ? db.orders.filter(x => (x.poGroup ?? x.poApproval?.group) === g) : [o];
  const rows = all.map(x => { const d = (x.poApproval?.doc ?? x.poDoc) ?? null; const t = d ? poTotalsOf(d) : null; return { o: x, pcs: t?.pcs ?? x.orderQty, rate: t?.avgRate ?? x.finalFob ?? 0, total: t?.total ?? 0 }; });
  return { id: g, rows, many: rows.length > 1, pcs: rows.reduce((a, r) => a + r.pcs, 0), total: rows.reduce((a, r) => a + r.total, 0) };
}
/* requirements a PO can be drafted on: a factory has quoted, the SKUs are in Enigma, and no PO or draft is on it yet */
export function poReadyOf(db: Db) {
  return db.orders.filter(o => !o.poNo && o.status !== 'Cancelled' && !!o.enigmaProduct && (o.costQuery?.replies.length ?? 0) > 0 && (approvalOf(o).state === 'none' || approvalOf(o).state === 'rejected'));
}
/* where the goods land decides who counts them in: Vasai → Prince counts; the 3PL → the merchandiser uploads its consignment report */
export const landsAtOf = (o: ProductionOrder) => o.poMail?.deliveryLocation ?? o.deliverTo ?? deliveryLocationOf(!!o.semiStitched);
export const countedBy3plOf = (o: ProductionOrder) => /3PL/i.test(landsAtOf(o));
/* category-wise standard cloth consumption, for the first estimate before any factory has quoted */
export const STD_WASTAGE_PCT = 3;

/* the packing list is the factory's PDF for now, with the pieces on it; older records carry it size by size */
export const packedPcsOf = (inv: NonNullable<ProductionOrder['invoice']>) => inv.packedPcs ?? inv.packingList.reduce((a, x) => a + x.qty, 0);
/* every dispatch against the PO (part shipments, oldest first) and the pieces sent across them */
export const dispatchesOf = (o: ProductionOrder) => [...(o.dispatches ?? []), ...(o.invoice ? [o.invoice] : [])];
export const sentPcsOf = (o: ProductionOrder) => dispatchesOf(o).reduce((a, d) => a + packedPcsOf(d), 0);
export const packingFileOf = (inv: NonNullable<ProductionOrder['invoice']>) => inv.packingFile ?? `packing-list-${inv.no.replace(/[^A-Za-z0-9]+/g, '-')}.pdf`;
/* pieces ordered by size: off the PO when it has lines, else the requirement's break-up */
export function orderedBySizeOf(o: ProductionOrder) { const out: Record<string, number> = {}; (o.poDoc?.lines ?? []).forEach(l => l.sizes.forEach(x => { out[x.size] = (out[x.size] ?? 0) + x.qty; })); if (!o.poDoc) o.sizeBreakup.forEach(x => { out[x.size] = x.qty; }); return out; }

/* 18 Nov 2026: what a revised PO changes against the PO in force, for HOD and finance to see at a glance */
export type PoChange = { kind: 'added' | 'removed' | 'changed'; area: string; what: string; was?: string; now?: string };
export function poDiffOf(old: PoDoc, nu: PoDoc): PoChange[] {
  const out: PoChange[] = []; const rs = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
  const pcs = (l: PoLine) => l.sizes.reduce((a, x) => a + (x.qty || 0), 0);
  nu.lines.forEach(l => { const o = old.lines.find(x => x.colour === l.colour);
    if (!o) { out.push({ kind: 'added', area: 'Line', what: `${l.colour} · ${pcs(l)} pcs at ₹${l.rate}` }); return; }
    if (o.rate !== l.rate) out.push({ kind: 'changed', area: 'Rate', what: l.colour, was: `₹${o.rate} / pc`, now: `₹${l.rate} / pc` });
    const sizes = [...new Set([...o.sizes, ...l.sizes].map(x => x.size))]; const moved = sizes.filter(z => (o.sizes.find(x => x.size === z)?.qty ?? 0) !== (l.sizes.find(x => x.size === z)?.qty ?? 0));
    if (moved.length) out.push({ kind: 'changed', area: 'Quantity', what: `${l.colour} · ${moved.map(z => `${z}: ${o.sizes.find(x => x.size === z)?.qty ?? 0}→${l.sizes.find(x => x.size === z)?.qty ?? 0}`).join(', ')}`, was: `${pcs(o)} pcs`, now: `${pcs(l)} pcs` }); });
  old.lines.forEach(o => { if (!nu.lines.find(x => x.colour === o.colour)) out.push({ kind: 'removed', area: 'Line', what: `${o.colour} · ${pcs(o)} pcs at ₹${o.rate}` }); });
  nu.charges.forEach(c => { const o = old.charges.find(x => x.label === c.label); if (!o) { if (c.amount) out.push({ kind: 'added', area: 'Charge', what: `${c.label} · ${rs(c.amount)}` }); } else if (o.amount !== c.amount) out.push({ kind: 'changed', area: 'Charge', what: c.label, was: rs(o.amount), now: rs(c.amount) }); });
  old.charges.forEach(o => { if (o.amount && !nu.charges.find(x => x.label === o.label)) out.push({ kind: 'removed', area: 'Charge', what: `${o.label} · ${rs(o.amount)}` }); });
  const day = (x?: string | null) => x ? fmtDate(x) : '—';
  const fields: [string, (d: PoDoc) => string][] = [['GST', d => `${d.gstPct}%`], ['Price basis', d => d.priceBasis], ['Payment', d => `${d.advancePct ? `${d.advancePct}% advance, then ` : ''}${termsOf(d).line}`], ['Delivery date', d => day(d.shipBy)], ['Goods expected by', d => day(d.goodsExpectedBy)],
    ['Tolerance', d => d.tolerancePct != null ? `±${d.tolerancePct}%` : '—'], ['AQL', d => d.aql ?? '—'], ['Late delivery', d => d.lateDeduction ?? '—'], ['Raw material terms', d => d.rawMaterialTerms ?? '—'], ['Notes', d => d.notes ?? '—'],
    ['Cloth issued', d => d.cloth ? `${d.cloth.metresIssued ?? '—'} m · ${d.cloth.wastagePct ?? '—'}% wastage` : '—']];
  fields.forEach(([k, f]) => { const a = f(old), b = f(nu); if (a !== b) out.push({ kind: 'changed', area: 'Terms', what: k, was: a, now: b }); });
  return out;
}

/* ---------- 19 Nov 2026: the transfer note Desai sends against, and the mail it goes out in ---------- */
export const transfersOf = (o: ProductionOrder) => o.transfers ?? [];
export const stockCheckOpenOf = (o: ProductionOrder) => !!o.stockCheck && !o.stockCheck.checkedOn;
export const transferOpenOf = (o: ProductionOrder) => transfersOf(o).find(t => !t.sentOn) ?? null;
/* lines BSC sends that are on no transfer note yet: a line sourcing has found again after Desai could not send it all */
export function untransferredOf(o: ProductionOrder) {
  const on = new Set(transfersOf(o).flatMap(t => t.lines.filter(l => !t.sentOn || l.sendQty > 0).map(l => l.idx)));
  return o.bom.map((l, idx) => ({ l, idx })).filter(({ l, idx }) => !on.has(idx) && suppliedByOf(o, l) === 'bsc' && l.qtyPerPc != null && !!(l.vendor || l.kind === 'fabric'));
}
export function transferMailOf(db: Db, o: ProductionOrder, t: TransferNote): Mail {
  const v = db.vendors.find(x => x.id === o.vendorId);
  const sent = t.lines.filter(l => l.sendQty > 0); const amount = sent.reduce((a, l) => a + Math.round(l.sendQty * l.rate), 0);
  const short = t.lines.filter(l => l.sendQty < l.bomQty);
  const restLine = (l: TransferNote['lines'][number]) => l.rest === 'factory' ? 'please source this yourself; it is on your PO cost' : l.rest === 'nominated' ? `please buy it from ${l.restVendor ?? 'the vendor BSC nominates'}${l.restRate ? ` at ₹${l.restRate} / ${l.unit}` : ''}` : `BSC is buying it${l.restVendor ? ` from ${l.restVendor}` : ''} and will send it separately`;
  return { to: [vendorMail(v)], cc: [merch(db, o), 'desai@bombayshirts.example'],
    subject: `Material sent · ${t.no} · ${o.poNo ?? ''} · ${o.styleName}`,
    body: `Dear ${v?.name ?? 'factory'} team,\n\nWe have dispatched the material below against ${o.poNo ?? 'the PO'} for ${o.styleName}.${t.dispatch ? ` Dispatch: ${t.dispatch}.` : ''}\n\nSENT\n${sent.map(l => `• ${l.item}: ${l.sendQty} ${l.unit}`).join('\n')}${short.length ? `\n\nNOT IN THIS DISPATCH\n${short.map(l => `• ${l.item}: ${Math.round((l.bomQty - l.sendQty) * 100) / 100} ${l.unit} — ${restLine(l)}`).join('\n')}` : ''}\n\nATTACHED\n• Transfer note ${t.no}\n• Our invoice ${t.invoiceNo ?? ''} for ${money(amount)} for what is sent. It comes off what we pay on this PO.\n\nPlease count it in on arrival and confirm.${SIGN}`,
    attachments: [`Transfer note ${t.no}`, `Invoice ${t.invoiceNo ?? ''} · material BSC sent`] };
}

/* marketing's first draft from what the record knows: name, cloth, fit, colour, sizes, MRP, the design brief (the build calls the model) */
export function marketingDraftOf(o: ProductionOrder): MarketingDetails {
  const p = packOf(o); const e = o.enigmaProduct; const name = e?.name ?? o.styleName;
  /* the cloth's own words, without repeating the style name when the fabric line is named after the style */
  const desc = p.fabric.description && !name.toLowerCase().includes(p.fabric.description.toLowerCase().slice(0, 12)) ? p.fabric.description : null;
  const cloth = [desc, p.fabric.content].filter(Boolean).join(', ');
  const fit = e?.fit ?? o.fit ?? 'Regular Fit'; const col = e?.colour ?? (p.colours ?? [])[0] ?? o.fabricBrief?.colour ?? '';
  const kind = o.category.replace(/^RTW (CMT |FOB )?/i, '').replace(/s$/, '').toLowerCase();
  const sizes = (e?.skus.map(s => s.size) ?? o.sizeBreakup.map(x => x.size));
  return { title: `${name}${col && !name.toLowerCase().includes(col.toLowerCase()) ? ` · ${col}` : ''}`,
    description: `${name} in ${cloth || 'our house cloth'}. Cut in a ${fit.toLowerCase()} with clean, considered details, made for everyday wear that still looks put together.${p.brief ? ` ${p.brief.split('.')[0]}.` : ''}`,
    buzzwords: [/linen/i.test(cloth) ? 'breathable' : /oxford/i.test(cloth + name) ? 'weekend-ready' : 'everyday', fit.toLowerCase().includes('relax') ? 'easy fit' : 'sharp fit', col ? col.toLowerCase() : 'versatile', 'made in India'],
    bullets: [cloth ? `Fabric: ${cloth}` : 'Fabric: house cloth', `Fit: ${fit}`, ...(col ? [`Colour: ${col}`] : []), ...(sizes.length ? [`Sizes: ${sizes.join(', ')}`] : [])],
    fabricCare: /linen/i.test(cloth) ? 'Machine wash cold, gentle; line dry in shade; warm iron while damp.' : /wool/i.test(cloth) ? 'Dry clean only.' : 'Machine wash cold with like colours; do not bleach; warm iron.',
    fitNotes: `${fit}. True to size; the model is 6'0" and wears ${sizes.includes('40') ? '40' : sizes[Math.floor(sizes.length / 2)] ?? 'M'}.`,
    seo: `${name} | ${fit} ${kind} | Bombay Shirt Company`,
    pointers: [`Say the cloth first: ${cloth || 'the fabric'}.`, `${fit}: show it on the body, front and side.`, col ? `Lead with the ${col.toLowerCase()} in the hero image.` : 'Lead with the colour in the hero image.'],
    savedOn: null, by: null, doneOn: null };
}

/* ── 25 Nov 2026: every item line on the PO, who gets it to the factory, and where it is ──
   BSC sends (Desai, on the transfer note) · the factory buys from BSC's nominated vendor · the factory's own.
   The merchandiser logs the factory's side on its behalf: its PO, when it is due, what landed. */
export type ItemState = 'to-order' | 'with-desai' | 'ordered' | 'sent' | 'late' | 'received' | 'short';
export const WHO_LABEL: Record<SuppliedBy, string> = { bsc: 'BSC sends · Desai', nominated: "Factory buys · BSC's vendor", factory: "Factory's own" };
export function whoSuppliesOf(o: ProductionOrder, idx: number): SuppliedBy {
  const l = o.bom[idx]; if (l?.suppliedBy) return l.suppliedBy;
  if (l?.kind === 'fabric') return o.fabricNominated ? 'bsc' : o.poMail?.fabricBy === 'bsc-vendor' ? 'nominated' : 'factory';
  return o.fabricNominated ? 'bsc' : 'factory';
}
export function factoryBuyOf(o: ProductionOrder, idx: number): FactoryBuy | null {
  const fb = o.factoryBuys?.[String(idx)]; if (fb) return fb;
  const l = o.bom[idx]; const fc = o.factoryCloth;
  if (l?.kind === 'fabric' && !o.fabricNominated && fc && (fc.poOn || fc.receivedOn)) return { poNo: fc.poNo, orderedOn: fc.poOn, expectedOn: null, receivedOn: fc.receivedOn, receivedQty: fc.metresReceived, note: fc.note, by: null, on: null };
  return null;
}
export function itemLinesOf(o: ProductionOrder) {
  /* a style past the cloth step (closed, or cloth and trims marked ready) counts its lines in even where older records logged nothing per line */
  const allIn = o.status === 'Closed' || (!!o.fabricReady && !!o.trimsReady);
  return o.bom.map((l, idx) => {
    const who = whoSuppliesOf(o, idx); const pfs = l.kind === 'fabric' ? (o.poFabrics ?? []) : [];
    const need = pfs.length ? pfs.reduce((a, f) => a + (f.metresNeeded ?? 0), 0) : Math.ceil(bomQtyOf({ ...l, qtyPerPc: l.qtyPerPc ?? 0 }, o.orderQty)!);
    const m = (o.materials ?? []).find(x => x.bomIndex === idx);
    let state: ItemState; let label: string; let detail: string | null = null; let got: number | null = null; let on: string | null = null;
    if (who === 'bsc') {
      const tl = (o.transfers ?? []).flatMap(t => t.lines.filter(x => x.idx === idx).map(x => ({ t, x })));
      const isSent = (y: typeof tl[number]) => !!(y.x.sentOn ?? y.t.sentOn); const sent = tl.filter(isSent).reduce((a, y) => a + y.x.sendQty, 0); const lastSent = tl.filter(isSent).slice(-1)[0];
      const rest = tl.find(y => y.x.rest && y.x.sendQty < y.x.bomQty);
      if (rest) detail = `BSC sends ${rest.x.sendQty} ${l.unit}; the rest ${rest.x.bomQty - rest.x.sendQty} ${l.unit} by ${rest.x.rest === 'bsc' ? 'BSC' : rest.x.rest === 'nominated' ? `the factory from ${rest.x.restVendor ?? "BSC's vendor"}` : 'the factory itself'}`;
      const cIn = pfs.filter(f => f.receivedOn); const cGot = cIn.reduce((a, f) => a + (f.metresReceived ?? 0), 0);   // 2 Dec 2026: cloth by colour counts in from the colours
      if (pfs.length && cIn.length === pfs.length) { got = cGot; on = cIn.map(f => f.receivedOn!).sort().slice(-1)[0]; state = got < need ? 'short' : 'received'; label = state === 'short' ? `received short · ${got} of ${need}` : 'at the factory'; }
      else if (m?.receivedOn) { got = m.receivedQty ?? m.requiredQty; on = m.receivedOn; state = got < need ? 'short' : 'received'; label = state === 'short' ? `received short · ${got} of ${need}` : `at the factory`; }
      else if (lastSent) { on = lastSent.x.sentOn ?? lastSent.t.sentOn; state = 'sent'; label = `sent by ${lastSent.x.sentBy ?? lastSent.t.by ?? 'Desai'} · ${sent} ${l.unit}${lastSent.x.shipmentNo ? ` · shipment ${lastSent.x.shipmentNo}` : ''}${lastSent.t.dispatch ? ` · ${lastSent.t.dispatch}` : ''}${lastSent.x.invoiceNo ? ` · invoice ${lastSent.x.invoiceNo}` : ''}`; }   // 2 Dec 2026: who sent it, the shipment and how it went
      else if (allIn) { state = 'received'; label = 'at the factory'; }
      else { state = 'with-desai'; label = tl.length ? `on ${tl[0].t.no} · not sent yet` : 'not sent yet'; }
    } else {
      const fb = factoryBuyOf(o, idx);
      const pIn = pfs.filter(f => f.receivedOn); const pGot = pIn.reduce((a, f) => a + (f.metresReceived ?? 0), 0);
      if (pfs.length && pIn.length) { got = pGot; on = pIn.map(f => f.receivedOn!).sort().slice(-1)[0]; const all = pIn.length === pfs.length;
        state = !all ? 'ordered' : got < need ? 'short' : 'received'; label = !all ? `${pIn.length} of ${pfs.length} colours in · ${got} m` : state === 'short' ? `received short · ${got} of ${need}` : 'at the factory'; }
      else if (fb?.receivedOn) { got = fb.receivedQty ?? need; on = fb.receivedOn; state = got < need ? 'short' : 'received'; label = state === 'short' ? `received short · ${got} of ${need}` : 'at the factory'; }
      else if (fb?.orderedOn) { on = fb.expectedOn; const late = !!fb.expectedOn && new Date(fb.expectedOn) < new Date(TODAY); state = late ? 'late' : 'ordered'; label = `ordered${fb.poNo ? ` · ${fb.poNo}` : ''}${fb.expectedOn ? ` · due ${fmtDate(fb.expectedOn)}` : ''}`; }
      else if (allIn) { state = 'received'; label = 'at the factory'; }
      else { state = 'to-order'; label = ''; }
      if (fb?.note) detail = fb.note;
    }
    const vendor = who === 'factory' ? null : (l.vendor ?? null);
    return { idx, l, who, need, unit: l.unit, state, label, detail, got, on, vendor };
  });
}

/* ── 26 Nov 2026: the factory's compliance — what is still missing before BSC can pay it ── */
export const DEFAULT_TERMS_DAYS = 45;
export const blankCompliance = (): FactoryCompliance => ({ gstin: null, bank: { holder: null, account: null, ifsc: null, bank: null }, msme: { registered: false, udyam: null }, cheque: null, certificates: [], termsDays: DEFAULT_TERMS_DAYS, fabricTerms: null, exceptions: [] });
export function complianceGapsOf(v: Vendor): string[] {
  const c = v.compliance; if (!c) return ['GST', 'bank details', 'cancelled cheque'];
  const out: string[] = [];
  if (!c.gstin) out.push('GST');
  if (!c.bank.account || !c.bank.ifsc) out.push('bank details'); if (!c.cheque) out.push('cancelled cheque');
  if (c.msme.registered && !c.msme.udyam) out.push('Udyam number');
  return out;
}

/* 26 Nov 2026: the PO's payment terms — the 45-day default, or the deviation when there is one */
export const DEFAULT_PO_TERMS = `${45} days from receipt at the warehouse`;
export const termsOf = (d: PoDoc) => ({ base: d.paymentTerms, deviation: d.termsDeviation ?? null, effective: d.termsDeviation?.terms ?? d.paymentTerms,
  line: d.termsDeviation ? `${d.termsDeviation.terms} (deviation from ${d.paymentTerms}: ${d.termsDeviation.why})` : d.paymentTerms });

/* 26 Nov 2026 (discovery): what HOD and finance see before they approve — the direct cost (COGS) per piece, the MRP,
   the intake margin against the category's norm, and the category's rate of sale */
/* margin = (MRP − cost) ÷ MRP; the norm is 60%, an example from the call, still to be confirmed per category */
export const MARGIN_NORM: Record<string, number> = { 'RTW CMT shirts': 0.6, 'RTW FOB shirts': 0.6, 'Bottoms / Knitwear / Jackets': 0.6 };
export function approvalCommercialsOf(o: ProductionOrder) {
  const dc = directCostOf(o); const mrp = o.enigmaProduct?.mrp ?? dc.mrpBy ?? null; const cost = Math.round(dc.total);
  const margin = mrp ? (mrp - cost) / mrp : null; const norm = MARGIN_NORM[o.category] ?? 0.6;
  return { cost, costFrom: dc.fobFrom, lines: dc.lines.filter(l => l.amount), mrp, mrpInEnigma: !!o.enigmaProduct, margin, norm, gap: margin != null ? margin - norm : null, ros: o.rateOfSale ?? null };
}

/* 26 Nov 2026: who gets the invoice when Desai sends a material: the factory, its merchandiser, production and finance */
export const materialMailTo = (db: Db, o: ProductionOrder) => [vendorMail(db.vendors.find(x => x.id === o.vendorId)), merch(db, o), 'nitin@bombayshirts.example', 'finance@bombayshirts.example'];
export const nextSupplyInvoiceNo = (db: Db) => `BSC/INV/${String(4100 + db.orders.reduce((a, x) => a + (x.poInvoices ?? []).filter(i => i.lines).length, 0) + 1)}`;
/* 2 Dec 2026: one mail for the lines Desai sends together: one shipment, one invoice; he can edit it before it goes */
export function materialBatchMailOf(db: Db, o: ProductionOrder, lines: { item: string; unit: string; qty: number; rate: number; tn: string }[], shipmentNo: string, dispatch: string | null, invoiceNo: string): Mail {
  const f = db.vendors.find(x => x.id === o.vendorId); const [fac, ...cc] = materialMailTo(db, o);
  const total = lines.reduce((a, x) => a + Math.round(x.qty * x.rate), 0); const tns = [...new Set(lines.map(x => x.tn))];
  return { to: [fac], cc: [...cc, 'desai@bombayshirts.example'],
    subject: `Material sent · ${o.poNo ?? o.styleName} · ${lines.length} item${lines.length === 1 ? '' : 's'} · invoice ${invoiceNo}`,
    body: tidy(`Dear ${f?.name ?? 'team'},\n\nBSC has sent the following against ${o.poNo ?? 'the PO'} (${o.styleName}):\n\n${lines.map((x, i) => `${i + 1}. ${x.item}: ${x.qty.toLocaleString('en-IN')} ${x.unit}`).join('\n')}\n\nShipment no.: ${shipmentNo || '-'}${dispatch ? `\nDispatch: ${dispatch}` : ''}\nTransfer note: ${tns.join(', ')}\n\nInvoice ${invoiceNo} for ${money(total)} is attached.\n\nPlease count it in on arrival and log the received quantity on PLM against the PO. Report any shortage or damage within 48 hours.${SIGN}`),
    attachments: [`${invoiceNo.replace(/\//g, '-')}.pdf`, ...tns.map(t => `${t.replace(/\//g, '-')}.pdf`)] };
}
/* 2 Dec 2026: the mail that goes when Desai marks one material sent — the invoice for what went, with the shipment number */
export function materialInvoiceMailOf(db: Db, o: ProductionOrder, t: TransferNote, l: TransferNote['lines'][number]): Mail {
  const f = db.vendors.find(x => x.id === o.vendorId); const [fac, ...cc] = materialMailTo(db, o);
  const qty = l.sendQty ?? l.bomQty; const amt = Math.round(qty * l.rate); const no = l.invoiceNo ?? t.invoiceNo ?? 'BSC/INV/—';
  const when = l.sentOn ?? t.sentOn; const on = when ? new Date(when).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '';
  return { to: [fac], cc: [...cc, 'desai@bombayshirts.example'],
    subject: `Material sent · ${l.item} · ${o.poNo ?? o.styleName} · invoice ${no}`,
    body: tidy(`Dear ${f?.name ?? 'team'},\n\nBSC has sent the following against ${o.poNo ?? 'the PO'} (${o.styleName}):\n\n${l.item}: ${qty.toLocaleString('en-IN')} ${l.unit}\nSent on: ${on}\nShipment no.: ${l.shipmentNo ?? '-'}${t.dispatch ? `\nDispatch: ${t.dispatch}` : ''}\nTransfer note: ${t.no}\n\nInvoice ${no} for ${money(amt)} (${qty.toLocaleString('en-IN')} ${l.unit} at ${money(l.rate)}) is attached.\n\nPlease count it in on arrival and log the received quantity on PLM against the PO. Report any shortage or damage within 48 hours.${SIGN}`),
    attachments: [`${no.replace(/\//g, '-')}.pdf`, `${t.no.replace(/\//g, '-')}.pdf`] };
}
/* what is still to be sent, sent, or no longer to be sent (a revised PO) */
/* 26 Nov 2026 (user: "Desai should see the date passed, otherwise he will forget sending"): when each material must leave BSC.
   Cloth by the TNA's Fabric ETA, trims and packaging by its Trims ETA (the revised date if it moved); with neither on the plan,
   seven days after the PO. late = days past that date while it is still not sent. */
export function sendByOf(o: ProductionOrder, kind: string | null | undefined): { on: string | null; from: string; late: number; dueIn: number | null } {
  const key = kind === 'fabric' ? 'Fabric ETA' : 'Trims ETA';
  const m = o.milestones.find(x => x.key === key && !x.skipped);
  const on = m ? (m.revised ?? m.plan) : o.poDate ? iso(addDays(o.poDate, 7)) : null;
  const from = m ? `the TNA's ${key}` : '7 days after the PO';
  const d = on ? daysAgo(on) : null;
  return { on, from, late: d != null && d > 0 ? d : 0, dueIn: d != null ? -d : null };
}
export function sendListOf(o: ProductionOrder) {
  const rows = transfersOf(o).flatMap(t => t.lines.map(l => ({ t, l })));
  return { rows, toSend: rows.filter(x => !x.l.sentOn && !x.l.dropped && !x.t.sentOn), sent: rows.filter(x => x.l.sentOn || (x.t.sentOn && !x.l.dropped && x.l.sendQty > 0)), dropped: rows.filter(x => x.l.dropped) };
}
