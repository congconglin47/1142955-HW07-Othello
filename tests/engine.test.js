const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  BLACK, WHITE, EMPTY, initialBoard, score, nextTurn, play, legalMoves, chooseMove
} = require('../engine.js');

test('黑棋先手，開局只有 D3、C4、F5、E6 可以落子', () => {
  const board = initialBoard();
  const { side, moves } = nextTurn(board, WHITE);
  assert.equal(side, BLACK);
  assert.deepEqual(score(board), { black: 2, white: 2, empty: 60 });
  assert.deepEqual(moves.map(move => move.index), [19, 26, 37, 44]);
  assert.deepEqual(moves[0].flips, [27]);
  const after = play(board, BLACK, moves[0]);
  assert.deepEqual(score(after), { black: 4, white: 1, empty: 59 });
  assert.deepEqual(legalMoves(after, WHITE).map(move => move.index), [18, 20, 34]);
  assert.deepEqual(board, initialBoard());
});

test('同一手可在八個方向夾住棋子', () => {
  const board = new Int8Array(64);
  const steps = [-9, -8, -7, -1, 1, 7, 8, 9];
  for (const step of steps) {
    board[27 + step] = WHITE;
    board[27 + 2 * step] = BLACK;
  }
  const move = legalMoves(board, BLACK).find(m => m.index === 27);
  assert.equal(move.flips.length, 8);
  assert.equal(score(play(board, BLACK, move)).black, 17);
});

test('邊界不可繞回下一列，空格也會中斷夾擊', () => {
  const board = new Int8Array(64);
  board[7] = WHITE;
  board[8] = BLACK;
  board[9] = WHITE;
  board[11] = BLACK;
  assert.ok(!legalMoves(board, BLACK).some(m => m.index === 6));
  assert.ok(!legalMoves(board, WHITE).some(m => m.index === 10));
});

test('無棋可下自動跳過，兩邊都不能下即使未滿盤也要結算', () => {
  const board = new Int8Array(64);
  board[0] = WHITE;
  board[1] = BLACK;
  const turn = nextTurn(board, WHITE);
  assert.equal(turn.passed, BLACK);
  assert.equal(turn.side, WHITE);
  const end = play(board, WHITE, turn.moves[0]);
  assert.equal(nextTurn(end, WHITE).side, EMPTY);
  assert.equal(chooseMove(end), -1);
  assert.equal(score(end).empty, 61);
});

test('三種難度都只下合法棋，普通與困難會搶下雙方都能落子的 A1', () => {
  const board = initialBoard();
  board[1] = BLACK;
  board[2] = WHITE;
  board[8] = WHITE;
  board[16] = BLACK;
  for (const level of ['easy', 'normal', 'hard']) {
    const index = chooseMove(board, level);
    assert.ok(legalMoves(board, WHITE).some(m => m.index === index));
    if (level !== 'easy') assert.equal(index, 0);
  }
});

test('開局四層的合法走法總數正確', () => {
  function count(board, side, depth) {
    if (!depth) return 1;
    return legalMoves(board, side).reduce((total, move) =>
      total + count(play(board, side, move), -side, depth - 1), 0);
  }
  assert.deepEqual([1, 2, 3, 4].map(d => count(initialBoard(), BLACK, d)), [4, 12, 56, 244]);
});

test('模擬完整對局，每一手空位少一格，翻面數和比分一致', () => {
  for (let seed = 0; seed < 20; seed++) {
    let board = initialBoard();
    let { side, moves } = nextTurn(board, WHITE);
    let n = 0;
    while (side) {
      const move = moves[(seed * 17 + n * 31) % moves.length];
      const before = score(board);
      board = play(board, side, move);
      const after = score(board);
      assert.equal(after.empty, 60 - ++n);
      assert.equal(after.black - before.black, (side === BLACK ? 1 : 0) + side * move.flips.length);
      assert.equal(after.white - before.white, (side === WHITE ? 1 : 0) - side * move.flips.length);
      ({ side, moves } = nextTurn(board, side));
    }
    assert.equal(legalMoves(board, BLACK).length + legalMoves(board, WHITE).length, 0);
  }
});
