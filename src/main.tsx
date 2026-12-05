import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './auth.tsx';
import Login from './pages/Login.tsx';
import Lobby from './pages/Lobby.tsx';
import OnlineGame from './pages/OnlineGame.tsx';
import LocalGame from './pages/LocalGame.tsx';
import BattleTest from './pages/BattleTest.tsx';
import Campaign from './pages/Campaign.tsx';
import OnlineCampaign from './pages/OnlineCampaign.tsx';
import { LibraryList, Replay } from './pages/Library.tsx';
import { lazy, Suspense } from 'react';
const DevTwoPlayer = import.meta.env.DEV ? lazy(() => import('./pages/DevTwoPlayer.tsx')) : null;
const DevSpectator = import.meta.env.DEV ? lazy(() => import('./pages/DevSpectator.tsx')) : null;
const DevPieces = import.meta.env.DEV ? lazy(() => import('./pages/DevPieces.tsx')) : null;
import UpdateBanner from './components/UpdateBanner.tsx';
import './styles.css';

function Protected({ children }: { children: JSX.Element }) {
  const { user, ready } = useAuth();
  if (!ready) return <div className="page"><p className="rule">Lade …</p></div>;
  return user ? children : <Login />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthProvider>
      <UpdateBanner />
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Protected><Lobby /></Protected>} />
          <Route path="/spiel/:id" element={<Protected><OnlineGame /></Protected>} />
          <Route path="/lokal" element={<LocalGame />} />
          <Route path="/schlacht" element={<BattleTest />} />
          <Route path="/kampagne" element={<Campaign />} />
          <Route path="/kampagne/:id" element={<Protected><OnlineCampaign /></Protected>} />
          <Route path="/bibliothek" element={<LibraryList />} />
          <Route path="/bibliothek/lokal/:id" element={<Replay />} />
          <Route path="/bibliothek/online/:id" element={<Protected><Replay /></Protected>} />
          {DevPieces && <Route path="/dev/figuren" element={<Suspense fallback={null}><DevPieces /></Suspense>} />}
          {DevSpectator && <Route path="/dev/zuschauen" element={<Suspense fallback={null}><DevSpectator /></Suspense>} />}
          {DevTwoPlayer && <Route path="/dev/kampagne-zwei" element={<Suspense fallback={null}><DevTwoPlayer /></Suspense>} />}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  </StrictMode>,
);
