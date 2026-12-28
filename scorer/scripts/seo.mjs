// Pages that search engines can read, written into dist/ after the build: the cricket rules of
// the AI helper (src/ai/brain.json) as plain pages, one for each language, and the sitemap.
// Run by "npm run build". The app itself is one page that needs JavaScript; these do not.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const SITE = 'https://cricketscorer-app.vercel.app';
const dist = new URL('../dist/', import.meta.url);
const { laws } = JSON.parse(readFileSync(new URL('../src/ai/brain.json', import.meta.url), 'utf8'));

// path: where the page lives; code: for hreflang; key: the language in brain.json
const PAGES = [
  { key: 'en', code: 'en', path: '/cricket-rules/', name: 'English', title: 'Cricket Rules in Simple Words: Out or Not Out?', intro: `${laws.length} cricket rules explained simply, each with its Law number: stumping, LBW, run out, no ball, wide, catch on the boundary and more. Ask the same questions by voice or text in the free Cricket Scorer app, even without internet.`, law: 'Law', open: 'Open Cricket Scorer (free)', note: "These are short explanations in our own words of the MCC Laws of Cricket. Your tournament's own rules can differ, and the umpire's decision is final.", other: 'Other languages' },
  { key: 'hx', code: 'hi-Latn', path: '/cricket-rules/hinglish/', name: 'Hinglish', title: 'Cricket ke Rules Aasan Bhasha Mein: Out Hai Ya Nahi?', intro: `Cricket ke ${laws.length} rules aasan Hinglish mein, Law number ke saath: stumping, LBW, run out, no ball, wide, boundary par catch aur bhi. Yahi sawaal free Cricket Scorer app mein bol kar ya likh kar poochho, bina internet ke bhi.`, law: 'Law', open: 'Cricket Scorer kholo (free)', note: 'Yeh MCC Laws of Cricket ki hamare apne shabdon mein chhoti samjhaish hai. Aapke tournament ke rule alag ho sakte hain, aur umpire ka faisla aakhri hai.', other: 'Doosri bhasha' },
  { key: 'hi', code: 'hi', path: '/cricket-rules/hi/', name: 'हिन्दी', title: 'क्रिकेट के नियम आसान भाषा में: आउट है या नहीं?', intro: `क्रिकेट के ${laws.length} नियम आसान हिन्दी में, नियम संख्या के साथ: स्टंपिंग, एलबीडब्ल्यू, रन आउट, नो बॉल, वाइड, बाउंड्री पर कैच और भी। यही सवाल मुफ़्त Cricket Scorer ऐप में बोलकर या लिखकर पूछें, बिना इंटरनेट के भी।`, law: 'नियम', open: 'Cricket Scorer खोलें (मुफ़्त)', note: 'यह एमसीसी के क्रिकेट नियमों की हमारे अपने शब्दों में छोटी व्याख्या है। आपके टूर्नामेंट के नियम अलग हो सकते हैं, और अंपायर का फ़ैसला आख़िरी है।', other: 'दूसरी भाषाएँ' },
  { key: 'mr', code: 'mr', path: '/cricket-rules/mr/', name: 'मराठी', title: 'क्रिकेटचे नियम सोप्या भाषेत: बाद की नाबाद?', intro: `क्रिकेटचे ${laws.length} नियम सोप्या मराठीत, नियम क्रमांकासह: यष्टिचीत, पायचीत, धावबाद, नो बॉल, वाइड, सीमारेषेवर झेल आणि बरेच काही. हेच प्रश्न मोफत Cricket Scorer ॲपमध्ये बोलून किंवा लिहून विचारा, इंटरनेटशिवायही.`, law: 'नियम', open: 'Cricket Scorer उघडा (मोफत)', note: 'हे एमसीसीच्या क्रिकेट नियमांचे आमच्या शब्दांतील छोटे स्पष्टीकरण आहे. तुमच्या स्पर्धेचे नियम वेगळे असू शकतात, आणि पंचाचा निर्णय अंतिम असतो.', other: 'इतर भाषा' },
  { key: 'ur', code: 'ur', dir: 'rtl', path: '/cricket-rules/ur/', name: 'اردو', title: 'کرکٹ کے قوانین آسان زبان میں: آؤٹ ہے یا نہیں؟', intro: `کرکٹ کے ${laws.length} قوانین آسان اردو میں، قانون نمبر کے ساتھ: اسٹمپنگ، ایل بی ڈبلیو، رن آؤٹ، نو بال، وائیڈ، باؤنڈری پر کیچ اور بھی۔ یہی سوال مفت Cricket Scorer ایپ میں بول کر یا لکھ کر پوچھیں، بغیر انٹرنیٹ کے بھی۔`, law: 'قانون', open: 'Cricket Scorer کھولیں (مفت)', note: 'یہ ایم سی سی کے کرکٹ قوانین کی ہمارے اپنے الفاظ میں مختصر وضاحت ہے۔ آپ کے ٹورنامنٹ کے قواعد مختلف ہو سکتے ہیں، اور امپائر کا فیصلہ حتمی ہے۔', other: 'دوسری زبانیں' },
  { key: 'ar', code: 'ar', dir: 'rtl', path: '/cricket-rules/ar/', name: 'العربية', title: 'قوانين الكريكيت بكلمات بسيطة: خارج أم لا؟', intro: `${laws.length} قاعدة في الكريكيت بشرح بسيط مع رقم القانون: الستامبنغ، LBW، الرن آوت، النو بول، الوايد، الالتقاط عند الحد وغيرها. اطرح الأسئلة نفسها بالصوت أو الكتابة في تطبيق Cricket Scorer المجاني، حتى دون إنترنت.`, law: 'القانون', open: 'افتح Cricket Scorer (مجاني)', note: 'هذا شرح مختصر بكلماتنا لقوانين الكريكيت الصادرة عن MCC. قد تختلف قواعد بطولتك، وقرار الحكم نهائي.', other: 'لغات أخرى' },
];

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// "Stumped: OUT if ..." is a heading and its explanation
function parts(text) {
  const at = text.search(/[:：]/);
  return at > 0 && at < 80 ? [text.slice(0, at).trim(), text.slice(at + 1).trim()] : [text.split(/[.।۔]/)[0], text];
}

const CSS = `*{box-sizing:border-box}body{margin:0;background:#090d16;color:#e8eef7;font:17px/1.65 Inter,system-ui,-apple-system,"Segoe UI",Roboto,"Noto Sans","Noto Sans Devanagari","Noto Naskh Arabic",sans-serif}
main{max-width:760px;margin:0 auto;padding:24px 18px 64px}a{color:#7ad7f2}h1{font-size:1.9rem;line-height:1.25;margin:18px 0 10px}h2{font-size:1.15rem;margin:0 0 6px;color:#fff}
.top{display:flex;align-items:center;gap:10px;font-weight:700;color:#fff;text-decoration:none}.top img{border-radius:9px}
.go{display:inline-block;margin:14px 0 8px;padding:12px 18px;border-radius:12px;background:#3bb6dc;color:#071018;font-weight:700;text-decoration:none}
section{margin:14px 0;padding:14px 16px;border:1px solid #1d2638;border-radius:14px;background:#0d1320}section p{margin:0}
.law{display:inline-block;margin-bottom:6px;padding:1px 9px;border-radius:99px;background:rgba(59,182,220,.14);color:#7ad7f2;font-size:.8rem;font-weight:600}
.small{color:#9fb0c8;font-size:.9rem}nav{margin:26px 0 0}nav a{display:inline-block;margin:0 10px 6px 0}`;

function page(p) {
  const url = SITE + p.path;
  const items = laws.map((l) => ({ id: l.id.replaceAll('_', '-'), law: l.law, head: parts(l.text[p.key])[0], body: parts(l.text[p.key])[1] }));
  const faq = { '@context': 'https://schema.org', '@type': 'FAQPage', inLanguage: p.code, mainEntity: items.map((x) => ({ '@type': 'Question', name: x.head, acceptedAnswer: { '@type': 'Answer', text: x.body } })) };
  const desc = p.intro.length > 300 ? `${p.intro.slice(0, 297)}...` : p.intro;
  return `<!doctype html>
<html lang="${p.code}"${p.dir ? ` dir="${p.dir}"` : ''}>
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${esc(p.title)} | Cricket Scorer</title>
<meta name="description" content="${esc(desc)}" />
<link rel="canonical" href="${url}" />
${PAGES.map((o) => `<link rel="alternate" hreflang="${o.code}" href="${SITE + o.path}" />`).join('\n')}
<link rel="alternate" hreflang="x-default" href="${SITE}/cricket-rules/" />
<link rel="icon" href="/favicon.ico" sizes="any" />
<meta name="theme-color" content="#090d16" />
<meta property="og:site_name" content="Cricket Scorer" />
<meta property="og:type" content="article" />
<meta property="og:url" content="${url}" />
<meta property="og:title" content="${esc(p.title)}" />
<meta property="og:description" content="${esc(desc)}" />
<meta property="og:image" content="${SITE}/icon-512.png" />
<meta name="twitter:card" content="summary" />
<style>${CSS}</style>
<script type="application/ld+json">${JSON.stringify(faq).replace(/</g, '\\u003c')}</script>
</head>
<body>
<main>
<a class="top" href="/"><img src="/icon-192.png" alt="" width="36" height="36" /> Cricket Scorer</a>
<h1>${esc(p.title)}</h1>
<p>${esc(p.intro)}</p>
<a class="go" href="/">${esc(p.open)}</a>
${items.map((x) => `<section id="${x.id}">${x.law ? `<span class="law">${esc(p.law)} ${esc(x.law)}</span>` : ''}<h2>${esc(x.head)}</h2><p>${esc(x.body)}</p></section>`).join('\n')}
<p class="small">${esc(p.note)}</p>
<a class="go" href="/">${esc(p.open)}</a>
<nav class="small" aria-label="${esc(p.other)}">${esc(p.other)}: ${PAGES.filter((o) => o !== p).map((o) => `<a href="${o.path}" hreflang="${o.code}" lang="${o.code}">${esc(o.name)}</a>`).join(' ')}</nav>
</main>
</body>
</html>
`;
}

PAGES.forEach((p) => {
  const dir = new URL(`.${p.path}`, dist);
  mkdirSync(dir, { recursive: true });
  writeFileSync(new URL('index.html', dir), page(p));
});

const today = new Date().toISOString().slice(0, 10);
const alternates = PAGES.map((o) => `<xhtml:link rel="alternate" hreflang="${o.code}" href="${SITE + o.path}"/>`).join('');
writeFileSync(new URL('sitemap.xml', dist), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
  <url><loc>${SITE}/</loc><lastmod>${today}</lastmod></url>
${PAGES.map((p) => `  <url><loc>${SITE + p.path}</loc><lastmod>${today}</lastmod>${alternates}</url>`).join('\n')}
</urlset>
`);
console.log(`seo: ${PAGES.length} rules pages with ${laws.length} rules each, and the sitemap`);
