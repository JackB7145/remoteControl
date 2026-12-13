import { useCallback, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';

/**
 * Owns the Socket.IO connection to the PC.
 * status: 'connecting' | 'connected' | 'disconnected'
 */
export function useRemote(token, onUnauthorized) {
  const [status, setStatus] = useState('connecting');
  const [host, setHost] = useState(null);
  const socketRef = useRef(null);
  const onUnauthorizedRef = useRef(onUnauthorized);
  onUnauthorizedRef.current = onUnauthorized;

  useEffect(() => {
    if (!token) return undefined;
    setStatus('connecting');
    // WebSocket straight away: no long-polling handshake to upgrade from (and no upgrade to race).
    const socket = io({ auth: { token }, transports: ['websocket'] });
    socketRef.current = socket;

    socket.on('connect', async () => {
      setStatus('connected');
      try {
        const res = await socket.timeout(10_000).emitWithAck('state:get');
        if (res?.ok) setHost(res.state);
      } catch {
        // State stays as it was; controls still work.
      }
    });
    socket.on('disconnect', () => setStatus('disconnected'));
    socket.io.on('reconnect_attempt', () => setStatus('connecting'));
    socket.on('connect_error', (err) => {
      if (err.message === 'unauthorized') {
        socket.disconnect();
        onUnauthorizedRef.current?.();
      } else {
        setStatus('disconnected');
      }
    });
    socket.on('state', (patch) => setHost((prev) => ({ ...prev, ...patch })));

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [token]);

  /** Fire-and-forget event. */
  const emit = useCallback((event, payload) => {
    const socket = socketRef.current;
    if (socket?.connected) socket.emit(event, payload);
  }, []);

  /** Event with a reply; rejects on timeout or when offline. */
  const request = useCallback(async (event, payload, timeout = 8000) => {
    const socket = socketRef.current;
    if (!socket?.connected) throw new Error('Not connected');
    const res = await socket.timeout(timeout).emitWithAck(event, payload);
    if (!res?.ok) throw new Error(res?.error || 'Request failed');
    return res;
  }, []);

  return { status, host, setHost, emit, request };
}
