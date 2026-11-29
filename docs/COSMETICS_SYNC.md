# Cosmetic loadouts (protocol v5)

Deploy these three files together, then restart the server (default port 8765):

- src/server.js
- src/rooms/RoomManager.js
- src/config/cosmeticCatalog.js

WELCOME advertises protocolVersion 5 and features.cosmeticLoadouts=true.
ROOM_CREATE and ROOM_JOIN accept cosmetics: {player, gun1, gun2}, containing stable asset IDs from the catalog. Omitted categories receive their default skin. Unknown IDs and wrong-category IDs are rejected as INVALID_COSMETICS without consuming a slot.

ROOM_CREATED, ROOM_JOINED, ROOM_UPDATED, and GAME_STARTED carry each player's validated cosmetics alongside the server-assigned playerId. Clients resolve local sprites from those stable IDs. The same skin is allowed for both participants; the local client outlines only its own authoritative player slot.

The current local shop keeps purchases and loadouts on the device. The server validates catalog IDs and categories; it does not implement a paid account economy.

Older servers do not replicate loadouts. The new client uses shared defaults during those matches rather than presenting a locally chosen skin as though the opponent received it.

Unity migrates the previous player-skin ownership flags and equipped index to stable IDs once. Crown decorations are excluded from the 14-skin catalog. New purchases and equipped choices are saved by ID, independently for pawn, rifle, and revolver.

Run node --test tests/cosmetics.test.js tests/rooms-ready.test.js tests/room-passwords.test.js tests/trapwars.test.js.
