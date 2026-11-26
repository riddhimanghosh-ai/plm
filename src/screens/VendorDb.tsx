/* The two databases behind the recommendations (15 Nov 2026):
   - Factory database: factory, location, region, the categories it specialises in, merchandiser, contact —
     the counter-sourcing step recommends factories from it by category;
   - Cloth vendor database: vendor, location, what it supplies (oxford, poplin, linen, buttons…), lead time, MOQ, contact —
     sourcing's vendor picker puts the vendors that supply the requirement's cloth first. */
import { useState } from 'react';
import { useApp } from '../store';
import type { FactoryCompliance, GarmentCategory, Vendor, VendorKind } from '../domain/types';
import { blankCompliance, complianceGapsOf, DEFAULT_TERMS_DAYS } from '../domain/rtwPack';
import { GARMENT_CATEGORIES, merchandiserOf } from '../domain/reference';
import { Page, Card, Pill, Button, Field, Input, Select, Drawer, Empty, MultiFilter, passes } from '../ui';

type Kind = 'factory' | 'cloth';
type Form = { name: string; kind: VendorKind; location: string; region: string; email: string; leadDays: string; moq: string; specialising: GarmentCategory[]; supplies: string; c: FactoryCompliance };
const blank = (k: Kind): Form => ({ name: '', kind: k === 'factory' ? 'CMT factory' : 'Domestic mill', location: '', region: 'West', email: '', leadDays: k === 'factory' ? '35' : '10', moq: k === 'factory' ? '150' : '100', specialising: [], supplies: '', c: blankCompliance() });
const REGIONS = ['West', 'South', 'North', 'East', 'International'];

export function VendorDb({ kind, bare }: { kind: Kind; bare?: boolean }) {
  const { db, saveDbVendor, role } = useApp();
  const canEdit = role === 'owner' || (kind === 'factory' ? role === 'production' : role === 'sourcing');
  const all = db.vendors.filter(v => kind === 'factory' ? (v.kind === 'CMT factory' || v.kind === 'MTM factory') : (v.kind.endsWith('mill') || v.kind === 'Trims'));
  const [q, setQ] = useState(''); const [regions, setRegions] = useState<string[]>([]); const [tags, setTags] = useState<string[]>([]);
  const tagOf = (v: Vendor) => kind === 'factory' ? (v.specialising ?? []) as string[] : (v.supplies ?? []);
  const allTags = [...new Set(all.flatMap(tagOf))].sort();
  const rows = all.filter(v => passes(regions, v.region)).filter(v => tags.length === 0 || tagOf(v).some(t => tags.includes(t)))
    .filter(v => !q.trim() || `${v.name} ${v.location} ${tagOf(v).join(' ')}`.toLowerCase().includes(q.trim().toLowerCase())).sort((a, b) => a.name.localeCompare(b.name));
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const [f, setF] = useState<Form>(blank(kind));
  const open = (v: Vendor | null) => { setEditing(v ? v.id : 'new'); setF(v ? { name: v.name, kind: v.kind, location: v.location, region: v.region, email: v.email ?? '', leadDays: String(v.leadDays), moq: String(v.moq), specialising: v.specialising ?? [], supplies: (v.supplies ?? []).join(', '), c: JSON.parse(JSON.stringify(v.compliance ?? blankCompliance())) } : blank(kind)); };
  const save = () => { saveDbVendor(editing === 'new' ? null : editing, { name: f.name.trim(), kind: f.kind, location: f.location.trim(), region: f.region, email: f.email.trim() || null, leadDays: Number(f.leadDays) || 0, moq: Number(f.moq) || 0, ...(kind === 'factory' ? { specialising: f.specialising, compliance: f.c } : { supplies: f.supplies.split(/[,;]/).map(x => x.trim()).filter(Boolean) }) }); setEditing(null); };
  const faint = { color: 'var(--ink-faint)' } as const;
  const body = <>
    <Card className="mb-3"><div className="px-3 py-2.5 flex items-end gap-3 flex-wrap">
      <MultiFilter label="Region" value={regions} onChange={setRegions} options={[{ id: 'all', label: 'Every region' }, ...REGIONS.filter(r => all.some(v => v.region === r)).map(r => ({ id: r, label: r, count: all.filter(v => v.region === r).length }))]} />
      <MultiFilter label={kind === 'factory' ? 'Specialises in' : 'Supplies'} value={tags} onChange={setTags} width={240} options={[{ id: 'all', label: 'Anything' }, ...allTags.map(t => ({ id: t, label: t, count: all.filter(v => tagOf(v).includes(t)).length }))]} />
      <Input value={q} onChange={e => setQ(e.target.value)} placeholder={kind === 'factory' ? 'factory or city' : 'vendor, city or cloth'} style={{ width: 220 }} />
      {canEdit && <span className="ml-auto"><Button variant="primary" onClick={() => open(null)}>+ Add {kind === 'factory' ? 'a factory' : 'a vendor'}</Button></span>}
    </div></Card>
    {rows.length === 0 ? <Card><Empty title="Nothing matches." body="" /></Card> : <Card><table className="t">
      <thead><tr><th>{kind === 'factory' ? 'Factory' : 'Vendor'}</th><th>Location</th><th>{kind === 'factory' ? 'Specialises in' : 'Supplies'}</th>{kind === 'factory' ? <th>Merchandiser</th> : <th>Type</th>}<th className="num">Lead · days</th><th className="num">MOQ</th><th>Contact</th>{kind === 'factory' && <th className="num">On time</th>}{kind === 'factory' && <th>Compliance · terms</th>}</tr></thead>
      <tbody>{rows.map(v => <tr key={v.id} className={canEdit ? 'row' : undefined} onClick={canEdit ? () => open(v) : undefined}>
        <td className="font-medium">{v.name}</td>
        <td className="text-[12.5px]">{v.location}<div className="text-[11px]" style={faint}>{v.region}</div></td>
        <td style={{ whiteSpace: 'normal', maxWidth: 320 }}>{tagOf(v).length ? <span className="flex gap-1 flex-wrap">{tagOf(v).map(t => <span key={t} className="pill" style={{ fontSize: 11 }}>{t}</span>)}</span> : <span style={faint}>—</span>}</td>
        {kind === 'factory' ? <td className="text-[12.5px]">{merchandiserOf(v.id) ?? <span style={faint}>—</span>}</td> : <td><Pill tone={v.kind === 'Trims' ? 'info' : v.kind === 'International mill' ? 'warn' : 'neutral'}>{v.kind === 'Trims' ? 'trims' : v.kind === 'International mill' ? 'international' : 'domestic'}</Pill></td>}
        <td className="num">{v.leadDays}</td><td className="num">{v.moq}</td>
        <td className="text-[12px]" style={faint}>{v.email ?? '—'}</td>
        {kind === 'factory' && <td className="num">{Math.round(v.onTimeRate * 100)}%</td>}
        {kind === 'factory' && (() => { const gaps = complianceGapsOf(v); const c = v.compliance; return <td className="text-[12px]" style={{ whiteSpace: 'normal', minWidth: 170 }}>{gaps.length ? <Pill tone="risk">missing {gaps.join(', ')}</Pill> : <Pill tone="good">complete</Pill>}
          <div className="pt-0.5" style={faint}>{c?.termsDays ?? DEFAULT_TERMS_DAYS} days{c?.msme.registered ? ' · MSME' : ''}{c?.exceptions.length ? ` · ${c.exceptions.length} exception` : ''}</div></td>; })()}
      </tr>)}</tbody>
    </table></Card>}
    <Drawer open={!!editing} onClose={() => setEditing(null)} title={editing === 'new' ? `New ${kind === 'factory' ? 'factory' : 'vendor'}` : f.name}>
      {editing && <Card><div className="p-4 grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
        <Field label="Name"><Input value={f.name} onChange={e => setF(x => ({ ...x, name: e.target.value }))} /></Field>
        {kind === 'cloth' && <Field label="Type"><Select value={f.kind} onChange={v => setF(x => ({ ...x, kind: v as VendorKind }))} options={[{ value: 'Domestic mill', label: 'Domestic mill' }, { value: 'International mill', label: 'International mill' }, { value: 'Trims', label: 'Trims' }]} /></Field>}
        <Field label="Location (city)"><Input value={f.location} onChange={e => setF(x => ({ ...x, location: e.target.value }))} /></Field>
        <Field label="Region"><Select value={f.region} onChange={v => setF(x => ({ ...x, region: v }))} options={REGIONS.map(r => ({ value: r, label: r }))} /></Field>
        <Field label="Contact e-mail"><Input value={f.email} onChange={e => setF(x => ({ ...x, email: e.target.value }))} placeholder={kind === 'factory' ? 'orders@factory.in' : 'sales@mill.in'} /></Field>
        <Field label="Lead time (days)"><Input type="number" value={f.leadDays} onChange={e => setF(x => ({ ...x, leadDays: e.target.value }))} /></Field>
        <Field label="MOQ"><Input type="number" value={f.moq} onChange={e => setF(x => ({ ...x, moq: e.target.value }))} /></Field>
        <div style={{ gridColumn: '1 / -1' }}>{kind === 'factory'
          ? <Field label="Specialises in"><div className="flex gap-1.5 flex-wrap pt-1">{GARMENT_CATEGORIES.map(c => { const on = f.specialising.includes(c); return <button key={c} type="button" className={`dest-opt${on ? ' on' : ''}`} style={{ padding: '6px 12px', fontSize: 12.5 }} onClick={() => setF(x => ({ ...x, specialising: on ? x.specialising.filter(y => y !== c) : [...x.specialising, c] }))}><span className="dest-dot" />{c}</button>; })}</div></Field>
          : <Field label="Supplies" hint="comma-separated: the cloths or trims this vendor is known for"><Input value={f.supplies} onChange={e => setF(x => ({ ...x, supplies: e.target.value }))} placeholder="oxford, poplin, twill" /></Field>}</div>
        {kind === 'factory' && <ComplianceForm c={f.c} set={c => setF(x => ({ ...x, c }))} />}
        <div className="flex gap-2" style={{ gridColumn: '1 / -1' }}><Button variant="primary" disabled={!f.name.trim() || !f.location.trim()} onClick={save}>Save</Button><Button variant="ghost" onClick={() => setEditing(null)}>Cancel</Button></div>
      </div></Card>}
    </Drawer>
  </>;
  if (bare) return body;
  return <Page title={kind === 'factory' ? 'Factory database' : 'Cloth vendor database'} lede={kind === 'factory' ? 'Every factory with where it is and what it specialises in; counter sourcing recommends from here by category.' : 'Every cloth and trim vendor with what it supplies; the vendor picker on a requirement puts the ones that supply that cloth first.'}>{body}</Page>;
}

/* 26 Nov 2026 (discovery): what BSC holds on every factory — GST, HSN, bank, MSME, the cancelled cheque, certificates —
   and its payment terms: 45 days by default, the fabric-supplier terms as discussed, and any exception agreed offline */
const fileBtn = (label: string, on: (name: string) => void, multiple = false) => <label className="file-btn"><input type="file" multiple={multiple} accept=".pdf,.jpg,.jpeg,.png" onChange={e => Array.from(e.target.files ?? []).forEach(x => on(x.name))} />{label}</label>;
function ComplianceForm({ c, set }: { c: FactoryCompliance; set: (c: FactoryCompliance) => void }) {
  const [ex, setEx] = useState(''); const [exBy, setExBy] = useState('');
  const gaps = complianceGapsOf({ compliance: c } as Vendor);
  const faint = { color: 'var(--ink-faint)' } as const;
  const red = (v: unknown) => v ? undefined : { borderColor: 'var(--risk)' };
  return <div style={{ gridColumn: '1 / -1' }} className="pt-2">
    <div className="flex items-center gap-2 pb-2" style={{ borderTop: '1px solid var(--line-soft)', paddingTop: 12 }}><h3>Compliance and payment</h3>{gaps.length ? <Pill tone="risk">missing {gaps.join(', ')}</Pill> : <Pill tone="good">complete</Pill>}</div>
    <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
      <Field label="GST number (GSTIN)"><Input value={c.gstin ?? ''} onChange={e => set({ ...c, gstin: e.target.value || null })} placeholder="27ABCDE1234F1Z5" style={red(c.gstin)} /></Field>
      <Field label="HSN codes" hint="comma-separated, as on its invoices"><Input value={c.hsn.join(', ')} onChange={e => set({ ...c, hsn: e.target.value.split(/[,;\s]+/).map(x => x.trim()).filter(Boolean) })} placeholder="6205, 6203" style={red(c.hsn.length)} /></Field>
      <Field label="MSME"><Select value={c.msme.registered ? 'yes' : 'no'} onChange={v => set({ ...c, msme: { ...c.msme, registered: v === 'yes' } })} options={[{ value: 'yes', label: 'Registered' }, { value: 'no', label: 'Not registered' }]} /></Field>
      {c.msme.registered && <Field label="Udyam number"><Input value={c.msme.udyam ?? ''} onChange={e => set({ ...c, msme: { ...c.msme, udyam: e.target.value || null } })} placeholder="UDYAM-MH-19-0012345" style={red(c.msme.udyam)} /></Field>}
    </div>
    <div className="cap">Bank details</div>
    <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
      <Field label="Account holder"><Input value={c.bank.holder ?? ''} onChange={e => set({ ...c, bank: { ...c.bank, holder: e.target.value || null } })} /></Field>
      <Field label="Account number"><Input value={c.bank.account ?? ''} onChange={e => set({ ...c, bank: { ...c.bank, account: e.target.value || null } })} style={red(c.bank.account)} /></Field>
      <Field label="IFSC"><Input value={c.bank.ifsc ?? ''} onChange={e => set({ ...c, bank: { ...c.bank, ifsc: e.target.value.toUpperCase() || null } })} style={red(c.bank.ifsc)} /></Field>
      <Field label="Bank"><Input value={c.bank.bank ?? ''} onChange={e => set({ ...c, bank: { ...c.bank, bank: e.target.value || null } })} /></Field>
    </div>
    <div className="cap">Documents</div>
    <div className="flex gap-6 flex-wrap text-[13px]">
      <div><div className="pb-1" style={c.cheque ? faint : { color: 'var(--risk)' }}>Cancelled cheque{c.cheque ? '' : ' · to upload'}</div><div className="flex gap-2 items-center">{fileBtn(c.cheque ? 'Replace' : 'Upload', n => set({ ...c, cheque: n }))}{c.cheque && <span className="att-chip"><span aria-hidden>📎</span>{c.cheque}</span>}</div></div>
      <div><div className="pb-1" style={faint}>Certificates</div><div className="flex gap-2 items-center flex-wrap">{fileBtn('Add', n => set({ ...c, certificates: [...c.certificates, n] }), true)}{c.certificates.map(x => <span key={x} className="att-chip"><span aria-hidden>📎</span>{x}<button type="button" className="vlink ml-1" onClick={() => set({ ...c, certificates: c.certificates.filter(y => y !== x) })}>×</button></span>)}{!c.certificates.length && <span style={faint}>none yet</span>}</div></div>
    </div>
    <div className="cap">Payment terms</div>
    <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
      <Field label="Default terms" hint={`${DEFAULT_TERMS_DAYS} days from receipt at the warehouse; a PO can carry a deviation`}><div className="text-[13px] py-2 font-semibold">{c.termsDays} days from receipt</div></Field>
      <div style={{ gridColumn: 'span 2' }}><Field label="Fabric-supplier terms" hint="the terms discussed for fabric supplied to this factory"><Input value={c.fabricTerms ?? ''} onChange={e => set({ ...c, fabricTerms: e.target.value || null })} placeholder="e.g. fabric from BSC's vendor: the vendor's own terms, 30 days" /></Field></div>
    </div>
    <div className="pt-2 text-[13px]"><span style={faint}>Exceptions, agreed offline</span>
      {c.exceptions.map((x, k) => <div key={k} className="pt-1">· {x.note} <span style={faint}>· {x.by} · {new Date(x.on).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}</span> <button type="button" className="vlink text-[12px]" onClick={() => set({ ...c, exceptions: c.exceptions.filter((_, i) => i !== k) })}>remove</button></div>)}
      <div className="flex gap-2 items-end pt-1 flex-wrap"><div style={{ flex: '1 1 260px' }}><Input value={ex} onChange={e => setEx(e.target.value)} placeholder="what was agreed, e.g. 30 days for the first two POs" /></div><div style={{ width: 160 }}><Input value={exBy} onChange={e => setExBy(e.target.value)} placeholder="agreed by" /></div>
        <Button size="sm" disabled={!ex.trim() || !exBy.trim()} onClick={() => { set({ ...c, exceptions: [...c.exceptions, { note: ex.trim(), by: exBy.trim(), on: new Date().toISOString() }] }); setEx(''); setExBy(''); }}>Note the exception</Button></div></div>
  </div>;
}
