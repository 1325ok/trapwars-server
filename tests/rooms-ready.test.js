import test from 'node:test';
import assert from 'node:assert/strict';
import { RoomManager } from '../src/rooms/RoomManager.js';
const socket = () => ({ readyState: 1, messages: [], send(json) { this.messages.push(JSON.parse(json)); } });
function pair() {
  const manager = new RoomManager(), a = socket(), b = socket();
  const room = manager.createRoom(a, 'Lobby', 'create', '  Alpha  ');
  manager.joinRoom(b, room.id, 'join', 'Beta');
  return { manager, room, a, b };
}
test('nickname is required and validated for create and join without taking a slot', () => {
  const m = new RoomManager(), a = socket(), b = socket();
  for (const nick of [undefined, '', '   ', 'a'.repeat(17), 'a\nb', 42]) {
    m.createRoom(a, 'Room', 'bad', nick);
    assert.equal(a.messages.at(-1).payload.code, 'INVALID_NICKNAME');
    assert.equal(m.rooms.size, 0);
  }
  const room = m.createRoom(a, 'Room', null, 'Alpha');
  m.joinRoom(b, room.id, 'bad', '  ');
  assert.equal(b.messages.at(-1).payload.code, 'INVALID_NICKNAME');
  assert.equal(m.sessions.size, 1);
  m.joinRoom(b, room.id, null, 'Beta');
  assert.equal(m.sessions.size, 2);
});
test('two players wait for both ready; names and readiness are broadcast; starts exactly once', () => {
  const { manager: m, room, a, b } = pair();
  assert.equal(room.status, 'READY_CHECK'); assert.equal(room.state, null);
  assert.equal(a.messages.some(x => x.type === 'GAME_STARTED'), false);
  assert.deepEqual(a.messages.at(-1).payload.players, [
    { playerId: 'P1', nickname: 'Alpha', ready: false, cosmetics: m.normalizeCosmetics(null) },
    { playerId: 'P2', nickname: 'Beta', ready: false, cosmetics: m.normalizeCosmetics(null) }
  ]);
  m.setReady(a, true, 'r1'); m.setReady(a, true, 'r2');
  assert.equal(room.state, null);
  assert.equal(a.messages.at(-1).requestId, 'r2');
  m.setReady(b, true, 'r3');
  assert.equal(room.status, 'PLAYING'); assert.ok(room.state);
  for (const ws of [a, b]) {
    const starts = ws.messages.filter(x => x.type === 'GAME_STARTED');
    assert.equal(starts.length, 1);
    assert.equal(starts[0].payload.players.length, 2);
    assert.equal(starts[0].payload.players.every(x => x.ready), true);
    assert.equal(ws.messages.at(-1).type, 'GAME_STATE');
  }
  m.setReady(b, true, 'duplicate');
  assert.equal(b.messages.at(-1).payload.code, 'NOT_READY_PHASE');
  assert.equal(a.messages.filter(x => x.type === 'GAME_STARTED').length, 1);
});
test('solo readiness and invalid payloads cannot start; ready can be cancelled', () => {
  const m = new RoomManager(), a = socket(), b = socket();
  const room = m.createRoom(a, 'Room', null, 'Alpha');
  m.setReady(a, true); assert.equal(a.messages.at(-1).payload.code, 'NOT_READY_PHASE');
  m.joinRoom(b, room.id, null, 'Beta');
  m.setReady(a, 'true'); assert.equal(a.messages.at(-1).payload.code, 'INVALID_READY');
  m.setReady(a, true); m.setReady(a, false); m.setReady(b, true);
  assert.equal(room.state, null); assert.equal(room.ready.P1, false);
});
test('full ready room rejects a third player; departure releases both sessions before start', () => {
  const { manager: m, room, a, b } = pair(); const c = socket();
  m.joinRoom(c, room.id, null, 'Gamma'); assert.equal(c.messages.at(-1).payload.code, 'ROOM_FULL');
  m.setReady(a, true); m.leaveRoom(b, 'leave');
  assert.equal(m.rooms.size, 0); assert.equal(m.sessions.size, 0);
  assert.equal(a.messages.at(-1).type, 'ROOM_CLOSED');
  m.setReady(a, true); assert.equal(a.messages.at(-1).payload.code, 'NOT_IN_ROOM');
  assert.ok(m.createRoom(a, 'Again', null, 'Alpha'));
});
test('disconnected peer is never started even if both ready requests arrive', () => {
  const { manager: m, room, a, b } = pair();
  m.setReady(a, true); a.readyState = 3; m.setReady(b, true);
  assert.equal(m.rooms.size, 0);
  assert.equal(b.messages.at(-1).type, 'OPPONENT_DISCONNECTED');
  assert.equal(b.messages.some(x => x.type === 'GAME_STARTED'), false);
});
