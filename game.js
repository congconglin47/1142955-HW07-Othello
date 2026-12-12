'use strict';

const engine = createEngine();
const { BLACK, WHITE, EMPTY } = engine;
const sound = createSoundtrack();
const get = id => document.getElementById(id);
const grid = get('board');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const pending = new Set();
let board, turn, busy, worker, lastMove, cursor, preview;
let room = null, online = false, localSide = BLACK;
let round = 0, ply = 0, requested = false;
const incoming = [];
let restartQueued = false;

function canPlay() {
  return !busy && !requested && turn.side === localSide && (!online || room?.connected);
}

// Discard all work belonging to the old game, even during search or animation.
function schedule(callback, delay) {
  const id = setTimeout(() => {
    pending.delete(id);
    callback();
  }, delay);
  pending.add(id);
}

function cancelTurn() {
  for (const id of pending) clearTimeout(id);
  pending.clear();
  if (worker) worker.terminate();
  worker = null;
  grid.querySelectorAll('.place, .flip').forEach(disc => disc.classList.remove('place', 'flip'));
  clearPreview();
}

function setCursor(index, focus = false) {
  if (cursor !== undefined) cells[cursor].tabIndex = -1;
  cursor = index;
  cells[index].tabIndex = 0;
  if (focus) cells[index].focus({ preventScroll: true });
}

function clearPreview() {
  if (!preview) return;
  cells[preview.index].classList.remove('preview');
  cells[preview.index].replaceChildren();
  for (const i of preview.flips) cells[i].classList.remove('target');
  preview = null;
}

function showPreview(index) {
  clearPreview();
  if (!canPlay() || !get('hints').checked) return;
  preview = turn.moves.find(move => move.index === index);
  if (!preview) return;
  cells[index].classList.add('preview');
  cells[index].append(piece(localSide));
  for (const i of preview.flips) cells[i].classList.add('target');
}

const cells = Array.from({ length: 64 }, (_, index) => {
  const cell = document.createElement('button');
  cell.className = 'cell' + ((index + (index >> 3)) % 2 ? ' alt' : '');
  cell.tabIndex = -1;
  cell.addEventListener('pointerenter', event => {
    if (event.pointerType === 'mouse') showPreview(index);
  });
  cell.addEventListener('pointerleave', clearPreview);
  cell.addEventListener('focus', () => {
    if (cell.matches(':focus-visible')) showPreview(index);
  });
  cell.addEventListener('blur', clearPreview);
  cell.addEventListener('click', () => {
    if (!canPlay()) return;
    const move = turn.moves.find(item => item.index === index);
    if (!move) return;
    if (online && !room.send({ type: 'move', round, ply, index })) return;
    setCursor(index);
    makeMove(move);
  });
  cell.addEventListener('keydown', event => {
    const steps = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -8, ArrowDown: 8 };
    const delta = steps[event.key];
    if (!delta) return;
    event.preventDefault();
    const to = index + delta;
    if (to < 0 || to > 63 || Math.abs((to & 7) - (index & 7)) > 1) return;
    setCursor(to, true);
  });
  grid.append(cell);
  return cell;
});

function piece(side) {
  const disc = document.createElement('span');
  disc.className = 'piece ' + (side === BLACK ? 'black' : 'white');
  return disc;
}

function renderMoves() {
  const choices = new Set(canPlay() ? turn.moves.map(m => m.index) : []);
  grid.classList.toggle('hints', get('hints').checked);
  cells.forEach((cell, i) => {
    const valid = choices.has(i);
    const coord = 'ABCDEFGH'[i & 7] + (1 + (i >> 3));
    const name = board[i] === WHITE ? '白棋' : board[i] === BLACK ? '黑棋' : valid ? '可以落子' : '空格';
    cell.setAttribute('aria-label', coord + ' ' + name);
    cell.setAttribute('aria-disabled', String(!valid));
    cell.classList.toggle('valid', valid);
    cell.classList.toggle('last', i === lastMove);
  });
}

function renderScore() {
  const counts = engine.score(board);
  for (const id of ['black', 'white']) {
    const node = get(id);
    const value = String(counts[id]).padStart(2, '0');
    if (value !== node.textContent) {
      node.textContent = value;
      node.classList.add('changed');
      node.onanimationend = () => node.classList.remove('changed');
    }
  }
}

function renderStatus() {
  const theirs = turn.side !== localSide;
  const other = online ? '對手' : '電腦';
  get('turn').classList.toggle('thinking', theirs && !requested);
  get('turn').textContent = theirs ? (online ? '等待對手' : '電腦思考中') : '輪到你了';
  get('pass').textContent = turn.passed ? (theirs ? '你' : other) + '無棋可下，跳過一回合' : '';
  if (requested) get('turn').textContent = '等待同意';
}

function makeMove(move) {
  clearPreview();
  busy = true;
  const side = turn.side;
  ply++;
  lastMove = move.index;
  board = engine.play(board, side, move);
  const disc = piece(side);
  disc.classList.add('place');
  cells[lastMove].replaceChildren(disc);
  sound.play(side === BLACK ? 'black' : 'white');

  // Flip outwards along each captured line, one sound per wave.
  const waves = new Set();
  for (const i of move.flips) {
    const distance = Math.max(Math.abs((i & 7) - (lastMove & 7)), Math.abs((i >> 3) - (lastMove >> 3)));
    const delay = reducedMotion.matches ? 0 : 70 + distance * 65;
    const flipped = piece(side);
    flipped.style.setProperty('--delay', delay + 'ms');
    flipped.classList.add('flip');
    cells[i].replaceChildren(flipped);
    waves.add(delay);
  }
  for (const delay of waves) schedule(() => sound.play('flip'), delay + 95);
  if (!reducedMotion.matches) {
    get('turn').classList.remove('thinking');
    get('turn').textContent = '翻轉 ' + move.flips.length + ' 顆';
    get('pass').textContent = '';
  }
  renderMoves();
  const duration = reducedMotion.matches ? 120 : Math.max(...waves) + 360;
  schedule(renderScore, duration / 2);
  schedule(() => {
    turn = engine.nextTurn(board, side);
    busy = false;
    if (turn.side === EMPTY) {
      finish(true);
    } else {
      renderStatus();
      renderMoves();
      if (online) consumeMove();
      else if (turn.side === WHITE) computerTurn();
    }
    // A faster opponent can request a rematch during our last animation.
    if (room && !busy && restartQueued) offerRestart();
  }, duration);
}

function computerTurn() {
  const level = get('level').value;
  const earliest = performance.now() + (turn.passed ? 1400 : 590);
  function respond(index) {
    const move = turn.moves.find(m => m.index === index) || turn.moves[0];
    schedule(() => makeMove(move), Math.max(0, earliest - performance.now()));
  }
  function fallback() {
    respond(engine.chooseMove(board, level, 110));
  }
  // Use a blob so the same offline page also runs from a local file.
  try {
    if (!worker) {
      const code = createEngine.toString() +
        '\nconst ai = createEngine(); onmessage = ({data}) => postMessage(ai.chooseMove(data.board, data.level));';
      const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
      try { worker = new Worker(url); } finally { URL.revokeObjectURL(url); }
    }
    const current = worker;
    worker.onmessage = event => {
      if (worker === current) respond(event.data);
    };
    worker.onerror = event => {
      if (worker !== current) return;
      event.preventDefault();
      worker.terminate();
      worker = null;
      fallback();
    };
    worker.postMessage({ board, level });
  } catch {
    fallback();
  }
}

function newGame() {
  cancelTurn();
  closeDialogs();
  round++;
  ply = 0;
  incoming.length = 0;
  restartQueued = false;
  setRequested(false);
  board = engine.initialBoard();
  turn = engine.nextTurn(board, WHITE);
  lastMove = -1;
  busy = false;
  get('end').disabled = false;
  cells.forEach((cell, i) => {
    cell.replaceChildren();
    if (board[i]) cell.append(piece(board[i]));
  });
  setCursor(turn.moves[0].index);
  renderMoves();
  renderScore();
  renderStatus();
  sound.setActive(true);
  sound.play('new');
}

function finish(natural, reason = '遊戲已結束') {
  cancelTurn();
  if (!natural) {
    room?.close();
    room = null;
    setRequested(false);
  }
  busy = false;
  turn = { side: EMPTY, moves: [] };
  get('end').disabled = !room;
  get('new').disabled = requested || (online && !room);
  get('result-new').hidden = online && !room;
  get('turn').classList.remove('thinking');
  get('pass').textContent = '';
  renderMoves();
  renderScore();
  const { black, white } = engine.score(board);
  const lead = (black - white) * localSide;
  const result = lead > 0 ? 'win' : lead < 0 ? 'loss' : 'draw';
  const captions = { win: '你贏了！', loss: online ? '對手獲勝' : '電腦獲勝', draw: '平手！' };
  const heading = natural ? captions[result] : reason;
  get('turn').textContent = heading;
  get('result-title').textContent = heading;
  get('final-score').textContent = get('black-name').textContent + ' ' + black +
    '　比　' + white + ' ' + get('white-name').textContent;
  if (natural) {
    sound.play(result);
    schedule(() => sound.setActive(false), 850);
  } else {
    sound.setActive(false);
  }
  closeDialogs();
  if (!requested) get('result').showModal();
}

function closeDialogs() {
  for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
}

function ask(title, note, yes, no, accept, decline = () => {}) {
  closeDialogs();
  const dialog = get('confirm');
  get('confirm-title').textContent = title;
  get('confirm-note').textContent = note;
  get('yes').textContent = yes;
  get('no').textContent = no;
  get('yes').onclick = () => { dialog.close(); accept(); };
  get('no').onclick = () => { dialog.close(); decline(); };
  dialog.oncancel = decline;
  dialog.showModal();
}

function view(screen) {
  document.body.dataset.view = screen;
  get('menu').hidden = screen !== 'home';
  get('lobby').hidden = screen !== 'lobby';
  get('game').hidden = screen !== 'play';
  get('home').hidden = screen !== 'play';
}

function goHome() {
  closeDialogs();
  cancelTurn();
  room?.close();
  room = null;
  online = false;
  view('home');
  sound.setActive(true);
  sound.play('tap');
}

function startMatch(host, code) {
  online = !!code;
  document.body.dataset.mode = online ? 'online' : 'solo';
  localSide = host ? BLACK : WHITE;
  round = 0;
  get('difficulty').hidden = online;
  get('room-info').hidden = !online;
  get('room-number').textContent = code || '';
  get('black-name').textContent = online ? (host ? '你' : '對手') : '玩家';
  get('white-name').textContent = online ? (host ? '對手' : '你') : '電腦';
  get('result-new').textContent = online ? '邀請再戰' : '重新開始';
  view('play');
  newGame();
}

function showLobby(message = '') {
  room?.close();
  room = null;
  view('lobby');
  get('room-options').hidden = false;
  get('waiting').hidden = true;
  get('network-message').textContent = message;
  get('network-message').classList.toggle('error', !!message);
  get('back').textContent = '返回首頁';
}

function connect(code) {
  get('room-options').hidden = true;
  get('network-message').classList.remove('error');
  get('network-message').textContent = code ? '正在加入房間…' : '正在建立房間…';
  get('back').textContent = '取消連線';
  sound.play('tap');
  room = new GameRoom({
    waiting(number) {
      get('waiting').hidden = false;
      get('room-code').textContent = number;
      get('copy').textContent = '複製房號';
      get('network-message').textContent = '等待朋友加入…';
      get('back').textContent = '關閉房間';
    },
    start: startMatch,
    message: receive,
    error(message, inGame) {
      if (!inGame) return showLobby(message);
      if (busy && !engine.nextTurn(board, turn.side).side) finish(true);
      if (turn.side === EMPTY) {
        room = null;
        setRequested(false);
        get('new').disabled = true;
        get('end').disabled = true;
        get('result-new').hidden = true;
        get('pass').textContent = message;
        get('confirm').close();
        get('final-score').textContent += '（' + message + '）';
      } else {
        finish(false, message);
      }
    }
  });
  room.open(code);
}

// Ordered messages include a game number and move number. The other player
// supplies only a square. Each browser determines every captured disc itself.
function receive(packet) {
  if (packet.round !== round) return;
  if (packet.type === 'move') {
    if (packet.ply !== ply + incoming.length || packet.ply >= 60) return;
    incoming.push(packet.index);
    consumeMove();
  } else if (packet.type === 'restart') {
    if (requested) return newGame();
    if (busy) restartQueued = true;
    else offerRestart();
  } else if (packet.type === 'decline' && requested) {
    setRequested(false);
    if (turn.side !== EMPTY) renderStatus();
    renderMoves();
    get('pass').textContent = '對手婉拒了重開邀請';
  }
}

function offerRestart() {
  restartQueued = false;
  if (requested) return newGame();
  ask('對手想重新開始', '同意後，雙方會在原房間重新開局。', '同意重開', '拒絕',
    () => { if (room.send({ type: 'restart', round })) newGame(); },
    () => room.send({ type: 'decline', round }));
}

// An opponent with reduced motion can reply before the local flip completes.
function consumeMove() {
  if (busy || !incoming.length) return;
  const index = incoming.shift();
  const move = turn.moves.find(item => item.index === index);
  if (turn.side !== -localSide || !move) return finish(false, '棋局不同步');
  makeMove(move);
}

function setRequested(value) {
  requested = value;
  get('new').disabled = value;
  get('restart-label').textContent = value ? '等待同意' : '重新開始';
}

function restart() {
  if (!online) return newGame();
  if (!room || requested || !room.send({ type: 'restart', round })) return;
  setRequested(true);
  clearPreview();
  if (turn.side !== EMPTY) renderStatus();
  renderMoves();
}

get('solo').addEventListener('click', () => startMatch(true));
get('online').addEventListener('click', () => {
  get('room-input').value = '';
  showLobby();
  sound.play('tap');
});
get('back').addEventListener('click', () => room ? showLobby() : goHome());
get('create').addEventListener('click', () => connect());
get('room-input').addEventListener('input', event => {
  event.target.value = event.target.value.normalize('NFKC').replace(/\D/g, '').slice(0, 6);
});
get('join-form').addEventListener('submit', event => {
  event.preventDefault();
  const code = get('room-input').value;
  if (/^\d{6}$/.test(code)) return connect(code);
  get('network-message').textContent = '請輸入六位數房號。';
  get('network-message').classList.add('error');
  get('room-input').focus();
});
get('copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(get('room-code').textContent);
    get('copy').textContent = '已複製房號';
    sound.play('tap');
  } catch {
    window.getSelection().selectAllChildren(get('room-code'));
    get('copy').textContent = '請手動複製房號';
  }
});
get('home').addEventListener('click', () => {
  if (!room && (!turn.side || !ply)) return goHome();
  ask('返回首頁？', online ? '離開房間會結束雙方的對局。' : '目前的對局將結束。', '返回首頁', '留在棋局', goHome);
});
get('new').addEventListener('click', restart);
get('end').addEventListener('click', () => finish(false));
get('result').addEventListener('submit', event => {
  event.preventDefault();
  get('result').close();
  if (event.submitter.value === 'new') restart();
  if (event.submitter.value === 'home') goHome();
});
get('rules').addEventListener('click', () => {
  sound.play('tap');
  get('instructions').showModal();
});
get('hints').addEventListener('change', () => {
  clearPreview();
  renderMoves();
  sound.play('tap');
});
get('level').addEventListener('change', () => sound.play('tap'));
window.addEventListener('pagehide', () => {
  if (room) goHome();
});
