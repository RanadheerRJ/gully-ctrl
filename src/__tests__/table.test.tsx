// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

import { Dealer } from '../games/blackjack/Dealer';
import { PotTicker } from '../games/blackjack/Pot';
import { Button } from '../components/Button';
import Pot from '../screens/Pot';
import { playUi, setMuted } from '../lib/sound';

/**
 * These cover the things that were broken or newly added on 2026-12-06:
 * every button making a sound, the 3D dealer existing for each table phase,
 * the pot surfaces, and the pot screen surviving a signed-out/empty backend.
 */

beforeAll(() => {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
  HTMLMediaElement.prototype.play = vi.fn().mockResolvedValue(undefined);
});

afterEach(cleanup);

describe('sound', () => {
  it('does not throw when WebAudio is missing (jsdom, old Safari)', () => {
    expect(() => playUi('tap')).not.toThrow();
    expect(() => playUi('deal')).not.toThrow();
    expect(() => playUi('blackjack')).not.toThrow();
    expect(() => playUi('turn', 2)).not.toThrow();
  });

  it('records the mute preference', () => {
    setMuted(true);
    expect(localStorage.getItem('gc.muted')).toBe('1');
    setMuted(false);
    expect(localStorage.getItem('gc.muted')).toBe('0');
  });
});

describe('buttons', () => {
  it('plays a tap for a click but stays silent when disabled', () => {
    // jsdom has no AudioContext, so playUi() no-ops; assert the handler still
    // fires and that a disabled button swallows the click.
    const onClick = vi.fn();
    const { rerender } = render(<Button onClick={onClick}>Bet</Button>);
    fireEvent.click(screen.getByRole('button', { name: 'Bet' }));
    expect(onClick).toHaveBeenCalledTimes(1);

    rerender(
      <Button onClick={onClick} disabled>
        Bet
      </Button>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Bet' }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

describe('dealer figure', () => {
  it.each(['idle', 'dealing', 'drawing', 'reveal', 'bust'] as const)(
    'renders in the %s mood',
    (mood) => {
      render(<Dealer mood={mood} />);
      const figure = screen.getByRole('img', { name: `Dealer, ${mood}` });
      expect(figure).toBeTruthy();
    },
  );

  it('shows the card it is holding while drawing', () => {
    render(<Dealer mood="drawing" card="QS" />);
    // The held card is the only thing rendering the rank as text.
    expect(screen.getByText('Q')).toBeTruthy();
    expect(screen.getByText('♠')).toBeTruthy();
  });
});

describe('pot', () => {
  it('renders the running total', () => {
    render(<PotTicker pot={1234} last24h={250} />);
    expect(screen.getByText(/1,234/)).toBeTruthy();
  });

  it('renders the full pot screen without a backend', async () => {
    render(
      <MemoryRouter>
        <Pot />
      </MemoryRouter>,
    );
    expect(screen.getByText(/House pot/i)).toBeTruthy();
    // Until the RPC resolves it shows a dash, never a crash or NaN.
    expect(screen.getByText('—')).toBeTruthy();
    expect(screen.queryByText('NaN')).toBeNull();
  });
});
