import { randomUUID, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

import { GAME_CONFIG } from '../config/gameConfig.js';
import { createInitialGameState, publicState } from '../game/GameState.js';
import { send, fail } from '../network/protocol.js';
import { COSMETICS } from '../config/cosmeticCatalog.js';

export class RoomManager {
  constructor() {
    this.rooms = new Map();
    this.sessions = new Map();
  }

  listRooms() {
    return [...this.rooms.values()].map(room => ({
      roomId: room.id, name: room.name, status: room.status,
      playerCount: Object.keys(room.sockets).length, maxPlayers: 2, hasPassword: !!room.passwordHash
    }));
  }

  validNickname(nickname) {
    return typeof nickname === 'string' && nickname.trim().length >= 1 &&
      nickname.trim().length <= 16 && !/[\u0000-\u001f\u007f]/.test(nickname);
  }

  normalizeCosmetics(value) {
    if (value != null && (typeof value !== 'object' || Array.isArray(value))) return null;
    const result = {};
    for (const category of ['player', 'gun1', 'gun2']) {
      const id = value?.[category] ?? COSMETICS.find(x => x.category === category && x.defaultItem).id;
      if (!COSMETICS.some(x => x.id === id && x.category === category)) return null;
      result[category] = id;
    }
    return Object.freeze(result);
  }

  roomInfo(room) {
    return { roomId: room.id, name: room.name, status: room.status, hasPassword: !!room.passwordHash,
      maxPlayers: 2, players: Object.keys(room.sockets).map(playerId => ({
        playerId, nickname: room.nicknames[playerId], ready: room.ready[playerId], cosmetics: { ...room.cosmetics[playerId] }
      })) };
  }

  broadcastRoom(room, requestId = null) {
    for (const ws of Object.values(room.sockets)) send(ws, 'ROOM_UPDATED', this.roomInfo(room), requestId);
  }

  createRoom(socket, name = 'Trap Wars', requestId, nickname, password = null, cosmetics = null) {
    if (this.getSession(socket)) return fail(socket, requestId, 'ALREADY_IN_ROOM', 'Leave your current room first');
    if (!this.validNickname(nickname)) return fail(socket, requestId, 'INVALID_NICKNAME', 'Nickname must be 1 to 16 characters');
    if (typeof name !== 'string' || !name.trim() || name.trim().length > 40) {
      return fail(socket, requestId, 'INVALID_ROOM_NAME', 'Name must be 1 to 40 characters');
    }
    if (password !== null && (typeof password !== 'string' || !password.trim() || password.length > 32 || /[\u0000-\u001f\u007f]/.test(password)))
      return fail(socket, requestId, 'INVALID_PASSWORD', 'Password must be 1 to 32 characters');
    const loadout = this.normalizeCosmetics(cosmetics);
    if (!loadout) return fail(socket, requestId, 'INVALID_COSMETICS', 'Unknown skin or wrong category');
    const passwordSalt = password === null ? null : randomBytes(16);
    const passwordHash = password === null ? null : scryptSync(password, passwordSalt, 32);
    const roomId = `room-${randomUUID()}`;
    const room = { id: roomId, name: name.trim(), status: 'WAITING', sockets: { P1: socket },
      nicknames: { P1: nickname.trim() }, ready: { P1: false }, cosmetics: { P1: loadout }, state: null, passwordSalt, passwordHash };
    this.rooms.set(roomId, room);
    this.sessions.set(socket, { roomId, playerId: 'P1' });
    send(socket, 'ROOM_CREATED', { ...this.roomInfo(room), playerId: 'P1' }, requestId);
    this.broadcastRoom(room);
    return room;
  }

  joinRoom(socket, roomId, requestId, nickname, password = null, cosmetics = null) {
    if (this.getSession(socket)) return fail(socket, requestId, 'ALREADY_IN_ROOM', 'Leave your current room first');
    if (!this.validNickname(nickname)) return fail(socket, requestId, 'INVALID_NICKNAME', 'Nickname must be 1 to 16 characters');
    if (typeof roomId !== 'string' || !roomId) return fail(socket, requestId, 'INVALID_ROOM_ID', 'roomId is required');
    const room = this.rooms.get(roomId);
    if (!room) return fail(socket, requestId, 'ROOM_NOT_FOUND', 'Room no longer exists');
    if (room.status !== 'WAITING' || Object.keys(room.sockets).length >= 2) return fail(socket, requestId, 'ROOM_FULL', 'Room is full');
    if (room.sockets.P1.readyState !== 1) {
      this.destroyRoom(roomId);
      return fail(socket, requestId, 'ROOM_NOT_FOUND', 'Host disconnected');
    }
    if (room.passwordHash) {
      if (password === null || password === undefined || password === '')
        return fail(socket, requestId, 'PASSWORD_REQUIRED', 'Password is required');
      if (typeof password !== 'string' || password.length > 32 ||
          !timingSafeEqual(scryptSync(password, room.passwordSalt, 32), room.passwordHash))
        return fail(socket, requestId, 'INCORRECT_PASSWORD', 'Password does not match');
    }
    const loadout = this.normalizeCosmetics(cosmetics);
    if (!loadout) return fail(socket, requestId, 'INVALID_COSMETICS', 'Unknown skin or wrong category');
    room.sockets.P2 = socket;
    room.cosmetics.P2 = loadout;
    room.nicknames.P2 = nickname.trim();
    room.ready.P2 = false;
    this.sessions.set(socket, { roomId, playerId: 'P2' });
    room.status = 'READY_CHECK';
    send(socket, 'ROOM_JOINED', { ...this.roomInfo(room), playerId: 'P2' }, requestId);
    this.broadcastRoom(room);
    return room;
  }

  setReady(socket, ready, requestId) {
    const session = this.getSession(socket);
    const room = this.getRoomForSocket(socket);
    if (!session || !room) return fail(socket, requestId, 'NOT_IN_ROOM', 'Create or join a room first');
    if (typeof ready !== 'boolean') return fail(socket, requestId, 'INVALID_READY', 'ready must be a boolean');
    if (room.status !== 'READY_CHECK' || Object.keys(room.sockets).length !== 2)
      return fail(socket, requestId, 'NOT_READY_PHASE', 'Two players must join before ready');
    const departed = Object.values(room.sockets).find(ws => ws.readyState !== 1);
    if (departed) { this.leaveRoom(departed, undefined, true); return; }
    room.ready[session.playerId] = ready;
    this.broadcastRoom(room, requestId);
    if (!Object.keys(room.sockets).every(id => room.ready[id])) return;
    room.status = 'PLAYING';
    room.state = createInitialGameState(room.id);
    for (const [playerId, ws] of Object.entries(room.sockets)) {
      send(ws, 'GAME_STARTED', { ...this.roomInfo(room), playerId, boardSize: GAME_CONFIG.boardSize });
    }
    this.broadcastState(room);
  }

  leaveRoom(socket, requestId, disconnected = false) {
    const session = this.getSession(socket);
    if (!session) {
      if (!disconnected) fail(socket, requestId, 'NOT_IN_ROOM', 'Not in a room');
      return;
    }
    const room = this.rooms.get(session.roomId);
    if (!room) return;
    for (const [playerId, ws] of Object.entries(room.sockets)) {
      if (playerId !== session.playerId) {
        send(ws, disconnected ? 'OPPONENT_DISCONNECTED' : 'ROOM_CLOSED', {
          roomId: room.id, playerId: session.playerId,
          reason: disconnected ? 'DISCONNECTED' : 'PLAYER_LEFT', reconnectSupported: false
        });
      }
    }
    this.destroyRoom(room.id);
    if (!disconnected) send(socket, 'ROOM_LEFT', { roomId: room.id }, requestId);
  }

  broadcastState(room) {
    for (const [playerId, socket] of Object.entries(room.sockets)) {
      const payload = publicState(room.state, playerId);
      payload.playerId = playerId;
      send(socket, 'GAME_STATE', payload);
    }
  }

  getSession(ws) {
    return this.sessions.get(ws) ?? null;
  }

  getRoomForSocket(ws) {
    const session = this.getSession(ws);
    if (!session) return null;
    return this.rooms.get(session.roomId) ?? null;
  }

  destroyRoom(roomId) {
    const room = this.rooms.get(roomId);
    if (!room) return;

    for (const socket of Object.values(room.sockets)) {
      this.sessions.delete(socket);
    }

    this.rooms.delete(roomId);
  }
}
