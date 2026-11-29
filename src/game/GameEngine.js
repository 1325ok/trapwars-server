import { randomUUID, randomInt } from 'node:crypto';

import { GAME_CONFIG } from '../config/gameConfig.js';
import { send, fail } from '../network/protocol.js';
import { publicState } from './GameState.js';
import { blocked, inBounds } from './Movement.js';
import { reachable, validWall } from './Pathfinding.js';
import { advanceTurn, otherPlayer } from './TurnManager.js';

export class GameEngine {
  constructor(roomManager) {
    this.roomManager = roomManager;
  }

  broadcast(room, type, payload) {
    for (const ws of Object.values(room.sockets)) {
      send(ws, type, payload);
    }
  }

  broadcastState(room) {
    for (const [playerId, ws] of Object.entries(room.sockets)) {
      const payload = publicState(room.state, playerId);
      payload.playerId = playerId;
      send(ws, 'GAME_STATE', payload);
    }
  }

  finishGame(room, winner, reason) {
    room.state.phase = GAME_CONFIG.phases.FINISHED;
    room.state.winner = winner;
    room.state.fps = null;
    room.state.turnEndsAt = null;
    room.status = 'FINISHED';
    this.broadcastState(room);
    this.broadcast(room, 'GAME_RESULT', { winner, loser: winner === 'P1' ? 'P2' : 'P1', reason, reward: GAME_CONFIG.matchReward, roomId: room.id });
  }

  advance(room, actingId) {
    const s = room.state;
    const before = s.turnNumber;
    advanceTurn(s, actingId);
    s.turnEndsAt = Date.now() + GAME_CONFIG.turnSeconds * 1000;
    s.turnsSinceSpecialCell += s.turnNumber - before;
    if (s.turnsSinceSpecialCell >= GAME_CONFIG.turnsPerSpecialCell && !s.specialCell) {
      const occupied = new Set(Object.values(s.players).map(p => `${p.x},${p.y}`));
      const cells = [];
      for (let y = 0; y < GAME_CONFIG.boardSize; y++)
        for (let x = 0; x < GAME_CONFIG.boardSize; x++)
          if (!occupied.has(`${x},${y}`)) cells.push({ x, y });
      if (cells.length) {
        s.specialCell = cells[randomInt(cells.length)];
        s.turnsSinceSpecialCell -= GAME_CONFIG.turnsPerSpecialCell;
      }
    }
  }

  update(room) {
    const s = room.state;
    if (!s || s.phase !== GAME_CONFIG.phases.BOARD || !s.turnEndsAt || Date.now() < s.turnEndsAt) return;
    this.advance(room, s.turn);
    this.broadcastState(room);
  }

  drawCard(room, playerId, msg, ws) {
    const s = room.state;
    const p = s.players[playerId];
    if (s.phase !== GAME_CONFIG.phases.BOARD) return fail(ws, msg.requestId, 'WRONG_PHASE', 'Cards can only be drawn during the board phase');
    if (p.drawTokens <= 0) return fail(ws, msg.requestId, 'NO_DRAW_TOKEN', 'Move onto a card tile first');
    if (p.cards.length >= GAME_CONFIG.cardCapacity) return fail(ws, msg.requestId, 'CARD_CAPACITY', 'Card slots are full');
    p.drawTokens -= 1;
    const card = GAME_CONFIG.cardPool[randomInt(GAME_CONFIG.cardPool.length)];
    p.cards.push(card);
    this.broadcastState(room);
    return card;
  }

  startFps(room, attacker, durationSeconds, reason) {
    const s = room.state;
    s.phase = GAME_CONFIG.phases.FPS;
    s.fps = {
      attacker,
      defender: otherPlayer(attacker),
      durationSeconds,
      endsAt: Date.now() + durationSeconds * 1000,
      positions: {},
      reason
    };
    this.broadcast(room, 'PHASE_CHANGED', { phase: 'FPS', fps: s.fps });
    this.broadcastState(room);
  }

  handleAction(room, playerId, msg, ws) {
    const s = room.state;
    const p = s.players[playerId];
    const target = msg.payload ?? {};

    if (msg.type === 'DRAW_CARD') return this.drawCard(room, playerId, msg, ws);

    if (s.phase !== GAME_CONFIG.phases.BOARD) {
      return fail(ws, msg.requestId, 'WRONG_PHASE', 'Not in board phase');
    }
    if (s.turn !== playerId) {
      return fail(ws, msg.requestId, 'NOT_YOUR_TURN', 'Wait for your turn');
    }

    if (msg.type === 'MOVE') {
      const { x, y } = target;
      const opponent = s.players[otherPlayer(playerId)];

      if (!inBounds(x, y)) {
        return fail(ws, msg.requestId, 'INVALID_COORD', 'Invalid tile');
      }
      if (x === opponent.x && y === opponent.y) {
        return fail(ws, msg.requestId, 'OCCUPIED', 'Tile occupied');
      }

      const dx = x - p.x;
      const dy = y - p.y;
      const distance = Math.abs(dx) + Math.abs(dy);
      const wallBlocked = blocked(s.walls, p.x, p.y, x, y);
      let legal = distance === 1 && (!wallBlocked || p.parkourMoves > 0);
      if (legal && wallBlocked) p.parkourMoves = Math.max(0, p.parkourMoves - 1);
      if (distance === 2 && (Math.abs(dx) === 2 || Math.abs(dy) === 2)) {
        const sx = Math.sign(dx), sy = Math.sign(dy);
        const midX = p.x + sx, midY = p.y + sy;
        legal = midX === opponent.x && midY === opponent.y && !blocked(s.walls, p.x, p.y, midX, midY) && !blocked(s.walls, midX, midY, x, y);
      }
      if (Math.abs(dx) === 1 && Math.abs(dy) === 1) {
        const directions = [[0, 1], [0, -1], [1, 0], [-1, 0]];
        legal = directions.some(([sx, sy]) => {
          if (p.x + sx !== opponent.x || p.y + sy !== opponent.y || blocked(s.walls, p.x, p.y, opponent.x, opponent.y)) return false;
          const straightX = opponent.x + sx, straightY = opponent.y + sy;
          if (inBounds(straightX, straightY) && !blocked(s.walls, opponent.x, opponent.y, straightX, straightY)) return false;
          return !blocked(s.walls, opponent.x, opponent.y, x, y);
        });
      }
      if (!legal) {
        return fail(ws, msg.requestId, 'INVALID_MOVE', 'Only one orthogonal step is allowed');
      }

      p.x = x;
      p.y = y;
      p.history.push({ x, y });
      if (s.specialCell && x === s.specialCell.x && y === s.specialCell.y) {
        p.drawTokens += 1;
        s.specialCell = null;
      }

      if ((playerId === 'P1' && y === GAME_CONFIG.goalRows.P1) || (playerId === 'P2' && y === GAME_CONFIG.goalRows.P2)) {
        this.startFps(room, playerId, GAME_CONFIG.fps.goalDurationSeconds, 'GOAL');
        return;
      }

      this.advance(room, playerId);
      this.broadcastState(room);
      return;
    }

    if (msg.type === 'PLACE_WALL') {
      const { x, y, orientation } = target;

      if (p.wallsLeft <= 0) {
        return fail(ws, msg.requestId, 'NO_WALLS', 'No walls remaining');
      }
      if (!validWall(s, x, y, orientation)) {
        return fail(ws, msg.requestId, 'INVALID_WALL', 'Invalid, overlapping, or crossing wall');
      }

      const wall = { id: `w-${randomUUID().slice(0, 8)}`, x, y, orientation, owner: playerId };
      s.walls.push(wall);
      if (!reachable(s, 'P1') || !reachable(s, 'P2')) {
        s.walls.pop();
        return fail(ws, msg.requestId, 'PATH_BLOCKED', 'Both players must retain a path');
      }

      p.wallsLeft -= 1;
      this.advance(room, playerId);
      this.broadcastState(room);
      return;
    }

    if (msg.type === 'USE_CARD') {
      const { card, wallId } = target;
      const cardIndex = p.cards.indexOf(card);
      const opponent = s.players[otherPlayer(playerId)];

      if (cardIndex < 0) {
        return fail(ws, msg.requestId, 'NO_CARD', 'Card not owned');
      }

      if (card === 'BREAK') {
        const wallIndex = s.walls.findIndex((wall) => wall.id === wallId);
        if (wallIndex < 0) {
          return fail(ws, msg.requestId, 'INVALID_TARGET', 'Wall not found');
        }
        s.walls.splice(wallIndex, 1);
      } else if (card === 'PARKOUR') {
        p.parkourMoves += 1;
      } else if (card === 'FREEZE') {
        opponent.skipTurns += 2;
      } else if (card === 'COMEBACK') {
        if (opponent.history.length < 3) {
          return fail(ws, msg.requestId, 'NO_HISTORY', 'Opponent has fewer than 2 prior moves');
        }
        const previous = opponent.history.at(-3);
        if (previous.x === p.x && previous.y === p.y) {
          return fail(ws, msg.requestId, 'OCCUPIED', 'Return tile occupied');
        }
        // Validate a candidate state before consuming the card or movement history.
        const candidate = {
          ...s,
          players: { ...s.players, [otherPlayer(playerId)]: { ...opponent, ...previous } }
        };
        if (!reachable(candidate, 'P1') || !reachable(candidate, 'P2')) {
          return fail(ws, msg.requestId, 'PATH_BLOCKED', 'Return tile must retain a goal path');
        }
        opponent.history.splice(-2);
        opponent.x = previous.x;
        opponent.y = previous.y;
      } else if (card === 'ATTACK') {
        p.cards.splice(cardIndex, 1);
        this.startFps(room, playerId, GAME_CONFIG.fps.attackDurationSeconds, 'CARD');
        return;
      } else {
        return fail(ws, msg.requestId, 'INVALID_CARD', 'Unknown card');
      }

      p.cards.splice(cardIndex, 1);
      this.advance(room, playerId);
      this.broadcastState(room);
      return;
    }

    return fail(ws, msg.requestId, 'UNKNOWN_ACTION', 'Unsupported action');
  }
}
