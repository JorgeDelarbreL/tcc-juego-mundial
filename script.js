'use strict';

// ══ ASSETS ════════════════════════════════════════════════════════════════════
function loadImg(src) { const i = new Image(); i.src = src; return i; }
const IMG = {
  jaguar  : loadImg('jaguar.png'),
  stadium : loadImg('fondo-estadio.jpg'),
  wc      : loadImg('logo-worldcup.png'),
};

// Pre-process jaguar PNG: borra fondo blanco via getImageData (funciona en GitHub Pages, mismo origen)
let jaguarSrc = null;
IMG.jaguar.onload = function () {
  try {
    const oc    = document.createElement('canvas');
    oc.width    = IMG.jaguar.naturalWidth;
    oc.height   = IMG.jaguar.naturalHeight;
    const oc2d  = oc.getContext('2d', { willReadFrequently: true });
    oc2d.drawImage(IMG.jaguar, 0, 0);
    const id    = oc2d.getImageData(0, 0, oc.width, oc.height);
    const d     = id.data;
    for (let i = 0; i < d.length; i += 4) {
      // Píxeles casi blancos → transparente
      if (d[i] > 220 && d[i + 1] > 220 && d[i + 2] > 220) d[i + 3] = 0;
    }
    oc2d.putImageData(id, 0, 0);
    jaguarSrc = oc;
  } catch (e) {
    jaguarSrc = IMG.jaguar; // fallback si hay error CORS (local file://)
  }
};

// ══ PHASES ════════════════════════════════════════════════════════════════════
const P = {
  COUNTDOWN : 'countdown',
  ATTACK    : 'attack',
  TACKLED   : 'tackled',
  SCORED    : 'scored',
  DEFEND    : 'defend',
  SAVED     : 'saved',
  CONCEDED  : 'conceded',
};

// ══ CANVAS ════════════════════════════════════════════════════════════════════
const canvas = document.getElementById('gameCanvas');
const ctx    = canvas.getContext('2d');

function ft() { return canvas.height * 0.03; }   // field top Y
function fb() { return canvas.height * 0.97; }   // field bottom Y
function fh() { return fb() - ft(); }            // field height

function resizeCanvas() {
  const hud = document.querySelector('.hud');
  const hudH = hud ? hud.offsetHeight : 48;
  const vh   = (window.visualViewport ? window.visualViewport.height : window.innerHeight);
  canvas.width  = window.innerWidth;
  canvas.height = vh - hudH - 4; // -4 evita scroll en iOS
}
window.addEventListener('resize', resizeCanvas);
if (window.visualViewport) window.visualViewport.addEventListener('resize', resizeCanvas);

// ══ CHARACTER SIZES (scale with canvas) ═══════════════════════════════════════
function jW() { return Math.round(canvas.width * 0.14); }
function jH() { return Math.round(jW() * 1.28); }
function sW() { return Math.round(canvas.width * 0.12); }
function sH() { return Math.round(sW() * 1.25); }
function bR() { return Math.round(canvas.width * 0.028); }

// ══ STATE ════════════════════════════════════════════════════════════════════
let phase, phaseTimer, frameCount;
let goalsScored, lives, timeLeft, timerTick;
let roundNum, running, animId;
let targetX;

// Entities
let jaguar, defenders, goalkeeper, striker, shotDir, shotLocked;

// Keyboard
const keys = {};
document.addEventListener('keydown', e => { keys[e.code] = true; });
document.addEventListener('keyup',   e => { keys[e.code] = false; });

// ══ SCREENS ══════════════════════════════════════════════════════════════════
function showScreen(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById(id).classList.add('active');
  if (id === 'screen-game') initGame();
  else stopLoop();
}
function showResult(id) {
  stopLoop();
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById(id).classList.add('active');
}
function restartGame() { showScreen('screen-game'); }

// ══ INIT ═════════════════════════════════════════════════════════════════════
function initGame() {
  stopLoop(); resizeCanvas();
  goalsScored = 0; lives = 3; timeLeft = 60;
  timerTick = 0; roundNum = 0; frameCount = 0;
  targetX = canvas.width / 2;
  updateHUD();
  setPhase(P.COUNTDOWN);
  running = true;
  animId = requestAnimationFrame(gameLoop);
}
function stopLoop() {
  running = false;
  if (animId) { cancelAnimationFrame(animId); animId = null; }
}

// ══ PHASE TRANSITIONS ════════════════════════════════════════════════════════
function setPhase(p) {
  phase = p; phaseTimer = 0;
  if (p === P.ATTACK) initAttack();
  if (p === P.DEFEND) initDefend();
}

function initAttack() {
  roundNum++;
  jaguar = { x: canvas.width / 2 - jW() / 2, y: ft() + 10 };

  // Ronda 1: 1 defensa lento. Sube gradualmente.
  const count = clamp(1 + Math.floor((roundNum - 1) / 2), 1, 5);
  defenders = [];
  for (let i = 0; i < count; i++) {
    const frac = (i + 1) / (count + 1);
    defenders.push({
      baseX     : canvas.width * (0.2 + Math.random() * 0.6),
      y         : ft() + fh() * (0.18 + frac * 0.58),
      amplitude : canvas.width * (0.20 + Math.random() * 0.1),
      speed     : 0.016 + roundNum * 0.003 + Math.random() * 0.006,
      phase     : Math.random() * Math.PI * 2,
      x         : 0,
    });
  }
}

function initDefend() {
  goalkeeper = { x: canvas.width / 2 - jW() / 2, y: fb() - jH() - 6 };

  // Commit threshold: earlier rounds give more reaction time, later rounds feint at last moment
  const commitPct = Math.max(0.48, 0.80 - (roundNum - 1) * 0.06);

  striker = {
    x          : canvas.width / 2 - sW() / 2,
    y          : ft() + 6,
    oscAmp     : canvas.width * 0.30,                  // oscillation width (creates doubt)
    oscSpeed   : 0.038 + roundNum * 0.004,             // faster oscillation each round
    oscPhase   : Math.random() * Math.PI * 2,
    committed  : false,
    commitY    : ft() + fh() * commitPct,              // Y where feint fires
    commitDir  : Math.random() < 0.5 ? -1 : 1,        // final dash direction
    commitSpeed: 9.0 + roundNum * 1.0,                // harder dash at higher rounds
  };
  shotDir = null; shotLocked = false;
}

// ══ GAME LOOP ════════════════════════════════════════════════════════════════
function gameLoop() {
  if (!running) return;
  frameCount++;
  update();
  draw();
  animId = requestAnimationFrame(gameLoop);
}

// ══ UPDATE ════════════════════════════════════════════════════════════════════
function update() {
  phaseTimer++;

  // Keyboard move
  if (keys['ArrowLeft'])  targetX = Math.max(jW() / 2,             targetX - 8);
  if (keys['ArrowRight']) targetX = Math.min(canvas.width - jW()/2, targetX + 8);

  if (phase === P.COUNTDOWN) {
    if (phaseTimer >= 3 * 60) setPhase(P.ATTACK);
    return;
  }

  // 1-second game timer
  if (phase === P.ATTACK || phase === P.DEFEND) {
    timerTick++;
    if (timerTick >= 60) { timerTick = 0; timeLeft--; updateHUD(); }
    if (timeLeft <= 0) { endGame(); return; }
  }

  switch (phase) {
    case P.ATTACK:   updateAttack();  break;
    case P.DEFEND:   updateDefend();  break;
    case P.TACKLED:  if (phaseTimer >= 80)  setPhase(P.DEFEND);  break;
    case P.SCORED:   if (phaseTimer >= 100) setPhase(P.DEFEND);  break;
    case P.SAVED:    if (phaseTimer >= 90)  setPhase(P.ATTACK);  break;
    case P.CONCEDED:
      if (phaseTimer >= 110) {
        if (lives <= 0) endGame(); else setPhase(P.ATTACK);
      }
      break;
  }
}

function updateAttack() {
  const speed = 1.6 + roundNum * 0.12;
  jaguar.y += speed;
  jaguar.x += (targetX - jW() / 2 - jaguar.x) * 0.16;
  jaguar.x  = clamp(jaguar.x, 8, canvas.width - jW() - 8);

  defenders.forEach(d => {
    d.x = d.baseX + Math.sin(frameCount * d.speed + d.phase) * d.amplitude;
    d.x = clamp(d.x, 4, canvas.width - sW() - 4);
  });

  for (const d of defenders) {
    if (overlap({ x: jaguar.x, y: jaguar.y, w: jW(), h: jH() },
                { x: d.x,     y: d.y,      w: sW(), h: sH() }, 10)) {
      setPhase(P.TACKLED); return;
    }
  }

  if (jaguar.y + jH() > fb() - 30) { // zona gol más generosa
    goalsScored++; updateHUD(); setPhase(P.SCORED);
  }
}

function updateDefend() {
  striker.y += 1.6 + roundNum * 0.10;

  if (!striker.committed) {
    // Oscillate left-right while descending → makes player doubt
    striker.x = canvas.width / 2 - sW() / 2
               + Math.sin(frameCount * striker.oscSpeed + striker.oscPhase) * striker.oscAmp;
    striker.x = clamp(striker.x, 8, canvas.width - sW() - 8);

    // Fire feint when reaching commit threshold
    if (striker.y >= striker.commitY) {
      striker.committed = true;
    }
  } else {
    // Committed: dash hard to one side — tests reflexes
    striker.x += striker.commitDir * striker.commitSpeed;
    striker.x  = clamp(striker.x, 8, canvas.width - sW() - 8);
  }

  // Goalkeeper follows touch
  goalkeeper.x += (targetX - jW() / 2 - goalkeeper.x) * 0.11;
  goalkeeper.x  = clamp(goalkeeper.x, 8, canvas.width - jW() - 8);

  // Impact: saved if goalkeeper center overlaps striker center
  if (striker.y + sH() > fb() - 10) {
    const sCX = striker.x + sW() / 2;
    const gCX = goalkeeper.x + jW() / 2;
    const saved = Math.abs(sCX - gCX) < jW() * 0.38; // ventana estrecha = difícil atajar

    if (saved) {
      setPhase(P.SAVED);
    } else {
      lives--; updateHUD(); setPhase(P.CONCEDED);
    }
  }
}

// ══ DRAW ══════════════════════════════════════════════════════════════════════
function draw() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  drawField();

  switch (phase) {
    case P.COUNTDOWN: drawCountdown(); break;
    case P.ATTACK:    drawAttackScene(); drawPhaseTag('⚽ ATAQUE', '#FFD700'); break;
    case P.DEFEND:    drawDefendScene(); drawPhaseTag('🧤 DEFENSA', '#00BFFF'); break;
    case P.TACKLED:   drawAttackScene(); drawBigMsg('¡INTERCEPTADO!', '#FF4444'); break;
    case P.SCORED:    drawAttackScene(); drawBigMsg('¡GOOOL! 🇲🇽', '#FFD700'); break;
    case P.SAVED:     drawDefendScene(); drawBigMsg('¡ATAJADO! 🧤', '#00FF88'); break;
    case P.CONCEDED:  drawDefendScene(); drawBigMsg('¡GOL! 🇿🇦', '#FF4444'); break;
  }
}

// ── Field ──────────────────────────────────────────────────────────────────
function drawField() {
  const fw = canvas.width, ch = canvas.height;
  const cx = fw / 2;
  const fieldTop = ft(), fieldBot = fb(), fieldHeight = fh(), midY = fieldTop + fieldHeight / 2;

  // Stadium background (center-cropped)
  if (IMG.stadium.complete && IMG.stadium.naturalWidth > 0) {
    const iw = IMG.stadium.naturalWidth, ih = IMG.stadium.naturalHeight;
    const canAR = fw / ch, imgAR = iw / ih;
    let sx, sy, sw, sh;
    if (imgAR > canAR) { sh = ih; sw = ih * canAR; sx = (iw - sw) / 2; sy = 0; }
    else               { sw = iw; sh = iw / canAR; sx = 0; sy = (ih - sh) / 2; }
    ctx.drawImage(IMG.stadium, sx, sy, sw, sh, 0, 0, fw, ch);
    // Green tint overlay so field markings are readable
    ctx.fillStyle = 'rgba(15,70,15,0.62)';
    ctx.fillRect(0, 0, fw, ch);
  } else {
    // Gradient grass fallback
    const g = ctx.createLinearGradient(0, 0, 0, ch);
    g.addColorStop(0, '#38802a'); g.addColorStop(0.5, '#3d7d26'); g.addColorStop(1, '#38802a');
    ctx.fillStyle = g; ctx.fillRect(0, 0, fw, ch);
    const sH2 = ch / 10;
    ctx.fillStyle = 'rgba(0,0,0,0.05)';
    for (let i = 0; i < 10; i += 2) ctx.fillRect(0, i * sH2, fw, sH2);
  }

  // White markings
  ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 2;
  ctx.strokeRect(10, fieldTop, fw - 20, fieldHeight);
  ctx.beginPath(); ctx.moveTo(10, midY); ctx.lineTo(fw - 10, midY); ctx.stroke();
  ctx.beginPath(); ctx.arc(cx, midY, fieldHeight * 0.1, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.beginPath(); ctx.arc(cx, midY, 3, 0, Math.PI * 2); ctx.fill();

  // Penalty boxes
  ctx.lineWidth = 1.5;
  const pbW = fw * 0.52, pbH = fieldHeight * 0.13, pbX = cx - pbW / 2;
  ctx.strokeRect(pbX, fieldTop, pbW, pbH);
  ctx.strokeRect(pbX, fieldBot - pbH, pbW, pbH);

  // Goals — bottom goal is bigger during defend phase (more visible target)
  const isDefend = (phase === P.DEFEND || phase === P.SAVED || phase === P.CONCEDED);
  const topGW  = fw * 0.36,  topGX  = cx - topGW / 2;
  const botGW  = isDefend ? fw * 0.74 : fw * 0.36;
  const botGX  = cx - botGW / 2;
  const gH = 20;

  ctx.fillStyle = 'rgba(0,255,80,0.2)';
  ctx.fillRect(topGX, fieldTop - gH, topGW, gH);
  ctx.strokeStyle = '#00dd55'; ctx.lineWidth = 2.5;
  ctx.strokeRect(topGX, fieldTop - gH, topGW, gH);

  ctx.fillStyle = isDefend ? 'rgba(255,0,0,0.28)' : 'rgba(255,0,0,0.18)';
  ctx.fillRect(botGX, fieldBot, botGW, gH);
  ctx.strokeStyle = '#dd2200'; ctx.lineWidth = isDefend ? 3 : 2.5;
  ctx.strokeRect(botGX, fieldBot, botGW, gH);

  ctx.font = 'bold 9px monospace'; ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.fillText('🇿🇦 PORTERÍA RIVAL', cx, fieldTop - gH - 3);
  ctx.fillText('🇲🇽 TU ARCO',        cx, fieldBot + gH + 12);
  ctx.textAlign = 'left';

  drawFIFABillboard();
}

function drawFIFABillboard() {
  const bS = Math.min(canvas.width * 0.24, 88);
  const bX = canvas.width - bS - 8, bY = 6;
  const bH = (IMG.wc.complete && IMG.wc.naturalWidth > 0)
    ? bS * IMG.wc.naturalHeight / IMG.wc.naturalWidth : bS;

  ctx.fillStyle  = 'rgba(0,0,0,0.78)';
  ctx.fillRect(bX - 4, bY - 4, bS + 8, bH + 8);
  ctx.strokeStyle = '#C9A84C'; ctx.lineWidth = 1.5;
  ctx.strokeRect(bX - 4, bY - 4, bS + 8, bH + 8);

  if (IMG.wc.complete && IMG.wc.naturalWidth > 0) {
    ctx.drawImage(IMG.wc, bX, bY, bS, bH);
  } else {
    ctx.fillStyle = '#fff'; ctx.fillRect(bX, bY, bS, bH);
    ctx.fillStyle = '#000'; ctx.font = '8px monospace'; ctx.textAlign = 'center';
    ctx.fillText('FIFA 2026', bX + bS / 2, bY + bH / 2); ctx.textAlign = 'left';
  }
}

// ── Characters ──────────────────────────────────────────────────────────────
function drawAttackScene() {
  defenders.forEach(d => drawSAPlayer(d.x, d.y));
  drawBall(jaguar.x + jW() * 0.5, jaguar.y + jH() + bR() * 0.5);
  drawJaguar(jaguar.x, jaguar.y);
}

function drawDefendScene() {
  drawSAPlayer(striker.x, striker.y);
  drawBall(striker.x + sW() * 0.5, striker.y + sH() + bR() * 0.5);
  // Visual cue: flash striker red when committing (feint fires)
  if (striker.committed && Math.floor(phaseTimer / 4) % 2 === 0) {
    ctx.save();
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = '#FF0000';
    ctx.fillRect(striker.x, striker.y, sW(), sH());
    ctx.restore();
  }
  drawJaguar(goalkeeper.x, goalkeeper.y);
}

function drawJaguar(x, y) {
  const w = jW(), h = jH();
  ctx.save();
  // Green ellipse matte to blend white PNG edges with the field
  ctx.fillStyle = '#3d8a28';
  ctx.beginPath();
  ctx.ellipse(x + w / 2, y + h * 0.88, w * 0.5, h * 0.14, 0, 0, Math.PI * 2);
  ctx.fill();

  const jSrc = jaguarSrc || (IMG.jaguar.complete && IMG.jaguar.naturalWidth > 0 ? IMG.jaguar : null);
  if (jSrc) {
    ctx.drawImage(jSrc, x, y, w, h);
  } else {
    drawPlayerShape(x, y, w, h, '#006847', '#fff', '#CE1126', '10');
  }
  ctx.restore();
}

function drawSAPlayer(x, y) {
  const w = sW(), h = sH();
  ctx.save();
  ctx.fillStyle = '#3d8a28';
  ctx.beginPath();
  ctx.ellipse(x + w / 2, y + h * 0.88, w * 0.48, h * 0.13, 0, 0, Math.PI * 2);
  ctx.fill();
  drawPlayerShape(x, y, w, h, '#FFB612', '#007A4D', '#111', '9');
  ctx.restore();
}

function drawPlayerShape(x, y, w, h, jersey, shorts, textCol, label) {
  ctx.fillStyle = '#C9904A';
  ctx.fillRect(x + w * 0.22, y, w * 0.56, h * 0.22);
  ctx.fillStyle = jersey;
  ctx.fillRect(x + w * 0.1, y + h * 0.23, w * 0.8, h * 0.38);
  ctx.fillStyle = textCol;
  ctx.font = `bold ${Math.round(h * 0.13)}px monospace`;
  ctx.textAlign = 'center';
  ctx.fillText(label, x + w / 2, y + h * 0.47);
  ctx.textAlign = 'left';
  ctx.fillStyle = shorts;
  ctx.fillRect(x + w * 0.1, y + h * 0.61, w * 0.8, h * 0.17);
  ctx.fillStyle = '#C9904A';
  ctx.fillRect(x + w * 0.1,  y + h * 0.78, w * 0.35, h * 0.16);
  ctx.fillRect(x + w * 0.55, y + h * 0.78, w * 0.35, h * 0.16);
  ctx.fillStyle = '#222';
  ctx.fillRect(x + w * 0.08, y + h * 0.92, w * 0.36, h * 0.07);
  ctx.fillRect(x + w * 0.56, y + h * 0.92, w * 0.36, h * 0.07);
}

function drawBall(x, y) {
  const r = bR();
  ctx.save();
  // Shadow
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.beginPath(); ctx.ellipse(x + 2, y + 3, r, r * 0.4, 0, 0, Math.PI * 2); ctx.fill();
  // Gradient sphere
  const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.05, x, y, r);
  g.addColorStop(0, '#fff'); g.addColorStop(0.55, '#f2f2f2'); g.addColorStop(1, '#ccc');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  // Black pentagon patches
  ctx.fillStyle = '#111';
  ctx.beginPath(); ctx.arc(x, y, r * 0.3, 0, Math.PI * 2); ctx.fill();
  for (let i = 0; i < 5; i++) {
    const a = i / 5 * Math.PI * 2 - Math.PI * 0.5;
    ctx.beginPath();
    ctx.arc(x + Math.cos(a) * r * 0.63, y + Math.sin(a) * r * 0.63, r * 0.2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = '#777'; ctx.lineWidth = 0.7;
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
  ctx.restore();
}

// ── Overlays ────────────────────────────────────────────────────────────────
function drawCountdown() {
  const sec   = Math.max(1, Math.ceil((3 * 60 - phaseTimer) / 60));
  const pulse = 1 + Math.sin(phaseTimer * 0.18) * 0.08;
  ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  ctx.translate(canvas.width / 2, canvas.height * 0.44);
  ctx.scale(pulse, pulse); ctx.textAlign = 'center';
  ctx.font = "bold 72px 'Press Start 2P', monospace";
  ctx.fillStyle = '#FFD700'; ctx.fillText(sec, 0, 22);
  ctx.font = "bold 9px 'Press Start 2P', monospace";
  ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.fillText('¡ARRIBA MÉXICO! 🇲🇽', 0, 58);
  ctx.font = "8px 'Press Start 2P', monospace";
  ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.fillText('← ARRASTRA PARA MOVERTE →', 0, 80);
  ctx.restore(); ctx.textAlign = 'left';
}

function drawBigMsg(text, color) {
  const a = Math.min(1, phaseTimer / 8) * (phaseTimer < 70 ? 1 : Math.max(0, 1 - (phaseTimer - 70) / 40));
  if (a <= 0) return;
  const cx    = canvas.width / 2;
  const cy    = canvas.height / 2;
  const maxW  = canvas.width - 24; // margen lateral seguro
  ctx.save();
  ctx.globalAlpha = a;
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillRect(0, cy - 38, canvas.width, 72);
  const fontSize = clamp(Math.round(canvas.width / 18), 12, 20);
  ctx.font = `bold ${fontSize}px 'Press Start 2P', monospace`;
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, cx, cy, maxW); // maxW recorta si aún excede
  ctx.textBaseline = 'alphabetic';
  ctx.restore();
  ctx.textAlign = 'left';
}

function drawPhaseTag(text, color) {
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillRect(8, ft() + 3, 94, 16);
  ctx.font = "bold 7px 'Press Start 2P', monospace";
  ctx.fillStyle = color; ctx.fillText(text, 12, ft() + 14);
}

// ══ HUD ══════════════════════════════════════════════════════════════════════
function updateHUD() {
  document.getElementById('hud-score').textContent = goalsScored;
  document.getElementById('hud-rival').textContent = 3 - lives; // goles recibidos
  document.getElementById('hud-lives').textContent = '❤️'.repeat(Math.max(0, lives));
  const m = Math.floor(timeLeft / 60), s = timeLeft % 60;
  document.getElementById('hud-timer').textContent = `${m}:${s.toString().padStart(2, '0')}`;
}

// ══ END ══════════════════════════════════════════════════════════════════════
function endGame() {
  stopLoop();
  const won = lives > 0;
  document.getElementById(won ? 'win-score' : 'go-score').textContent = goalsScored;
  document.getElementById(won ? 'win-pts'   : 'go-pts').textContent   = `${goalsScored * 10} pts`;
  showResult(won ? 'screen-win' : 'screen-gameover');
}

// ══ UTILS ════════════════════════════════════════════════════════════════════
function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
function overlap(a, b, m = 0) {
  return a.x + m < b.x + b.w && a.x + a.w - m > b.x &&
         a.y + m < b.y + b.h && a.y + a.h - m > b.y;
}
function rrClip(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y);
  ctx.arcTo(x + w, y, x + w, y + r, r); ctx.lineTo(x + w, y + h - r);
  ctx.arcTo(x + w, y + h, x + w - r, y + h, r); ctx.lineTo(x + r, y + h);
  ctx.arcTo(x, y + h, x, y + h - r, r); ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r); ctx.closePath();
}

// ══ INPUT ════════════════════════════════════════════════════════════════════
canvas.addEventListener('touchstart', e => { e.preventDefault(); targetX = e.touches[0].clientX; }, { passive: false });
canvas.addEventListener('touchmove',  e => { e.preventDefault(); targetX = e.touches[0].clientX; }, { passive: false });
canvas.addEventListener('touchend',   e => { e.preventDefault(); }, { passive: false });
canvas.addEventListener('mousemove',  e => { targetX = e.clientX; });
