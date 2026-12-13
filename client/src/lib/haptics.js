/** Short vibration for touch feedback (Android; silently ignored elsewhere). */
export function tick(ms = 8) {
  try {
    navigator.vibrate?.(ms);
  } catch {
    // ignore
  }
}
