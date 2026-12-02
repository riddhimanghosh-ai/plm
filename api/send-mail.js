import nodemailer from 'nodemailer';
/* 2 Dec 2026: real mail for the RTW prototype. Google Workspace first: Gmail SMTP as GMAIL_USER with an app password
   (GMAIL_APP_PASSWORD), so mails sit in that Gmail's Sent folder and replies come back to it. Resend is the fallback.
   Safety: the prototype's addresses are made up, so every mail goes ONLY to MAIL_TO_OVERRIDE, with MAIL_CC_OVERRIDE in cc (the team's own inboxes).
   The addresses it was meant for are printed at the top of the mail. Nothing is ever sent to the To/Cc on the mail. */
const seen = new Map();   // a light per-instance limit so a public prototype cannot be used to flood the inbox
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export async function POST(request) {
  const key = process.env.RESEND_API_KEY; const inbox = process.env.MAIL_TO_OVERRIDE; const gUser = process.env.GMAIL_USER; const gPass = process.env.GMAIL_APP_PASSWORD;
  if ((!key && !(gUser && gPass)) || !inbox) return Response.json({ ok: false, error: 'Real mail is not set up yet (RESEND_API_KEY or MAIL_TO_OVERRIDE missing).' }, { status: 503 });
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown'; const now = Date.now();
  const hits = (seen.get(ip) ?? []).filter(t => now - t < 60 * 60 * 1000); if (hits.length >= 30) return Response.json({ ok: false, error: 'Too many mails from this browser in the last hour.' }, { status: 429 });
  seen.set(ip, [...hits, now]);
  let m; try { m = await request.json(); } catch { return Response.json({ ok: false, error: 'Bad request.' }, { status: 400 }); }
  const to = (m.to ?? []).slice(0, 20).map(String); const cc = (m.cc ?? []).slice(0, 20).map(String);
  const subject = String(m.subject ?? '').slice(0, 300); const body = String(m.body ?? '').slice(0, 20000); const att = (m.attachments ?? []).slice(0, 20).map(String);
  const files = (Array.isArray(m.files) ? m.files : []).slice(0, 10).filter(f => f && typeof f.content === 'string' && f.content.length < 4_000_000).map(f => ({ filename: String(f.filename ?? 'file.pdf').slice(0, 120), content: f.content, encoding: 'base64' }));   // nodemailer infers the type from the file name
  const attached = new Set(files.map(f => f.filename));
  if (!subject || !body) return Response.json({ ok: false, error: 'A mail needs a subject and a body.' }, { status: 400 });
  const notAttached = att.filter(a => !attached.has(a));
  /* the editor's formatted body; scripts, handlers and non-http links are stripped again here */
  const rich = typeof m.html === 'string' && m.html.trim() ? m.html.slice(0, 60000).replace(/<(script|style|iframe|object|embed)[\s\S]*?<\/\1>/gi, '').replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '').replace(/(href|src)\s*=\s*("|')\s*(?!https?:|mailto:)[^"']*\2/gi, '') : null;
  const html = `<div style="font:14px/1.55 Arial,Helvetica,sans-serif;color:#222">
    ${rich ? rich : `<div style="white-space:pre-wrap">${esc(body)}</div>`}
    ${notAttached.length ? `<p style="margin-top:14px;font-size:12px;color:#666">Also on PLM: ${esc(notAttached.join(', '))}</p>` : ''}
    <hr style="border:none;border-top:1px solid #e5e5e5;margin:22px 0 8px">
    <div style="font-size:11px;color:#999">BSC PLM prototype${m.label ? ` · ${esc(m.label)}` : ''}. Meant for ${esc(to.join(', ') || '—')}${cc.length ? `, cc ${esc(cc.join(', '))}` : ''}; sent only to the PLM team.</div></div>`;
  const toList = inbox.split(',').map(x => x.trim()).filter(Boolean); const ccList = (process.env.MAIL_CC_OVERRIDE ?? '').split(',').map(x => x.trim()).filter(Boolean);
  const text = `${body}\n\n--\nBSC PLM prototype. Meant for ${to.join(', ')}${cc.length ? `, cc ${cc.join(', ')}` : ''}; sent only to the PLM team.`;
  if (gUser && gPass) {
    try {
      const tx = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user: gUser, pass: gPass } });
      const info = await tx.sendMail({ from: `Bombay Shirt Company · PLM <${gUser}>`, to: toList, cc: ccList, subject, html, text, attachments: files });
      return Response.json({ ok: true, id: info.messageId ?? null, via: 'gmail' });
    } catch (e) { return Response.json({ ok: false, error: `Gmail: ${e?.message ?? 'could not send'}` }, { status: 502 }); }
  }
  const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: process.env.MAIL_FROM || (process.env.RESEND_EMAIL_DOMAIN ? `BSC PLM <plm@${process.env.RESEND_EMAIL_DOMAIN}>` : 'BSC PLM <onboarding@resend.dev>'), to: inbox.split(',').map(x => x.trim()).filter(Boolean), cc: (process.env.MAIL_CC_OVERRIDE ?? '').split(',').map(x => x.trim()).filter(Boolean), subject, html, text, attachments: files.map(f => ({ filename: f.filename, content: f.content })) }) });
  const out = await r.json().catch(() => ({}));
  if (!r.ok) return Response.json({ ok: false, error: out?.message ?? `Resend said ${r.status}` }, { status: 502 });
  return Response.json({ ok: true, id: out.id ?? null });
}
