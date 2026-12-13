import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, test, vi } from 'vitest';

// A minimal in-memory stand-in for a Socket.IO client.
const sockets = [];
function createFakeSocket(options) {
  const handlers = {};
  const managerHandlers = {};
  const socket = {
    options,
    connected: false,
    emitted: [],
    on(event, fn) {
      (handlers[event] ??= []).push(fn);
      return socket;
    },
    io: {
      on(event, fn) {
        (managerHandlers[event] ??= []).push(fn);
      },
    },
    emit(event, payload) {
      socket.emitted.push([event, payload]);
    },
    timeout() {
      return socket;
    },
    async emitWithAck(event) {
      if (event === 'state:get') {
        return { ok: true, state: { hostname: 'DESKTOP-JACK', volume: 30, muted: false, brightness: null } };
      }
      return { ok: true };
    },
    disconnect: vi.fn(() => {
      socket.connected = false;
    }),
    fire(event, ...args) {
      if (event === 'connect') socket.connected = true;
      if (event === 'disconnect') socket.connected = false;
      for (const fn of handlers[event] ?? []) fn(...args);
    },
  };
  sockets.push(socket);
  return socket;
}

vi.mock('socket.io-client', () => ({ io: (options) => createFakeSocket(options) }));

const { default: App } = await import('./App.jsx');

beforeEach(() => {
  sockets.length = 0;
});

describe('App', () => {
  test('without a saved session it shows the login screen', () => {
    render(<App />);
    expect(screen.getByRole('heading', { name: 'Universal Remote' })).toBeInTheDocument();
    expect(sockets).toHaveLength(0);
  });

  test('with a saved session it connects using the token', async () => {
    localStorage.setItem('universal-remote.token', JSON.stringify('saved-token'));
    render(<App />);
    expect(sockets[0].options).toEqual({ auth: { token: 'saved-token' }, transports: ['websocket'] });
    expect(screen.getByText('Connecting…')).toBeInTheDocument();

    await act(async () => sockets[0].fire('connect'));
    expect(screen.getByText('Connected')).toBeInTheDocument();
    expect(await screen.findByText('DESKTOP-JACK')).toBeInTheDocument();
  });

  test('shows Offline when the connection drops', async () => {
    localStorage.setItem('universal-remote.token', JSON.stringify('t'));
    render(<App />);
    await act(async () => sockets[0].fire('connect'));
    await act(async () => sockets[0].fire('disconnect'));
    expect(screen.getByText('Offline')).toBeInTheDocument();
  });

  test('a rejected token returns to login with an explanation', async () => {
    localStorage.setItem('universal-remote.token', JSON.stringify('stale'));
    render(<App />);
    await act(async () => sockets[0].fire('connect_error', new Error('unauthorized')));
    expect(screen.getByRole('alert')).toHaveTextContent(/session expired or the passcode changed/);
    expect(localStorage.getItem('universal-remote.token')).toBeNull();
  });

  test('tabs switch views, are remembered, and hide the keyboard on Controls', async () => {
    localStorage.setItem('universal-remote.token', JSON.stringify('t'));
    render(<App />);
    await act(async () => sockets[0].fire('connect'));

    await userEvent.click(screen.getByRole('button', { name: 'Trackpad' }));
    expect(screen.getByText(/Drag to move/)).toBeInTheDocument();
    expect(localStorage.getItem('universal-remote.tab')).toBe('"trackpad"');

    await userEvent.click(screen.getByRole('button', { name: 'Keyboard' }));
    expect(screen.getByPlaceholderText(/Type to send keystrokes/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Controls' }));
    expect(screen.getByRole('slider', { name: 'Volume' })).toHaveValue('30');
    expect(screen.queryByPlaceholderText(/Type to send keystrokes/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Keyboard' })).not.toBeInTheDocument();
  });

  test('server pushes (another phone changed the volume) update the UI', async () => {
    localStorage.setItem('universal-remote.token', JSON.stringify('t'));
    localStorage.setItem('universal-remote.tab', JSON.stringify('controls'));
    render(<App />);
    await act(async () => sockets[0].fire('connect'));
    expect(await screen.findByRole('slider', { name: 'Volume' })).toHaveValue('30');
    await act(async () => sockets[0].fire('state', { volume: 85 }));
    expect(screen.getByRole('slider', { name: 'Volume' })).toHaveValue('85');
  });

  test('sign out forgets the token and disconnects', async () => {
    localStorage.setItem('universal-remote.token', JSON.stringify('t'));
    localStorage.setItem('universal-remote.tab', JSON.stringify('controls'));
    render(<App />);
    await act(async () => sockets[0].fire('connect'));
    await userEvent.click(screen.getByRole('button', { name: /Sign out/ }));
    expect(screen.getByRole('heading', { name: 'Universal Remote' })).toBeInTheDocument();
    expect(sockets[0].disconnect).toHaveBeenCalled();
    expect(localStorage.getItem('universal-remote.token')).toBeNull();
  });
});
