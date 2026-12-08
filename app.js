import { Chess } from "https://cdn.jsdelivr.net/npm/chess.js@1.4.0/+esm";

const $ = (id) => document.getElementById(id);
const game = new Chess();
const files = "abcdefgh";
const glyphs = {
  wp:"♙", wn:"♘", wb:"♗", wr:"♖", wq:"♕", wk:"♔",
  bp:"♟", bn:"♞", bb:"♝", br:"♜", bq:"♛", bk:"♚"
};
let selected = null, legalTargets = [], flipped = false, lastMove = null;
let loadedPgn = false, analysisBusy = false, brilliantMoves = new Set();

function renderBoard() {
  const board = $("chessboard"); board.innerHTML = "";
  const ranks = flipped ? [1,2,3,4,5,6,7,8] : [8,7,6,5,4,3,2,1];
  const cols = flipped ? [...files].reverse() : [...files];
  const state = game.board();
  ranks.forEach((rank, ri) => cols.forEach((file, ci) => {
    const square = file + rank;
    const piece = state[8-rank][files.indexOf(file)];
    const el = document.createElement("div");
    const isLight = (files.indexOf(file) + rank) % 2 === 0;
    el.className = `square ${isLight ? "light":"dark"}`;
    if (selected === square) el.classList.add("selected");
    if (lastMove && (lastMove.from === square || lastMove.to === square)) el.classList.add("last");
    if (legalTargets.includes(square)) el.classList.add(piece ? "capture":"legal");
    el.dataset.square = square;
    el.textContent = piece ? glyphs[piece.color + piece.type] : "";
    el.setAttribute("role","button"); el.setAttribute("aria-label",square);
    el.addEventListener("click", () => onSquare(square));
    board.appendChild(el);
  }));
  $("coordinatesLeft").innerHTML = ranks.map(r=>`<span>${r}</span>`).join("");
  $("coordinatesBottom").innerHTML = cols.map(f=>`<span>${f}</span>`).join("");
  renderMoves();
}
function onSquare(square) {
  if (analysisBusy) return;
  const piece = game.get(square);
  if (selected && legalTargets.includes(square)) {
    try {
      const move = game.move({from:selected,to:square,promotion:"q"});
      if (move) { lastMove = move; selected = null; legalTargets = []; renderBoard(); $("boardMessage").textContent = `${move.color === "w" ? "Brancas":"Pretas"}: ${move.san}. Posição atualizada.`; return; }
    } catch {}
  }
  if (piece && piece.color === game.turn()) {
    selected = square;
    legalTargets = game.moves({square,verbose:true}).map(m=>m.to);
  } else { selected = null; legalTargets = []; }
  renderBoard();
}
function renderMoves() {
  const history = game.history();
  $("moveCount").textContent = `${history.length} lances`;
  if (!history.length) { $("moveList").innerHTML = '<span class="muted small">Os lances aparecerão aqui.</span>'; return; }
  $("moveList").innerHTML = history.map((san,i)=>{
    const n = Math.floor(i/2)+1;
    const label = i%2===0 ? `${n}. ${san}` : san;
    const marker = brilliantMoves.has(i) ? " brilliant" : "";
    return `<span class="move-chip${marker}">${label}</span>`;
  }).join("");
}
function setStatus(online, text) {
  $("engineStatus").classList.toggle("online",online);
  $("engineStatus").innerHTML = `<i></i> ${text}`;
}
function uciToSan(fen, uci) {
  const temp = new Chess(fen);
  if (!uci || uci.length < 4) return null;
  try { const m = temp.move({from:uci.slice(0,2),to:uci.slice(2,4),promotion:uci[4] || "q"}); return m?.san || null; } catch { return null; }
}
async function queryEngine(fen, depth=15) {
  const url = `https://stockfish.online/api/s/v2.php?fen=${encodeURIComponent(fen)}&depth=${depth}`;
  const response = await fetch(url, {headers:{"Accept":"application/json"}});
  if (!response.ok) throw new Error(`Engine respondeu HTTP ${response.status}`);
  const data = await response.json();
  if (!data.success) throw new Error(data.error || "A engine não conseguiu analisar esta posição.");
  const raw = String(data.bestmove || "");
  const match = raw.match(/bestmove\s+([a-h][1-8][a-h][1-8][qrbn]?)/i);
  return {bestmove:match?.[1] || raw.split(/\s+/).pop(), evaluation:Number(data.evaluation), mate:data.mate, depth:data.depth || depth};
}
function material(gameObj) {
  const values = {p:1,n:3,b:3.1,r:5,q:9,k:0};
  return gameObj.board().flat().reduce((sum,p)=>sum+(p ? (p.color==="w"?1:-1)*values[p.type] : 0),0);
}
function classifyCandidate(beforeFen, playedMove, best, beforeEval, afterEval) {
  const temp = new Chess(beforeFen);
  const mover = temp.turn();
  const beforeMaterial = material(temp);
  let played;
  try { played = temp.move(playedMove); } catch { return null; }
  if (!played) return null;
  const afterMaterial = material(temp);
  const materialLoss = mover==="w" ? beforeMaterial-afterMaterial : afterMaterial-beforeMaterial;
  const isBest = best.bestmove === `${played.from}${played.to}${played.promotion || ""}`;
  const swing = mover==="w" ? afterEval-beforeEval : beforeEval-afterEval;
  // Candidate marker, not an imitation of Chess.com's proprietary Brilliant label.
  if (isBest && materialLoss >= 2.8 && swing > -0.8) return "Sacrifício promissor";
  if (isBest && (played.san.includes("+") || played.san.includes("#"))) return "Combinação decisiva";
  return null;
}
function showRecommendation(title, san, description, evalText, score=0) {
  $("recommendationTitle").textContent = title;
  $("bestMove").textContent = san || "—";
  $("recommendationText").textContent = description;
  $("evaluation").textContent = evalText;
  $("evalMeter").style.width = `${Math.max(4,Math.min(96,50+score*8))}%`;
}
async function analyzePosition() {
  if (analysisBusy) return;
  analysisBusy = true; $("analyzeBtn").disabled = true; $("analyzeBtn").textContent = "Analisando…";
  setStatus(false,"Consultando Stockfish");
  showRecommendation("Calculando possibilidades…","…","A engine está avaliando a posição atual.","—");
  try {
    const result = await queryEngine(game.fen(), 17);
    const san = uciToSan(game.fen(),result.bestmove);
    const evalText = result.mate !== null && result.mate !== undefined ? `Mate em ${result.mate}` : `${result.evaluation>0?"+":""}${result.evaluation.toFixed(2)}`;
    showRecommendation("Melhor lance encontrado",san || result.bestmove,`Stockfish encontrou este lance na profundidade ${result.depth}. A classificação brilhante exige análise tática adicional.`,evalText,result.evaluation);
    setStatus(true,"Stockfish conectado");
  } catch (err) {
    showRecommendation("Análise indisponível","—",`${err.message} Verifique sua conexão e tente novamente.`,`—`);
    setStatus(false,"Engine indisponível");
  } finally { analysisBusy=false; $("analyzeBtn").disabled=false; $("analyzeBtn").textContent="✦ Analisar posição"; }
}
async function loadPgn() {
  const pgn = $("pgnInput").value.trim();
  if (!pgn) { $("gameStatus").textContent="Cole uma partida PGN primeiro."; return; }
  try {
    game.loadPgn(pgn);
    loadedPgn = true; brilliantMoves.clear(); lastMove = null; selected=null; legalTargets=[];
    renderBoard(); $("gameStatus").textContent=`PGN carregado: ${game.history().length} lances. Use “Analisar partida”.`;
    showRecommendation("Partida carregada","—","A posição final está no tabuleiro.","—");
  } catch (err) { $("gameStatus").textContent=`PGN inválido: ${err.message}`; }
}
const wait = ms => new Promise(resolve=>setTimeout(resolve,ms));
async function analyzeGame() {
  if (analysisBusy) return;
  if (!loadedPgn) { await loadPgn(); if (!loadedPgn) return; }
  const pgn = $("pgnInput").value.trim();
  const replay = new Chess();
  try { replay.loadPgn(pgn); } catch { $("gameStatus").textContent="Não foi possível ler o PGN."; return; }
  const history = replay.history({verbose:true});
  if (!history.length) { $("gameStatus").textContent="A partida não contém lances."; return; }
  analysisBusy=true; $("analyzeGameBtn").disabled=true;
  $("gameProgress").classList.remove("hidden");
  brilliantMoves.clear();
  let candidates=0, analyzed=0;
  const positions = [];
  const cursor = new Chess();
  for (const move of history) {
    positions.push({fen:cursor.fen(), move:{from:move.from,to:move.to,promotion:move.promotion}});
    cursor.move(move);
  }
  $("gameStatus").textContent="Analisando posições da partida. O serviço pode limitar requisições.";
  try {
    for (let i=0;i<positions.length;i++) {
      const item=positions[i];
      $("progressFill").style.width=`${Math.round((i/positions.length)*100)}%`;
      $("gameStatus").textContent=`Analisando lance ${i+1} de ${positions.length}…`;
      const result=await queryEngine(item.fen,13);
      const bestSan=uciToSan(item.fen,result.bestmove);
      const playedSan=uciToSan(item.fen,`${item.move.from}${item.move.to}${item.move.promotion||""}`);
      const bestMatches=result.bestmove===`${item.move.from}${item.move.to}${item.move.promotion||""}`;
      if (bestMatches && (playedSan?.includes("+") || playedSan?.includes("#"))) {
        brilliantMoves.add(i); candidates++;
      }
      analyzed++;
      await wait(350);
    }
    $("progressFill").style.width="100%";
    renderMoves();
    $("gameStatus").textContent=`Análise concluída: ${analyzed} posições avaliadas; ${candidates} combinações decisivas candidatas.`;
    showRecommendation("Análise da partida concluída",`${candidates} candidata(s)`,`Os marcadores verdes identificam lances que coincidiram com a primeira escolha da engine e deram xeque ou mate. Isso é um filtro inicial, não uma classificação oficial de brilhante.`,`${analyzed} posições`);
    setStatus(true,"Análise concluída");
  } catch(err) {
    $("gameStatus").textContent=`Análise interrompida: ${err.message}`;
    setStatus(false,"Falha na análise");
  } finally { analysisBusy=false; $("analyzeGameBtn").disabled=false; }
}
$("analyzeBtn").addEventListener("click",analyzePosition);
$("loadPgnBtn").addEventListener("click",loadPgn);
$("analyzeGameBtn").addEventListener("click",analyzeGame);
$("newGameBtn").addEventListener("click",()=>{game.reset();selected=null;legalTargets=[];lastMove=null;loadedPgn=false;brilliantMoves.clear();renderBoard();$("boardMessage").textContent="Nova partida de estudo iniciada.";showRecommendation("Aguardando análise","—","Analise a posição para receber uma recomendação.","—");});
$("undoBtn").addEventListener("click",()=>{const m=game.undo();if(m)lastMove=game.history({verbose:true}).at(-1)||null;selected=null;legalTargets=[];renderBoard();});
$("flipBtn").addEventListener("click",()=>{flipped=!flipped;renderBoard();});
renderBoard();
setStatus(false,"Engine pronta para conectar");
