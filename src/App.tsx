import { useEffect, useState } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ToastProvider, useToast } from './components/Toast';
import { Intro } from './components/Intro';
import { BottomNav } from './components/BottomNav';
import { OfflineBanner } from './components/OfflineBanner';
import { useAuth } from './store/auth';
import { introSeen, usePrefs } from './store/prefs';
import { removeBootSplash } from './lib/startup';
import { onNeedRefresh } from './lib/pwa';
import { initInstallPrompt, canInstallPrompt } from './lib/install';
import { markInstallReminderShown, shouldRemindInstall } from './lib/storage';
import { unlockSounds } from './lib/sound';
import Home from './screens/Home';
import Lobby from './screens/Lobby';
import Earn from './screens/Earn';
import Profile from './screens/Profile';
import Leaderboard from './screens/Leaderboard';
import Pot from './screens/Pot';
import HowToPlay from './screens/HowToPlay';
import Register from './screens/Register';
import Login from './screens/Login';
import Room from './screens/Room';
import NotFound from './screens/NotFound';

function UpdateWatcher() {
  const toast = useToast();
  useEffect(
    () =>
      onNeedRefresh((reload) => {
        toast.push({
          kind: 'gold',
          message: 'New version ready.',
          actionLabel: 'Refresh',
          onAction: reload,
          duration: 0,
        });
      }),
    [toast],
  );
  return null;
}

/** Gently re-nudges installing on the 3rd+ session (at most once a week). */
function InstallReminder() {
  const toast = useToast();
  useEffect(() => {
    if (!shouldRemindInstall() || !canInstallPrompt()) return;
    const t = setTimeout(() => {
      toast.push({
        kind: 'gold',
        message: 'Loving Gully Ctrl? Add it to your home screen.',
        actionLabel: 'Install',
        duration: 8000,
      });
      markInstallReminderShown();
    }, 12000);
    return () => clearTimeout(t);
  }, [toast]);
  return null;
}

function useFirstGestureUnlock() {
  useEffect(() => {
    const once = () => {
      unlockSounds();
      window.removeEventListener('pointerdown', once);
    };
    window.addEventListener('pointerdown', once, { once: true });
    return () => window.removeEventListener('pointerdown', once);
  }, []);
}

function Shell({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const bare = /^\/room\//.test(location.pathname);
  return (
    <div className="mx-auto min-h-dvh w-full max-w-lg safe-x">
      <main className={bare ? '' : 'pb-nav'}>{children}</main>
      {!bare && <BottomNav />}
    </div>
  );
}

export default function App() {
  const init = useAuth((s) => s.init);
  const markIntroDone = usePrefs((s) => s.markIntroDone);
  const [showIntro, setShowIntro] = useState(!introSeen());

  useEffect(() => {
    removeBootSplash();
    initInstallPrompt();
    void init();
  }, [init]);
  useFirstGestureUnlock();

  return (
    <ToastProvider>
      <UpdateWatcher />
      <InstallReminder />
      <OfflineBanner />
      {showIntro && (
        <Intro
          onDone={() => {
            markIntroDone();
            setShowIntro(false);
          }}
        />
      )}
      <Shell>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/home" element={<Navigate to="/" replace />} />
          <Route path="/lobby" element={<Lobby />} />
          <Route path="/earn" element={<Earn />} />
          <Route path="/profile" element={<Profile />} />
          <Route path="/leaderboard" element={<Leaderboard />} />
          <Route path="/pot" element={<Pot />} />
          <Route path="/how-to-play" element={<HowToPlay />} />
          <Route path="/register" element={<Register />} />
          <Route path="/login" element={<Login />} />
          <Route path="/room/:code" element={<Room />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Shell>
    </ToastProvider>
  );
}
