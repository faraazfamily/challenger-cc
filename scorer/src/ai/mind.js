// The AI helper of the scorer app: our own, on the phone, with no internet, key or cost. A question
// and the tables of aidata.js go in; the answer and its dashboard come out (backend-go/ai/mind.py).
import { language, understand } from './nlu.js';
import { make } from './boards.js';
import { write } from './write.js';

export function answer(question, tables, info = null, lang = 'en', before = '') {
  const meant = understand(question, tables, before);
  return {
    answer: write(meant, language(question, lang), tables, meant.career ? null : info).join('\n'),
    title: '', widgets: make(meant, tables), mode: 'own', understood: meant.intent !== null,
  };
}
