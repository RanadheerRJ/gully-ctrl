import { NavLink } from 'react-router-dom';
import { motion } from 'framer-motion';

const ITEMS = [
  { to: '/', label: 'Home', icon: '🏠', end: true },
  { to: '/lobby', label: 'Lobby', icon: '🚪' },
  { to: '/earn', label: 'Earn', icon: '🪙' },
  { to: '/pot', label: 'Pot', icon: '💰' },
  { to: '/leaderboard', label: 'Ranks', icon: '🏆' },
  { to: '/profile', label: 'You', icon: '🫵' },
];

export function BottomNav() {
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-gold/20 bg-midnight/92 pb-[var(--safe-bottom)] backdrop-blur-lg"
    >
      <div className="mx-auto flex max-w-lg items-stretch justify-between px-2">
        {ITEMS.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) =>
              `relative flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl px-0.5 text-[9px] font-semibold uppercase tracking-wide transition-colors ${
                isActive ? 'text-gold' : 'text-dusty'
              }`
            }
          >
            {({ isActive }) => (
              <>
                {isActive && (
                  <motion.span
                    layoutId="nav-pill"
                    className="absolute inset-x-2 inset-y-1 -z-10 rounded-xl bg-gold/10 ring-1 ring-gold/20"
                    transition={{ type: 'spring', stiffness: 380, damping: 30 }}
                  />
                )}
                <span className="text-lg leading-none" aria-hidden>
                  {item.icon}
                </span>
                {item.label}
              </>
            )}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}
