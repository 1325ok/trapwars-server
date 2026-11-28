# Password rooms (protocol v4)

`WELCOME.payload.protocolVersion` is 4 and `features.passwordRooms` is true.
Existing v3 public-room and ready messages remain compatible.

- `ROOM_CREATE`: `{name, nickname, password}`. Use `null` or omit password for a public room. A protected room requires 1–32 characters with no control characters; whitespace-only values are rejected.
- `ROOM_JOIN`: `{roomId, nickname, password}`. Protected rooms reject missing passwords with `PASSWORD_REQUIRED` and mismatched passwords with `INCORRECT_PASSWORD`, without consuming a player slot.
- Room lists and room snapshots include `hasPassword`. They never contain the password, salt, or hash. Password verification is server-side; password material is stored only as a salted hash in memory.
- Both players must still send `ROOM_READY` before the match starts.

Deploy `src/server.js` and `src/rooms/RoomManager.js` together, then restart the server. The default port remains 8765. The Unity client refuses protected-room creation against an older server, so a checked toggle cannot silently create an unprotected room.

Run: `node --test tests/rooms-ready.test.js tests/trapwars.test.js tests/room-passwords.test.js`.
