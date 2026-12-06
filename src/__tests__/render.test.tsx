// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

// The app is a PWA: silence service-worker + WebAudio side effects in jsdom.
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
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { register: vi.fn().mockResolvedValue({}), addEventListener: vi.fn() },
  });
  HTMLMediaElement.prototype.play = vi.fn().mockResolvedValue(undefined);
});

afterEach(cleanup);

async function mount(path = '/') {
  const { default: App } = await import('../App');
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

describe('app shell', () => {
  it('mounts and shows the wordmark + primary calls to action', async () => {
    const { container } = await mount();
    await waitFor(() => expect(container.textContent).toMatch(/Gully\s*Ctrl/i));
    // The intro overlay covers the app until dismissed; either way the shell
    // must not throw and must render a full-height root.
    expect(container.querySelector('.min-h-dvh')).toBeTruthy();
  });

  it('renders the install / not-found routes without crashing', async () => {
    const { container } = await mount('/definitely-not-a-route');
    await waitFor(() => expect(container.textContent).toBeTruthy());
  });

  it('plays nice on the register route', async () => {
    const { container } = await mount('/register');
    await waitFor(() => expect(container.childElementCount).toBeGreaterThan(0));
  });
});

describe('playing cards', () => {
  it('renders rank and suit, and a face-down card leaks nothing', async () => {
    const { PlayingCard, parseCard } = await import('../components/PlayingCard');
    const { container } = render(
      <>
        <PlayingCard card="AS" index={0} deal={false} />
        <PlayingCard card="TH" index={1} deal={false} />
        <PlayingCard card="5D" index={2} deal={false} faceDown />
      </>,
    );
    await waitFor(() => expect(container.textContent).toContain('A'));
    expect(container.textContent).toContain('10');
    // a face-down card must not leak its rank or suit into the DOM at all
    expect(container.textContent).not.toContain('5');
    expect(container.textContent).not.toContain('♦');
    expect(parseCard('KS')).toMatchObject({ rank: 'K', suit: 'S', red: false });
    expect(parseCard('TH')).toMatchObject({ rank: '10', suit: 'H', red: true });
  });
});

describe('input validation', () => {
  it('rejects obvious usernames', async () => {
    const { usernameError } = await import('../lib/validation');
    expect(usernameError('gully_boss')).toBeNull();
    expect(usernameError('ab')).toBe('At least 3 characters.');
    expect(usernameError('has space')).toBe('Letters, numbers and _ only.');
    expect(usernameError('x'.repeat(17))).toBe('At most 16 characters.');
  });

  it('blocks PINs that are trivially guessable', async () => {
    const { pinError } = await import('../lib/validation');
    expect(pinError('4826')).toBeNull();
    expect(pinError('1111')).toMatch(/too easy/);
    expect(pinError('1234')).toMatch(/less obvious/);
    expect(pinError('12a4')).toBe('Digits only.');
    expect(pinError('123')).toBe('PIN must be 4 digits.');
  });
});
