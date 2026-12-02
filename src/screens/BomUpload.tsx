/* 2 Dec 2026: the BOM from an Excel sheet (the template in public/templates). Every cell is checked before anything changes:
   a missing or wrong value, or a stray space, shows with its row, column and the reason. Rows with errors are not loaded. */
import { useState } from 'react';
import readXlsxFile from 'read-excel-file';
import type { BomLine, SuppliedBy } from '../domain/types';
import { Button, Pill } from '../ui';

type Issue = { row: number; col: string; value: string; why: string };
type Parsed = { line: BomLine; row: number; issues: Issue[] };
const COLS = ['type', 'item', 'description', 'qty per pc', 'uom', 'extra %', 'hsn', 'supplied by', 'vendor', 'rate ₹', 'gst %'] as const;
const LABEL: Record<string, string> = { type: 'Type', item: 'Item', description: 'Description', 'qty per pc': 'Qty per pc', uom: 'UOM', 'extra %': 'Extra %', hsn: 'HSN', 'supplied by': 'Supplied by', vendor: 'Vendor', 'rate ₹': 'Rate ₹', 'gst %': 'GST %' };
const KINDS: Record<string, BomLine['kind']> = { fabric: 'fabric', trim: 'trim', packaging: 'packaging' };
const SUP: Record<string, SuppliedBy> = { bsc: 'bsc', 'bsc vendor': 'nominated', factory: 'factory' };
const UNITS = ['m', 'pc', 'kg', 'set', 'g', 'cm', 'yd', 'roll', 'cone', 'pair'];
const norm = (h: unknown) => String(h ?? '').replace(/\*/g, '').trim().toLowerCase().replace(/\s+/g, ' ').replace(/^rate$/, 'rate ₹').replace(/^gst$/, 'gst %').replace(/^extra$/, 'extra %');

function check(rows: unknown[][], fixSpaces: boolean): { parsed: Parsed[]; fatal: string | null } {
  const h = rows.findIndex(r => norm(r[0]) === 'type' && r.some(c => norm(c) === 'item'));
  if (h < 0) return { parsed: [], fatal: 'This is not the BOM template: the first column header should be "Type", with "Item" beside it. Download the template and fill that.' };
  const at: Record<string, number> = {}; rows[h].forEach((c, i) => { at[norm(c)] = i; });
  const missing = (['type', 'item', 'qty per pc', 'uom'] as const).filter(k => at[k] == null);
  if (missing.length) return { parsed: [], fatal: `The sheet is missing the column${missing.length > 1 ? 's' : ''} ${missing.map(k => `"${LABEL[k]}"`).join(', ')}. Use the template's headers.` };
  const out: Parsed[] = []; const seen = new Map<string, number>();
  rows.slice(h + 1).forEach((r, k) => {
    const row = h + k + 2;   // the row number as Excel shows it
    const raw = (c: string) => { const v = at[c] != null ? r[at[c]] : null; return v == null ? '' : typeof v === 'number' ? String(v) : String(v); };
    if (COLS.every(c => !raw(c).trim())) return;   // an empty row
    if (/^fabric \/ trim/i.test(raw('type'))) return; // the template's hint row
    const issues: Issue[] = [];
    const get = (c: string) => { const v = raw(c);
      if (!fixSpaces && v !== v.trim()) issues.push({ row, col: LABEL[c], value: v, why: v.trim() ? 'has a space at the start or end' : 'has only spaces' });
      else if (!fixSpaces && /\s{2,}/.test(v.trim())) issues.push({ row, col: LABEL[c], value: v, why: 'has two or more spaces together' });
      return v.trim().replace(/\s+/g, ' '); };
    const num = (c: string, opt: { min?: number; max?: number; list?: number[] } = {}) => { const v = get(c); if (!v) return null; const n = Number(v.replace(/,/g, ''));
      if (!Number.isFinite(n)) { issues.push({ row, col: LABEL[c], value: v, why: 'is not a number' }); return null; }
      if (opt.min != null && n < opt.min) { issues.push({ row, col: LABEL[c], value: v, why: n < 0 ? 'cannot be negative' : `must be more than ${opt.min}` }); return null; }
      if (opt.max != null && n > opt.max) { issues.push({ row, col: LABEL[c], value: v, why: `looks too high (over ${opt.max})` }); return null; }
      if (opt.list && !opt.list.includes(n)) { issues.push({ row, col: LABEL[c], value: v, why: `must be one of ${opt.list.join(', ')}` }); return null; }
      return n; };
    const t = get('type').toLowerCase(); const kind = KINDS[t] ?? null;
    if (!t) issues.push({ row, col: 'Type', value: '', why: 'is empty; use fabric, trim or packaging' });
    else if (!kind) issues.push({ row, col: 'Type', value: raw('type'), why: 'must be fabric, trim or packaging' });
    const item = get('item'); if (!item) issues.push({ row, col: 'Item', value: '', why: 'is empty' });
    const spec = get('description') || null;
    const qty = num('qty per pc', { min: 0, max: 1000 }); if (qty === 0) issues.push({ row, col: 'Qty per pc', value: '0', why: 'cannot be 0; leave it blank if not known yet' });
    const unit = get('uom'); if (!unit) issues.push({ row, col: 'UOM', value: '', why: 'is empty; use m, pc, kg or set' });
    else if (!UNITS.includes(unit.toLowerCase())) issues.push({ row, col: 'UOM', value: unit, why: `is not a known unit (${UNITS.join(', ')})` });
    if (kind === 'fabric' && unit && !['m', 'kg', 'yd'].includes(unit.toLowerCase())) issues.push({ row, col: 'UOM', value: unit, why: 'cloth is counted in m, kg or yd' });
    const extra = num('extra %', { min: 0, max: 50 });
    const hsn = get('hsn'); if (hsn && !/^\d{4,8}$/.test(hsn)) issues.push({ row, col: 'HSN', value: hsn, why: 'must be 4 to 8 digits' });
    const sb = get('supplied by'); const suppliedBy = sb ? SUP[sb.toLowerCase()] ?? null : null;
    if (sb && !suppliedBy) issues.push({ row, col: 'Supplied by', value: sb, why: 'must be BSC, BSC vendor or Factory' });
    const vendor = get('vendor') || null;
    const rate = num('rate ₹', { min: 0, max: 100000 });
    const gst = num('gst %', { list: [0, 5, 12, 18, 28] });
    const key = `${kind}|${item.toLowerCase()}|${(spec ?? '').toLowerCase()}`;
    if (item && seen.has(key)) issues.push({ row, col: 'Item', value: item, why: `repeats row ${seen.get(key)} (same type, item and description)` }); else if (item) seen.set(key, row);
    out.push({ row, issues, line: { kind: kind ?? 'trim', item, spec, qtyPerPc: qty, unit: unit || (kind === 'fabric' ? 'm' : 'pc'), wastagePct: extra, hsn: hsn || null, suppliedBy: suppliedBy ?? undefined, vendor, rate, gstPct: gst } as BomLine });
  });
  if (!out.length) return { parsed: [], fatal: 'No BOM lines found under the headers.' };
  return { parsed: out, fatal: null };
}

export function BomUpload({ onApply, hasLines }: { onApply: (lines: BomLine[], mode: 'replace' | 'add') => void; hasLines: boolean }) {
  const [rows, setRows] = useState<unknown[][] | null>(null); const [name, setName] = useState(''); const [fix, setFix] = useState(false); const [err, setErr] = useState<string | null>(null);
  const load = async (f: File) => { setErr(null); setFix(false); setName(f.name);
    if (!/\.xlsx$/i.test(f.name)) { setRows(null); setErr(`${f.name} is not an Excel (.xlsx) file. Save the sheet as .xlsx and upload again.`); return; }
    try { let r: unknown[][]; try { r = await readXlsxFile(f, { sheet: 'BOM', trim: false }) as unknown[][]; } catch { r = await readXlsxFile(f, { trim: false }) as unknown[][]; } setRows(r); }
    catch { setRows(null); setErr(`${f.name} could not be read. Is it open in Excel, or password-protected?`); } };
  const res = rows ? check(rows, fix) : null;
  const ok = res?.parsed.filter(p => !p.issues.length) ?? []; const bad = res?.parsed.filter(p => p.issues.length) ?? [];
  const issues = bad.flatMap(p => p.issues); const spaceOnly = issues.length > 0 && issues.every(i => /space/.test(i.why));
  const reset = () => { setRows(null); setName(''); setErr(null); setFix(false); };
  return <div className="bom-up">
    <div className="flex items-center gap-2 flex-wrap">
      <label className="file-btn"><input type="file" accept=".xlsx" onChange={e => { const f = e.target.files?.[0]; if (f) void load(f); e.target.value = ''; }} />⇪ Upload BOM (Excel)</label>
      <a className="vlink text-[12px]" href={`${import.meta.env.BASE_URL}templates/BOM-upload-template.xlsx`} download>Download the template</a>
      {name && <span className="text-[12px]" style={{ color: 'var(--ink-faint)' }}>· {name}</span>}
    </div>
    {err && <div className="bom-up-err">{err}</div>}
    {res?.fatal && <div className="bom-up-err">{res.fatal}</div>}
    {res && !res.fatal && <div className="bom-up-box">
      <div className="flex items-center gap-2 flex-wrap pb-2"><Pill tone={bad.length ? 'risk' : 'good'}>{bad.length ? `${issues.length} problem${issues.length === 1 ? '' : 's'} in ${bad.length} row${bad.length === 1 ? '' : 's'}` : 'no problems'}</Pill>
        <span className="text-[12.5px]">{ok.length} of {res.parsed.length} lines ready to load</span>
        {issues.some(i => /space/.test(i.why)) && !fix && <Button size="sm" onClick={() => setFix(true)}>Remove the extra spaces and check again</Button>}</div>
      {bad.length > 0 && <div style={{ overflowX: 'auto' }}><table className="t compact bom-up-t"><thead><tr><th>Row</th><th>Column</th><th>Value</th><th>Problem</th></tr></thead>
        <tbody>{issues.map((i, k) => <tr key={k}><td className="mono">{i.row}</td><td>{i.col}</td><td className="mono">{i.value ? <span className="bom-up-val">{i.value.replace(/ /g, '·')}</span> : <span style={{ color: 'var(--ink-faint)' }}>empty</span>}</td><td style={{ color: 'var(--risk)' }}>{i.col} {i.why}</td></tr>)}</tbody></table>
        <div className="text-[11.5px] pt-1" style={{ color: 'var(--ink-faint)' }}>A · in a value is a space. Fix the sheet and upload again{spaceOnly ? ', or remove the spaces here' : ''}. Rows with a problem are not loaded.</div></div>}
      {ok.length > 0 && <details className="pt-2" open={!bad.length}><summary className="vlink text-[12px]">See the {ok.length} line{ok.length === 1 ? '' : 's'} to load</summary>
        <div style={{ overflowX: 'auto' }}><table className="t compact"><thead><tr><th>Row</th><th>Type</th><th>Item</th><th>Description</th><th className="num">Qty / pc</th><th>UOM</th><th className="num">Extra %</th><th>HSN</th><th>Supplied by</th><th>Vendor</th><th className="num">Rate</th><th className="num">GST</th></tr></thead>
          <tbody>{ok.map(p => <tr key={p.row}><td className="mono">{p.row}</td><td>{p.line.kind}</td><td className="font-medium">{p.line.item}</td><td>{p.line.spec ?? ''}</td><td className="num">{p.line.qtyPerPc ?? '—'}</td><td>{p.line.unit}</td><td className="num">{p.line.wastagePct ?? ''}</td><td>{p.line.hsn ?? ''}</td><td>{p.line.suppliedBy === 'nominated' ? 'BSC vendor' : p.line.suppliedBy === 'bsc' ? 'BSC' : p.line.suppliedBy === 'factory' ? 'Factory' : ''}</td><td>{p.line.vendor ?? ''}</td><td className="num">{p.line.rate ?? ''}</td><td className="num">{p.line.gstPct != null ? `${p.line.gstPct}%` : ''}</td></tr>)}</tbody></table></div></details>}
      <div className="flex gap-2 items-center flex-wrap pt-3">
        <Button variant="primary" disabled={!ok.length || bad.length > 0} onClick={() => { onApply(ok.map(p => p.line), 'replace'); reset(); }}>Replace the BOM with these {ok.length}</Button>
        {hasLines && <Button disabled={!ok.length || bad.length > 0} onClick={() => { onApply(ok.map(p => p.line), 'add'); reset(); }}>Add to the BOM</Button>}
        {bad.length > 0 && ok.length > 0 && <Button variant="ghost" onClick={() => { onApply(ok.map(p => p.line), hasLines ? 'add' : 'replace'); reset(); }}>Load only the {ok.length} good line{ok.length === 1 ? '' : 's'}</Button>}
        <Button variant="ghost" onClick={reset}>Cancel</Button>
        <span className="text-[11.5px]" style={{ color: 'var(--ink-faint)' }}>nothing changes until you pick one; save the BOM after</span>
      </div>
    </div>}
  </div>;
}
