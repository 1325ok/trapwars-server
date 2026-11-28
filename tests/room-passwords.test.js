import test from 'node:test';
import assert from 'node:assert/strict';
import { RoomManager } from '../src/rooms/RoomManager.js';
const socket = () => ({ readyState: 1, messages: [], send(json) { this.messages.push(JSON.parse(json)); } });
test('password protects the slot, hides secrets and still supports both-ready start', () => {
  const m = new RoomManager(), a = socket(), b = socket();
  const room = m.createRoom(a, 'Locked', 'create', 'Alpha', 'safe123');
  assert.equal(m.listRooms()[0].hasPassword, true);
  assert.equal(room.passwordHash instanceof Buffer, true);
  assert.equal(JSON.stringify([a.messages, m.listRooms(), m.roomInfo(room)]).includes('safe123'), false);
  assert.equal('passwordHash' in m.roomInfo(room), false);
  for (const [password, code] of [[null, 'PASSWORD_REQUIRED'], ['', 'PASSWORD_REQUIRED'], ['wrong', 'INCORRECT_PASSWORD'], [42, 'INCORRECT_PASSWORD'], ['a'.repeat(33), 'INCORRECT_PASSWORD']]) {
    m.joinRoom(b, room.id, 'bad', 'Beta', password);
    assert.equal(b.messages.at(-1).payload.code, code);
    assert.equal(m.sessions.size, 1);
  }
  m.joinRoom(b, room.id, 'join', 'Beta', 'safe123');
  assert.equal(m.sessions.size, 2);
  m.setReady(a, true); m.setReady(b, true);
  assert.equal(room.status, 'PLAYING');
});
test('public rooms remain compatible and invalid passwords cannot create rooms', () => {
  const m = new RoomManager(), a = socket(), b = socket();
  for (const password of ['', '  ', 42, 'a'.repeat(33), 'a\nb']) {
    m.createRoom(a, 'Room', 'bad', 'Alpha', password);
    assert.equal(a.messages.at(-1).payload.code, 'INVALID_PASSWORD');
    assert.equal(m.rooms.size, 0);
  }
  const room = m.createRoom(a, 'Public', 'ok', 'Alpha');
  assert.equal(m.listRooms()[0].hasPassword, false);
  m.joinRoom(b, room.id, 'join', 'Beta');
  assert.equal(m.sessions.size, 2);
});
