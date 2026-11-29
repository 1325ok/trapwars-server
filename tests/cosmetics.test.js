import test from 'node:test';
import assert from 'node:assert/strict';
import { RoomManager } from '../src/rooms/RoomManager.js';
import { COSMETICS } from '../src/config/cosmeticCatalog.js';
const socket=()=>({readyState:1,messages:[],send(s){this.messages.push(JSON.parse(s));}});
test('all 14 skins have unique stable IDs and three default categories',()=>{
 assert.equal(COSMETICS.length,14);assert.equal(new Set(COSMETICS.map(x=>x.id)).size,14);
 for(const category of ['player','gun1','gun2'])assert.equal(COSMETICS.filter(x=>x.category===category&&x.defaultItem).length,1);
});
test('both peers receive the same validated loadouts before and after ready',()=>{
 const m=new RoomManager(),a=socket(),b=socket();const other=COSMETICS.find(x=>x.category==='player'&&!x.defaultItem);
 const one={...m.normalizeCosmetics(null),player:other.id},two=m.normalizeCosmetics(null);
 const room=m.createRoom(a,'Skins',null,'Alpha',null,one);m.joinRoom(b,room.id,null,'Beta',null,two);
 for(const ws of [a,b]){const p=ws.messages.at(-1).payload.players;assert.deepEqual(p[0].cosmetics,one);assert.deepEqual(p[1].cosmetics,two);}
 m.setReady(a,true);m.setReady(b,true);
 for(const ws of [a,b]){const p=ws.messages.find(x=>x.type==='GAME_STARTED').payload.players;assert.deepEqual(p[0].cosmetics,one);assert.deepEqual(p[1].cosmetics,two);}
});
test('same skin is allowed; unknown IDs and wrong categories cannot consume slots',()=>{
 const m=new RoomManager(),a=socket(),b=socket();const room=m.createRoom(a,'Skins',null,'Alpha');
 for(const cosmetics of [[],42,{player:'bogus'},{player:COSMETICS.find(x=>x.category==='gun1').id}]){
 m.joinRoom(b,room.id,null,'Beta',null,cosmetics);assert.equal(b.messages.at(-1).payload.code,'INVALID_COSMETICS');assert.equal(m.sessions.size,1);
 }
 m.joinRoom(b,room.id,null,'Beta');assert.deepEqual(room.cosmetics.P1,room.cosmetics.P2);
});
