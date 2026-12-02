/* 2 Dec 2026: real mail for the RTW prototype, through Resend (installed from the Vercel Marketplace).
   Safety: the prototype's addresses are made up, so every mail goes ONLY to MAIL_TO_OVERRIDE, with MAIL_CC_OVERRIDE in cc (the team's own inboxes).
   The addresses it was meant for are printed at the top of the mail. Nothing is ever sent to the To/Cc on the mail. */
const seen = new Map();   // a light per-instance limit so a public prototype cannot be used to flood the inbox
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export async function POST(request) {
  const key = process.env.RESEND_API_KEY; const inbox = process.env.MAIL_TO_OVERRIDE;
  if (!key || !inbox) return Response.json({ ok: false, error: 'Real mail is not set up yet (RESEND_API_KEY or MAIL_TO_OVERRIDE missing).' }, { status: 503 });
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown'; const now = Date.now();
  const hits = (seen.get(ip) ?? []).filter(t => now - t < 60 * 60 * 1000); if (hits.length >= 30) return Response.json({ ok: false, error: 'Too many mails from this browser in the last hour.' }, { status: 429 });
  seen.set(ip, [...hits, now]);
  let m; try { m = await request.json(); } catch { return Response.json({ ok: false, error: 'Bad request.' }, { status: 400 }); }
  const to = (m.to ?? []).slice(0, 20).map(String); const cc = (m.cc ?? []).slice(0, 20).map(String);
  const subject = String(m.subject ?? '').slice(0, 300); const body = String(m.body ?? '').slice(0, 20000); const att = (m.attachments ?? []).slice(0, 20).map(String);
  if (!subject || !body) return Response.json({ ok: false, error: 'A mail needs a subject and a body.' }, { status: 400 });
  const html = `<div style="font:13px/1.5 -apple-system,Segoe UI,Arial,sans-serif;color:#222">
    <div style="background:#fff7e0;border:1px solid #f0d58a;border-radius:6px;padding:8px 12px;margin-bottom:14px;font-size:12px">
      <b>BSC PLM · RTW prototype demo mail</b>${m.label ? ` · ${esc(m.label)}` : ''}<br>
      Meant for: <b>${esc(to.join(', ') || '—')}</b>${cc.length ? `<br>Cc: ${esc(cc.join(', '))}` : ''}<br>
      Sent only to the PLM team's inboxes; nobody on the list above received it.</div>
    <div style="white-space:pre-wrap">${esc(body)}</div>
    ${att.length ? `<div style="margin-top:14px;font-size:12px;color:#666">Attachments in PLM: ${esc(att.join(', '))}</div>` : ''}</div>`;
  const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: process.env.MAIL_FROM || (process.env.RESEND_EMAIL_DOMAIN ? `BSC PLM <plm@${process.env.RESEND_EMAIL_DOMAIN}>` : 'BSC PLM <onboarding@resend.dev>'), to: inbox.split(',').map(x => x.trim()).filter(Boolean), cc: (process.env.MAIL_CC_OVERRIDE ?? '').split(',').map(x => x.trim()).filter(Boolean), subject: `[PLM demo] ${subject}`, html, text: `Meant for: ${to.join(', ')}${cc.length ? `\nCc: ${cc.join(', ')}` : ''}\n\n${body}` }) });
  const out = await r.json().catch(() => ({}));
  if (!r.ok) return Response.json({ ok: false, error: out?.message ?? `Resend said ${r.status}` }, { status: 502 });
  return Response.json({ ok: true, id: out.id ?? null });
}
