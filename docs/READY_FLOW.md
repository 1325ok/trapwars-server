# Protocol v3: nicknames and two-player ready check

Deploy the updated `src/server.js`, `src/rooms/RoomManager.js`, and `src/network/protocol.js` together, then restart the Node process. The Unity client requires WELCOME.protocolVersion >= 3 for creating and joining rooms. The default port is permanently set to 8765. Run `npm start` without a PORT variable. An explicitly set PORT environment variable still overrides this default.

## Messages

- `ROOM_CREATE`: `{ "name": "Room", "nickname": "Alpha" }`
- `ROOM_JOIN`: `{ "roomId": "room-...", "nickname": "Beta" }`
- `ROOM_READY`: `{ "ready": true }` (false cancels readiness)
- `ROOM_LEAVE`: `{}` in either the waiting room or match.

Nickname is mandatory, trimmed, 1–16 UTF-16 code units, and cannot contain control characters. Blank or invalid nicknames return `ACTION_REJECTED` with `INVALID_NICKNAME` without reserving a player slot.

Creating a room returns `ROOM_CREATED` and `ROOM_UPDATED` with one player. Joining returns `ROOM_JOINED` and broadcasts `ROOM_UPDATED` to both players. Each room snapshot contains:

```json
{
  "roomId": "room-...",
  "name": "Room",
  "status": "READY_CHECK",
  "maxPlayers": 2,
  "players": [
    { "playerId": "P1", "nickname": "Alpha", "ready": false },
    { "playerId": "P2", "nickname": "Beta", "ready": false }
  ]
}
```

`ROOM_UPDATED` carries the requestId of a ready request so its sender can release the pending UI state. The server derives player identity from the socket; clients cannot ready the other player by supplying an ID.

States: `WAITING` (one player) → `READY_CHECK` (two players) → `PLAYING` (both ready). A third player cannot enter a full room during the ready check. `GAME_STARTED` and the initial `GAME_STATE` are sent only once, after both connected players are ready. `GAME_STARTED` includes the room snapshot, recipient's `playerId`, and `boardSize`.

Readiness before two players join, or after a match starts, is rejected with `NOT_READY_PHASE`. Non-boolean values return `INVALID_READY`. Leaving or disconnecting closes the room and releases both sessions, including during the ready check.

## Unity

The lobby requires a nickname before enabling room creation/join. Two players see **준비 완료** next to **방 나가기**; they can cancel their readiness until the other player is ready. `GAME_STARTED` preserves the session and loads `maingame`.

`MatchOverlay` in `maingame` is an additional Canvas containing only local/opponent names, status, and **매치 나가기**. Existing game objects and components are retained. Leaving waits for ROOM_LEFT; on a timeout the connection is closed to release the room. A peer leaving/disconnecting returns the other player to the lobby.

## Checks

`node --test tests/trapwars.test.js tests/rooms-ready.test.js` runs game-state and ready-flow unit tests without an installed WebSocket transport. `npm test` additionally runs the real-socket regression suite after `npm install`.
