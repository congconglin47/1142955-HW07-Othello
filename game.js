'use strict';

const engine = createEngine();
const { BLACK, WHITE, EMPTY } = engine;
const sound = createSoundtrack();
const get = id => document.getElementById(id);
const grid = get('board');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const pending = new Set();
let board, turn, busy, worker, lastMove, cursor, preview;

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
  if (busy || turn.side !== BLACK || !get('hints').checked) return;
  preview = turn.moves.find(move => move.index === index);
  if (!preview) return;
  cells[index].classList.add('preview');
  cells[index].append(piece(BLACK));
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
    if (busy || turn.side !== BLACK) return;
    const move = turn.moves.find(item => item.index === index);
    if (!move) return;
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
  const playable = !busy && turn.side === BLACK;
  const choices = new Set(playable ? turn.moves.map(m => m.index) : []);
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
  const computer = turn.side === WHITE;
  get('turn').classList.toggle('thinking', computer);
  get('turn').textContent = computer ? '電腦思考中' : '輪到你了';
  get('pass').textContent = turn.passed ? (computer ? '玩家無棋可下，跳過一回合' : '電腦無棋可下，跳過一回合') : '';
}

function makeMove(move) {
  clearPreview();
  busy = true;
  const side = turn.side;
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
    if (turn.side === EMPTY) return finish(true);
    renderStatus();
    renderMoves();
    if (turn.side === WHITE) computerTurn();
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

function finish(natural) {
  cancelTurn();
  busy = false;
  turn = { side: EMPTY, moves: [] };
  get('end').disabled = true;
  get('turn').classList.remove('thinking');
  get('pass').textContent = '';
  renderMoves();
  renderScore();
  const { black, white } = engine.score(board);
  const result = black > white ? 'win' : black < white ? 'loss' : 'draw';
  const captions = { win: '你贏了！', loss: '電腦獲勝', draw: '平手！' };
  const heading = natural ? captions[result] : '遊戲已結束';
  get('turn').textContent = heading;
  get('result-title').textContent = heading;
  get('final-score').textContent = '玩家 ' + black + '　比　' + white + ' 電腦';
  if (natural) {
    sound.play(result);
    schedule(() => sound.setActive(false), 850);
  } else {
    sound.setActive(false);
  }
  if (get('instructions').open) get('instructions').close();
  get('result').returnValue = 'close';
  get('result').showModal();
}

get('new').addEventListener('click', newGame);
get('end').addEventListener('click', () => finish(false));
get('result').addEventListener('close', event => {
  if (event.target.returnValue === 'new') newGame();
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
newGame();
