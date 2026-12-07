/* Material transfers (19 Nov 2026, second call): no invoice straight off the BOM. When the PO is raised, PLM writes a
   transfer note for the BOM lines BSC sends and it lands with Desai. He checks what he can actually send: the BOM says
   50 m, he has 25, so he types 25 and says what happens to the rest (the factory sources it, or it goes back to
   sourcing). The BOM follows. On Send, PLM makes the invoice for what went and mails it to the factory with the
   transfer note, the rest noted in the same mail. */
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useApp } from '../store';
import type { ProductionOrder, TransferNote, SuppliedBy, PoInvoice } from '../domain/types';
import { invoicePdfOf, mailFileOf, transferNotePdfOf } from '../domain/invoicePdf';
import { fmtDate, fmtMoney, daysAgo } from '../domain/engines';
import { transfersOf, transferOpenOf, untransferredOf, supplyLinesOf, supplyInvoicesOf, transferMailOf, sendListOf, sendByOf, materialMailTo, materialInvoiceMailOf, materialBatchMailOf, nextSupplyInvoiceNo } from '../domain/rtwPack';
import { MailCard } from './RtwChain';
import { MailPreviewButton } from './MailPreview';
import { prefOf, Page, Card, Pill, Drawer, Empty, Stats, Input, Button, Section, Select, Seg, MultiFilter, passes } from '../ui';
import { RtwRequirement } from './RtwRequirement';

const faint = { color: 'var(--ink-faint)' } as const; const soft = { color: 'var(--ink-soft)' } as const;
const r2 = (n: number) => Math.round(n * 100) / 100;

/* one line wherever the BOM's material matters: whether Desai has confirmed it on the PO draft, and the invoice in the PO mail */
export function TransferStatus({ o }: { o: ProductionOrder }) {
  const sc = o.stockCheck; const inv = supplyInvoicesOf(o)[0] ?? null;
  if (!supplyLinesOf(o).length && !sc) return <span className="text-[12.5px]" style={faint}>nothing on this style is sent by BSC, so no invoice</span>;
  return <span className="text-[12.5px] flex gap-2 flex-wrap items-center">
    {!sc ? <span style={faint}>Desai confirms these lines when the PO is drafted; after the PO he sends each one, and its invoice goes then</span>
      : sc.checkedOn ? <Pill tone="good">confirmed by {sc.by ?? 'Desai'} {fmtDate(sc.checkedOn)}</Pill>
      : <><Pill tone="warn">with Desai to confirm · the approvers wait</Pill><a className="vlink" href={`#/transfers?open=${o.id}`}>open on Desai's screen →</a></>}
    {inv ? <span>{supplyInvoicesOf(o).length} invoice{supplyInvoicesOf(o).length === 1 ? '' : 's'} so far · {fmtMoney(supplyInvoicesOf(o).reduce((a, x) => a + x.amount, 0))}</span> : o.poNo ? <span style={faint}>each material's invoice is mailed when Desai sends it</span> : null}
  </span>;
}

/* Desai's form: what the BOM says, what he sends and from which vendor, and who supplies the rest. He changes the BOM himself. */
const REST: { value: SuppliedBy; label: string }[] = [{ value: 'bsc', label: 'BSC buys it, sends later' }, { value: 'nominated', label: 'Factory buys from a vendor' }, { value: 'factory', label: 'Factory sources it' }];
export function TransferForm({ o, t, can, onSent, check }: { o: ProductionOrder; t: TransferNote; can: boolean; onSent?: () => void; check?: boolean }) {
  const { db, sendTransfer, confirmStockCheck } = useApp();
  const v0 = (l: TransferNote['lines'][number]) => l.vendor ?? o.bom[l.idx]?.vendor ?? (db.vendors.find(v => v.id === (o.bom[l.idx]?.kind === 'fabric' ? o.pack?.fabric.vendorId : o.pack?.fabric.trimVendorId))?.name ?? '');
  const [rows, setRows] = useState(() => t.lines.map(l => ({ idx: l.idx, send: String(l.sendQty), vendor0: v0(l), vendor: v0(l), rest: (l.rest ?? 'bsc') as SuppliedBy, restVendor: l.restVendor ?? '', restRate: l.restRate != null ? String(l.restRate) : '', remark: l.remark ?? '' })));
  const vendorNames = db.vendors.filter(v => v.kind.endsWith('mill') || v.kind === 'Trims').map(v => v.name);
  const [dispatch, setDispatch] = useState(t.dispatch ?? '');
  const [preview, setPreview] = useState(false);
  const sent = !!t.sentOn;
  const val = (k: number) => { const n = Number(rows[k].send); return Number.isFinite(n) ? Math.max(0, Math.min(t.lines[k].bomQty, n)) : 0; };
  const total = t.lines.reduce((a, l, k) => a + Math.round((sent ? l.sendQty : val(k)) * l.rate), 0);
  const shorts = t.lines.filter((l, k) => (sent ? l.sendQty : val(k)) < l.bomQty).length;
  const draft: TransferNote = { ...t, dispatch: dispatch || null, invoiceNo: t.invoiceNo ?? 'BSC/INV/…', lines: t.lines.map((l, k) => ({ ...l, sendQty: val(k), rest: val(k) < l.bomQty ? rows[k].rest : null, restVendor: rows[k].restVendor || null, restRate: rows[k].restRate === '' ? null : Number(rows[k].restRate) })) };
  const mail = transferMailOf(db, o, sent ? t : draft);
  const set = (k: number, p: Partial<typeof rows[number]>) => setRows(rs => rs.map((r, i) => i === k ? { ...r, ...p } : r));
  return <div>
    <div className="tn-wrap"><table className="t compact tn-t">
      <thead><tr><th>Item</th><th className="num">BOM says</th><th className="num">{check ? 'BSC has' : 'Sending'}</th><th>From vendor</th><th>The rest · who supplies it</th><th className="num">{check ? 'Value' : 'On the invoice'}</th></tr></thead>
      <tbody>{t.lines.map((l, k) => { const line = o.bom[l.idx]; const q = sent ? l.sendQty : val(k); const short = q < l.bomQty;
        return <tr key={l.idx} className={short ? 'tn-short' : undefined}>
          <td><div className="font-medium">{l.item}</div><div className="text-[11px]" style={faint}>{line?.kind ?? ''}</div></td>
          <td className="num">{l.bomQty} {l.unit}</td>
          <td className="num">{!sent && can ? <span className="flex items-center gap-1 justify-end"><input className="input tn-in" type="number" min={0} max={l.bomQty} value={rows[k].send} onChange={e => set(k, { send: e.target.value })} /><span style={faint}>{l.unit}</span></span> : <b>{l.sendQty} {l.unit}</b>}</td>
          <td>{!sent && can ? <Input list="tn-vendors" value={rows[k].vendor} onChange={e => set(k, { vendor: e.target.value })} placeholder="vendor" style={{ width: 128 }} /> : <span className="text-[12px]">{l.vendor ?? line?.vendor ?? (rows[k].vendor0 || '—')}</span>}</td>
          <td>{!short ? <span style={faint}>—</span> : !sent && can ? <div className="tn-rest"><span className="text-[11.5px]" style={{ color: 'var(--warn)' }}>{r2(l.bomQty - q)} {l.unit}</span>
              <Select style={{ width: 196 }} value={rows[k].rest} onChange={v => set(k, { rest: v as SuppliedBy })} options={REST} />
              {rows[k].rest !== 'factory' && <span className="flex gap-1"><Input list="tn-vendors" value={rows[k].restVendor} onChange={e => set(k, { restVendor: e.target.value })} placeholder="vendor" style={{ width: 130 }} /><Input type="number" value={rows[k].restRate} onChange={e => set(k, { restRate: e.target.value })} placeholder={`₹ ${l.rate}`} style={{ width: 64 }} /></span>}<Input value={rows[k].remark} onChange={e => set(k, { remark: e.target.value })} placeholder="why short" style={{ width: 198 }} /></div>
            : <span className="text-[12px]">{r2(l.bomQty - q)} {l.unit} · {REST.find(x => x.value === l.rest)?.label ?? '—'}{l.restVendor ? ` · ${l.restVendor}` : ''}{l.restRate ? ` @ ₹${l.restRate}` : ''}{l.remark ? <span className="block" style={soft}>{l.remark}</span> : null}</span>}</td>
          <td className="num">{fmtMoney(Math.round(q * l.rate))}<div className="text-[11px]" style={faint}>@ {fmtMoney(l.rate)}</div></td>
        </tr>; })}</tbody>
      <tfoot><tr><td colSpan={4}>{shorts ? <span style={{ color: 'var(--warn)' }}>{shorts} line{shorts === 1 ? '' : 's'} short · your changes go onto the BOM on {check ? 'confirm' : 'send'}</span> : `Everything on the BOM · a changed vendor goes onto the BOM on ${check ? 'confirm' : 'send'}`}</td><td className="num" style={faint}>{check ? 'value' : 'invoice'}</td><td className="num"><b>{fmtMoney(total)}</b></td></tr></tfoot>
    </table><datalist id="tn-vendors">{vendorNames.map(n => <option key={n} value={n} />)}</datalist></div>
    {check ? (!sent ? <div className="flex items-center gap-2 flex-wrap pt-3">
      {can ? <Button variant="primary" onClick={() => { const input = rows.map((r, k) => ({ idx: r.idx, sendQty: val(k), vendor: r.vendor.trim() && r.vendor.trim() !== r.vendor0 ? r.vendor.trim() : null, rest: val(k) < t.lines[k].bomQty ? r.rest : null, restVendor: r.rest !== 'factory' ? (r.restVendor.trim() || null) : null, restRate: r.restRate === '' ? null : Number(r.restRate), remark: r.remark.trim() || null })); confirmStockCheck(o.id, input); onSent?.(); }}>Confirm · send on to the approvers →</Button> : <span className="text-[12px]" style={faint}>Desai confirms it</span>}
      <span className="text-[12px]" style={faint}>Then it goes to the approvers. After the PO, you send each material from your list; its invoice is mailed then.</span>
    </div> : <div className="text-[12.5px] pt-2" style={{ color: 'var(--good)' }}>Confirmed {fmtDate(t.sentOn!)} by {t.by}. The BOM shows what BSC supplies and who supplies the rest; the PO went on to the approvers.</div>)
    : !sent ? <div className="flex items-end gap-2 flex-wrap pt-3">
      {can && <div style={{ flex: '1 1 260px' }}><div className="cap" style={{ margin: '0 0 4px' }}>Dispatch · how it goes</div><Input value={dispatch} onChange={e => setDispatch(e.target.value)} placeholder="by road · BSC tempo · LR 4471" /></div>}
      <Button variant="ghost" onClick={() => setPreview(v => !v)}>{preview ? 'Hide the mail' : 'See the mail'}</Button>
      {can ? <Button variant="primary" onClick={() => { sendTransfer(o.id, t.id, rows.map((r, k) => ({ idx: r.idx, sendQty: val(k), vendor: r.vendor.trim() && r.vendor.trim() !== r.vendor0 ? r.vendor.trim() : null, rest: val(k) < t.lines[k].bomQty ? r.rest : null, restVendor: r.rest !== 'factory' ? (r.restVendor.trim() || null) : null, restRate: r.restRate === '' ? null : Number(r.restRate), remark: r.remark.trim() || null })), dispatch.trim() || null); onSent?.(); }}>Send · make the invoice and mail it →</Button>
        : <span className="text-[12px]" style={faint}>Desai sends it</span>}
    </div> : <div className="text-[12.5px] pt-2" style={{ color: 'var(--good)' }}>Sent {fmtDate(t.sentOn!)} by {t.by}{t.dispatch ? ` · ${t.dispatch}` : ''}. {t.invoiceNo ? `Invoice ${t.invoiceNo} made for what went and mailed to the factory with the note.` : ''} <button type="button" className="vlink" onClick={() => setPreview(v => !v)}>{preview ? 'hide the mail' : 'see the mail'}</button></div>}
    {preview && <div className="mail-card mt-2"><div className="text-[12px]"><b>To</b> {mail.to.join(', ')} · <b>Cc</b> {mail.cc.join(', ')}</div><div className="text-[12.5px] font-medium pt-1">{mail.subject}</div><pre className="text-[12px] pt-1" style={{ whiteSpace: 'pre-wrap', fontFamily: 'inherit', margin: 0 }}>{mail.body}</pre><div className="text-[11.5px] pt-1" style={faint}>Attached: {mail.attachments.join(' · ')}</div></div>}
  </div>;
}

/* during counter sourcing: Desai checks BSC's stock against the BOM before the PO */
export function StockCheckSection({ o }: { o: ProductionOrder }) {
  const { role } = useApp(); const can = role === 'materials' || role === 'owner'; const sc = o.stockCheck;
  if (!sc) return null;
  const t: TransferNote = { id: 'check', no: 'Stock check', on: sc.on, lines: sc.lines, sentOn: sc.checkedOn, by: sc.by, invoiceNo: null, mail: null, dispatch: null };
  return <Section title="Desai · the BOM lines BSC supplies, on this PO draft" collapsible={false} right={<span className="flex gap-2 items-center"><span className="pill role-materials">Desai</span>{sc.checkedOn ? <Pill tone="good">confirmed {fmtDate(sc.checkedOn)}</Pill> : <Pill tone="warn">with Desai · the approvers wait</Pill>}</span>}>
    <div className="text-[12.5px] pb-2" style={soft}>The PO draft came to Desai first, {fmtDate(sc.on)}, for the pcs on the PO. He confirms what BSC has, the vendor on each line, and who supplies any shortfall; the BOM follows. Then it goes to the approvers. Once the PO is raised, each material goes on his list to send, and its invoice is mailed when he sends it.</div>
    <TransferForm key={sc.checkedOn ?? 'open'} o={o} t={t} can={can} check />
  </Section>;
}

/* on the record (the cloth step): the notes on this PO */
export function TransferSection({ o }: { o: ProductionOrder }) {
  const { role, newTransfer } = useApp(); const can = role === 'materials' || role === 'owner';
  const ts = transfersOf(o); const extra = untransferredOf(o).filter(x => o.poNo && ts.length > 0);
  if (!ts.length && !extra.length) return null;
  return <Section title="Material BSC sends" collapsible={false} right={<span className="flex gap-2 items-center"><span className="pill role-materials">Desai</span>{(() => { const sl = sendListOf(o); return sl.toSend.length ? <Pill tone="warn">{sl.toSend.length} to send</Pill> : <Pill tone="good">all sent</Pill>; })()}</span>}>
    <MaterialSendList o={o} can={can} />
    {extra.length > 0 && <div className="text-[12.5px] pt-1 flex gap-2 items-center flex-wrap"><span>{extra.length} line{extra.length === 1 ? '' : 's'} BSC still has to send: {extra.map(x => x.l.item).join(', ')}</span>{can && <Button size="sm" variant="primary" onClick={() => newTransfer(o.id)}>Write a transfer note for {extra.length === 1 ? 'it' : 'them'}</Button>}</div>}
  </Section>;
}

/* Desai's screen (20 Nov 2026): he comes in once, on the PO draft, before the approvers */
export function Transfers() {
  const { db, role } = useApp();
  const [params, setParams] = useSearchParams();
  const set = (k: string, v: string | null) => { const n = new URLSearchParams(params); v ? n.set(k, v) : n.delete(k); setParams(n, { replace: true }); };
  const view = (params.get('view') ?? prefOf('transfers.view') ?? 'check') as 'check' | 'send' | 'done' | 'rest';
  const [q, setQ] = useState('');
  const nameOf = (id: string | null) => db.vendors.find(v => v.id === id)?.name ?? '—';
  const factoryOf = (o: ProductionOrder) => o.poApproval?.vendorId ?? o.vendorId;
  const open = db.orders.filter(o => o.stockCheck && !o.stockCheck.checkedOn && o.status !== 'Cancelled').sort((a, b) => a.stockCheck!.on.localeCompare(b.stockCheck!.on));
  const done = db.orders.filter(o => o.stockCheck?.checkedOn).sort((a, b) => b.stockCheck!.checkedOn!.localeCompare(a.stockCheck!.checkedOn!));
  const back = db.orders.flatMap(o => o.bom.map((l, idx) => ({ o, l, idx })).filter(x => x.l.restOf));
  /* the earliest send-by date among what is still to send on a PO, and how many are past it */
  const dueOf = (o: ProductionOrder) => { const ds = sendListOf(o).toSend.map(x => sendByOf(o, o.bom[x.l.idx]?.kind)); const first = ds.filter(d => d.on).sort((a, b) => a.on!.localeCompare(b.on!))[0] ?? null; return { first, late: ds.filter(d => d.late > 0).length, maxLate: Math.max(0, ...ds.map(d => d.late)) }; };
  const sendRows = db.orders.filter(o => o.poNo && o.status !== 'Cancelled' && sendListOf(o).toSend.length > 0).sort((a, b) => dueOf(b).maxLate - dueOf(a).maxLate || (dueOf(a).first?.on ?? '').localeCompare(dueOf(b).first?.on ?? ''));
  const lateCount = sendRows.reduce((a, o) => a + dueOf(o).late, 0);
  const sendOpen = db.orders.find(o => o.id === params.get('send')) ?? null;
  const hit = (o: ProductionOrder) => !q.trim() || `${o.styleName} ${o.poNo ?? ''} ${nameOf(factoryOf(o))}`.toLowerCase().includes(q.trim().toLowerCase());
  const active = db.orders.find(o => o.id === params.get('open')) ?? null;
  const [rec, setRec] = useState<string | null>(null); const recO = db.orders.find(o => o.id === rec) ?? null;
  const val = (o: ProductionOrder) => o.stockCheck!.lines.reduce((a, l) => a + Math.round((o.stockCheck!.checkedOn ? l.sendQty : l.bomQty) * l.rate), 0);
  return <Page title="Material transfers" lede="When category sends a PO draft for approval it comes here first: confirm what BSC has for each BOM line BSC supplies, change a vendor, and set who supplies any shortfall. Once the PO is raised, every material lands on your list to send; mark each one sent as it leaves, and its invoice is mailed to the factory, the merchandiser, production and finance.">
    <Stats items={[
      { label: 'PO drafts to confirm', value: open.length, tone: open.length ? 'warn' : 'good' },
      { label: 'Materials to send', value: sendRows.reduce((a, o) => a + sendListOf(o).toSend.length, 0), tone: sendRows.length ? 'warn' : 'good' },
      { label: 'Send-by date passed', value: lateCount, tone: lateCount ? 'risk' : 'good' },
      { label: 'Oldest waiting', value: open.length ? `${Math.max(...open.map(o => daysAgo(o.stockCheck!.on)))} d` : '—', tone: open.some(o => daysAgo(o.stockCheck!.on) > 1) ? 'risk' : undefined },
      { label: 'Shortfalls set', value: back.length },
      { label: 'Invoiced this month', value: fmtMoney(db.orders.reduce((a, o) => a + supplyInvoicesOf(o).filter(i => daysAgo(i.on) <= 30).reduce((x, i) => x + i.amount, 0), 0)) },
    ]} />
    <div className="pb-3"><Seg remember="transfers.view" value={view} onChange={v => set('view', v)} options={[{ id: 'check', label: 'To confirm · PO drafts', count: open.length }, { id: 'send', label: lateCount ? `To send · ${lateCount} late` : 'To send · raised POs', count: sendRows.length }, { id: 'done', label: 'Confirmed', count: done.length }, { id: 'rest', label: 'Shortfalls', count: back.length }]} /></div>
    <Card className="mb-3"><div className="px-3 py-2.5 flex items-end gap-3 flex-wrap"><Input value={q} onChange={e => setQ(e.target.value)} placeholder="style, PO or factory" style={{ width: 220 }} /></div></Card>
    {view === 'send' ? (sendRows.filter(hit).length === 0 ? <Card><Empty title="Nothing to send." body="Once a PO is raised, every material BSC supplies lands here until you mark it sent." /></Card>
      : <Card><table className="t"><thead><tr><th>PO · style</th><th>Factory</th><th>To send</th><th className="num">Value</th><th>Send by</th><th>PO raised</th></tr></thead>
        <tbody>{sendRows.filter(hit).map(o => { const sl = sendListOf(o); const du = dueOf(o); return <tr key={o.id} className={`row${du.late ? ' tn-late-row' : ''}`} onClick={() => set('send', o.id)}>
          <td><div className="mono text-[12px]">{o.poNo}</div><div className="font-medium text-[12.5px]">{o.styleName}</div></td><td className="text-[12.5px]">{nameOf(o.vendorId)}</td>
          <td className="text-[12px]" style={{ whiteSpace: 'normal', maxWidth: 340 }}>{sl.toSend.map(x => `${x.l.item} ${x.l.bomQty} ${x.l.unit}`).join(' · ')}{sl.sent.length ? <div style={faint}>{sl.sent.length} already sent</div> : null}{sl.dropped.length ? <div style={faint}>{sl.dropped.length} no longer to be sent</div> : null}</td>
          <td className="num">{fmtMoney(sl.toSend.reduce((a, x) => a + Math.round(x.l.bomQty * x.l.rate), 0))}</td>
          <td className="text-[12px]">{du.first ? <>{fmtDate(du.first.on)}<div style={{ color: du.late ? 'var(--risk)' : du.first.dueIn != null && du.first.dueIn <= 3 ? 'var(--warn)' : 'var(--ink-faint)', fontWeight: du.late ? 600 : undefined }}>{du.late ? `${du.late} past the date · ${du.maxLate} d late` : du.first.dueIn === 0 ? 'today' : `in ${du.first.dueIn} d`}</div></> : '—'}</td>
          <td className="text-[12px]">{fmtDate(o.poDate)}<div style={{ color: daysAgo(o.poDate!) > 5 ? 'var(--risk)' : 'var(--ink-faint)' }}>{daysAgo(o.poDate!)} d ago</div></td></tr>; })}</tbody></table></Card>)
    : view === 'rest' ? (back.length === 0 ? <Card><Empty title="No shortfall set." body="When BSC has less than the BOM says, the rest and who supplies it show here." /></Card>
      : <Card><table className="t"><thead><tr><th>Style</th><th>Item</th><th className="num">The rest</th><th>Set</th><th>Who supplies it</th></tr></thead>
        <tbody>{back.filter(x => hit(x.o)).map(({ o, l, idx }) => <tr key={`${o.id}-${idx}`} className="row" onClick={() => setRec(o.id)}>
          <td><div className="mono text-[12px]">{o.poNo ?? 'PO draft'}</div><div className="font-medium text-[12.5px]">{o.styleName}</div></td>
          <td className="text-[12.5px]">{l.item}</td><td className="num">{l.restOf!.qty} {l.unit}</td><td className="text-[12px]">{fmtDate(l.restOf!.on)}</td>
          <td>{l.suppliedBy === 'factory' ? <Pill tone="neutral">factory sources it</Pill> : l.suppliedBy === 'nominated' ? <Pill tone="neutral">factory buys from {l.vendor ?? 'a vendor'}</Pill> : <Pill tone="info">BSC buys{l.vendor ? ` from ${l.vendor}` : ''}</Pill>}</td></tr>)}</tbody></table></Card>)
    : (() => { const rows = (view === 'check' ? open : done).filter(hit);
      return rows.length === 0 ? <Card><Empty title={view === 'check' ? 'No PO draft waiting on you.' : 'Nothing confirmed yet.'} body={view === 'check' ? 'A PO draft lands here when category sends it for approval on a style where BSC supplies material.' : ''} /></Card>
      : <Card><table className="t"><thead><tr><th>Style</th><th>Factory</th><th>What BSC supplies</th><th className="num">Value</th><th>{view === 'check' ? 'Waiting' : 'Confirmed'}</th></tr></thead>
        <tbody>{rows.map(o => <tr key={o.id} className="row" onClick={() => set('open', o.id)}>
          <td><div className="font-medium text-[12.5px]">{o.styleName}</div><div className="text-[11.5px]" style={faint}>{o.poNo ?? 'PO draft'} · {o.stockCheck!.lines.length} lines{o.poApproval?.group ? ' · one PO with other styles' : ''}</div></td>
          <td className="text-[12.5px]">{nameOf(factoryOf(o))}</td>
          <td className="text-[12px]" style={{ whiteSpace: 'normal', maxWidth: 320 }}>{o.stockCheck!.lines.map(l => `${l.item} ${view === 'check' ? l.bomQty : l.sendQty} ${l.unit}`).join(' · ')}</td>
          <td className="num">{fmtMoney(val(o))}</td>
          <td className="text-[12px]">{view === 'check' ? <span style={{ color: daysAgo(o.stockCheck!.on) > 1 ? 'var(--risk)' : undefined }}>{daysAgo(o.stockCheck!.on)} d</span> : <>{fmtDate(o.stockCheck!.checkedOn!)}<div style={faint}>{o.stockCheck!.lines.some(l => l.sendQty < l.bomQty) ? 'with shortfalls' : 'all of it'}</div></>}</td>
        </tr>)}</tbody></table></Card>; })()}
    <Drawer open={!!active} onClose={() => set('open', null)} title={active ? `PO draft · ${active.styleName}` : ''} subtitle={active && <span>to {nameOf(factoryOf(active))} · <button type="button" className="vlink" onClick={() => setRec(active.id)}>open the record</button></span>}>
      {active && <StockCheckSection o={active} />}
    </Drawer>
    <Drawer open={!!sendOpen} onClose={() => set('send', null)} title={sendOpen ? `${sendOpen.poNo} · ${sendOpen.styleName}` : ''} subtitle={sendOpen && <span>to {nameOf(sendOpen.vendorId)} · <button type="button" className="vlink" onClick={() => setRec(sendOpen.id)}>open the record</button></span>}>
      {sendOpen && <Section title="Materials to send" collapsible={false} right={<span className="pill role-materials">Desai</span>}><MaterialSendList o={sendOpen} can={role === 'materials' || role === 'owner'} /></Section>}
    </Drawer>
    <Drawer open={!!recO} onClose={() => setRec(null)} title={recO?.styleName ?? ''} subtitle={recO && <span>{recO.poNo ?? 'PO draft'}</span>}>
      {recO && <RtwRequirement key={recO.id} o={recO} initial="approval" />}
    </Drawer>
  </Page>;
}

/* 26 Nov 2026 (discovery): Desai sends what BSC supplies one material at a time. Marking one sent makes its invoice and mails it
   to the factory, the merchandiser, production and finance, and logs it on the PO. After a PO revision, a line no longer needed
   is struck through, not to be sent; a changed quantity shows what it was. */
export function MaterialSendList({ o, can }: { o: ProductionOrder; can: boolean }) {
  const { db, sendMaterials } = useApp(); const sl = sendListOf(o);
  /* 2 Dec 2026: Desai ticks the lines going now and sets their quantity; one shipment number, one invoice, one mail he can edit.
     What is not ticked stays on the list for the next shipment. */
  const [qty, setQty] = useState<Record<string, string>>({}); const [pick, setPick] = useState<Record<string, boolean>>({});
  const [ship, setShip] = useState(''); const [disp, setDisp] = useState('');
  if (!sl.rows.length) return <div className="text-[12.5px] py-1" style={faint}>Nothing on this PO is sent by BSC.</div>;
  const keyOf = (t: TransferNote, idx: number) => `${t.id}-${t.lines.findIndex(x => x.idx === idx && !x.sentOn && !x.dropped)}-${idx}`;
  const isPicked = (k: string) => pick[k] ?? true;
  const q = (k: string, l: { bomQty: number }) => Math.max(0, Math.min(l.bomQty, Number(qty[k] ?? l.bomQty) || 0));
  const going = sl.toSend.filter(({ t, l }) => isPicked(keyOf(t, l.idx)) && q(keyOf(t, l.idx), l) > 0);
  const value = going.reduce((a, { t, l }) => a + Math.round(q(keyOf(t, l.idx), l) * l.rate), 0);
  const invNo = nextSupplyInvoiceNo(db);
  const mail = materialBatchMailOf(db, o, going.map(({ t, l }) => ({ item: l.item, unit: l.unit, qty: q(keyOf(t, l.idx), l), rate: l.rate, tn: t.no })), ship.trim(), disp.trim() || null, invNo);
  const ready = going.length > 0 && !!ship.trim();
  /* 2 Dec 2026: the invoice for what goes now, as the real PDF attached to the mail */
  const batchLines = going.map(({ t, l }) => { const qn = q(keyOf(t, l.idx), l); return { item: l.item, qty: qn, unit: l.unit, rate: l.rate, amount: Math.round(qn * l.rate) }; });
  const batchInvoice = { id: 'batch', doc: 'invoice', direction: 'bsc-to-factory', kind: going.some(({ l }) => o.bom[l.idx]?.kind === 'fabric') ? 'fabric' : 'trim', no: invNo, amount: value, what: `shipment ${ship.trim()}`, file: `${invNo.replace(/\//g, '-')}.pdf`, on: new Date().toISOString(), by: 'Desai', note: null, lines: batchLines } as unknown as PoInvoice;
  const allOn = sl.toSend.every(({ t, l }) => isPicked(keyOf(t, l.idx)));
  const send = (m: { to: string[]; cc: string[]; subject: string; body: string; attachments: string[] }) => {
    sendMaterials(o.id, going.map(({ t, l }) => ({ transferId: t.id, idx: l.idx, qty: q(keyOf(t, l.idx), l) })), ship.trim(), disp.trim() || null, m);
    setShip(''); setDisp(''); setPick({}); setQty({}); };
  return <div>
    <div className="flex gap-4 flex-wrap text-[12.5px] pb-2"><span><b>{sl.toSend.length}</b> <span style={faint}>to send</span></span><span><b>{sl.sent.length}</b> <span style={faint}>sent</span></span>{sl.dropped.length > 0 && <span><b>{sl.dropped.length}</b> <span style={faint}>no longer to be sent · PO revised</span></span>}</div>
    <ReturnsList o={o} can={can} />
    {can && sl.toSend.length > 0 && <div className="tn-batch">
      <div className="flex items-center gap-2 flex-wrap pb-2"><b className="text-[13px]">Send now</b><span className="text-[12.5px]" style={faint}>· {going.length} of {sl.toSend.length} items ticked · {fmtMoney(value)}</span>
        <button type="button" className="vlink text-[12px] ml-auto" onClick={() => setPick(Object.fromEntries(sl.toSend.map(({ t, l }) => [keyOf(t, l.idx), !allOn])))}>{allOn ? 'untick all' : 'tick all'}</button></div>
      <div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
        <div><div className="cap" style={{ margin: '0 0 4px' }}>Shipment no.</div><Input value={ship} onChange={e => setShip(e.target.value)} placeholder="AWB / LR / docket no." style={!ship.trim() ? { borderColor: 'var(--risk)' } : undefined} /></div>
        <div><div className="cap" style={{ margin: '0 0 4px' }}>Dispatch · how it goes (optional)</div><Input value={disp} onChange={e => setDisp(e.target.value)} placeholder="by road · BSC tempo" /></div>
      </div>
      <div className="pt-2">{ready
        ? <MailCard label={`Invoice ${invNo} and the mail to the factory`} mail={mail} sentOn={null} onSend={send} sendLabel={`Mark ${going.length} sent and mail ✉`} files={() => [mailFileOf(invoicePdfOf(db, o, batchInvoice), `${invNo.replace(/\//g, '-')}.pdf`), ...[...new Set(going.map(({ t }) => t.no))].map(tn => mailFileOf(transferNotePdfOf(db, o, tn, going.filter(({ t }) => t.no === tn).map(({ t, l }) => ({ item: l.item, qty: q(keyOf(t, l.idx), l), unit: l.unit })), ship.trim(), disp.trim() || null), `${tn.replace(/\//g, '-')}.pdf`))]} />
        : <div className="flex items-center gap-2 flex-wrap"><Button variant="primary" disabled>Mark sent and mail ✉</Button><span className="text-[12px]" style={{ color: 'var(--warn)' }}>{!going.length ? 'tick at least one item' : 'add the shipment number'}; the mail shows here to check and edit before it goes</span></div>}</div>
    </div>}
    <div className="tn-wrap"><table className="t compact tn-t">
      <thead><tr>{can && sl.toSend.length > 0 && <th style={{ width: 28 }} />}<th>Material</th><th className="num">To send</th><th className="num">Sending now</th><th className="num">Remaining</th><th>From vendor</th><th className="num">Value</th><th>Send by</th><th>Status</th></tr></thead>
      <tbody>{sl.rows.map(({ t, l }, ri) => { const k = l.sentOn || l.dropped ? `${t.id}-s${ri}` : keyOf(t, l.idx); const line = o.bom[l.idx]; const gone = !!l.dropped; const done = !!l.sentOn || (!!t.sentOn && !gone); const open = !done && !gone;
        return <tr key={k} className={gone ? 'tn-dropped' : undefined} style={open && can && !isPicked(k) ? { opacity: .55 } : undefined}>
          {can && sl.toSend.length > 0 && <td>{open && <input type="checkbox" checked={isPicked(k)} onChange={e => setPick(x => ({ ...x, [k]: e.target.checked }))} aria-label={`send ${l.item} now`} />}</td>}
          <td><div className="font-medium">{l.item}</div><div className="text-[11px]" style={faint}>{line?.kind ?? ''}{line?.hsn ? ` · HSN ${line.hsn}` : ''} · {t.no}{line?.wastagePct ? ` · incl. ${line.wastagePct}% wastage` : ''}</div></td>
          <td className="num">{l.was != null && !gone ? <><s style={faint}>{l.was}</s> → </> : null}<b>{l.bomQty}</b> {l.unit}{l.balanceOf ? <div className="text-[11px]" style={faint}>balance of {l.balanceOf}</div> : null}{l.was != null && !gone ? <div className="text-[11px]" style={{ color: 'var(--warn)' }}>changed on the revised PO</div> : null}</td>
          <td className="num">{open && can ? <span className="flex gap-1 items-center justify-end"><input className="input tn-in" type="number" min={0} max={l.bomQty} value={isPicked(k) ? (qty[k] ?? String(l.bomQty)) : ''} placeholder="0" onChange={e => setQty(x => ({ ...x, [k]: e.target.value }))} disabled={!isPicked(k)} /><span style={faint}>{l.unit}</span></span>
            : done ? <span><b>{l.sendQty}</b> {l.unit}{l.sendQty < l.bomQty ? <div className="text-[11px]" style={{ color: 'var(--warn)' }}>{Math.round((l.bomQty - l.sendQty) * 100) / 100} {l.unit} less</div> : <div className="text-[11px]" style={faint}>sent</div>}</span>
            : <span style={faint}>—</span>}</td>
          <td className="num">{(() => { const left = gone ? 0 : done ? Math.round((l.bomQty - l.sendQty) * 100) / 100 : Math.round((l.bomQty - (can && isPicked(k) ? q(k, l) : 0)) * 100) / 100;
            return left > 0 ? <span style={{ color: 'var(--warn)' }}><b>{left}</b> {l.unit}<div className="text-[11px]" style={faint}>{done ? 'on the list below' : 'stays on the list'}</div></span> : <span style={faint}>—</span>; })()}</td>
          <td className="text-[12px]">{l.vendor ?? line?.vendor ?? '—'}</td>
          <td className="num">{fmtMoney(Math.round((done ? l.sendQty : open && can ? q(k, l) : l.bomQty) * l.rate))}<div className="text-[11px]" style={faint}>@ {fmtMoney(l.rate)}</div></td>
          <td className="text-[12px]">{(() => { const sb = sendByOf(o, line?.kind); if (!sb.on || gone) return <span style={faint}>—</span>;
            return <span title={`from ${sb.from}`}>{fmtDate(sb.on)}{!done && <div className="text-[11px]" style={{ color: sb.late ? 'var(--risk)' : sb.dueIn != null && sb.dueIn <= 3 ? 'var(--warn)' : 'var(--ink-faint)', fontWeight: sb.late ? 600 : undefined }}>{sb.late ? `${sb.late} d late` : sb.dueIn === 0 ? 'today' : `in ${sb.dueIn} d`}</div>}</span>; })()}</td>
          <td>{gone ? <span className="text-[12px]" style={{ color: 'var(--ink-faint)' }}>not to be sent · {l.dropped!.why}</span>
            : done ? <span className="text-[12px]"><Pill tone="good">sent {fmtDate(l.sentOn ?? t.sentOn!)}</Pill>{l.shipmentNo ? <> · shipment <span className="mono">{l.shipmentNo}</span></> : null}{l.invoiceNo ? <> · invoice <span className="mono">{l.invoiceNo}</span> mailed · <MailPreviewButton mail={l.mail ?? materialInvoiceMailOf(db, o, t, l)} sentOn={l.sentOn ?? t.sentOn ?? null} label="see the mail ✉" /></> : t.invoiceNo ? <> · invoice <span className="mono">{t.invoiceNo}</span></> : null}</span>
            : can ? <Pill tone={isPicked(k) ? 'warn' : 'neutral'}>{isPicked(k) ? 'goes in this shipment' : 'later'}</Pill>
            : <Pill tone="warn">to send · Desai</Pill>}</td>
        </tr>; })}</tbody></table></div>
  </div>;
}

/* 7 Dec 2026: the PO was reduced after material went out: the excess comes back from the factory. Desai confirms what came back
   and uploads the debit note against it; it is logged on the PO's invoices and notes. */
function ReturnsList({ o, can }: { o: ProductionOrder; can: boolean }) {
  const { confirmReturn } = useApp(); const rs = o.materialReturns ?? [];
  const [st, setSt] = useState<Record<string, { qty: string; no: string; amt: string; file: string }>>({});
  if (!rs.length) return null;
  const get = (r: typeof rs[number]) => st[r.id] ?? { qty: String(r.qty), no: '', amt: String(Math.round(r.qty * r.rate)), file: '' };
  const set = (id: string, p: Partial<{ qty: string; no: string; amt: string; file: string }>) => setSt(x => ({ ...x, [id]: { ...get(rs.find(r => r.id === id)!), ...p } }));
  return <div className="tn-batch" style={{ borderColor: 'var(--warn)' }}>
    <div className="flex items-center gap-2 flex-wrap pb-2"><b className="text-[13px]">To come back</b><span className="text-[12.5px]" style={faint}>· the PO was reduced after this went out; confirm what the factory returns and upload the debit note</span></div>
    <div className="tn-wrap"><table className="t compact"><thead><tr><th>Material</th><th className="num">To come back</th><th className="num">Received back</th><th>Debit note</th><th></th></tr></thead>
      <tbody>{rs.map(r => { const v = get(r); const done = !!r.receivedOn; return <tr key={r.id}>
        <td><div className="font-medium">{r.item}</div><div className="text-[11px]" style={faint}>PO revision {r.rev} · {fmtDate(r.on)}</div></td>
        <td className="num"><b>{r.qty}</b> {r.unit}</td>
        <td className="num">{done ? <span>{r.receivedQty} {r.unit}{(r.receivedQty ?? 0) < r.qty ? <div className="text-[11px]" style={{ color: 'var(--risk)' }}>{Math.round((r.qty - (r.receivedQty ?? 0)) * 100) / 100} {r.unit} not back</div> : null}</span>
          : can ? <input className="input tn-in" type="number" min={0} value={v.qty} onChange={e => set(r.id, { qty: e.target.value })} /> : <span style={faint}>—</span>}</td>
        <td className="text-[12px]">{done ? <span><span className="mono">{r.note?.no}</span> · {fmtMoney(r.note?.amount ?? 0)}{r.note?.file ? <> <span className="att-chip"><span aria-hidden>📎</span>{r.note.file}</span></> : null}</span>
          : can ? <span className="flex gap-1 items-center flex-wrap"><input className="input" style={{ width: 100 }} value={v.no} onChange={e => set(r.id, { no: e.target.value })} placeholder="DN no." /><input className="input" type="number" style={{ width: 86 }} value={v.amt} onChange={e => set(r.id, { amt: e.target.value })} placeholder="₹" />
              <label className="file-btn"><input type="file" accept=".pdf,.jpg,.jpeg,.png" onChange={e => { const f = e.target.files?.[0]; if (f) set(r.id, { file: f.name }); }} />{v.file ? `📎 ${v.file}` : 'upload'}</label></span> : <span style={faint}>Desai</span>}</td>
        <td>{done ? <Pill tone="good">received {fmtDate(r.receivedOn!)}</Pill> : can ? <Button size="sm" variant="primary" disabled={!v.no.trim() || !(Number(v.amt) > 0) || !v.file} onClick={() => confirmReturn(o.id, r.id, Number(v.qty) || 0, { no: v.no.trim(), amount: Number(v.amt), file: v.file || null })}>Confirm back</Button> : <Pill tone="warn">to come back</Pill>}</td>
      </tr>; })}</tbody></table></div>
  </div>;
}
