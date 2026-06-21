const boardEl = document.getElementById("board");
const messageEl = document.getElementById("message");
const turnBadgeEl = document.getElementById("turnBadge");
const moveListEl = document.getElementById("moveList");
const capturedWhiteEl = document.getElementById("capturedWhite");
const capturedBlackEl = document.getElementById("capturedBlack");
const friendModeBtn = document.getElementById("friendMode");
const botModeBtn = document.getElementById("botMode");
const newGameBtn = document.getElementById("newGame");
const flipBoardBtn = document.getElementById("flipBoard");
const ladderEl = document.getElementById("ladder");
const promotionModalEl = document.getElementById("promotionModal");
const promotionChoicesEl = document.getElementById("promotionChoices");
const timeModalEl = document.getElementById("timeModal");
const whiteClockEl = document.getElementById("whiteClock");
const blackClockEl = document.getElementById("blackClock");
const whiteClockCardEl = document.getElementById("whiteClockCard");
const blackClockCardEl = document.getElementById("blackClockCard");

const PIECES = {
  wK: "♔", wQ: "♕", wR: "♖", wB: "♗", wN: "♘", wP: "♙",
  bK: "♚", bQ: "♛", bR: "♜", bB: "♝", bN: "♞", bP: "♟"
};

const VALUES = { P: 100, N: 320, B: 330, R: 500, Q: 900, K: 20000 };
const FILES = "abcdefgh";
const LEVELS = ["easy", "medium", "hard"];
const TIME_CONTROLS = { normal: 10 * 60, bullet: 2 * 60 };

let board;
let turn;
let selected = null;
let legalTargets = [];
let gameMode = "friend";
let botLevel = "easy";
let unlockedLevel = 0;
let flipped = false;
let enPassant = null;
let castling = {};
let halfMoves = 0;
let moveNumber = 1;
let history = [];
let lastMove = null;
let gameOver = false;
let pendingPromotion = null;
let gameReady = false;
let timeControl = "normal";
let whiteTime = TIME_CONTROLS.normal;
let blackTime = TIME_CONTROLS.normal;
let timerId = null;
let lastTick = null;

function startingBoard() {
  return [
    ["bR", "bN", "bB", "bQ", "bK", "bB", "bN", "bR"],
    ["bP", "bP", "bP", "bP", "bP", "bP", "bP", "bP"],
    [null, null, null, null, null, null, null, null],
    [null, null, null, null, null, null, null, null],
    [null, null, null, null, null, null, null, null],
    [null, null, null, null, null, null, null, null],
    ["wP", "wP", "wP", "wP", "wP", "wP", "wP", "wP"],
    ["wR", "wN", "wB", "wQ", "wK", "wB", "wN", "wR"]
  ];
}

function resetGame() {
  board = startingBoard();
  turn = "w";
  selected = null;
  legalTargets = [];
  enPassant = null;
  castling = { wK: true, wQ: true, bK: true, bQ: true };
  halfMoves = 0;
  moveNumber = 1;
  history = [];
  lastMove = null;
  gameOver = false;
  pendingPromotion = null;
  gameReady = false;
  setClockTimes(TIME_CONTROLS[timeControl]);
  stopClock();
  closePromotionChoice();
  render();
  showTimeChoice();
  setMessage("Choose Normal or Bullet before the first move.");
}

function render() {
  boardEl.innerHTML = "";
  const rows = flipped ? [...Array(8).keys()].reverse() : [...Array(8).keys()];
  const cols = flipped ? [...Array(8).keys()].reverse() : [...Array(8).keys()];
  const checkKing = kingSquare(turn);
  const inCheck = isKingInCheck(turn);

  for (const r of rows) {
    for (const c of cols) {
      const square = document.createElement("button");
      const piece = board[r][c];
      const target = legalTargets.find(move => move.to.r === r && move.to.c === c);
      square.className = `square ${(r + c) % 2 === 0 ? "light" : "dark"}`;
      square.type = "button";
      square.dataset.r = r;
      square.dataset.c = c;
      square.setAttribute("aria-label", squareName(r, c));
      if (selected && selected.r === r && selected.c === c) square.classList.add("selected");
      if (target) square.classList.add(target.captured ? "capture" : "legal");
      if (lastMove && ((lastMove.from.r === r && lastMove.from.c === c) || (lastMove.to.r === r && lastMove.to.c === c))) square.classList.add("last-move");
      if (inCheck && checkKing && checkKing.r === r && checkKing.c === c) square.classList.add("check");
      if (piece) {
        const span = document.createElement("span");
        span.className = `piece ${colorOf(piece) === "w" ? "white" : "black"}`;
        span.textContent = PIECES[piece];
        square.appendChild(span);
      }
      square.addEventListener("click", () => handleSquareClick(r, c));
      boardEl.appendChild(square);
    }
  }

  turnBadgeEl.textContent = `${turn === "w" ? "White" : "Black"} to move`;
  renderMoves();
  renderCaptured();
  renderLadder();
  renderClocks();
}

function handleSquareClick(r, c) {
  if (pendingPromotion) return;
  if (!gameReady) {
    setMessage("Choose Normal or Bullet before the first move.");
    return;
  }
  if (gameOver || (gameMode === "bot" && turn === "b")) return;
  const piece = board[r][c];

  if (selected) {
    const move = legalTargets.find(candidate => candidate.to.r === r && candidate.to.c === c);
    if (move) {
      if (move.promotion) {
        pendingPromotion = move;
        showPromotionChoice(move);
        return;
      }
      makeMove(move);
      afterMove();
      return;
    }
  }

  if (piece && colorOf(piece) === turn) {
    selected = { r, c };
    legalTargets = legalMovesForSquare(r, c);
    setMessage(`${pieceName(piece)} selected.`);
  } else {
    selected = null;
    legalTargets = [];
    setMessage("Choose one of your own pieces.");
  }
  render();
}

function afterMove() {
  selected = null;
  legalTargets = [];
  const state = gameState();
  renderClocks();
  render();

  if (state.over) {
    finishGame(state);
    return;
  }

  setMessage(state.check ? "Check." : `${turn === "w" ? "White" : "Black"} to move.`);
  if (gameMode === "bot" && turn === "b") {
    setMessage(`${botLevelLabel()} bot is thinking...`);
    window.setTimeout(botMove, botLevel === "hard" ? 260 : 420);
  }
}

function botMove() {
  if (!gameReady || gameOver || turn !== "b") return;
  const move = chooseBotMove(botLevel);
  if (!move) return;
  if (move.promotion) move.promotion = "Q";
  makeMove(move);
  afterMove();
}

function showPromotionChoice(move) {
  const color = colorOf(move.piece);
  const choices = [
    { type: "Q", label: "Queen" },
    { type: "R", label: "Rook" },
    { type: "B", label: "Bishop" },
    { type: "N", label: "Knight" }
  ];
  promotionChoicesEl.innerHTML = "";
  for (const choice of choices) {
    const button = document.createElement("button");
    button.className = "promotion-choice";
    button.type = "button";
    button.textContent = PIECES[`${color}${choice.type}`];
    button.setAttribute("aria-label", choice.label);
    button.addEventListener("click", () => choosePromotion(choice.type));
    promotionChoicesEl.appendChild(button);
  }
  promotionModalEl.classList.remove("hidden");
  setMessage("Choose a piece for your pawn.");
}

function choosePromotion(type) {
  if (!pendingPromotion) return;
  pendingPromotion.promotion = type;
  makeMove(pendingPromotion);
  pendingPromotion = null;
  closePromotionChoice();
  afterMove();
}

function closePromotionChoice() {
  promotionModalEl.classList.add("hidden");
  promotionChoicesEl.innerHTML = "";
}

function showTimeChoice() {
  timeModalEl.classList.remove("hidden");
}

function chooseTimeControl(control) {
  timeControl = control;
  setClockTimes(TIME_CONTROLS[control]);
  gameReady = true;
  timeModalEl.classList.add("hidden");
  startClock();
  render();
  setMessage(gameMode === "bot" ? `Beat the ${botLevelLabel()} bot to unlock the next level.` : "White to move.");
}

function setClockTimes(seconds) {
  whiteTime = seconds;
  blackTime = seconds;
  renderClocks();
}

function startClock() {
  stopClock();
  lastTick = Date.now();
  timerId = window.setInterval(tickClock, 250);
}

function stopClock() {
  if (timerId) window.clearInterval(timerId);
  timerId = null;
  lastTick = null;
}

function tickClock() {
  if (!gameReady || gameOver || pendingPromotion) {
    lastTick = Date.now();
    return;
  }
  const now = Date.now();
  const elapsed = (now - lastTick) / 1000;
  lastTick = now;

  if (turn === "w") whiteTime = Math.max(0, whiteTime - elapsed);
  else blackTime = Math.max(0, blackTime - elapsed);

  renderClocks();
  if (whiteTime <= 0) finishTimeout("w");
  if (blackTime <= 0) finishTimeout("b");
}

function renderClocks() {
  whiteClockEl.textContent = formatClock(whiteTime);
  blackClockEl.textContent = formatClock(blackTime);
  whiteClockCardEl.classList.toggle("active", turn === "w" && gameReady && !gameOver);
  blackClockCardEl.classList.toggle("active", turn === "b" && gameReady && !gameOver);
  whiteClockCardEl.classList.toggle("low-time", whiteTime <= 15 && gameReady && !gameOver);
  blackClockCardEl.classList.toggle("low-time", blackTime <= 15 && gameReady && !gameOver);
}

function finishTimeout(loser) {
  gameOver = true;
  stopClock();
  const winner = opposite(loser);
  setMessage(`${winner === "w" ? "White" : "Black"} wins on time.`);
  render();
}

function formatClock(seconds) {
  const safeSeconds = Math.max(0, Math.ceil(seconds));
  const minutes = Math.floor(safeSeconds / 60);
  const rest = safeSeconds % 60;
  return `${minutes}:${String(rest).padStart(2, "0")}`;
}

function chooseBotMove(level) {
  const moves = legalMoves("b");
  if (!moves.length) return null;

  if (level === "easy") {
    moves.sort((a, b) => scoreMove(a) - scoreMove(b));
    return pickFrom(moves.slice(0, Math.max(2, Math.ceil(moves.length * 0.55))));
  }

  if (level === "medium" && Math.random() < 0.28) {
    const shuffled = [...moves].sort(() => Math.random() - 0.5);
    return shuffled.slice(0, Math.min(6, shuffled.length)).sort((a, b) => scoreMove(b) - scoreMove(a))[0];
  }

  const depth = level === "hard" ? 4 : 2;
  let bestScore = -Infinity;
  let bestMoves = [];
  for (const move of orderMoves(moves)) {
    const undo = makeMove(move, true);
    const score = minimax(depth - 1, -Infinity, Infinity, false);
    undoMove(undo);
    if (score > bestScore) {
      bestScore = score;
      bestMoves = [move];
    } else if (score === bestScore) {
      bestMoves.push(move);
    }
  }
  return pickFrom(bestMoves);
}

function minimax(depth, alpha, beta, maximizingBlack) {
  const state = gameState();
  if (state.over) {
    if (state.winner === "b") return 999999 + depth;
    if (state.winner === "w") return -999999 - depth;
    return 0;
  }
  if (depth === 0) return evaluateBoard();

  const moves = orderMoves(legalMoves(turn));
  if (maximizingBlack) {
    let best = -Infinity;
    for (const move of moves) {
      const undo = makeMove(move, true);
      best = Math.max(best, minimax(depth - 1, alpha, beta, false));
      undoMove(undo);
      alpha = Math.max(alpha, best);
      if (beta <= alpha) break;
    }
    return best;
  }

  let best = Infinity;
  for (const move of moves) {
    const undo = makeMove(move, true);
    best = Math.min(best, minimax(depth - 1, alpha, beta, true));
    undoMove(undo);
    beta = Math.min(beta, best);
    if (beta <= alpha) break;
  }
  return best;
}

function evaluateBoard() {
  let score = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const piece = board[r][c];
      if (!piece) continue;
      const color = colorOf(piece);
      const type = typeOf(piece);
      const center = 14 - Math.abs(3.5 - r) - Math.abs(3.5 - c);
      const activity = type === "P" ? (color === "b" ? r : 7 - r) * 7 : center * 4;
      score += (color === "b" ? 1 : -1) * (VALUES[type] + activity);
    }
  }
  score += legalMoves("b").length * 3;
  score -= legalMoves("w").length * 3;
  if (isKingInCheck("w")) score += 38;
  if (isKingInCheck("b")) score -= 38;
  return score;
}

function scoreMove(move) {
  let score = 0;
  if (move.captured) score += VALUES[typeOf(move.captured)] - VALUES[typeOf(move.piece)] / 12;
  if (move.promotion) score += VALUES[move.promotion] - VALUES.P;
  if (move.castle) score += 45;
  const undo = makeMove(move, true);
  if (isKingInCheck(turn)) score += 30;
  undoMove(undo);
  return score + Math.random() * 4;
}

function orderMoves(moves) {
  return [...moves].sort((a, b) => scoreMove(b) - scoreMove(a));
}

function makeMove(move, silent = false) {
  const undo = {
    board: cloneBoard(board),
    turn,
    enPassant,
    castling: { ...castling },
    halfMoves,
    moveNumber,
    history: [...history],
    lastMove,
    gameOver
  };

  const moving = board[move.from.r][move.from.c];
  const captured = move.enPassant ? board[move.from.r][move.to.c] : board[move.to.r][move.to.c];
  board[move.from.r][move.from.c] = null;
  if (move.enPassant) board[move.from.r][move.to.c] = null;
  board[move.to.r][move.to.c] = move.promotion ? `${colorOf(moving)}${move.promotion}` : moving;

  if (move.castle) {
    const row = move.from.r;
    if (move.to.c === 6) {
      board[row][5] = board[row][7];
      board[row][7] = null;
    } else {
      board[row][3] = board[row][0];
      board[row][0] = null;
    }
  }

  updateCastlingRights(moving, move.from, move.to, captured);
  enPassant = null;
  if (typeOf(moving) === "P" && Math.abs(move.to.r - move.from.r) === 2) {
    enPassant = { r: (move.from.r + move.to.r) / 2, c: move.from.c };
  }

  halfMoves = typeOf(moving) === "P" || captured ? 0 : halfMoves + 1;
  const notation = moveNotation(move, captured);
  if (!silent) {
    if (turn === "w") history.push({ number: moveNumber, white: notation, black: "" });
    else {
      if (!history.length) history.push({ number: moveNumber, white: "...", black: notation });
      else history[history.length - 1].black = notation;
      moveNumber++;
    }
  }
  lastMove = { from: move.from, to: move.to };
  turn = opposite(turn);
  return undo;
}

function undoMove(undo) {
  board = undo.board;
  turn = undo.turn;
  enPassant = undo.enPassant;
  castling = undo.castling;
  halfMoves = undo.halfMoves;
  moveNumber = undo.moveNumber;
  history = undo.history;
  lastMove = undo.lastMove;
  gameOver = undo.gameOver;
}

function pseudoMovesForSquare(r, c) {
  const piece = board[r][c];
  if (!piece) return [];
  const color = colorOf(piece);
  const type = typeOf(piece);
  const moves = [];
  const add = (toR, toC, extras = {}) => {
    if (!inside(toR, toC)) return;
    const target = board[toR][toC];
    if (!target || colorOf(target) !== color) {
      moves.push({ from: { r, c }, to: { r: toR, c: toC }, piece, captured: target, ...extras });
    }
  };

  if (type === "P") {
    const dir = color === "w" ? -1 : 1;
    const start = color === "w" ? 6 : 1;
    const promoteRow = color === "w" ? 0 : 7;
    if (inside(r + dir, c) && !board[r + dir][c]) {
      add(r + dir, c, r + dir === promoteRow ? { promotion: "Q" } : {});
      if (r === start && !board[r + dir * 2][c]) add(r + dir * 2, c);
    }
    for (const dc of [-1, 1]) {
      const tr = r + dir;
      const tc = c + dc;
      if (!inside(tr, tc)) continue;
      const target = board[tr][tc];
      if (target && colorOf(target) !== color) add(tr, tc, tr === promoteRow ? { promotion: "Q" } : {});
      if (enPassant && enPassant.r === tr && enPassant.c === tc) {
        moves.push({ from: { r, c }, to: { r: tr, c: tc }, piece, captured: board[r][tc], enPassant: true });
      }
    }
    return moves;
  }

  if (type === "N") {
    for (const [dr, dc] of [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]]) add(r + dr, c + dc);
    return moves;
  }

  if (type === "K") {
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (dr || dc) add(r + dr, c + dc);
      }
    }
    if (!isKingInCheck(color)) {
      if (canCastle(color, "K")) moves.push({ from: { r, c }, to: { r, c: 6 }, piece, castle: true });
      if (canCastle(color, "Q")) moves.push({ from: { r, c }, to: { r, c: 2 }, piece, castle: true });
    }
    return moves;
  }

  const dirs = [];
  if (type === "B" || type === "Q") dirs.push([-1, -1], [-1, 1], [1, -1], [1, 1]);
  if (type === "R" || type === "Q") dirs.push([-1, 0], [1, 0], [0, -1], [0, 1]);
  for (const [dr, dc] of dirs) {
    let tr = r + dr;
    let tc = c + dc;
    while (inside(tr, tc)) {
      const target = board[tr][tc];
      if (!target) add(tr, tc);
      else {
        if (colorOf(target) !== color) add(tr, tc);
        break;
      }
      tr += dr;
      tc += dc;
    }
  }
  return moves;
}

function legalMovesForSquare(r, c) {
  return pseudoMovesForSquare(r, c).filter(move => {
    const color = colorOf(move.piece);
    const undo = makeMove(move, true);
    const legal = !isKingInCheck(color);
    undoMove(undo);
    return legal;
  });
}

function legalMoves(color) {
  const moves = [];
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      if (board[r][c] && colorOf(board[r][c]) === color) {
        moves.push(...legalMovesForSquare(r, c));
      }
    }
  }
  return moves;
}

function isKingInCheck(color) {
  const king = kingSquare(color);
  if (!king) return true;
  return isSquareAttacked(king.r, king.c, opposite(color));
}

function isSquareAttacked(r, c, byColor) {
  for (let sr = 0; sr < 8; sr++) {
    for (let sc = 0; sc < 8; sc++) {
      const piece = board[sr][sc];
      if (!piece || colorOf(piece) !== byColor) continue;
      const type = typeOf(piece);
      if (type === "P") {
        const dir = byColor === "w" ? -1 : 1;
        if (sr + dir === r && Math.abs(sc - c) === 1) return true;
      } else if (type === "N") {
        if ([[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]].some(([dr, dc]) => sr + dr === r && sc + dc === c)) return true;
      } else if (type === "K") {
        if (Math.max(Math.abs(sr - r), Math.abs(sc - c)) === 1) return true;
      } else {
        const dirs = [];
        if (type === "B" || type === "Q") dirs.push([-1, -1], [-1, 1], [1, -1], [1, 1]);
        if (type === "R" || type === "Q") dirs.push([-1, 0], [1, 0], [0, -1], [0, 1]);
        for (const [dr, dc] of dirs) {
          let tr = sr + dr;
          let tc = sc + dc;
          while (inside(tr, tc)) {
            if (tr === r && tc === c) return true;
            if (board[tr][tc]) break;
            tr += dr;
            tc += dc;
          }
        }
      }
    }
  }
  return false;
}

function canCastle(color, side) {
  const row = color === "w" ? 7 : 0;
  if (!castling[`${color}${side}`]) return false;
  if (board[row][4] !== `${color}K`) return false;
  if (side === "K") {
    if (board[row][7] !== `${color}R` || board[row][5] || board[row][6]) return false;
    return !isSquareAttacked(row, 5, opposite(color)) && !isSquareAttacked(row, 6, opposite(color));
  }
  if (board[row][0] !== `${color}R` || board[row][1] || board[row][2] || board[row][3]) return false;
  return !isSquareAttacked(row, 3, opposite(color)) && !isSquareAttacked(row, 2, opposite(color));
}

function updateCastlingRights(piece, from, to, captured) {
  const color = colorOf(piece);
  if (typeOf(piece) === "K") {
    castling[`${color}K`] = false;
    castling[`${color}Q`] = false;
  }
  if (typeOf(piece) === "R") {
    if (from.r === 7 && from.c === 0) castling.wQ = false;
    if (from.r === 7 && from.c === 7) castling.wK = false;
    if (from.r === 0 && from.c === 0) castling.bQ = false;
    if (from.r === 0 && from.c === 7) castling.bK = false;
  }
  if (captured && typeOf(captured) === "R") {
    if (to.r === 7 && to.c === 0) castling.wQ = false;
    if (to.r === 7 && to.c === 7) castling.wK = false;
    if (to.r === 0 && to.c === 0) castling.bQ = false;
    if (to.r === 0 && to.c === 7) castling.bK = false;
  }
}

function gameState() {
  const moves = legalMoves(turn);
  const check = isKingInCheck(turn);
  if (moves.length === 0) {
    return { over: true, check, winner: check ? opposite(turn) : null, reason: check ? "checkmate" : "stalemate" };
  }
  if (halfMoves >= 100) return { over: true, check, winner: null, reason: "draw" };
  return { over: false, check };
}

function finishGame(state) {
  gameOver = true;
  stopClock();
  let text = state.reason === "stalemate" || state.reason === "draw" ? "Draw game." : `${state.winner === "w" ? "White" : "Black"} wins by checkmate.`;
  if (gameMode === "bot" && state.winner === "w") {
    const currentIndex = LEVELS.indexOf(botLevel);
    if (currentIndex < LEVELS.length - 1) {
      unlockedLevel = Math.max(unlockedLevel, currentIndex + 1);
      botLevel = LEVELS[unlockedLevel];
      text += ` Next up: ${botLevelLabel()} bot.`;
    } else {
      text += " You beat the whole ladder.";
    }
  } else if (gameMode === "bot" && state.winner === "b") {
    text += ` The ${botLevelLabel()} bot holds the ladder.`;
  }
  setMessage(text);
  render();
}

function renderMoves() {
  moveListEl.innerHTML = "";
  for (const item of history) {
    const li = document.createElement("li");
    li.textContent = `${item.white}${item.black ? "  " + item.black : ""}`;
    moveListEl.appendChild(li);
  }
}

function renderCaptured() {
  const initial = { wP: 8, wN: 2, wB: 2, wR: 2, wQ: 1, bP: 8, bN: 2, bB: 2, bR: 2, bQ: 1 };
  const counts = {};
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const piece = board[r][c];
      if (piece) counts[piece] = (counts[piece] || 0) + 1;
    }
  }
  const capturedWhite = [];
  const capturedBlack = [];
  for (const piece of Object.keys(initial)) {
    const missing = initial[piece] - (counts[piece] || 0);
    for (let i = 0; i < missing; i++) {
      if (colorOf(piece) === "w") capturedWhite.push(PIECES[piece]);
      else capturedBlack.push(PIECES[piece]);
    }
  }
  capturedWhiteEl.textContent = capturedWhite.join(" ");
  capturedBlackEl.textContent = capturedBlack.join(" ");
}

function renderLadder() {
  ladderEl.querySelectorAll(".rung").forEach((rung, index) => {
    rung.classList.toggle("locked", gameMode !== "bot" || index > unlockedLevel);
    rung.classList.toggle("active", gameMode === "bot" && LEVELS[index] === botLevel);
  });
}

function moveNotation(move, captured) {
  if (move.castle) return move.to.c === 6 ? "O-O" : "O-O-O";
  const type = typeOf(move.piece);
  const piece = type === "P" ? "" : type;
  const take = captured ? "x" : "";
  const fromFile = type === "P" && captured ? FILES[move.from.c] : "";
  const promotion = move.promotion ? `=${move.promotion}` : "";
  return `${piece}${fromFile}${take}${squareName(move.to.r, move.to.c)}${promotion}`;
}

function squareName(r, c) {
  return `${FILES[c]}${8 - r}`;
}

function pieceName(piece) {
  const names = { K: "King", Q: "Queen", R: "Rook", B: "Bishop", N: "Knight", P: "Pawn" };
  return `${colorOf(piece) === "w" ? "White" : "Black"} ${names[typeOf(piece)]}`;
}

function botLevelLabel() {
  return botLevel[0].toUpperCase() + botLevel.slice(1);
}

function setMessage(text) {
  messageEl.textContent = text;
}

function kingSquare(color) {
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      if (board[r][c] === `${color}K`) return { r, c };
    }
  }
  return null;
}

function cloneBoard(source) {
  return source.map(row => [...row]);
}

function inside(r, c) {
  return r >= 0 && r < 8 && c >= 0 && c < 8;
}

function colorOf(piece) {
  return piece[0];
}

function typeOf(piece) {
  return piece[1];
}

function opposite(color) {
  return color === "w" ? "b" : "w";
}

function pickFrom(items) {
  return items[Math.floor(Math.random() * items.length)];
}

friendModeBtn.addEventListener("click", () => {
  gameMode = "friend";
  friendModeBtn.classList.add("active");
  botModeBtn.classList.remove("active");
  resetGame();
});

botModeBtn.addEventListener("click", () => {
  gameMode = "bot";
  botModeBtn.classList.add("active");
  friendModeBtn.classList.remove("active");
  resetGame();
});

ladderEl.addEventListener("click", event => {
  const rung = event.target.closest(".rung");
  if (!rung || gameMode !== "bot") return;
  const level = rung.dataset.level;
  const index = LEVELS.indexOf(level);
  if (index <= unlockedLevel) {
    botLevel = level;
    resetGame();
  }
});

newGameBtn.addEventListener("click", resetGame);

flipBoardBtn.addEventListener("click", () => {
  flipped = !flipped;
  render();
});

document.querySelectorAll(".time-choice").forEach(button => {
  button.addEventListener("click", () => chooseTimeControl(button.dataset.time));
});

resetGame();
