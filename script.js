'use strict';

// ══ ASSET LOADING ══════════════════════════════════════════════════════════════
function loadImg(src) {
  const img = new Image();
  img.src = src;
  return img;
}
const IMG = {
  jaguar  : loadImg('jaguar.png'),
  stadium : loadImg('fondo-estadio.jpg'),
  wc      : loadImg('logo-worldcup.png'),
  tcc     : loadImg('logo-tcc.png'),
};

// ══ CONSTANTS ══════════════════════════════════════════════════════════════════
const GAME_DURATION  = 60;    // seconds
const GROUND_H       = 54;    // height of grass strip (px)
const JAGUAR_W       = 88;    // jaguar sprite width
const JAGUAR_H       = 112;   // jaguar sprite height
const JUMP_HEIGHT    = 115;   // max upward travel (px)
const JUMP_FRAMES    = 50;    // frames for full jump arc
const VOLLEY_FRAMES  = 30;    // frames for volley animation
const BALL_R         = 18;    // ball radius
const BALL_SPEED_MIN = 3.8;
const BALL_SPEED_MAX = 6.2;

// ══ STATE ══════════════════════════════════════════════════════════════════════
let score, goles, lives, timeLeft, timerFrameCounter;
let phase;           // 'countdown' | 'playing'
let countdownFrames;
let balls, particles;
let flashFrames, flashColor;
let spawnTimer, spawnInterval;
let running, animId;

// Player (single object, mutated each game)
const player = {
  x: 68, baseY: 0, displayY: 0,
  w: JAGUAR_W, h: JAGUAR_H,
  state: 'idle',   // 'idle' | 'jump' | 'volley'
  jumpFrame: 0,
  volleyFrame: 0,
};

// ══ CANVAS ═════════════════════════════════════════════════════════════════════
const canvas = document.getElementById('gameCanvas');
const ctx    = canvas.getContext('2d');

function groundY() { return canvas.height - GROUND_H; }

function resizeCanvas() {
  const hud  = document.querySelector('.hud');
  const ctrl = document.querySelector('.controls');
  canvas.width  = window.innerWidth;
  canvas.height = window.innerHeight
                - (hud  ? hud.offsetHeight  : 50)
                - (ctrl ? ctrl.offsetHeight : 72);
  player.baseY   = groundY() - JAGUAR_H;
  player.displayY = player.baseY;
}
window.addEventListener('resize', resizeCanvas);

// ══ SCREEN MANAGEMENT ══════════════════════════════════════════════════════════
function showScreen(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById(id).classList.add('active');
  if (id === 'screen-game') initAndStart();
  else stopLoop();
}

function showResult(id) {
  stopLoop();
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById(id).classList.add('active');
}

function restartGame() { showScreen('screen-game'); }

// ══ INIT & START ═══════════════════════════════════════════════════════════════
function initAndStart() {
  stopLoop();
  resizeCanvas();

  score = 0; goles = 0; lives = 3; timeLeft = GAME_DURATION;
  timerFrameCounter = 0;
  balls = []; particles = [];
  flashFrames = 0; flashColor = 'rgba(200,17,38,0.35)';
  spawnTimer = 0; spawnInterval = 150;
  phase = 'countdown';
  countdownFrames = 3 * 60; // 3-second countdown

  player.state = 'idle';
  player.jumpFrame = 0;
  player.volleyFrame = 0;
  player.displayY = player.baseY;

  updateHUD();
  running = true;
  animId  = requestAnimationFrame(gameLoop);
}

function stopLoop() {
  running = false;
  if (animId) { cancelAnimationFrame(animId); animId = null; }
}

// ══ GAME LOOP ══════════════════════════════════════════════════════════════════
function gameLoop() {
  if (!running) return;
  update();
  draw();
  animId = requestAnimationFrame(gameLoop);
}

// ══ UPDATE ═════════════════════════════════════════════════════════════════════
function update() {
  // ── Countdown phase ───────────────────────────────────────────────────────
  if (phase === 'countdown') {
    countdownFrames--;
    if (countdownFrames <= 0) phase = 'playing';
    return;
  }

  // ── Timer ─────────────────────────────────────────────────────────────────
  timerFrameCounter++;
  if (timerFrameCounter >= 60) {
    timerFrameCounter = 0;
    timeLeft--;
    updateHUD();
    if (timeLeft <= 0) { timeLeft = 0; updateHUD(); winGame(); return; }
  }

  // ── Speed ramp ────────────────────────────────────────────────────────────
  const elapsed = GAME_DURATION - timeLeft;
  spawnInterval = Math.max(88, 150 - elapsed * 1.0);

  // ── Player ────────────────────────────────────────────────────────────────
  updatePlayer();

  // ── Balls ─────────────────────────────────────────────────────────────────
  updateBalls();

  // ── Particles ─────────────────────────────────────────────────────────────
  particles = particles
    .map(p => ({ ...p, y: p.y + p.vy, life: p.life - 1 }))
    .filter(p => p.life > 0);

  // ── Spawn ─────────────────────────────────────────────────────────────────
  spawnTimer++;
  if (spawnTimer >= spawnInterval) { spawnTimer = 0; spawnBall(); }

  // ── Flash decay ───────────────────────────────────────────────────────────
  if (flashFrames > 0) flashFrames--;
}

// ══ PLAYER ═════════════════════════════════════════════════════════════════════
function updatePlayer() {
  if (player.state === 'jump') {
    player.jumpFrame++;
    const t = player.jumpFrame / JUMP_FRAMES;
    player.displayY = player.baseY - Math.sin(Math.PI * t) * JUMP_HEIGHT;
    if (player.jumpFrame >= JUMP_FRAMES) {
      player.state = 'idle';
      player.displayY = player.baseY;
    }
  } else if (player.state === 'volley') {
    player.volleyFrame++;
    if (player.volleyFrame >= VOLLEY_FRAMES) player.state = 'idle';
  }
}

function doJump() {
  if (phase !== 'playing') return;
  if (player.state === 'idle') { player.state = 'jump'; player.jumpFrame = 0; }
}

function doVolley() {
  if (phase !== 'playing') return;
  if (player.state === 'idle') { player.state = 'volley'; player.volleyFrame = 0; }
}

// ══ BALLS ══════════════════════════════════════════════════════════════════════
function spawnBall() {
  const type  = Math.random() < 0.5 ? 'high' : 'low';
  const gY    = groundY();
  const speed = BALL_SPEED_MIN + Math.random() * (BALL_SPEED_MAX - BALL_SPEED_MIN)
                + (GAME_DURATION - timeLeft) * 0.025;

  // HIGH ball: above player's standing head — requires jump to reach
  // LOW ball : near grass level — requires volley
  const y = type === 'high'
    ? gY - JAGUAR_H - BALL_R - 18
    : gY - BALL_R - 6;

  balls.push({ x: canvas.width + BALL_R, y, speed, type, spin: 0, resolved: false, missed: false });
}

function updateBalls() {
  const hitX = player.x + player.w * 0.55; // x where hit is checked

  balls = balls.filter(ball => {
    ball.x   -= ball.speed;
    ball.spin += 0.07;

    if (!ball.resolved && ball.x <= hitX) {
      ball.resolved = true;
      const hitHigh = ball.type === 'high' && player.state === 'jump';
      const hitLow  = ball.type === 'low'  && player.state === 'volley';

      if (hitHigh || hitLow) {
        goles++;
        score += 10;
        addGoalFX(ball.x, ball.y);
        updateHUD();
        return false; // remove ball
      } else {
        lives--;
        flashFrames = 20;
        updateHUD();
        if (lives <= 0) { gameOver(); return false; }
        ball.missed = true; // keep for visual pass-through
      }
    }

    return ball.x + BALL_R > 0; // remove when off left edge
  });
}

// ══ EFFECTS ════════════════════════════════════════════════════════════════════
function addGoalFX(x, y) {
  particles.push({ type: 'goal',  x, y,       vy: -2.8, life: 72, maxLife: 72 });
  particles.push({ type: 'score', x: x + 20, y: y - 12, vy: -1.6, life: 55, maxLife: 55 });
}

// ══ HUD ════════════════════════════════════════════════════════════════════════
function updateHUD() {
  document.getElementById('hud-score').textContent = goles;
  document.getElementById('hud-lives').textContent = '❤️'.repeat(Math.max(0, lives));
  const m = Math.floor(timeLeft / 60);
  const s = timeLeft % 60;
  document.getElementById('hud-timer').textContent = `${m}:${s.toString().padStart(2, '0')}`;
}

// ══ DRAW ═══════════════════════════════════════════════════════════════════════
function draw() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  drawBackground();
  drawGround();
  drawBalls();
  drawJaguar();
  drawParticles();
  if (flashFrames > 0) {
    ctx.fillStyle = flashColor;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  drawHints();
  if (phase === 'countdown') drawCountdown();
}

// ── Background ─────────────────────────────────────────────────────────────────
function drawBackground() {
  const gY = groundY();

  if (IMG.stadium.complete && IMG.stadium.naturalWidth > 0) {
    ctx.drawImage(IMG.stadium, 0, 0, canvas.width, gY);
  } else {
    // Gradient fallback
    const grad = ctx.createLinearGradient(0, 0, 0, gY);
    grad.addColorStop(0, '#0a1530');
    grad.addColorStop(0.55, '#1a2a45');
    grad.addColorStop(1, '#0c1a0c');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvas.width, gY);

    // Crowd rows
    const rowH = 10, cols = Math.ceil(canvas.width / 14);
    for (let row = 0; row < 5; row++) {
      for (let col = 0; col < cols; col++) {
        ctx.fillStyle = `hsl(${(col * 37 + row * 53) % 360},55%,${35 + row * 4}%)`;
        ctx.fillRect(col * 14, row * rowH, 12, rowH - 1);
      }
    }

    // Stadium pylons
    ctx.fillStyle = '#666';
    ctx.fillRect(0, 0, 10, gY * 0.5);
    ctx.fillRect(canvas.width - 10, 0, 10, gY * 0.5);
    ctx.fillStyle = '#FFD700';
    ctx.fillRect(0, 0, 32, 9);
    ctx.fillRect(canvas.width - 32, 0, 32, 9);
  }

  // ── World Cup logo billboard ─────────────────────────────────────────────
  const billH = Math.min(gY * 0.28, 72);
  const billW = billH * (IMG.wc.complete && IMG.wc.naturalWidth > 0
    ? IMG.wc.naturalWidth / IMG.wc.naturalHeight
    : 1.5);
  const billX = canvas.width * 0.5 - billW / 2;
  const billY = gY * 0.1;

  // Backdrop
  ctx.fillStyle = 'rgba(0,0,0,0.65)';
  roundRect(ctx, billX - 7, billY - 7, billW + 14, billH + 14, 4);
  ctx.fill();

  if (IMG.wc.complete && IMG.wc.naturalWidth > 0) {
    ctx.drawImage(IMG.wc, billX, billY, billW, billH);
  } else {
    ctx.fillStyle = '#fff';
    ctx.fillRect(billX, billY, billW, billH);
    ctx.fillStyle = '#000';
    ctx.font = `bold ${billH * 0.32}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('FIFA 2026', billX + billW / 2, billY + billH * 0.62);
    ctx.textAlign = 'left';
  }
}

// ── Ground ─────────────────────────────────────────────────────────────────────
function drawGround() {
  const gY = groundY();

  // Shadow line
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.fillRect(0, gY - 2, canvas.width, 4);

  // Grass edge
  ctx.fillStyle = '#2d8a2a';
  ctx.fillRect(0, gY, canvas.width, 9);

  // Pitch
  ctx.fillStyle = '#357a2a';
  ctx.fillRect(0, gY + 9, canvas.width, GROUND_H - 9);

  // Dashed centre-line
  ctx.fillStyle = 'rgba(255,255,255,0.15)';
  for (let x = 0; x < canvas.width; x += 40) ctx.fillRect(x, gY + 22, 20, 3);
}

// ── Balls ──────────────────────────────────────────────────────────────────────
function drawBalls() {
  balls.forEach(ball => {
    const { x, y, type, missed, spin } = ball;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(spin);

    // Ground shadow
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.beginPath();
    ctx.ellipse(0, groundY() - y + BALL_R * 0.3, BALL_R * 0.9, BALL_R * 0.28, 0, 0, Math.PI * 2);
    ctx.fill();

    // Ball body
    ctx.fillStyle = missed ? '#777' : '#fff';
    ctx.beginPath();
    ctx.arc(0, 0, BALL_R, 0, Math.PI * 2);
    ctx.fill();

    // Pentagon patches
    const patchColor = missed ? '#444' : (type === 'high' ? '#222' : '#7a0000');
    ctx.fillStyle = patchColor;
    ctx.beginPath(); ctx.arc(0, 0, BALL_R * 0.36, 0, Math.PI * 2); ctx.fill();
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * BALL_R * 0.62, Math.sin(a) * BALL_R * 0.62, BALL_R * 0.19, 0, Math.PI * 2);
      ctx.fill();
    }

    // Outline
    ctx.strokeStyle = missed ? '#333' : '#111';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(0, 0, BALL_R, 0, Math.PI * 2); ctx.stroke();

    ctx.restore();

    // Direction arrow above ball
    if (!missed) {
      const arrowColor = type === 'high' ? '#FFD700' : '#FF4444';
      const arrow      = type === 'high' ? '⬆' : '⬇';
      ctx.fillStyle = arrowColor;
      ctx.font      = 'bold 15px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(arrow, x, y - BALL_R - 5);
      ctx.textAlign = 'left';
    }
  });
}

// ── Jaguar ─────────────────────────────────────────────────────────────────────
function drawJaguar() {
  const { displayY, state, jumpFrame, volleyFrame } = player;
  const x = player.x, y = displayY, w = player.w, h = player.h;

  ctx.save();

  if (state === 'jump') {
    // Lean back at apex
    const t = jumpFrame / JUMP_FRAMES;
    const lean = -Math.sin(Math.PI * t) * 0.18;
    ctx.translate(x + w / 2, y + h / 2);
    ctx.rotate(lean);
    ctx.translate(-(x + w / 2), -(y + h / 2));
  } else if (state === 'volley') {
    // Forward kick tilt from feet pivot
    const t    = volleyFrame / VOLLEY_FRAMES;
    const kick = Math.sin(Math.PI * t) * 0.38;
    ctx.translate(x + w / 2, y + h);
    ctx.rotate(kick);
    ctx.translate(-(x + w / 2), -(y + h));
  }

  // Drop shadow
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.beginPath();
  ctx.ellipse(x + w / 2, groundY() + 6, w * 0.42, 7, 0, 0, Math.PI * 2);
  ctx.fill();

  if (IMG.jaguar.complete && IMG.jaguar.naturalWidth > 0) {
    ctx.shadowColor    = 'rgba(0,0,0,0.35)';
    ctx.shadowBlur     = 10;
    ctx.shadowOffsetX  = 4;
    ctx.shadowOffsetY  = 4;
    ctx.drawImage(IMG.jaguar, x, y, w, h);
    ctx.shadowColor    = 'transparent';
    ctx.shadowBlur     = 0;
    ctx.shadowOffsetX  = 0;
    ctx.shadowOffsetY  = 0;
  } else {
    drawJaguarFallback(x, y, w, h, state);
  }

  ctx.restore();
}

function drawJaguarFallback(x, y, w, h, state) {
  const c = ctx;
  // Body – green jersey
  c.fillStyle = '#006847';
  c.fillRect(x + 14, y + h * 0.34, w - 22, h * 0.43);
  // White stripe
  c.fillStyle = '#fff';
  c.fillRect(x + w * 0.41, y + h * 0.34, w * 0.16, h * 0.43);
  // Head – jaguar golden
  c.fillStyle = '#D4A520';
  c.fillRect(x + 18, y + 4, w - 30, h * 0.29);
  // Spots
  c.fillStyle = 'rgba(100,60,0,0.55)';
  [[x + 24, y + 12], [x + 48, y + 12], [x + 36, y + 22]].forEach(([sx, sy]) => {
    c.beginPath(); c.arc(sx, sy, 5, 0, Math.PI * 2); c.fill();
  });
  // Eyes
  c.fillStyle = '#111';
  c.fillRect(x + 25, y + 14, 5, 5);
  c.fillRect(x + 48, y + 14, 5, 5);
  // Ears
  c.fillStyle = '#D4A520';
  c.fillRect(x + 16, y - 5, 13, 12);
  c.fillRect(x + w - 22, y - 5, 13, 12);
  // Jersey number
  c.fillStyle = '#CE1126';
  c.font = 'bold 9px monospace';
  c.fillText('10', x + w * 0.36, y + h * 0.61);
  // Shorts
  c.fillStyle = '#EEE';
  c.fillRect(x + 14, y + h * 0.77, w - 22, h * 0.12);
  // Boots
  c.fillStyle = '#006847';
  const bw = (w - 22) * 0.44;
  c.fillRect(x + 14,        y + h * 0.89, bw, h * 0.11);
  c.fillRect(x + 14 + bw + 4, y + h * 0.89, bw, h * 0.11);
  // State hint
  if (state === 'jump') {
    c.fillStyle = '#FFD700'; c.font = '14px sans-serif';
    c.fillText('💨', x + w + 2, y - 6);
  }
}

// ── Particles ──────────────────────────────────────────────────────────────────
function drawParticles() {
  particles.forEach(p => {
    const alpha = p.life / p.maxLife;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.textAlign   = 'center';
    if (p.type === 'goal') {
      ctx.font      = `bold ${Math.round(12 + (1 - alpha) * 18)}px 'Press Start 2P', monospace`;
      ctx.fillStyle = '#FFD700';
      ctx.fillText('¡GOL!', p.x, p.y);
    } else if (p.type === 'score') {
      ctx.font      = "bold 11px 'Press Start 2P', monospace";
      ctx.fillStyle = '#00FF88';
      ctx.fillText('+10', p.x, p.y);
    }
    ctx.restore();
  });
  ctx.textAlign = 'left';
}

// ── Edge hints for incoming balls ──────────────────────────────────────────────
function drawHints() {
  balls.forEach(ball => {
    if (ball.resolved || ball.missed) return;
    if (ball.x > canvas.width * 0.6) {
      const edgeY = Math.min(Math.max(ball.y, 20), canvas.height - 20);
      ctx.fillStyle = ball.type === 'high' ? '#FFD700' : '#FF4444';
      ctx.font      = 'bold 18px sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(ball.type === 'high' ? '⬆' : '⬇', canvas.width - 8, edgeY);
      ctx.textAlign = 'left';
    }
  });
}

// ── Countdown overlay ──────────────────────────────────────────────────────────
function drawCountdown() {
  ctx.fillStyle = 'rgba(0,0,0,0.52)';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const secLeft       = Math.ceil(countdownFrames / 60);
  const frameFraction = (countdownFrames % 60) / 60;
  const scale         = 1 + frameFraction * 0.4;

  ctx.save();
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.scale(scale, scale);
  ctx.textAlign = 'center';
  ctx.font      = "bold 68px 'Press Start 2P', monospace";
  ctx.fillStyle = '#FFD700';
  ctx.fillText(secLeft > 0 ? secLeft : '¡YA!', 0, 22);
  ctx.restore();
  ctx.textAlign = 'left';
}

// ══ GAME END ═══════════════════════════════════════════════════════════════════
function winGame() {
  stopLoop();
  document.getElementById('win-score').textContent = goles;
  document.getElementById('win-pts').textContent   = score + ' pts';
  showResult('screen-win');
}

function gameOver() {
  stopLoop();
  document.getElementById('go-score').textContent = goles;
  document.getElementById('go-pts').textContent   = score + ' pts';
  showResult('screen-gameover');
}

// ══ UTILITY ════════════════════════════════════════════════════════════════════
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arcTo(x + w, y, x + w, y + r, r);
  ctx.lineTo(x + w, y + h - r);
  ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
  ctx.lineTo(x + r, y + h);
  ctx.arcTo(x, y + h, x, y + h - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

// ══ INPUT ══════════════════════════════════════════════════════════════════════
// Keyboard
document.addEventListener('keydown', e => {
  if (e.code === 'Space')                                              { e.preventDefault(); doJump(); }
  if (e.code === 'ArrowDown' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') { e.preventDefault(); doVolley(); }
});

// Mobile buttons (attached after DOM ready)
document.addEventListener('DOMContentLoaded', () => {
  const btnJump   = document.getElementById('btn-jump');
  const btnVolley = document.getElementById('btn-volley');

  btnJump.addEventListener('touchstart',   e => { e.preventDefault(); doJump(); },   { passive: false });
  btnJump.addEventListener('click', doJump);
  btnVolley.addEventListener('touchstart', e => { e.preventDefault(); doVolley(); }, { passive: false });
  btnVolley.addEventListener('click', doVolley);

  // Canvas tap = jump (convenient shortcut for one-handed play)
  canvas.addEventListener('touchstart', e => { e.preventDefault(); doJump(); }, { passive: false });
});
