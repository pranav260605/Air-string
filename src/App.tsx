import { useState } from 'react';
import { useSettings } from './hooks/useSettings';
import { Landing } from './pages/Landing';
import { Workspace } from './pages/Workspace';

export default function App() {
  const { settings, update, reset } = useSettings();
  const [screen, setScreen] = useState<'landing' | 'play' | 'demo'>('landing');
  if (screen === 'landing') return <Landing onPlay={() => setScreen('play')} onDemo={() => setScreen('demo')} />;
  return <Workspace key={screen} settings={settings} update={update} reset={reset} initialAction={screen} onExit={() => setScreen('landing')} />;
}
