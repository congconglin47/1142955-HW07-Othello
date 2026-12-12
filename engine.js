// The rules and search share one board representation, indexed A1 through H8.
// Keeping this factory self-contained also lets a worker run it from file://.
function createEngine() {
  const BLACK = 1, WHITE = -1, EMPTY = 0;
  const directions = [-9, -8, -7, -1, 1, 7, 8, 9];
  const inside = i => i >= 0 && i < 64;
  const rays = Array.from({ length: 64 }, (_, square) => directions.map(step => {
    const ray = [];
    for (let i = square + step; inside(i) && Math.abs((i & 7) - ((i - step) & 7)) <= 1; i += step) {
      ray.push(i);
    }
    return ray;
  }).filter(ray => ray.length));

  function initialBoard() {
    const board = new Int8Array(64);
    board[27] = board[36] = WHITE;
    board[28] = board[35] = BLACK;
    return board;
  }

  function legalMoves(board, side) {
    const moves = [];
    for (let index = 0; index < 64; index++) {
      if (board[index]) continue;
      let flips;
      for (const ray of rays[index]) {
        if (board[ray[0]] !== -side) continue;
        let length = 1;
        while (length < ray.length && board[ray[length]] === -side) length++;
        if (length === ray.length || board[ray[length]] !== side) continue;
        flips ??= [];
        for (let j = 0; j < length; j++) flips.push(ray[j]);
      }
      if (flips) moves.push({ index, flips });
    }
    return moves;
  }

  // Never mutate a previous turn. Snapshots can be used directly for replay.
  function play(board, side, move) {
    const next = board.slice();
    next[move.index] = side;
    for (const index of move.flips) next[index] = side;
    return next;
  }

  function nextTurn(board, lastSide) {
    const moves = legalMoves(board, -lastSide);
    if (moves.length) return { side: -lastSide, moves, passed: EMPTY };
    const again = legalMoves(board, lastSide);
    return { side: again.length ? lastSide : EMPTY, moves: again, passed: again.length ? -lastSide : EMPTY };
  }

  // play() returns a new board, so earlier turns can be kept without copying.
  // A forced pass may leave several replies after a player's last decision.
  function createHistory() {
    const moves = [];
    function target(side) {
      for (let i = moves.length - 1; i >= 0; i--) {
        if (moves[i].turn.side === side) return i;
      }
      return -1;
    }
    return {
      get length() { return moves.length; },
      record(board, turn, index) {
        moves.push({ board, turn, index, lastMove: moves.at(-1)?.index ?? -1 });
      },
      target,
      undo(side) {
        const i = target(side);
        if (i < 0) return null;
        const position = moves[i];
        moves.length = i;
        return position;
      }
    };
  }

  function score(board) {
    let black = 0, white = 0;
    for (const piece of board) {
      if (piece === BLACK) black++;
      else if (piece === WHITE) white++;
    }
    return { black, white, empty: 64 - black - white };
  }

  const weights = [
    120, -25, 15,  6,  6, 15, -25, 120,
    -25, -48, -4, -3, -3, -4, -48, -25,
     15,  -4,  7,  2,  2,  7,  -4,  15,
      6,  -3,  2,  1,  1,  2,  -3,   6,
      6,  -3,  2,  1,  1,  2,  -3,   6,
     15,  -4,  7,  2,  2,  7,  -4,  15,
    -25, -48, -4, -3, -3, -4, -48, -25,
    120, -25, 15,  6,  6, 15, -25, 120
  ];

  function evaluate(board, side, mobility, empty) {
    let position = 0, frontier = 0, balance = 0;
    for (let i = 0; i < 64; i++) {
      if (!board[i]) continue;
      const sign = board[i] * side;
      balance += sign;
      // Squares next to a corner become safer once that corner is occupied.
      const corner = (i < 32 ? 0 : 56) + ((i & 7) < 4 ? 0 : 7);
      const weight = weights[i] < -20 && board[corner] ? 5 : weights[i];
      position += sign * weight;
      if (rays[i].some(ray => !board[ray[0]])) frontier += sign;
    }
    const difference = mobility - legalMoves(board, -side).length;
    return position + difference * 10 - frontier * 4 + balance * (empty < 12 ? 6 : 0);
  }

  const order = (a, b) => weights[b.index] - weights[a.index];
  function chooseMove(board, level = 'normal', budget) {
    const options = legalMoves(board, WHITE).sort(order);
    if (options.length < 2) return options[0]?.index ?? -1;
    if (level === 'easy') {
      const best = Math.max(...options.map(move => move.flips.length));
      const greedy = options.filter(move => move.flips.length === best);
      return greedy[Math.floor(Math.random() * greedy.length)].index;
    }

    const hard = level === 'hard';
    const empty = score(board).empty;
    const maxDepth = empty <= (hard ? 11 : 7) ? empty : hard ? 7 : 4;
    const deadline = performance.now() + (budget ?? (hard ? 850 : 220));
    const timeout = Symbol('timeout');
    let nodes = 0;

    // Negamax with alpha-beta pruning. Passing consumes no search depth.
    function search(state, side, depth, left, alpha, beta, passed) {
      if ((++nodes & 127) === 0 && performance.now() >= deadline) throw timeout;
      const moves = legalMoves(state, side);
      if (!moves.length) {
        if (!passed && left) return -search(state, -side, depth, left, -beta, -alpha, true);
        const { black, white } = score(state);
        const result = (black - white) * side;
        return Math.sign(result) * 10000 + result;
      }
      if (!depth) return evaluate(state, side, moves.length, left);
      let value = -Infinity;
      for (const move of moves.sort(order)) {
        const child = play(state, side, move);
        value = Math.max(value, -search(child, -side, depth - 1, left - 1, -beta, -alpha, false));
        alpha = Math.max(alpha, value);
        if (alpha >= beta) break;
      }
      return value;
    }

    let best = options[0];
    for (let depth = 1; depth <= maxDepth; depth++) {
      let value = -Infinity, winner = best;
      try {
        for (const move of options) {
          const child = play(board, WHITE, move);
          const result = -search(child, BLACK, depth - 1, empty - 1, -Infinity, -value, false);
          if (result > value) { value = result; winner = move; }
        }
      } catch (error) {
        if (error !== timeout) throw error;
        break; // Retain the best move of the last fully evaluated depth.
      }
      best = winner;
      options.splice(options.indexOf(best), 1);
      options.unshift(best);
    }
    return best.index;
  }

  return { BLACK, WHITE, EMPTY, initialBoard, legalMoves, play, nextTurn, createHistory, score, chooseMove };
}

if (typeof module !== 'undefined') module.exports = createEngine();
