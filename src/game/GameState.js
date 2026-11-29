import { GAME_CONFIG } from '../config/gameConfig.js';
import { randomInt } from 'node:crypto';

export function createPlayer(id, x, y) {
  return {
    x,
    y,
    wallsLeft: GAME_CONFIG.wallsPerPlayer,
    cards: [],
    drawTokens: 0,
    skipTurns: 0,
    parkourMoves: 0,
    history: [{ x, y }],
    id
  };
}

export function createInitialGameState(roomId) {
  return {
    roomId,
    phase: GAME_CONFIG.phases.BOARD,
    boardSize: GAME_CONFIG.boardSize,
    turn: randomInt(0, 2) === 0 ? 'P1' : 'P2',
    turnNumber: 1,
    turnEndsAt: Date.now() + GAME_CONFIG.turnSeconds * 1000,
    turnsSinceSpecialCell: 0,
    specialCell: null,
    players: {
      P1: createPlayer('P1', GAME_CONFIG.startPositions.P1.x, GAME_CONFIG.startPositions.P1.y),
      P2: createPlayer('P2', GAME_CONFIG.startPositions.P2.x, GAME_CONFIG.startPositions.P2.y)
    },
    walls: [],
    fps: null,
    winner: null
  };
}

export function publicState(state, viewerId = null) {
  return {
    ...state,
    players: Object.fromEntries(
      Object.entries(state.players).map(([id, player]) => [
        id,
        {
          x: player.x,
          y: player.y,
          wallsLeft: player.wallsLeft,
          cards: id === viewerId ? [...player.cards] : undefined,
          cardCount: player.cards.length,
          drawTokens: player.drawTokens,
          skipTurns: player.skipTurns,
          parkourMoves: player.parkourMoves
        }
      ])
    )
  };
}
