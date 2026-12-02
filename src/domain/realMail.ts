/* 2 Dec 2026: every "Send ✉" in RTW also sends a real mail through /api/send-mail (Resend).
   The server sends it only to the prototype owner's inbox; the To/Cc show inside the mail. Local dev has no /api, so it says so. */
import type { Mail } from './rtwPack';
import type { MailFile } from './invoicePdf';
import { useAppStore } from '../store';

export async function sendRealMail(mail: Pick<Mail, 'to' | 'cc' | 'subject' | 'body' | 'attachments' | 'html'>, label?: string, files?: MailFile[]): Promise<void> {
  const toast = (t: string, tone?: 'ok' | 'warn') => useAppStore.getState().toast(t, tone);
  if (import.meta.env.DEV) { toast('Real mail goes only from the deployed RTW site, not from localhost.', 'warn'); return; }
  const size = (files ?? []).reduce((n, f) => n + f.content.length, 0);
  if (size > 4_200_000) { toast('Real mail not sent: the attachments are over about 3 MB in all. Remove a file and send again.', 'warn'); return; }
  try {
    const r = await fetch('/api/send-mail', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...mail, label: label ?? null, files: files ?? [] }) });
    const out = await r.json().catch(() => ({}));
    toast(r.ok ? `Mail sent${files?.length ? ` with ${files.map(f => f.filename).join(', ')}` : ''}.` : `Real mail not sent: ${out.error ?? r.status}`, r.ok ? 'ok' : 'warn');
  } catch { toast('Real mail not sent: no connection to the mail service.', 'warn'); }
}
