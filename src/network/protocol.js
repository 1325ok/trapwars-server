// RFC 6455 / ws OPEN state. Keep room logic independent of the transport package.
const OPEN = 1;

export function send(ws, type, payload = {}, requestId = null) {
  if (!ws || ws.readyState !== OPEN) return;
  const envelope = { type, payload };
  if (requestId) envelope.requestId = requestId;
  ws.send(JSON.stringify(envelope));
}

export function fail(ws, requestId, code, message) {
  send(ws, 'ACTION_REJECTED', { code, message }, requestId);
}
