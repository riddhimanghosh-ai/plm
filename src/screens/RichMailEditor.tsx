/* 2 Dec 2026: the mail body as Gmail edits it: bold, italic, underline, strike, size, colour, highlight, lists, indent,
   alignment, links, quote, clear formatting, undo and redo. The HTML goes out as the mail; the plain text rides along. */
import { useEffect, useRef, useState } from 'react';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export const textToHtml = (t: string) => t.split('\n').map(l => l ? `<div>${esc(l)}</div>` : '<div><br></div>').join('');
/* only formatting survives: no scripts, styles from outside, event handlers or javascript: links */
export function cleanHtml(html: string): string {
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
  const OK = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'DIV', 'P', 'BR', 'SPAN', 'FONT', 'UL', 'OL', 'LI', 'A', 'BLOCKQUOTE', 'H1', 'H2', 'H3', 'SUB', 'SUP']);
  const walk = (n: Element) => { [...n.children].forEach(c => {
    if (!OK.has(c.tagName)) { if (['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT'].includes(c.tagName)) c.remove(); else { walk(c); c.replaceWith(...c.childNodes); } return; }
    [...c.attributes].forEach(a => { const keep = (a.name === 'href' && c.tagName === 'A' && /^(https?:|mailto:)/i.test(a.value)) || a.name === 'style' || (c.tagName === 'FONT' && ['color', 'size', 'face'].includes(a.name));
      if (!keep || /expression|url\(/i.test(a.value)) c.removeAttribute(a.name); });
    if (c.tagName === 'A') { c.setAttribute('target', '_blank'); c.setAttribute('rel', 'noopener'); }
    walk(c); }); };
  const root = doc.body.firstElementChild as Element; walk(root); return root.innerHTML;
}

const B = ({ t, on, title, children }: { t?: boolean; on: () => void; title: string; children: React.ReactNode }) =>
  <button type="button" className={`rme-b${t ? ' on' : ''}`} title={title} aria-label={title} onMouseDown={e => { e.preventDefault(); on(); }}>{children}</button>;

export function RichMailEditor({ html, onChange }: { html: string; onChange: (html: string, text: string) => void }) {
  const ref = useRef<HTMLDivElement>(null); const [, bump] = useState(0); const [menu, setMenu] = useState<'size' | 'color' | null>(null);
  useEffect(() => { if (ref.current && ref.current.innerHTML !== html) ref.current.innerHTML = html; }, []);   // set once; the editor owns it after
  const emit = () => { const el = ref.current; if (!el) return; onChange(cleanHtml(el.innerHTML), el.innerText.replace(/\n{3,}/g, '\n\n').trimEnd()); bump(x => x + 1); };
  const cmd = (c: string, v?: string) => { ref.current?.focus(); document.execCommand('styleWithCSS', false, c === 'hiliteColor' || c === 'foreColor' ? 'true' : 'false'); document.execCommand(c, false, v); emit(); };
  const st = (c: string) => { try { return document.queryCommandState(c); } catch { return false; } };
  const link = () => { const sel = window.getSelection(); const url = window.prompt('Link to (https://… or mailto:…)', 'https://'); if (!url || url === 'https://') return;
    if (!/^(https?:|mailto:)/i.test(url)) { window.alert('Use a link that starts with https:// or mailto:'); return; }
    if (sel && sel.toString()) cmd('createLink', url); else cmd('insertHTML', `<a href="${esc(url)}">${esc(url)}</a>`); };
  const COLORS = ['#000000', '#444444', '#888888', '#d93025', '#e37400', '#f9ab00', '#188038', '#1a73e8', '#a142f4', '#1f5c42'];
  return <div className="rme">
    <div className="rme-bar" role="toolbar" aria-label="Formatting">
      <B on={() => cmd('undo')} title="Undo (Ctrl+Z)">↶</B><B on={() => cmd('redo')} title="Redo (Ctrl+Y)">↷</B><span className="rme-sep" />
      <span className="rme-pop"><B on={() => setMenu(m => m === 'size' ? null : 'size')} title="Text size"><span style={{ fontSize: 13 }}>T</span><span style={{ fontSize: 9 }}>T</span> ▾</B>
        {menu === 'size' && <div className="rme-menu">{[['Small', '2'], ['Normal', '3'], ['Large', '5'], ['Huge', '6']].map(([l, v]) => <button key={v} type="button" onMouseDown={e => { e.preventDefault(); cmd('fontSize', v); setMenu(null); }} style={{ fontSize: v === '2' ? 11 : v === '3' ? 13 : v === '5' ? 17 : 21 }}>{l}</button>)}</div>}</span>
      <span className="rme-sep" />
      <B t={st('bold')} on={() => cmd('bold')} title="Bold (Ctrl+B)"><b>B</b></B>
      <B t={st('italic')} on={() => cmd('italic')} title="Italic (Ctrl+I)"><i style={{ fontFamily: 'Georgia, serif' }}>I</i></B>
      <B t={st('underline')} on={() => cmd('underline')} title="Underline (Ctrl+U)"><u>U</u></B>
      <B t={st('strikeThrough')} on={() => cmd('strikeThrough')} title="Strikethrough"><s>S</s></B>
      <span className="rme-pop"><B on={() => setMenu(m => m === 'color' ? null : 'color')} title="Text colour and highlight"><span style={{ borderBottom: '3px solid #d93025', lineHeight: 1 }}>A</span> ▾</B>
        {menu === 'color' && <div className="rme-menu rme-colors"><div className="rme-cap">Text</div><div className="rme-sw">{COLORS.map(c => <button key={c} type="button" style={{ background: c }} title={c} onMouseDown={e => { e.preventDefault(); cmd('foreColor', c); setMenu(null); }} />)}</div>
          <div className="rme-cap">Highlight</div><div className="rme-sw">{['#ffffff', '#fff475', '#ccff90', '#a7ffeb', '#cbf0f8', '#fdcfe8', '#fbbc04'].map(c => <button key={c} type="button" style={{ background: c }} title={c} onMouseDown={e => { e.preventDefault(); cmd('hiliteColor', c); setMenu(null); }} />)}</div></div>}</span>
      <span className="rme-sep" />
      <B on={() => cmd('justifyLeft')} title="Align left">≡</B><B on={() => cmd('justifyCenter')} title="Align centre">☰</B>
      <B t={st('insertOrderedList')} on={() => cmd('insertOrderedList')} title="Numbered list">1.</B>
      <B t={st('insertUnorderedList')} on={() => cmd('insertUnorderedList')} title="Bulleted list">•</B>
      <B on={() => cmd('outdent')} title="Indent less">⇤</B><B on={() => cmd('indent')} title="Indent more">⇥</B>
      <B on={() => cmd('formatBlock', 'blockquote')} title="Quote">❝</B>
      <span className="rme-sep" />
      <B on={link} title="Insert link (Ctrl+K)">🔗</B>
      <B on={() => cmd('removeFormat')} title="Remove formatting">T̸</B>
    </div>
    <div ref={ref} className="rme-body" contentEditable suppressContentEditableWarning onInput={emit} onKeyUp={() => bump(x => x + 1)} onMouseUp={() => bump(x => x + 1)}
      onKeyDown={e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); link(); } }}
      onPaste={e => { e.preventDefault(); const h = e.clipboardData.getData('text/html'); if (h) document.execCommand('insertHTML', false, cleanHtml(h)); else document.execCommand('insertText', false, e.clipboardData.getData('text/plain')); emit(); }} />
  </div>;
}
