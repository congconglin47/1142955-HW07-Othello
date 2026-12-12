const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const GameRoom = require('../room.js');

class Link extends EventEmitter {
  sent = [];
  open = true;
  send(data) { this.sent.push(data); }
  close() {
    this.open = false;
    this.emit('close');
  }
}

class Peer extends EventEmitter {
  constructor(id) {
    super();
    this.id = id;
  }
  connect(destination) {
    this.destination = destination;
    return this.link = new Link();
  }
  destroy() {
    this.destroyed = true;
    this.link?.close();
    this.emit('disconnected');
  }
}

function setup(t, code) {
  const log = [];
  const events = {};
  for (const name of ['waiting', 'start', 'message', 'error']) {
    events[name] = (...args) => log.push([name, ...args]);
  }
  const room = new GameRoom(events, { Peer, RTCPeerConnection: true });
  t.after(() => room.close(false));
  room.open(code);
  return { room, log, peer: room.peer };
}

test('六位數房號、房主先手、房滿後拒絕第三人並忽略其落子', t => {
  const { room, log, peer } = setup(t);
  peer.emit('open');
  assert.match(room.code, /^[0-9]{6}$/);
  const guest = new Link();
  const extra = new Link();
  for (const link of [guest, extra]) {
    peer.emit('connection', link);
    link.emit('data', { type: 'join' });
  }
  assert.deepEqual(guest.sent, [{ type: 'ready' }]);
  assert.deepEqual(extra.sent, [{ type: 'full' }]);
  const move = { type: 'move', round: 1, ply: 1, index: 20 };
  extra.emit('data', move);
  extra.close();
  guest.emit('data', move);
  assert.deepEqual(log, [['waiting', room.code], ['start', true, room.code], ['message', move]]);
  guest.close();
  assert.deepEqual(log.at(-1), ['error', '連線已中斷', true]);
  assert.equal(room.send(move), false);
});

test('加入者只在收到房主確認後開局，離開後忽略舊連線', t => {
  const { room, log, peer } = setup(t, '192837');
  peer.emit('open');
  assert.ok(peer.destination.endsWith('192837'));
  const link = peer.link;
  link.emit('open');
  assert.deepEqual(link.sent, [{ type: 'join' }]);
  assert.deepEqual(log, []);
  link.emit('data', { type: 'ready' });
  link.emit('data', { type: 'leave' });
  link.emit('data', { type: 'move' });
  assert.deepEqual(log, [['start', false, '192837'], ['error', '對手已離開', true]]);
  assert.equal(room.connected, false);
});

test('取消等待時關閉配對，不讓延遲的開房事件重新開啟房間', t => {
  const { room, log, peer } = setup(t);
  room.close();
  peer.emit('open');
  assert.ok(peer.destroyed);
  assert.deepEqual(log, []);
});

test('房號碰撞會重試，找不到房間則提供錯誤訊息', t => {
  const { room, log, peer } = setup(t);
  peer.emit('error', { type: 'unavailable-id' });
  assert.ok(peer.destroyed);
  assert.notEqual(room.peer, peer);
  room.peer.emit('open');
  assert.deepEqual(log, [['waiting', room.code]]);
  const guest = setup(t, '123456');
  guest.peer.emit('error', { type: 'peer-unavailable' });
  assert.match(guest.log[0][1], /找不到房間/);
  assert.ok(guest.room.closed);
});
