import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, test, vi } from 'vitest';
import Controls from './Controls.jsx';

function setup(hostOverrides = {}, { requestImpl } = {}) {
  const emit = vi.fn();
  const request = vi.fn(requestImpl ?? (async () => ({ ok: true })));
  const onSignOut = vi.fn();
  const settingsSpy = vi.fn();

  function Harness() {
    const [host, setHost] = useState({ hostname: 'PC', volume: 40, muted: false, brightness: null, ...hostOverrides });
    const [settings, setSettingsState] = useState({ sensitivity: 1.4, quality: 'medium' });
    const setSettings = (patch) => {
      settingsSpy(patch);
      setSettingsState((s) => ({ ...s, ...patch }));
    };
    return (
      <Controls
        host={host}
        setHost={setHost}
        emit={emit}
        request={request}
        settings={settings}
        setSettings={setSettings}
        onSignOut={onSignOut}
      />
    );
  }
  render(<Harness />);
  return { emit, request, onSignOut, settingsSpy };
}

describe('Controls', () => {
  test('volume slider shows the PC volume and sends changes', () => {
    const { emit } = setup();
    const slider = screen.getByRole('slider', { name: 'Volume' });
    expect(slider).toHaveValue('40');
    fireEvent.change(slider, { target: { value: '75' } });
    expect(emit).toHaveBeenCalledWith('volume:set', { level: 75 });
    expect(screen.getByText('75')).toBeInTheDocument();
  });

  test('mute toggles both ways', async () => {
    const { emit } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Mute' }));
    expect(emit).toHaveBeenLastCalledWith('volume:mute', { muted: true });
    await userEvent.click(screen.getByRole('button', { name: 'Muted' }));
    expect(emit).toHaveBeenLastCalledWith('volume:mute', { muted: false });
  });

  test('brightness is hidden when the PC cannot set it, shown when it can', () => {
    setup({ brightness: null });
    expect(screen.queryByRole('slider', { name: 'Brightness' })).not.toBeInTheDocument();
  });

  test('brightness slider sends changes', () => {
    const { emit } = setup({ brightness: 60 });
    fireEvent.change(screen.getByRole('slider', { name: 'Brightness' }), { target: { value: '30' } });
    expect(emit).toHaveBeenCalledWith('brightness:set', { level: 30 });
  });

  test.each([
    ['Previous', 'media_prev', undefined],
    ['Next', 'media_next', undefined],
    ['Show desktop', 'd', ['win']],
    ['Switch app', 'tab', ['alt']],
    ['Fullscreen', 'f11', undefined],
    ['Close window', 'f4', ['alt']],
  ])('%s button sends %s', async (label, key, modifiers) => {
    const { emit } = setup();
    await userEvent.click(screen.getByRole('button', { name: new RegExp(`^${label}`) }));
    expect(emit).toHaveBeenCalledWith('key:press', { key, modifiers });
  });

  test('play/pause sends the media key', async () => {
    const { emit } = setup();
    await userEvent.click(screen.getByRole('button', { name: /Play/ }));
    expect(emit).toHaveBeenCalledWith('key:press', { key: 'media_playpause', modifiers: undefined });
  });

  test('lock runs immediately (no confirmation needed)', async () => {
    const { request } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Lock' }));
    expect(request).toHaveBeenCalledWith('power', { action: 'lock' });
    expect(await screen.findByText('Lock sent to your PC.')).toBeInTheDocument();
  });

  test.each(['Sleep', 'Restart', 'Shut down'])('%s asks first; Cancel sends nothing', async (label) => {
    const { request } = setup();
    await userEvent.click(screen.getByRole('button', { name: label }));
    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveTextContent(`${label} your PC?`);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(request).not.toHaveBeenCalled();
  });

  test('confirming shut down sends it', async () => {
    const { request } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Shut down' }));
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Shut down' }));
    expect(request).toHaveBeenCalledWith('power', { action: 'shutdown' });
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  test('tapping outside the dialog cancels it', async () => {
    const { request } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Restart' }));
    await userEvent.click(screen.getByRole('presentation'));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(request).not.toHaveBeenCalled();
  });

  test('a failed power request is reported', async () => {
    setup({}, { requestImpl: async () => Promise.reject(new Error('Not connected')) });
    await userEvent.click(screen.getByRole('button', { name: 'Lock' }));
    expect(await screen.findByText('Lock failed: Not connected')).toBeInTheDocument();
  });

  test('screen quality and trackpad speed settings', async () => {
    const { settingsSpy } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Low' }));
    expect(settingsSpy).toHaveBeenCalledWith({ quality: 'low' });
    fireEvent.change(screen.getAllByRole('slider').at(-1), { target: { value: '2.5' } });
    expect(settingsSpy).toHaveBeenCalledWith({ sensitivity: 2.5 });
    expect(screen.getByText('2.5')).toBeInTheDocument();
  });

  test('sign out', async () => {
    const { onSignOut } = setup();
    await userEvent.click(screen.getByRole('button', { name: /Sign out/ }));
    expect(onSignOut).toHaveBeenCalled();
  });
});
