import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test, vi } from 'vitest';
import KeyboardBar from './KeyboardBar.jsx';

function setup() {
  const emit = vi.fn();
  render(<KeyboardBar emit={emit} />);
  const input = screen.getByPlaceholderText(/Type to send keystrokes/);
  const sent = () => emit.mock.calls.map(([event, payload]) => [event, payload]);
  return { emit, input, sent };
}

describe('KeyboardBar', () => {
  test('focuses the text box so the phone keyboard opens', () => {
    const { input } = setup();
    expect(input).toHaveFocus();
  });

  test('sends typed characters as text', async () => {
    const { input, sent } = setup();
    await userEvent.type(input, 'hi');
    expect(sent()).toEqual([
      ['key:type', { text: 'h' }],
      ['key:type', { text: 'i' }],
    ]);
  });

  test('autocorrect replacements become backspaces plus the new text', () => {
    const { input, sent } = setup();
    fireEvent.change(input, { target: { value: 'teh' } });
    fireEvent.change(input, { target: { value: 'the' } }); // keyboard autocorrected
    expect(sent()).toEqual([
      ['key:type', { text: 'teh' }],
      ['key:press', { key: 'backspace' }],
      ['key:press', { key: 'backspace' }],
      ['key:type', { text: 'he' }],
    ]);
  });

  test('deleting in the box deletes on the PC', () => {
    const { input, sent } = setup();
    fireEvent.change(input, { target: { value: 'abc' } });
    fireEvent.change(input, { target: { value: 'a' } });
    expect(sent().slice(1)).toEqual([
      ['key:press', { key: 'backspace' }],
      ['key:press', { key: 'backspace' }],
    ]);
  });

  test('Enter sends enter and clears the box', async () => {
    const { input, sent } = setup();
    await userEvent.type(input, 'ok{Enter}');
    expect(sent().at(-1)).toEqual(['key:press', { key: 'enter', modifiers: [] }]);
    expect(input).toHaveValue('');
  });

  test('Backspace in an empty box still reaches the PC', async () => {
    const { input, sent } = setup();
    await userEvent.type(input, '{Backspace}');
    expect(sent()).toEqual([['key:press', { key: 'backspace', modifiers: [] }]]);
  });

  test('modifier + letter sends a shortcut instead of text, then disarms', async () => {
    const { input, sent } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Ctrl' }));
    expect(input).toHaveAttribute('placeholder', 'ctrl + key…');
    await userEvent.type(input, 'c');
    expect(sent()).toEqual([['key:press', { key: 'c', modifiers: ['ctrl'] }]]);
    expect(input).toHaveValue('');

    await userEvent.type(input, 'c');
    expect(sent().at(-1)).toEqual(['key:type', { text: 'c' }]);
  });

  test('multiple modifiers combine (Ctrl+Shift+Esc)', async () => {
    const { sent } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Ctrl' }));
    await userEvent.click(screen.getByRole('button', { name: 'Shift' }));
    await userEvent.click(screen.getByRole('button', { name: 'Esc' }));
    expect(sent()).toEqual([['key:press', { key: 'escape', modifiers: ['ctrl', 'shift'] }]]);
  });

  test('tapping a modifier twice turns it off', async () => {
    setup();
    const alt = screen.getByRole('button', { name: 'Alt' });
    await userEvent.click(alt);
    await userEvent.click(alt);
    expect(screen.getByPlaceholderText(/Type to send keystrokes/)).toBeInTheDocument();
  });

  test.each([
    ['Esc', 'escape'],
    ['Tab', 'tab'],
    ['Left', 'left'],
    ['Up', 'up'],
    ['Down', 'down'],
    ['Right', 'right'],
    ['Backspace', 'backspace'],
    ['Enter', 'enter'],
  ])('special key %s sends %s', async (name, key) => {
    const { sent } = setup();
    await userEvent.click(screen.getByRole('button', { name }));
    expect(sent()).toEqual([['key:press', { key, modifiers: [] }]]);
  });

  test('special-key buttons do not steal focus (keyboard stays open)', () => {
    const { input } = setup();
    const down = fireEvent.pointerDown(screen.getByRole('button', { name: 'Tab' }));
    expect(down).toBe(false); // default prevented
    expect(input).toHaveFocus();
  });
});
