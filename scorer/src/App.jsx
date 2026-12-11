import { DialogProvider } from './Dialog';
import Home from './Home';
import LanguagePicker from './LanguagePicker';
import { useLanguage } from './i18n';

export default function App() {
  useLanguage(); // redraws every screen when the language changes
  return (
    <DialogProvider>
      <header className="appbar">
        <a href="/" className="appbar-brand">
          <img src="/crest-sm.webp" width="34" height="34" alt="" />
          <span>Challengers <em>Scorer</em></span>
        </a>
        <LanguagePicker />
      </header>
      <main className="page">
        <Home />
      </main>
    </DialogProvider>
  );
}
