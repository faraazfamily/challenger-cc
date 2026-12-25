// Sending things out of the app: the scorecard PDF, a match file, a line of score.
// A phone's share sheet only opens straight from a tap, so anything slow (loading the PDF maker,
// building the PDF) happens BEFORE the "Share now" button is shown, never between tap and share.
import { matchTitle } from './engine.js';

export const UPLOAD_URL = 'https://challenger-cc.vercel.app/admin?tab=upload-scorecard';

let pdfModule = null;
// The PDF maker stays a separate download; this fetches it ahead of the tap (and again after a failure).
export function preloadPdf() {
  if (!pdfModule) pdfModule = import('./pdf.js').catch((e) => { pdfModule = null; throw e; });
  return pdfModule;
}

export function pdfName(match) {
  const name = matchTitle(match).replace(/[^\w ]+/g, '').replace(/\s+/g, ' ').trim();
  return `${/[A-Za-z0-9]/.test(name) ? name : 'scorecard'}.pdf`;
}

export function asFile(parts, name, type) {
  try { return new File(parts, name, { type }); } catch { const b = new Blob(parts, { type }); b.name = name; return b; }
}

export async function makePdfFile(match) {
  const { buildPdf } = await preloadPdf();
  return asFile([buildPdf(match).output('blob')], pdfName(match), 'application/pdf');
}

// The match file twice over: phones share .json rarely, plain text nearly always. Restore reads both.
export function matchFiles(text, baseName) {
  return [asFile([text], `${baseName}.json`, 'application/json'), asFile([text], `${baseName}.txt`, 'text/plain')];
}

export function canShareFile(file) {
  try { return !!file && typeof File !== 'undefined' && file instanceof File && !!navigator.share && !!navigator.canShare && navigator.canShare({ files: [file] }); } catch { return false; }
}

// Today's way: the file lands in the phone's downloads.
export function saveFile(file) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// Call straight from a tap. 'shared' | 'cancelled' | 'failed'
export async function shareFile(file, title) {
  try {
    await navigator.share({ files: [file], title });
    return 'shared';
  } catch (e) {
    return e?.name === 'AbortError' ? 'cancelled' : 'failed';
  }
}

// A text message: the share sheet where there is one, otherwise WhatsApp with the text filled in.
// Call straight from a tap. 'shared' | 'cancelled' | 'whatsapp' | 'failed'
export async function shareMessage(text) {
  if (navigator.share) {
    try { await navigator.share({ text }); return 'shared'; } catch (e) {
      if (e?.name === 'AbortError') return 'cancelled';
    }
  }
  try {
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
    return 'whatsapp';
  } catch {
    return 'failed';
  }
}
