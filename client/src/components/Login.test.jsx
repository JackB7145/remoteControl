import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test, vi } from 'vitest';
import * as api from '../lib/api.js';
import Login from './Login.jsx';

describe('Login', () => {
  test('Connect is disabled until a passcode is entered', async () => {
    render(<Login onToken={vi.fn()} />);
    const button = screen.getByRole('button', { name: 'Connect' });
    expect(button).toBeDisabled();
    await userEvent.type(screen.getByLabelText('Passcode'), '   ');
    expect(button).toBeDisabled();
  });

  test('submits the trimmed passcode and hands back the token', async () => {
    const onToken = vi.fn();
    const spy = vi.spyOn(api, 'login').mockResolvedValue('tok');
    render(<Login onToken={onToken} />);
    await userEvent.type(screen.getByLabelText('Passcode'), ' secret {Enter}');
    expect(spy).toHaveBeenCalledWith('secret');
    expect(onToken).toHaveBeenCalledWith('tok');
  });

  test('shows the error and lets you retry', async () => {
    vi.spyOn(api, 'login').mockRejectedValueOnce(new api.LoginError('Wrong passcode'));
    render(<Login onToken={vi.fn()} />);
    await userEvent.type(screen.getByLabelText('Passcode'), 'nope{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('Wrong passcode');
    expect(screen.getByRole('button', { name: 'Connect' })).toBeEnabled();
  });

  test('shows why you were signed out', () => {
    render(<Login onToken={vi.fn()} notice="Your session expired" />);
    expect(screen.getByRole('alert')).toHaveTextContent('Your session expired');
  });
});
