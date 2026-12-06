import { useEffect, useState } from 'react';
import { Button } from './Button';
import {
  canInstallPrompt,
  detectPlatform,
  isStandalone,
  isiOSChrome,
  needsBrowserSwitch,
  promptInstall,
  subscribeInstall,
} from '../lib/install';
import { useToast } from './Toast';

/** A compact install call-to-action used on Home / Profile / intro. */
export function InstallButton({
  size = 'md',
  full,
  label = 'Install App',
  className = '',
}: {
  size?: 'sm' | 'md' | 'lg';
  full?: boolean;
  label?: string;
  className?: string;
}) {
  const [, force] = useState(0);
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  useEffect(() => subscribeInstall(() => force((n) => n + 1)), []);

  if (isStandalone()) return null;
  const platform = detectPlatform();

  const onAndroid = async () => {
    if (canInstallPrompt()) {
      setBusy(true);
      const res = await promptInstall();
      setBusy(false);
      if (res === 'accepted') toast.push({ kind: 'success', message: 'Installing Gully Ctrl…' });
      return;
    }
    toast.push({
      kind: 'info',
      message: 'Tap the ⋮ menu → “Install app” / “Add to Home screen”.',
      duration: 5200,
    });
  };

  const onIOS = () => {
    toast.push({
      kind: 'info',
      message: isiOSChrome()
        ? 'Open this page in Safari first, then Share → Add to Home Screen.'
        : 'Tap Share ⤴ at the bottom, then “Add to Home Screen”.',
      duration: 6000,
    });
  };

  const onClick = () => {
    if (needsBrowserSwitch()) {
      toast.push({
        kind: 'info',
        message: 'Open this link in Safari (iPhone) or Chrome (Android) to install.',
        duration: 6000,
      });
      return;
    }
    if (platform === 'ios') onIOS();
    else void onAndroid();
  };

  if (platform === 'ios' && !canInstallPrompt() && !isiOSChrome()) {
    // iOS still gets an "install" affordance — it just explains the manual steps.
  }
  return (
    <Button variant="secondary" size={size} full={full} onClick={onClick} loading={busy} className={className}>
      ⬇︎ {label}
    </Button>
  );
}

/** Detailed install instructions, used by the intro carousel + “How to install”. */
export function InstallInstructions({ compact = false }: { compact?: boolean }) {
  const platform = detectPlatform();
  const browserSwitch = needsBrowserSwitch();
  const [installed, setInstalled] = useState(isStandalone());
  useEffect(() => subscribeInstall(() => setInstalled(isStandalone())), []);

  if (platform === 'ios') {
    return (
      <div className={`space-y-3 ${compact ? 'text-sm' : ''}`}>
        {browserSwitch && (
          <div className="rounded-xl border border-marigold/50 bg-marigold/10 p-3 text-sm">
            <strong className="text-marigold">Open in Safari first.</strong> Tap the ⋯ / share menu
            at the top and choose “Open in Safari”, then follow the steps below.
          </div>
        )}
        <ol className="space-y-2">
          <li className="flex items-start gap-3">
            <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gold/20 font-num text-xs text-gold">
              1
            </span>
            <span>
              Tap the <strong>Share</strong> icon <span className="font-num">⎙</span> in Safari’s
              toolbar.
            </span>
          </li>
          <li className="flex items-start gap-3">
            <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gold/20 font-num text-xs text-gold">
              2
            </span>
            <span>
              Scroll and tap <strong>“Add to Home Screen”</strong>.
            </span>
          </li>
          <li className="flex items-start gap-3">
            <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gold/20 font-num text-xs text-gold">
              3
            </span>
            <span>
              Tap <strong>“Add”</strong> — the gold chip appears on your home screen.
            </span>
          </li>
        </ol>
        {installed && <p className="text-sm text-mint">Installed — you’re running the app. 🎉</p>}
      </div>
    );
  }

  return (
    <div className={`space-y-3 ${compact ? 'text-sm' : ''}`}>
      {browserSwitch ? (
        <div className="rounded-xl border border-marigold/50 bg-marigold/10 p-3 text-sm">
          <strong className="text-marigold">Open in Chrome first.</strong> Tap the ⋯ menu in this
          in-app browser and choose “Open in browser”, then install.
        </div>
      ) : (
        <p className="text-dusty">
          {platform === 'desktop'
            ? 'Click the install icon in your browser’s address bar, or use the button below.'
            : 'Tap the Install button below. If it doesn’t appear, use the ⋮ menu → “Install app”.'}
        </p>
      )}
      <InstallButton full />
      <p className="text-xs text-dusty">
        On Chrome you can also use <span className="font-num">⋮</span> → “Add to Home screen”.
      </p>
      {installed && <p className="text-sm text-mint">Installed — you’re running the app. 🎉</p>}
    </div>
  );
}
