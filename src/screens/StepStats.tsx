/* The three numbers that matter on each step (25 Nov 2026, the approved drawer look).
   They sit under the step title, big, so a person reads where the step stands before the detail.
   Factory costing has its own (best quote, earliest in-house, replies) inside its section. */
import type { ProductionOrder } from '../domain/types';
import { fmtDate, fmtMoney, receiptOf, riskOf } from '../domain/engines';
import { packReadyOf, approvalOf, directCostOf, poLedgerOf, qcPointsOf, itemLinesOf, dispatchesOf, sentPcsOf } from '../domain/rtwPack';

type Stat = { k: string; v: string; n?: string; tone?: 'bad' | 'ok' };

function statsFor(step: string, o: ProductionOrder): Stat[] {
  const ms = (k: string) => o.milestones.find(m => m.key === k);
  const inhouse = ms('Inhouse ETA'); const pieces = o.cutQty ?? o.orderQty;
  switch (step) {
    case 'pack': { const p = packReadyOf(o); const parts = p.parts.filter(x => !x.na); const done = parts.filter(x => x.done >= x.total).length;
      return [{ k: 'Parts filled', v: `${done} of ${parts.length}`, n: p.ready ? 'ready for costing' : p.missing.length ? `${p.missing.length} item${p.missing.length === 1 ? '' : 's'} still to fill` : 'still to fill', tone: p.ready ? 'ok' : 'bad' },
        { k: 'Order quantity', v: `${o.orderQty.toLocaleString('en-IN')} pcs`, n: p.sizesMissing ? 'sizes with Charanjeet' : `${o.sizeBreakup.filter(x => x.qty > 0).length} sizes` },
        { k: 'Target', v: `${fmtMoney(o.targetCost)} / pc`, n: `in-house ${fmtDate(o.targetInhouse)} · ours only` }]; }
    case 'launch': { const dc = directCostOf(o); const ep = o.enigmaProduct;
      return [{ k: 'Direct cost', v: `${fmtMoney(Math.round(dc.total))} / pc`, n: `from ${dc.fobFrom}` },
        { k: 'MRP', v: ep ? fmtMoney(ep.mrp) : dc.mrpBy != null ? fmtMoney(dc.mrpBy) : '—', n: ep ? `in Enigma · by the × ${dc.multiple} multiplier: ${dc.mrpBy != null ? fmtMoney(dc.mrpBy) : '—'}` : `by the × ${dc.multiple} multiplier` },
        { k: 'In Enigma', v: ep ? `${ep.skus.length} sizes` : 'Not yet', n: ep ? `${ep.code} · ${fmtDate(ep.addedOn)}` : 'the PO waits for the SKUs', tone: ep ? 'ok' : 'bad' }]; }
    case 'marketing': { const m = o.marketing;
      return [{ k: 'Details', v: m?.doneOn ? 'Done' : m?.savedOn ? 'Draft saved' : 'Not started', n: m?.doneOn ? fmtDate(m.doneOn) : 'go-live waits for them', tone: m?.doneOn ? 'ok' : 'bad' },
        { k: 'Sells as', v: o.enigmaProduct?.name ?? o.styleName, n: o.enigmaProduct?.code ?? 'not in Enigma yet' }]; }
    case 'approval': { const ap = approvalOf(o); const a = ap.a; const v = a ? (o.costQuery?.replies ?? []).find(r => r.vendorId === a.vendorId) : null;
      const decided = a ? a.needs.filter(r => a.decisions.some(d => d.role === r)).length : 0;
      return [{ k: 'Drafted on', v: v ? `${fmtMoney(v.cost)} / pc` : o.finalFob != null ? `${fmtMoney(o.finalFob)} / pc` : '—', n: a ? `${(o.costQuery?.replies ?? []).length} replies on this style` : 'category drafts the PO on a reply' },
        { k: 'Desai', v: o.stockCheck?.checkedOn ? 'Confirmed' : o.stockCheck ? 'To confirm' : 'Nothing to send', n: o.stockCheck?.checkedOn ? fmtDate(o.stockCheck.checkedOn) : o.stockCheck ? 'the approvers wait for him' : 'no BOM line is sent by BSC', tone: o.stockCheck && !o.stockCheck.checkedOn ? 'bad' : undefined },
        { k: 'Approvals', v: a ? `${decided} of ${a.needs.length}` : '—', n: a ? (ap.rejected ? 'not approved · back to category' : ap.approved ? 'approved' : `due ${fmtDate(a.deadline)}`) : 'not sent yet', tone: ap.rejected || ap.late ? 'bad' : ap.approved ? 'ok' : undefined }]; }
    case 'po': { const l = poLedgerOf(o);
      return [{ k: 'PO', v: o.poNo ?? 'Not raised', n: o.poDate ? fmtDate(o.poDate) : 'on approval', tone: o.poNo ? undefined : 'bad' },
        { k: 'PO value', v: o.poNo ? fmtMoney(Math.round(l.poTotal)) : '—', n: `${o.orderQty.toLocaleString('en-IN')} pcs` },
        { k: 'Factory', v: o.poAckOn ? 'Acknowledged' : o.poNo ? 'Not yet' : '—', n: o.poAckOn ? fmtDate(o.poAckOn) : o.poMail?.sentOn ? `mailed ${fmtDate(o.poMail.sentOn)}` : '', tone: o.poNo && !o.poAckOn ? 'bad' : o.poAckOn ? 'ok' : undefined }]; }
    case 'plan': { const planned = o.milestones.filter(m => !m.skipped).length; const back = o.milestones.some(m => m.plan) && !!o.poMail;
      return [{ k: 'TNA form', v: back ? 'Back' : 'Owed', n: back ? `${planned} steps planned` : 'the factory returns its planned dates', tone: back ? 'ok' : 'bad' },
        { k: 'Planned in-house', v: inhouse ? fmtDate(inhouse.revised ?? inhouse.plan) : '—', n: `our target ${fmtDate(o.targetInhouse)}` }]; }
    case 'cloth': { const rows = itemLinesOf(o); const inN = rows.filter(r => r.state === 'received').length; const short = rows.filter(r => r.state === 'short').length; const todo = rows.filter(r => r.state === 'to-order' || r.state === 'with-desai').length;
      return [{ k: 'At the factory', v: `${inN} of ${rows.length}`, n: 'cloth, trims and packaging', tone: inN === rows.length && rows.length ? 'ok' : undefined },
        { k: 'Not ordered or sent', v: String(todo), n: todo ? 'factory to order, or with Desai' : 'everything is on its way', tone: todo ? 'bad' : 'ok' },
        { k: 'Short', v: String(short), n: short ? 'ask category for a new cut ratio' : 'nothing short', tone: short ? 'bad' : 'ok' }]; }
    case 'tna': { const r = riskOf(o); const qc = qcPointsOf(o).filter(p => p.state !== 'na'); const passed = qc.filter(p => p.state === 'passed').length;
      return [{ k: 'Due in-house', v: fmtDate(o.targetInhouse), n: r.bufferDays == null ? '' : `${r.bufferDays < 0 ? `${-r.bufferDays} days late` : `${r.bufferDays} days to spare`}${r.expectedInhouse ? ` · expected ${fmtDate(r.expectedInhouse)}` : ''}`, tone: r.bufferDays != null && r.bufferDays < 0 ? 'bad' : 'ok' },
        { k: 'Steps done', v: `${o.milestones.filter(m => m.actual).length} of ${o.milestones.filter(m => !m.skipped).length}`, n: (() => { const d = o.milestones.filter(m => m.actual).slice(-1)[0]; return d ? `last: ${d.key} · ${fmtDate(d.actual)}` : 'nothing logged yet'; })() },
        { k: 'QC passed', v: `${passed} of ${qc.length}`, n: qc.some(p => p.state === 'failed') ? 'a check failed' : qc.some(p => p.state === 'due') ? 'a check is due' : '', tone: qc.some(p => p.state === 'failed') ? 'bad' : undefined }]; }
    case 'dispatch': { const ds = dispatchesOf(o); const sent = sentPcsOf(o); const last = ds[ds.length - 1];
      return [{ k: 'Pieces sent', v: `${sent} of ${pieces}`, n: sent < pieces && ds.length ? `${pieces - sent} still at the factory` : ds.length ? 'all dispatched' : 'not dispatched yet', tone: ds.length && sent >= pieces ? 'ok' : undefined },
        { k: 'Shipments', v: String(ds.length), n: last ? `last ${fmtDate(last.uploadedOn)}` : '' },
        { k: 'With Prince', v: last ? (last.mailedOn ? 'Mailed' : 'Not yet') : '—', n: last?.mailedOn ? fmtDate(last.mailedOn) : last ? 'send the documents' : '', tone: last && !last.mailedOn ? 'bad' : undefined }]; }
    case 'received': { const rc = receiptOf(o); const sent = sentPcsOf(o); const short = rc.lots.length ? Math.max(0, sent - rc.received) : 0;
      return [{ k: 'Received', v: `${rc.received} pcs`, n: `of ${sent} sent · ${pieces} on the PO` },
        { k: 'Short', v: `${short} pcs`, n: short ? 'comes off the payable' : 'nothing short', tone: short ? 'bad' : rc.lots.length ? 'ok' : undefined },
        { k: 'Damaged', v: `${rc.rejected} pcs`, tone: rc.rejected ? 'bad' : undefined }]; }
    case 'cogs': { const dc = directCostOf(o);
      return [{ k: 'Direct COGS', v: `${fmtMoney(Math.round(dc.total))} / pc`, n: dc.final ? 'on the PO price' : `from ${dc.fobFrom}` },
        { k: 'MRP', v: o.enigmaProduct ? fmtMoney(o.enigmaProduct.mrp) : '—', n: `by the × ${dc.multiple} multiplier: ${dc.mrpBy != null ? fmtMoney(dc.mrpBy) : '—'}` },
        { k: 'Margin on MRP', v: o.enigmaProduct?.mrp ? `${Math.round((1 - dc.total / o.enigmaProduct.mrp) * 100)}%` : '—', n: 'before GST and discounts' }]; }
    case 'invoices': { const l = poLedgerOf(o);
      return [{ k: 'Net payable', v: fmtMoney(Math.round(l.payable)), n: `PO ${fmtMoney(Math.round(l.poTotal))} less BSC's invoices and short pieces`, tone: l.payable < 0 ? 'bad' : undefined },
        { k: 'Paid', v: fmtMoney(Math.round(l.paid)), n: (o.poPayments ?? []).length ? `${(o.poPayments ?? []).length} payment${(o.poPayments ?? []).length === 1 ? '' : 's'}` : 'nothing yet' },
        l.remaining < 0 ? { k: 'Paid over', v: fmtMoney(Math.round(-l.remaining)), tone: 'bad', n: 'more paid than the net payable' } : { k: 'Left to pay', v: fmtMoney(Math.round(l.remaining)), tone: l.remaining === 0 ? 'ok' : undefined, n: l.remaining === 0 ? 'paid in full' : '' }]; }
    default: return [];
  }
}

export function StepStats({ step, o }: { step: string; o: ProductionOrder }) {
  if (step === 'query') return null;
  const st = statsFor(step, o); if (!st.length) return null;
  return <div className="dv2-stats step-stats">{st.map(s => <div key={s.k} className="dv2-stat"><span>{s.k}</span><b title={s.v}>{s.v}</b>{s.n ? <em className={s.tone ?? ''}>{s.n}</em> : null}</div>)}</div>;
}

/* 26 Nov 2026: on the TNA step the numbers sit on one thin line, so the TNA starts near the top */
export function StepThin({ step, o, next }: { step: string; o: ProductionOrder; next?: { text: string; who: string | null } | null }) {
  const st = statsFor(step, o); if (!st.length && !next) return null;
  return <div className="step-thin">{st.map(s => <span key={s.k}><i>{s.k}</i> <b>{s.v}</b>{s.n && s.tone ? <em className={s.tone}> · {s.n.split(' · ')[0]}</em> : null}</span>)}
    {next && <span className="step-thin-next"><i>Next</i> <b>{next.text}</b>{next.who ? <em> · {next.who}</em> : null}</span>}</div>;
}
