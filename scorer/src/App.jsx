import { DialogProvider } from './Dialog';
import Home from './Home';

export default function App() {
  return (
    <DialogProvider>
      <header className="appbar">
        <a href="/" className="appbar-brand">
          <img src="/crest-sm.webp" width="34" height="34" alt="" />
          <span>Challengers <em>Scorer</em></span>
        </a>
      </header>
      <main className="page">
        <Home />
      </main>
    </DialogProvider>
  );
}
