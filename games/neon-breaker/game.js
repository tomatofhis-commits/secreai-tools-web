(() => {
  "use strict";

  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");

  let W = canvas.width;
  let H = canvas.height;

  // HUD elements
  const hudScore = document.getElementById("hudScore");
  const hudBest = document.getElementById("hudBest");
  const hudStage = document.getElementById("hudStage");
  const hudLives = document.getElementById("hudLives");
  const hudAiSaves = document.getElementById("hudAiSaves");
  const statPlayerWidth = document.getElementById("statPlayerWidth");
  const statAiWidth = document.getElementById("statAiWidth");
  const statAiLevel = document.getElementById("statAiLevel");
  const statMode = document.getElementById("statMode");
  const modeSelector = document.getElementById("modeSelector");
  const modeUnlimitedBtn = document.getElementById("modeUnlimited");
  const modeLimitedBtn = document.getElementById("modeLimited");
  const playerBuffsEl = document.getElementById("playerBuffs");
  const aiBuffsEl = document.getElementById("aiBuffs");

  const overlay = document.getElementById("overlay");
  const overlayTitle = document.getElementById("overlayTitle");
  const overlayDesc = document.getElementById("overlayDesc");
  const btnStart = document.getElementById("btnStart");
  const btnPause = document.getElementById("btnPause");
  const btnMute = document.getElementById("btnMute");
  const btnRestart = document.getElementById("btnRestart");

  // Audio synthesizer (Web Audio API)
  let audioCtx = null;
  let muted = false;

  function ensureAudio() {
    if (muted) return null;
    if (!audioCtx) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (AudioContextClass) {
        audioCtx = new AudioContextClass();
      }
    }
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playTone(freq, duration, type = "sine", volume = 0.08, slideTo = null) {
    const ac = ensureAudio();
    if (!ac) return;
    const now = ac.currentTime;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo) {
      osc.frequency.exponentialRampToValueAtTime(slideTo, now + duration);
    }
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  const sfx = {
    hitWall: () => playTone(260, 0.05, "triangle", 0.05, 180),
    hitPlayer: () => playTone(380, 0.08, "triangle", 0.09, 520),
    hitAi: () => {
      playTone(520, 0.09, "sine", 0.09, 760);
      setTimeout(() => playTone(760, 0.1, "sine", 0.07, 980), 45);
    },
    hitBlock: (hp) => playTone(hp > 1 ? 300 : 480, 0.07, "square", 0.05, hp > 1 ? 220 : 620),
    hitMetal: () => playTone(145, 0.09, "square", 0.07, 110),
    breakBlock: () => playTone(620, 0.12, "triangle", 0.08, 920),
    itemGet: (isAi) => {
      if (isAi) {
        playTone(440, 0.1, "sine", 0.09, 660);
        setTimeout(() => playTone(660, 0.14, "triangle", 0.09, 880), 70);
      } else {
        playTone(523, 0.09, "triangle", 0.09, 784);
        setTimeout(() => playTone(784, 0.12, "sine", 0.09, 1046), 60);
      }
    },
    laser: () => playTone(980, 0.08, "sawtooth", 0.04, 340),
    miss: () => playTone(220, 0.35, "sawtooth", 0.08, 80),
    stageClear: () => {
      [523, 659, 784, 1046].forEach((f, i) => {
        setTimeout(() => playTone(f, 0.16, "triangle", 0.09), i * 85);
      });
    },
    lifeUp: () => {
      [587, 784, 988, 1175].forEach((f, i) => {
        setTimeout(() => playTone(f, 0.14, "sine", 0.09), i * 65);
      });
    }
  };

  // Game constants
  const MAX_STAGES = 100;
  const BASE_PLAYER_WIDTH = 114;
  const BASE_PLAYER_SPEED = 7.8;
  const PLAYER_Y = 636;
  const PLAYER_H = 16;

  // AI bar: slightly below player bar, 1/3 length and 1/3 speed initially
  const BASE_AI_WIDTH = Math.round(BASE_PLAYER_WIDTH / 3); // 38
  const BASE_AI_SPEED = BASE_PLAYER_SPEED / 3; // 2.6
  const AI_Y = 676;
  const AI_H = 14;

  const BALL_RADIUS = 7.5;
  const BASE_BALL_SPEED = 5.4;

  // Limited mode caps (human-playable ceiling: ball max = AI max = human speed)
  const LIMITED_MAX_SPEED = BASE_PLAYER_SPEED;
  const LIMITED_PLAYER_MAX_W = 220;
  const LIMITED_AI_MAX_W = 120;

  const ITEM_DEFS = [
    { type: "p_expand", label: "拡張", color: "#38bdf8", dark: "#0369a1", target: "player", weight: 16 },
    { type: "p_multi",  label: "分裂", color: "#4ade80", dark: "#15803d", target: "player", weight: 14 },
    { type: "p_pierce", label: "貫通", color: "#fb7185", dark: "#be123c", target: "player", weight: 10 },
    { type: "p_slow",   label: "減速", color: "#67e8f9", dark: "#0e7490", target: "player", weight: 12 },
    { type: "p_laser",  label: "レーザー", color: "#c084fc", dark: "#6d28d9", target: "player", weight: 11 },
    { type: "a_expand", label: "AI拡張", color: "#fb923c", dark: "#c2410c", target: "ai", weight: 16 },
    { type: "a_speed",  label: "AI加速", color: "#facc15", dark: "#a16207", target: "ai", weight: 13 },
    { type: "a_awake",  label: "AI覚醒", color: "#fde047", dark: "#b45309", target: "ai", weight: 8 }
  ];

  // Special item guaranteed once per stage (not in random ITEM_DEFS)
  const LIFE_ITEM_DEF = { type: "p_life", label: "残機+1", color: "#f472b6", dark: "#be185d", target: "player" };

  const BLOCK_COLORS = [
    { main: "#f43f5e", light: "#fda4af", dark: "#9f1239" }, // 1: ruby
    { main: "#fb923c", light: "#fed7aa", dark: "#c2410c" }, // 2: amber
    { main: "#facc15", light: "#fef08a", dark: "#a16207" }, // 3: gold
    { main: "#34d399", light: "#a7f3d0", dark: "#047857" }, // 4: emerald
    { main: "#38bdf8", light: "#bae6fd", dark: "#0369a1" }, // 5: sky
    { main: "#a78bfa", light: "#ddd6fe", dark: "#5b21b6" }  // 6: violet
  ];

  // State
  let gameState = "title"; // title | playing | paused | gameover | stageclear
  let gameMode = "unlimited"; // unlimited | limited
  let score = 0;
  let bestScore = Number(localStorage.getItem("neonbreaker3d_best") || 0);
  let stage = 1;
  let lives = 3;
  let aiSaves = 0;
  let stageClearTimer = 0;
  let laserCooldown = 0;
  let stagePlayerExpandDrops = 0;
  let stageAiExpandDrops = 0;
  let stageSpeedProgress = 0;
  let lastTime = 0;
  let frameCount = 0;

  // Input state
  const keys = { left: false, right: false };
  let pointerX = null;
  let controlMode = "mouse"; // "mouse" | "keyboard"
  let lastMouseClientX = null;

  // Entities
  const player = {
    x: (W - BASE_PLAYER_WIDTH) / 2,
    y: PLAYER_Y,
    w: BASE_PLAYER_WIDTH,
    h: PLAYER_H,
    speed: BASE_PLAYER_SPEED,
    pierceTimer: 0,
    slowTimer: 0,
    laserTimer: 0,
    hitFlash: 0
  };

  const ai = {
    x: (W - BASE_AI_WIDTH) / 2,
    y: AI_Y,
    w: BASE_AI_WIDTH,
    h: AI_H,
    speed: BASE_AI_SPEED,
    level: 1,
    awakeTimer: 0,
    targetX: W / 2,
    reactionTimer: 0,
    hitFlash: 0
  };

  let balls = [];
  let blocks = [];
  let items = [];
  let lasers = [];
  let particles = [];
  let shockwaves = [];
  let floatingTexts = [];
  let stars = [];

  function initStars() {
    stars = [];
    for (let i = 0; i < 65; i++) {
      stars.push({
        x: Math.random() * W,
        y: Math.random() * H,
        r: Math.random() * 1.6 + 0.4,
        alpha: Math.random() * 0.6 + 0.2,
        speed: Math.random() * 0.25 + 0.05
      });
    }
  }

  function getStageDimensions(stageNum) {
    if (stageNum >= 4) {
      const scale = 1 + Math.min(2.0, (stageNum - 3) * 0.04);
      return {
        w: Math.round(640 * scale),
        h: Math.round(720 * scale)
      };
    }
    return { w: 640, h: 720 };
  }

  function applyStageDimensions(stageNum) {
    const next = getStageDimensions(stageNum);
    const expanded = next.w > W || next.h > H;
    if (canvas.width !== next.w || canvas.height !== next.h || W !== next.w || H !== next.h) {
      W = next.w;
      H = next.h;
      canvas.width = W;
      canvas.height = H;
      player.y = H - 84;
      ai.y = H - 44;
      initStars();
      player.x = Math.max(8, Math.min(W - player.w - 8, player.x));
      ai.x = Math.max(8, Math.min(W - ai.w - 8, ai.x));
      ai.targetX = Math.max(8, Math.min(W - 8, ai.targetX));
    }
    return expanded;
  }

  function stageHash(stageNum, r, c) {
    let h = (stageNum * 374761393 + r * 668265263 + c * 2147483647) >>> 0;
    h = ((h ^ (h >> 13)) * 1274126177) >>> 0;
    return ((h ^ (h >> 16)) >>> 0) / 4294967295;
  }

  function createStageBlocks(stageNum) {
    const patternIndex = (stageNum - 1) % 25;
    const cycle = Math.floor((stageNum - 1) / 25); // 0..3
    const tier = Math.floor((stageNum - 1) / 16); // 0..6
    const cols = Math.max(10, Math.min(24, Math.floor((W - 68) / 56)));
    const rows = Math.max(7, Math.min(16, Math.floor((H * 0.48) / 31)));
    const padX = 34;
    const topY = 74;
    const gapX = 6;
    const gapY = 7;
    const bw = (W - padX * 2 - gapX * (cols - 1)) / cols;
    const bh = 25;
    const grid = Array.from({ length: rows }, () => Array(cols).fill(null));
    const list = [];

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        let u = cols > 1 ? c / (cols - 1) : 0.5;
        let v = rows > 1 ? r / (rows - 1) : 0.5;
        if (cycle % 2 === 1) u = 1 - u;
        if (cycle >= 2) v = 1 - v;
        let hp = 1;
        let active = false;
        let indestructible = false;

        switch (patternIndex) {
          case 0: // クラシック
            active = r < rows - 1;
            hp = v < 0.35 ? 2 : 1;
            if (stageNum >= 6 && r === rows - 2 && c % 4 === 1) indestructible = true;
            break;
          case 1: // 「⊿」型（直角三角形）
            if (u + v >= 0.92) {
              active = true;
              hp = u > 0.72 || v > 0.78 ? 2 : 1;
              if (Math.abs(u + v - 1.0) < 0.12 && r % 2 === 1 && r > 0 && r < rows - 1) indestructible = true;
            }
            break;
          case 2: { // 「？」型（クエスチョンマーク）
            const inTopArch = v <= 0.18 && u >= 0.25 && u <= 0.75;
            const inLeftHook = v >= 0.14 && v <= 0.34 && u >= 0.22 && u <= 0.36;
            const inRightHook = v >= 0.14 && v <= 0.44 && u >= 0.64 && u <= 0.78;
            const inMidBar = v >= 0.38 && v <= 0.54 && u >= 0.44 && u <= 0.74;
            const inStem = v >= 0.48 && v <= 0.74 && u >= 0.42 && u <= 0.58;
            const inDot = v >= 0.84 && u >= 0.42 && u <= 0.58;
            if (inTopArch || inLeftHook || inRightHook || inMidBar || inStem || inDot) {
              active = true;
              hp = inTopArch || inRightHook ? 2 : 1;
            }
            if (!active && r === Math.floor(rows * 0.58) && (c === 1 || c === cols - 2)) {
              active = true;
              indestructible = true;
            }
            if (!active && r === Math.floor(rows * 0.3) && c === Math.floor(cols * 0.48)) {
              active = true;
              indestructible = true;
            }
            break;
          }
          case 3: { // 要塞（狭い入口＋破壊不能の壁）
            active = true;
            hp = v < 0.3 || u < 0.15 || u > 0.85 ? 2 : 1;
            const isGate = Math.abs(u - 0.5) < 0.13 && v >= 0.7;
            if (isGate) active = false;
            if (r === rows - 2 && !isGate && (c === 1 || c === 2 || c === cols - 3 || c === cols - 2)) indestructible = true;
            if ((c === 0 || c === cols - 1) && r >= 2 && r <= rows - 3 && r % 2 === 0) indestructible = true;
            break;
          }
          case 4: // チェッカー＋斜め障壁
            if ((r + c) % 2 === 0) {
              active = true;
              hp = v < 0.35 ? 3 : v < 0.65 ? 2 : 1;
            }
            if (Math.abs(u - v) < 0.09 && r >= 1 && r <= rows - 2 && r % 2 === 1) {
              active = true;
              indestructible = true;
            }
            break;
          case 5: { // コア防衛
            const dist = Math.abs(u - 0.5) + Math.abs(v - 0.45);
            if (dist <= 0.62) {
              active = true;
              hp = dist < 0.22 ? 3 : dist < 0.42 ? 2 : 1;
            }
            const isShield =
              (r === Math.floor(rows * 0.78) && (c === Math.floor(cols * 0.28) || c === Math.floor(cols * 0.72))) ||
              (r === Math.floor(rows * 0.45) && (c === Math.floor(cols * 0.15) || c === Math.floor(cols * 0.85)));
            if (isShield) {
              active = true;
              indestructible = true;
            }
            break;
          }
          case 6: // ツインタワー＋中央ジグザグバンパー
            if (u <= 0.34 || u >= 0.66) {
              active = true;
              hp = v < 0.35 ? 3 : v < 0.7 ? 2 : 1;
            }
            if (u > 0.38 && u < 0.62 && r >= 1 && r <= rows - 2 && r % 2 === 0) {
              const zig = (r / 2) % 2 === 0 ? 0.43 : 0.57;
              if (Math.abs(u - zig) < 0.09) {
                active = true;
                indestructible = true;
              }
            }
            break;
          case 7: { // Xクロス
            const onDiag1 = Math.abs(u - v) < 0.16;
            const onDiag2 = Math.abs(u - (1 - v)) < 0.16;
            if (onDiag1 || onDiag2) {
              active = true;
              hp = onDiag1 && onDiag2 ? 3 : 2;
            }
            const midR = Math.floor(rows / 2);
            const midC = Math.floor(cols / 2);
            if (!active && ((r === midR && (c === 1 || c === cols - 2)) || (c === midC && (r === 1 || r === rows - 2)))) {
              active = true;
              indestructible = true;
            }
            break;
          }
          case 8: { // ダイヤ（菱形）
            const d = Math.abs(u - 0.5) * 1.1 + Math.abs(v - 0.48);
            if (d <= 0.54) {
              active = true;
              hp = d < 0.2 ? 3 : d < 0.38 ? 2 : 1;
            }
            if (d > 0.58 && d < 0.72 && (r + c) % 3 === 0 && r > 0 && r < rows - 1) {
              active = true;
              indestructible = true;
            }
            break;
          }
          case 9: { // 渦巻き（スパイラル回廊）
            const ring = Math.min(r, c, rows - 1 - r, cols - 1 - c);
            if (ring % 2 === 0) {
              active = true;
              hp = ring === 0 ? 2 : 3;
            }
            if (r === Math.floor(rows / 2) && c === 0) active = false;
            if (r === rows - 1 && c === cols - 2) active = false;
            if (ring === 0 && (r + c) % 5 === 2 && r > 0 && r < rows - 1) indestructible = true;
            break;
          }
          case 10: { // 波（ウェーブ）
            const wave = Math.sin(u * Math.PI * 2.5 + tier) * 0.22 + 0.5;
            if (Math.abs(v - wave) < 0.26) {
              active = true;
              hp = Math.abs(v - wave) < 0.1 ? 3 : 2;
            }
            if (r === rows - 2 && Math.abs(v - wave) >= 0.26 && c % 3 === 1) {
              active = true;
              indestructible = true;
            }
            break;
          }
          case 11: { // 階段（ステアーズ）
            if (v >= u * 0.9 - 0.1 && v <= u * 0.9 + 0.45) {
              active = true;
              hp = v < 0.45 ? 2 : 3;
            }
            if (Math.abs(v - (u * 0.9 + 0.52)) < 0.08 && c % 2 === 1 && r < rows - 1) {
              active = true;
              indestructible = true;
            }
            break;
          }
          case 12: { // リング（二重の輪）
            const dx = (u - 0.5) * 1.15;
            const dy = v - 0.48;
            const rad = Math.hypot(dx, dy);
            if ((rad >= 0.34 && rad <= 0.5) || rad <= 0.15) {
              active = true;
              hp = rad <= 0.15 ? 3 : 2;
            }
            if (rad > 0.2 && rad < 0.29 && Math.abs(dx) > 0.12 && r % 2 === 0) {
              active = true;
              indestructible = true;
            }
            break;
          }
          case 13: { // 砂時計（アワーグラス）
            const halfW = Math.abs(v - 0.48) * 0.88 + 0.14;
            if (Math.abs(u - 0.5) <= halfW) {
              active = true;
              hp = Math.abs(v - 0.48) < 0.18 ? 3 : 2;
            }
            if (Math.abs(v - 0.48) < 0.1 && (c === 1 || c === cols - 2)) {
              active = true;
              indestructible = true;
            }
            break;
          }
          case 14: { // 迷路ゲート（段違い横壁＋開口部）
            if (r % 2 === 0) {
              active = true;
              hp = r < rows / 2 ? 2 : 3;
              const hole = (r / 2) % 2 === 0 ? Math.floor(cols * 0.25) : Math.floor(cols * 0.75);
              if (Math.abs(c - hole) <= 1) active = false;
              else if (r > 0 && c % 4 === 0 && stageNum >= 8) indestructible = true;
            } else if (tier >= 1 && (c === Math.floor(cols * 0.5) || c === Math.floor(cols * 0.5) - 1)) {
              active = true;
              hp = 2;
            }
            break;
          }
          case 15: { // 城壁＋複数部屋
            active = true;
            hp = r < 2 ? 3 : 2;
            const isVWall = c === Math.floor(cols / 3) || c === Math.floor((cols * 2) / 3);
            const isHWall = r === Math.floor(rows / 2);
            if (isVWall && r !== 1 && r !== rows - 2) indestructible = true;
            else if (isHWall && c % 3 !== 1) indestructible = true;
            if (r === rows - 1 && (c === Math.floor(cols / 2) || c === Math.floor(cols / 2) - 1)) active = false;
            break;
          }
          case 16: { // 「H」型（ブリッジ）
            const inLeft = u <= 0.26;
            const inRight = u >= 0.74;
            const inBridge = v >= 0.38 && v <= 0.6;
            if (inLeft || inRight || inBridge) {
              active = true;
              hp = inBridge ? 3 : 2;
            }
            if (!active && Math.abs(u - 0.5) < 0.08 && (r === 1 || r === rows - 2)) {
              active = true;
              indestructible = true;
            }
            break;
          }
          case 17: { // 「∞」型（インフィニティ）
            const dL = Math.hypot((u - 0.28) * 1.4, v - 0.5);
            const dR = Math.hypot((u - 0.72) * 1.4, v - 0.5);
            if ((dL >= 0.16 && dL <= 0.36) || (dR >= 0.16 && dR <= 0.36)) {
              active = true;
              hp = Math.abs(u - 0.5) < 0.12 ? 3 : 2;
            }
            break;
          }
          case 18: { // 「★」型（スター）
            const dx = (u - 0.5) * 1.3;
            const dy = (v - 0.48) * 1.1;
            const ang = Math.atan2(dy, dx);
            const rad = Math.hypot(dx, dy);
            const starR = 0.34 + 0.18 * Math.cos(ang * 5 - Math.PI / 2);
            if (rad <= starR) {
              active = true;
              hp = rad < 0.2 ? 3 : 2;
            }
            break;
          }
          case 19: { // 「＋」型（クロス要塞）
            if (Math.abs(u - 0.5) <= 0.16 || Math.abs(v - 0.5) <= 0.18) {
              active = true;
              hp = Math.abs(u - 0.5) <= 0.16 && Math.abs(v - 0.5) <= 0.18 ? 3 : 2;
            }
            if (!active && (c === 1 || c === cols - 2) && (r === 1 || r === rows - 2)) {
              active = true;
              indestructible = true;
            }
            break;
          }
          case 20: { // 「M」型（マウンテン）
            const mTop = Math.abs(Math.abs(u - 0.5) - 0.25) * 2.2;
            if (v >= mTop - 0.08 && v <= 0.92 && (u <= 0.18 || u >= 0.82 || Math.abs(v - mTop) < 0.24)) {
              active = true;
              hp = v < 0.4 ? 3 : 2;
            }
            break;
          }
          case 21: { // 「O」型（中空フレーム）
            if (r === 0 || r === rows - 1 || c === 0 || c === cols - 1 || r === 1 || r === rows - 2) {
              active = true;
              hp = r === 0 || r === rows - 1 ? 3 : 2;
            }
            if (r === Math.floor(rows / 2) && (c === Math.floor(cols * 0.32) || c === Math.floor(cols * 0.68))) {
              active = true;
              indestructible = true;
            }
            break;
          }
          case 22: { // 「Z」型（ジグザグ）
            const inTop = v <= 0.18;
            const inBot = v >= 0.82;
            const inDiag = Math.abs(u + v - 1.0) < 0.18;
            if (inTop || inBot || inDiag) {
              active = true;
              hp = inDiag ? 3 : 2;
            }
            break;
          }
          case 23: { // 「T」型（ハンマー）
            if (v <= 0.26 || (Math.abs(u - 0.5) <= 0.16 && v <= 0.92)) {
              active = true;
              hp = v <= 0.26 ? 3 : 2;
            }
            if (!active && r === Math.floor(rows * 0.62) && (c === 1 || c === cols - 2)) {
              active = true;
              indestructible = true;
            }
            break;
          }
          default: { // 24: 「V」型（V字編隊）
            const targetV = 1.0 - Math.abs(u - 0.5) * 1.85;
            if (Math.abs(v - targetV) < 0.22) {
              active = true;
              hp = v > 0.65 ? 3 : 2;
            }
            if (!active && r === 1 && Math.abs(u - 0.5) < 0.12) {
              active = true;
              indestructible = true;
            }
            break;
          }
        }

        if (!active) continue;

        // 後半ステージほど決定論的に耐久値と破壊不能ブロックの複雑さを上げる
        if (!indestructible && tier >= 1) {
          const rng = stageHash(stageNum, r, c);
          if (rng < 0.06 * tier && r > 0 && r < rows - 1 && c > 0 && c < cols - 1 && (r + c) % 2 === 0) {
            indestructible = true;
          } else if (rng < 0.22 + tier * 0.1) {
            hp = Math.min(3, hp + 1);
          }
        }

        const totalHp = indestructible ? 999 : Math.min(3, hp);
        const bx = padX + c * (bw + gapX);
        const by = topY + r * (bh + gapY);

        // ステージ15以降は一部の行にゆっくり左右往復する「スライド行」ギミックを付与
        let vx = 0;
        let minX = 12;
        let maxX = W - bw - 12;
        if (!indestructible && stageNum >= 15 && r === Math.floor(rows * 0.5) && stageNum % 3 === 0) {
          vx = (0.7 + Math.min(1.4, (stageNum - 15) * 0.03)) * (c % 2 === 0 ? 1 : -1);
          minX = Math.max(12, bx - 44);
          maxX = Math.min(W - bw - 12, bx + 44);
        }

        const blk = {
          x: bx,
          y: by,
          w: bw,
          h: bh,
          hp: totalHp,
          maxHp: totalHp,
          colorIndex: (r + (patternIndex % 4) + tier) % BLOCK_COLORS.length,
          indestructible,
          hasLifeItem: false,
          hitGlow: 0,
          vx,
          minX,
          maxX
        };
        grid[r][c] = blk;
        list.push(blk);
      }
    }

    // 4方向を破壊不能ブロックに囲まれた孤立ブロックを絶対に作らないようBFSで到達性を保証
    ensureReachableBlocks(grid, rows, cols);

    // ステージ8以降：左右に往復する破壊不能の移動ガード（黒い移動ブロック）
    if (stageNum >= 8) {
      const moverCount = stageNum >= 50 ? 3 : stageNum >= 25 ? 2 : 1;
      const moverW = Math.max(46, Math.round(bw * 1.15));
      const moverH = 20;
      const laneY = topY + rows * (bh + gapY) + 18;
      const baseSpeed = 1.25 + Math.min(2.6, (stageNum - 8) * 0.035);
      for (let i = 0; i < moverCount; i++) {
        const yOff = i * 32;
        if (laneY + yOff > player.y - 120) break;
        const startRatio = (i + 1) / (moverCount + 1);
        list.push({
          x: Math.max(16, Math.min(W - moverW - 16, W * startRatio - moverW / 2)),
          y: laneY + yOff,
          w: moverW,
          h: moverH,
          hp: 999,
          maxHp: 999,
          colorIndex: 0,
          indestructible: true,
          hasLifeItem: false,
          hitGlow: 0,
          vx: baseSpeed * (i % 2 === 0 ? 1 : -1),
          minX: 16,
          maxX: W - moverW - 16
        });
      }
    }

    // Guarantee exactly one 1-UP (life) item per stage inside a breakable block
    const breakables = list.filter((b) => !b.indestructible);
    if (breakables.length > 0) {
      const chosen = breakables[Math.floor(Math.random() * breakables.length)];
      chosen.hasLifeItem = true;
    }

    return list;
  }

  function ensureReachableBlocks(grid, rows, cols) {
    const dirs = [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1]
    ];

    for (let guard = 0; guard < rows * cols; guard++) {
      const visited = Array.from({ length: rows }, () => Array(cols).fill(false));
      const queue = [];

      // 外周（上下左右）の破壊可能または空きセルを到達可能の始点にする
      for (let c = 0; c < cols; c++) {
        if (!grid[rows - 1][c] || !grid[rows - 1][c].indestructible) {
          if (!visited[rows - 1][c]) {
            visited[rows - 1][c] = true;
            queue.push([rows - 1, c]);
          }
        }
        if (!grid[0][c] || !grid[0][c].indestructible) {
          if (!visited[0][c]) {
            visited[0][c] = true;
            queue.push([0, c]);
          }
        }
      }
      for (let r = 0; r < rows; r++) {
        if (!grid[r][0] || !grid[r][0].indestructible) {
          if (!visited[r][0]) {
            visited[r][0] = true;
            queue.push([r, 0]);
          }
        }
        if (!grid[r][cols - 1] || !grid[r][cols - 1].indestructible) {
          if (!visited[r][cols - 1]) {
            visited[r][cols - 1] = true;
            queue.push([r, cols - 1]);
          }
        }
      }

      while (queue.length > 0) {
        const [r, c] = queue.shift();
        for (const [dr, dc] of dirs) {
          const nr = r + dr;
          const nc = c + dc;
          if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
          if (visited[nr][nc]) continue;
          if (grid[nr][nc] && grid[nr][nc].indestructible) continue;
          visited[nr][nc] = true;
          queue.push([nr, nc]);
        }
      }

      // 未到達の破壊可能ブロックを探す
      let target = null;
      for (let r = 0; r < rows && !target; r++) {
        for (let c = 0; c < cols && !target; c++) {
          const blk = grid[r][c];
          if (blk && !blk.indestructible && !visited[r][c]) {
            target = [r, c];
          }
        }
      }
      if (!target) break;

      // 到達不能セルに隣接する破壊不能ブロックを1つ破壊可能化して開口する
      let opened = false;
      const [tr, tc] = target;
      for (const [dr, dc] of dirs) {
        const nr = tr + dr;
        const nc = tc + dc;
        if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
        const adj = grid[nr][nc];
        if (adj && adj.indestructible) {
          adj.indestructible = false;
          adj.hp = 2;
          adj.maxHp = 2;
          opened = true;
          break;
        }
      }
      if (!opened) break;
    }
  }

  function currentBallSpeed() {
    const stageScale = 1 + Math.min(0.45, (stage - 1) * 0.06);
    const legacySpeed = BASE_BALL_SPEED * stageScale;
    const isLimited = gameMode === "limited";
    const maxSpeed = isLimited
      ? Math.min(LIMITED_MAX_SPEED, Math.max(legacySpeed, ai.speed))
      : Math.max(legacySpeed, ai.speed * 1.12);
    const startSpeed = Math.min(maxSpeed, legacySpeed * 0.5);
    let rawSpeed = startSpeed + (maxSpeed - startSpeed) * Math.min(1, stageSpeedProgress);
    if (isLimited) rawSpeed = Math.min(LIMITED_MAX_SPEED, rawSpeed);
    const slowScale = player.slowTimer > 0 ? 0.72 : 1;
    return rawSpeed * slowScale;
  }

  function spawnBallOnPaddle() {
    balls = [
      {
        x: player.x + player.w / 2,
        y: player.y - BALL_RADIUS - 2,
        vx: 0,
        vy: -currentBallSpeed(),
        r: BALL_RADIUS,
        stuck: true,
        trail: []
      }
    ];
  }

  function launchStuckBalls() {
    let launched = false;
    for (const b of balls) {
      if (b.stuck) {
        const angle = -Math.PI / 2 + (Math.random() - 0.5) * 0.75;
        const spd = currentBallSpeed();
        b.vx = Math.cos(angle) * spd;
        b.vy = Math.sin(angle) * spd;
        b.stuck = false;
        launched = true;
      }
    }
    if (launched) sfx.hitPlayer();
  }

  function resetAll() {
    score = 0;
    stage = 1;
    applyStageDimensions(stage);
    lives = 3;
    aiSaves = 0;
    player.w = BASE_PLAYER_WIDTH;
    player.speed = BASE_PLAYER_SPEED;
    player.x = (W - player.w) / 2;
    player.pierceTimer = 0;
    player.slowTimer = 0;
    player.laserTimer = 0;
    player.hitFlash = 0;

    ai.w = BASE_AI_WIDTH;
    ai.speed = BASE_AI_SPEED;
    ai.level = 1;
    ai.awakeTimer = 0;
    ai.x = (W - ai.w) / 2;
    ai.targetX = W / 2;
    ai.reactionTimer = 0;
    ai.hitFlash = 0;

    items = [];
    lasers = [];
    stagePlayerExpandDrops = 0;
    stageAiExpandDrops = 0;
    stageSpeedProgress = 0;
    particles = [];
    shockwaves = [];
    floatingTexts = [];
    blocks = createStageBlocks(stage);
    spawnBallOnPaddle();
    updateHud();
  }

  function startNextStage() {
    if (stage >= MAX_STAGES) {
      gameState = "gameover";
      updateBest();
      showOverlay(
        "全100ステージ制覇！",
        `おめでとうございます！<br />スコア: <strong>${score.toLocaleString()}</strong> / AIセーブ: <strong>${aiSaves}回</strong>`,
        "最初から遊ぶ"
      );
      return;
    }
    stage++;
    const expanded = applyStageDimensions(stage);
    items = [];
    lasers = [];
    stagePlayerExpandDrops = 0;
    stageAiExpandDrops = 0;
    stageSpeedProgress = 0;
    blocks = createStageBlocks(stage);
    spawnBallOnPaddle();
    addFloatingText(W / 2, H * 0.42, `ステージ ${stage} / ${MAX_STAGES}`, "#7dd3fc", 26);
    if (expanded) {
      addFloatingText(W / 2, H * 0.48, "フィールド拡大！", "#fde047", 20);
    }
    updateHud();
  }

  function addFloatingText(x, y, text, color = "#ffffff", size = 16) {
    floatingTexts.push({ x, y, text, color, size, life: 1, vy: -1.1 });
  }

  function spawnParticles(x, y, color, count = 12) {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = Math.random() * 3.8 + 1.2;
      particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 0.8,
        size: Math.random() * 5 + 3,
        color,
        life: 1,
        rot: Math.random() * Math.PI,
        vrot: (Math.random() - 0.5) * 0.25
      });
    }
  }

  function getDynamicItemWeight(def) {
    if (def.type === "p_expand") {
      const bonus = Math.max(0, player.w - BASE_PLAYER_WIDTH);
      if (bonus >= 400 && stagePlayerExpandDrops >= 2) return 0;
      const ratio = Math.min(1, bonus / 400);
      return Math.max(2.5, 16 * Math.pow(1 - ratio, 1.35));
    }
    if (def.type === "a_expand") {
      const bonus = Math.max(0, ai.w - BASE_AI_WIDTH);
      if (bonus >= 400 && stageAiExpandDrops >= 2) return 0;
      const ratio = Math.min(1, bonus / 400);
      return Math.max(2.5, 16 * Math.pow(1 - ratio, 1.35));
    }
    if (def.type === "a_speed") {
      return ai.level >= 80 ? 3.0 : def.weight;
    }
    return def.weight;
  }

  function pickItemDef() {
    const weights = ITEM_DEFS.map((d) => getDynamicItemWeight(d));
    const total = weights.reduce((acc, w) => acc + w, 0);
    if (total <= 0) return ITEM_DEFS[1];
    let r = Math.random() * total;
    for (let i = 0; i < ITEM_DEFS.length; i++) {
      r -= weights[i];
      if (r <= 0) return ITEM_DEFS[i];
    }
    return ITEM_DEFS[0];
  }

  function maybeDropItem(x, y) {
    if (Math.random() > 0.23) return;
    const def = pickItemDef();
    if (def.type === "p_expand") stagePlayerExpandDrops++;
    if (def.type === "a_expand") stageAiExpandDrops++;
    items.push({
      x,
      y,
      w: 56,
      h: 20,
      vy: 2.35,
      def
    });
  }

  function applyItem(def, catcher) {
    const isAi = def.target === "ai";
    if (def.type === "p_life") {
      sfx.lifeUp();
    } else {
      sfx.itemGet(isAi);
    }
    const fxX = catcher === "ai" ? ai.x + ai.w / 2 : player.x + player.w / 2;
    const fxY = catcher === "ai" ? ai.y - 14 : player.y - 14;

    switch (def.type) {
      case "p_life":
        lives++;
        addFloatingText(fxX, fxY, "残機 +1！", "#f9a8d4", 20);
        break;
      case "p_expand": {
        const oldCenter = player.x + player.w / 2;
        const inc = player.w >= 400 ? 1 : 10;
        player.w = gameMode === "limited" ? Math.min(LIMITED_PLAYER_MAX_W, player.w + inc) : player.w + inc;
        player.x = Math.max(8, Math.min(W - player.w - 8, oldCenter - player.w / 2));
        addFloatingText(fxX, fxY, "自分バー拡張！", "#7dd3fc", 17);
        break;
      }
      case "p_multi": {
        const active = balls.filter((b) => !b.stuck);
        const source = active[0] || balls[0];
        if (source) {
          const toAdd = Math.min(3, Math.max(1, 5 - balls.length));
          const spd = currentBallSpeed();
          for (let i = 0; i < toAdd; i++) {
            const ang = -Math.PI / 2 + (i - (toAdd - 1) / 2) * 0.55;
            balls.push({
              x: source.x,
              y: source.y,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd,
              r: BALL_RADIUS,
              stuck: false,
              trail: []
            });
          }
        }
        addFloatingText(fxX, fxY, "ボール分裂！", "#4ade80", 17);
        break;
      }
      case "p_pierce":
        player.pierceTimer = 8;
        addFloatingText(fxX, fxY, "貫通ボール 8秒！", "#fda4af", 17);
        break;
      case "p_slow":
        player.slowTimer = 8;
        normalizeBallSpeeds();
        addFloatingText(fxX, fxY, "スロー 8秒！", "#67e8f9", 17);
        break;
      case "p_laser":
        player.laserTimer = 10;
        addFloatingText(fxX, fxY, "レーザー 10秒！", "#d8b4fe", 17);
        break;
      case "a_expand": {
        const oldCenter = ai.x + ai.w / 2;
        const inc = ai.w >= 400 ? 1 : 18;
        ai.w = gameMode === "limited" ? Math.min(LIMITED_AI_MAX_W, ai.w + inc) : ai.w + inc;
        ai.x = Math.max(8, Math.min(W - ai.w - 8, oldCenter - ai.w / 2));
        addFloatingText(fxX, fxY, "AIバー拡張！", "#fdba74", 17);
        break;
      }
      case "a_speed": {
        ai.level += 1;
        const nextSpeed = BASE_AI_SPEED * (1 + (ai.level - 1) * 0.16);
        ai.speed = gameMode === "limited" ? Math.min(LIMITED_MAX_SPEED, nextSpeed) : nextSpeed;
        normalizeBallSpeeds();
        addFloatingText(fxX, fxY, `AI加速 Lv.${ai.level}！`, "#fde047", 17);
        break;
      }
      case "a_awake":
        ai.awakeTimer = 10;
        addFloatingText(fxX, fxY, "AI覚醒 10秒！", "#fef08a", 20);
        break;
    }

    score += 100;
    updateBest();
    updateHud();
  }

  function normalizeBallSpeeds() {
    const targetSpd = currentBallSpeed();
    for (const b of balls) {
      if (b.stuck) continue;
      const mag = Math.hypot(b.vx, b.vy) || 1;
      b.vx = (b.vx / mag) * targetSpd;
      b.vy = (b.vy / mag) * targetSpd;
    }
  }

  function fireLaser() {
    if (player.laserTimer <= 0 || laserCooldown > 0) return;
    lasers.push({ x: player.x + player.w / 2, y: player.y - 14, vy: -12 });
    laserCooldown = 0.2;
    sfx.laser();
  }

  function updateBest() {
    if (score > bestScore) {
      bestScore = score;
      localStorage.setItem("neonbreaker3d_best", String(bestScore));
    }
  }

  function updateHud() {
    hudScore.textContent = score.toLocaleString();
    hudBest.textContent = bestScore.toLocaleString();
    hudStage.textContent = `${stage} / ${MAX_STAGES}`;
    hudLives.textContent = String(lives);
    hudAiSaves.textContent = String(aiSaves);
    if (statMode) statMode.textContent = gameMode === "limited" ? "成長制限" : "無制限成長";

    const effectiveAiW = getEffectiveAiWidth();
    statPlayerWidth.textContent = `${Math.round(player.w)} px`;
    statAiWidth.textContent = `${Math.round(effectiveAiW)} px`;
    statAiLevel.textContent = ai.awakeTimer > 0 ? `Lv.${ai.level} (覚醒)` : `Lv.${ai.level}`;

    // Player buffs
    const pTags = [];
    if (player.pierceTimer > 0) pTags.push(`<span class="buff-tag">貫通 ${Math.ceil(player.pierceTimer)}s</span>`);
    if (player.slowTimer > 0) pTags.push(`<span class="buff-tag">減速 ${Math.ceil(player.slowTimer)}s</span>`);
    if (player.laserTimer > 0) pTags.push(`<span class="buff-tag">レーザー ${Math.ceil(player.laserTimer)}s</span>`);
    playerBuffsEl.innerHTML = pTags.length ? pTags.join("") : `<span class="buff-empty">なし</span>`;

    // AI buffs
    const aTags = [];
    if (ai.awakeTimer > 0) aTags.push(`<span class="buff-tag ai">覚醒 ${Math.ceil(ai.awakeTimer)}s</span>`);
    if (ai.level > 1) aTags.push(`<span class="buff-tag ai">速度強化 Lv.${ai.level}</span>`);
    if (ai.w > BASE_AI_WIDTH) aTags.push(`<span class="buff-tag ai">幅拡大 +${Math.round(ai.w - BASE_AI_WIDTH)}</span>`);
    aiBuffsEl.innerHTML = aTags.length ? aTags.join("") : `<span class="buff-empty">通常稼働（弱め）</span>`;
  }

  function getEffectiveAiWidth() {
    const raw = ai.awakeTimer > 0 ? ai.w + 46 : ai.w;
    const capped = gameMode === "limited" ? Math.min(160, raw) : raw;
    return Math.min(W - 24, capped);
  }

  function getEffectiveAiSpeed() {
    const raw = ai.awakeTimer > 0 ? ai.speed * 1.95 : ai.speed;
    return gameMode === "limited" ? Math.min(LIMITED_MAX_SPEED, raw) : raw;
  }

  function showOverlay(title, desc, btnText, showModes = true) {
    overlayTitle.textContent = title;
    overlayDesc.innerHTML = desc;
    btnStart.textContent = btnText;
    if (modeSelector) modeSelector.style.display = showModes ? "grid" : "none";
    overlay.classList.add("visible");
  }

  function hideOverlay() {
    overlay.classList.remove("visible");
  }

  function togglePause() {
    if (gameState === "playing") {
      gameState = "paused";
      btnPause.textContent = "再開";
      showOverlay("一時停止", "休憩中です。準備ができたら再開してください。", "再開する", false);
    } else if (gameState === "paused") {
      gameState = "playing";
      btnPause.textContent = "一時停止";
      hideOverlay();
      lastTime = performance.now();
    }
  }

  // Update loop
  function update(dt) {
    frameCount++;

    // Background stars
    for (const s of stars) {
      s.y += s.speed;
      if (s.y > H) {
        s.y = -2;
        s.x = Math.random() * W;
      }
    }

    if (gameState !== "playing") return;

    // Timers
    if (player.pierceTimer > 0) player.pierceTimer = Math.max(0, player.pierceTimer - dt);
    if (player.slowTimer > 0) {
      player.slowTimer = Math.max(0, player.slowTimer - dt);
      if (player.slowTimer === 0) normalizeBallSpeeds();
    }
    if (player.laserTimer > 0) player.laserTimer = Math.max(0, player.laserTimer - dt);
    if (player.hitFlash > 0) player.hitFlash = Math.max(0, player.hitFlash - dt * 4);
    if (ai.awakeTimer > 0) ai.awakeTimer = Math.max(0, ai.awakeTimer - dt);
    if (ai.hitFlash > 0) ai.hitFlash = Math.max(0, ai.hitFlash - dt * 4);
    if (laserCooldown > 0) laserCooldown -= dt;

    // Stage clear wait
    if (stageClearTimer > 0) {
      stageClearTimer -= dt;
      if (stageClearTimer <= 0) {
        startNextStage();
      }
      updateEffects(dt);
      return;
    }

    // Player movement (no conflict between mouse and keyboard)
    if (controlMode === "keyboard") {
      if (keys.left) player.x -= player.speed;
      if (keys.right) player.x += player.speed;
    } else if (pointerX !== null) {
      const target = pointerX - player.w / 2;
      player.x += (target - player.x) * 0.5;
    }
    player.x = Math.max(8, Math.min(W - player.w - 8, player.x));

    // Moving blocks & glow decay update
    for (const blk of blocks) {
      if (blk.hitGlow > 0) blk.hitGlow = Math.max(0, blk.hitGlow - dt * 4.5);
      if (blk.vx) {
        blk.x += blk.vx;
        if (blk.x <= blk.minX) {
          blk.x = blk.minX;
          blk.vx = Math.abs(blk.vx);
        } else if (blk.x >= blk.maxX) {
          blk.x = blk.maxX;
          blk.vx = -Math.abs(blk.vx);
        }
      }
    }

    // AI assistant bar movement (intentionally weaker initially)
    updateAiBar(dt);

    // Balls
    for (let i = balls.length - 1; i >= 0; i--) {
      const b = balls[i];
      if (b.stuck) {
        b.x = player.x + player.w / 2;
        b.y = player.y - b.r - 2;
        continue;
      }

      b.trail.push({ x: b.x, y: b.y });
      if (b.trail.length > 7) b.trail.shift();

      b.x += b.vx;
      b.y += b.vy;

      // Wall bounce
      if (b.x - b.r < 6) {
        b.x = 6 + b.r;
        b.vx = Math.abs(b.vx);
        sfx.hitWall();
      } else if (b.x + b.r > W - 6) {
        b.x = W - 6 - b.r;
        b.vx = -Math.abs(b.vx);
        sfx.hitWall();
      }
      if (b.y - b.r < 6) {
        b.y = 6 + b.r;
        b.vy = Math.abs(b.vy);
        ensureBallAngle(b);
        sfx.hitWall();
      }

      // Player paddle collision
      if (b.vy > 0 && collideBallRect(b, player.x, player.y, player.w, player.h)) {
        bounceOffPaddle(b, player.x, player.w);
        player.hitFlash = 1;
        sfx.hitPlayer();
      }

      // AI paddle collision
      const effAiW = getEffectiveAiWidth();
      const effAiX = getEffectiveAiX(effAiW);
      if (b.vy > 0 && collideBallRect(b, effAiX, ai.y, effAiW, ai.h)) {
        bounceOffPaddle(b, effAiX, effAiW, true);
        ai.hitFlash = 1;
        aiSaves++;
        score += 30;
        updateBest();
        addFloatingText(b.x, ai.y - 16, "AIセーブ！", "#fde047", 15);
        spawnParticles(b.x, ai.y, "#facc15", 8);
        sfx.hitAi();
      }

      // Block collisions
      for (let j = blocks.length - 1; j >= 0; j--) {
        const blk = blocks[j];
        if (!collideBallRect(b, blk.x, blk.y, blk.w, blk.h)) continue;

        if (blk.indestructible || player.pierceTimer <= 0) {
          const prevX = b.x - b.vx;
          const prevY = b.y - b.vy;
          if (prevY + b.r <= blk.y || prevY - b.r >= blk.y + blk.h) {
            b.vy = -b.vy;
          } else if (prevX + b.r <= blk.x || prevX - b.r >= blk.x + blk.w) {
            b.vx = -b.vx;
          } else {
            b.vy = -b.vy;
          }
          if (blk.indestructible) {
            ensureBallAngle(b);
          }
        }

        damageBlock(j, blk);
        if (blk.indestructible || player.pierceTimer <= 0) break;
      }

      // Out of bounds (bottom)
      if (b.y - b.r > H + 12) {
        balls.splice(i, 1);
      }
    }

    // Lose life if all balls lost
    if (balls.length === 0) {
      lives--;
      sfx.miss();
      if (lives <= 0) {
        gameState = "gameover";
        updateBest();
        showOverlay(
          "ゲームオーバー",
          `スコア: <strong>${score.toLocaleString()}</strong> / AIセーブ: <strong>${aiSaves}回</strong><br />もう一度挑戦しますか？`,
          "もう一度遊ぶ"
        );
      } else {
        stageSpeedProgress = 0;
        spawnBallOnPaddle();
        addFloatingText(W / 2, H * 0.55, `残り ${lives} 機`, "#fda4af", 22);
      }
      updateHud();
    }

    // Lasers
    for (let i = lasers.length - 1; i >= 0; i--) {
      const l = lasers[i];
      l.y += l.vy;
      let hit = false;
      for (let j = blocks.length - 1; j >= 0; j--) {
        const blk = blocks[j];
        if (l.x >= blk.x && l.x <= blk.x + blk.w && l.y >= blk.y && l.y <= blk.y + blk.h) {
          damageBlock(j, blk);
          hit = true;
          break;
        }
      }
      if (hit || l.y < -12) lasers.splice(i, 1);
    }

    // Falling items
    const effAiW = getEffectiveAiWidth();
    const effAiX = getEffectiveAiX(effAiW);
    for (let i = items.length - 1; i >= 0; i--) {
      const it = items[i];
      it.y += it.vy;

      const hitPlayer =
        it.x + it.w / 2 > player.x &&
        it.x - it.w / 2 < player.x + player.w &&
        it.y + it.h / 2 > player.y &&
        it.y - it.h / 2 < player.y + player.h;

      const hitAi =
        it.x + it.w / 2 > effAiX &&
        it.x - it.w / 2 < effAiX + effAiW &&
        it.y + it.h / 2 > ai.y &&
        it.y - it.h / 2 < ai.y + ai.h;

      if (hitPlayer) {
        applyItem(it.def, "player");
        items.splice(i, 1);
      } else if (hitAi) {
        applyItem(it.def, "ai");
        items.splice(i, 1);
      } else if (it.y > H + 30) {
        items.splice(i, 1);
      }
    }

    // Stage clear check (ignore indestructible blocks)
    if (blocks.every((blk) => blk.indestructible) && stageClearTimer <= 0) {
      stageClearTimer = 1.6;
      score += 500 * stage;
      updateBest();
      sfx.stageClear();
      addFloatingText(W / 2, H * 0.44, `ステージ ${stage} クリア！`, "#fde047", 28);
    }

    updateEffects(dt);

    if (frameCount % 6 === 0) {
      updateHud();
    }
  }

  function getEffectiveAiX(effAiW) {
    const center = ai.x + ai.w / 2;
    return Math.max(8, Math.min(W - effAiW - 8, center - effAiW / 2));
  }

  function updateAiBar(dt) {
    ai.reactionTimer -= dt;
    if (ai.reactionTimer <= 0) {
      // Weak AI reacts slowly with slight targeting error; upgrades improve both
      const isAwake = ai.awakeTimer > 0;
      const baseInterval = isAwake ? 0.03 : Math.max(0.03, 0.28 - (ai.level - 1) * 0.025);
      ai.reactionTimer = baseInterval;

      // Pick lowest descending ball
      let targetBall = null;
      for (const b of balls) {
        if (!b.stuck && b.vy > 0) {
          if (!targetBall || b.y > targetBall.y) targetBall = b;
        }
      }

      if (targetBall) {
        const errorRange = isAwake ? 10 : Math.max(8, 36 - (ai.level - 1) * 4);
        const edgeBias = (Math.random() < 0.5 ? -1 : 1) * Math.min(18, ai.w * 0.25);
        ai.targetX = targetBall.x + edgeBias + (Math.random() - 0.5) * errorRange;
      } else {
        // Drift loosely near center
        ai.targetX = W / 2 + Math.sin(frameCount * 0.01) * 50;
      }
    }

    const effSpeed = getEffectiveAiSpeed();
    const center = ai.x + ai.w / 2;
    const diff = ai.targetX - center;
    if (Math.abs(diff) > 2) {
      ai.x += Math.sign(diff) * Math.min(Math.abs(diff), effSpeed);
    }
    ai.x = Math.max(8, Math.min(W - ai.w - 8, ai.x));
  }

  function ensureBallAngle(b) {
    const spd = Math.hypot(b.vx, b.vy) || currentBallSpeed();
    if (Math.abs(b.vx) < spd * 0.24) {
      const dir = b.vx === 0 ? (Math.random() < 0.5 ? -1 : 1) : Math.sign(b.vx);
      b.vx = dir * spd * (0.26 + Math.random() * 0.12);
      b.vy = Math.sign(b.vy || -1) * Math.sqrt(Math.max(1, spd * spd - b.vx * b.vx));
    } else if (Math.abs(b.vy) < spd * 0.18) {
      const dirY = b.vy === 0 ? (Math.random() < 0.5 ? -1 : 1) : Math.sign(b.vy);
      b.vy = dirY * spd * (0.2 + Math.random() * 0.1);
      b.vx = Math.sign(b.vx || 1) * Math.sqrt(Math.max(1, spd * spd - b.vy * b.vy));
    }
  }

  function collideBallRect(b, rx, ry, rw, rh) {
    const closestX = Math.max(rx, Math.min(b.x, rx + rw));
    const closestY = Math.max(ry, Math.min(b.y, ry + rh));
    const dx = b.x - closestX;
    const dy = b.y - closestY;
    return dx * dx + dy * dy <= b.r * b.r;
  }

  function bounceOffPaddle(b, px, pw, isAi = false) {
    let rel = (b.x - (px + pw / 2)) / (pw / 2);
    if (isAi && Math.abs(rel) < 0.35) {
      // AI bounce intentionally scatters left/right instead of returning straight up
      const breakable = blocks.filter((blk) => !blk.indestructible);
      let dir = Math.random() < 0.5 ? -1 : 1;
      if (breakable.length > 0 && Math.random() < 0.65) {
        const pick = breakable[Math.floor(Math.random() * breakable.length)];
        dir = pick.x + pick.w / 2 >= b.x ? 1 : -1;
      }
      rel = dir * (0.42 + Math.random() * 0.44);
    }
    const clamped = Math.max(-0.92, Math.min(0.92, rel));
    const angle = clamped * (Math.PI / 2.7) - Math.PI / 2;
    const spd = currentBallSpeed();
    b.vx = Math.cos(angle) * spd;
    b.vy = -Math.abs(Math.sin(angle) * spd);
    if (Math.abs(b.vy) < spd * 0.35) {
      b.vy = -spd * 0.35;
      b.vx = Math.sign(b.vx || 1) * Math.sqrt(spd * spd - b.vy * b.vy);
    }
  }

  function damageBlock(index, blk) {
    const cx = blk.x + blk.w / 2;
    const cy = blk.y + blk.h / 2;
    blk.hitGlow = 1;
    if (blk.indestructible) {
      shockwaves.push({ x: cx, y: cy, r: 8, maxR: 34, color: "#38bdf8", life: 1 });
      spawnParticles(cx, cy, "#94a3b8", 5);
      sfx.hitMetal();
      return;
    }
    blk.hp--;
    const palette = BLOCK_COLORS[blk.colorIndex];
    if (blk.hp <= 0) {
      blocks.splice(index, 1);
      stageSpeedProgress = Math.min(1, stageSpeedProgress + 0.025);
      normalizeBallSpeeds();
      score += 100 * blk.maxHp;
      updateBest();
      shockwaves.push({ x: cx, y: cy, r: 10, maxR: 54, color: palette.light, life: 1 });
      spawnParticles(cx, cy, palette.main, 14);
      if (blk.hasLifeItem) {
        items.push({
          x: cx,
          y: cy,
          w: 60,
          h: 20,
          vy: 2.2,
          def: LIFE_ITEM_DEF
        });
      } else {
        maybeDropItem(cx, cy);
      }
      sfx.breakBlock();
    } else {
      score += 25;
      updateBest();
      shockwaves.push({ x: cx, y: cy, r: 8, maxR: 36, color: palette.light, life: 1 });
      spawnParticles(cx, cy, palette.light, 6);
      sfx.hitBlock(blk.hp);
    }
  }

  function updateEffects(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.12;
      p.rot += p.vrot;
      p.life -= dt * 1.9;
      if (p.life <= 0) particles.splice(i, 1);
    }

    for (let i = shockwaves.length - 1; i >= 0; i--) {
      const sw = shockwaves[i];
      sw.life -= dt * 3.2;
      sw.r = sw.maxR * (1 - sw.life * 0.75);
      if (sw.life <= 0) shockwaves.splice(i, 1);
    }

    for (let i = floatingTexts.length - 1; i >= 0; i--) {
      const ft = floatingTexts[i];
      ft.y += ft.vy;
      ft.life -= dt * 0.95;
      if (ft.life <= 0) floatingTexts.splice(i, 1);
    }
  }

  // Rendering
  function drawBackground() {
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, "#0a1026");
    grad.addColorStop(0.55, "#070c1c");
    grad.addColorStop(1, "#050812");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // Subtle perspective grid lines
    ctx.save();
    ctx.strokeStyle = "rgba(56, 189, 248, 0.06)";
    ctx.lineWidth = 1;
    for (let x = 0; x <= W; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }
    for (let y = 0; y <= H; y += 64) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }
    ctx.restore();

    // Stars
    for (const s of stars) {
      ctx.fillStyle = `rgba(226, 232, 240, ${s.alpha})`;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Side rails (3D arcade border)
    const leftGrad = ctx.createLinearGradient(0, 0, 6, 0);
    leftGrad.addColorStop(0, "#334155");
    leftGrad.addColorStop(1, "#0f172a");
    ctx.fillStyle = leftGrad;
    ctx.fillRect(0, 0, 6, H);

    const rightGrad = ctx.createLinearGradient(W - 6, 0, W, 0);
    rightGrad.addColorStop(0, "#0f172a");
    rightGrad.addColorStop(1, "#334155");
    ctx.fillStyle = rightGrad;
    ctx.fillRect(W - 6, 0, 6, H);

    // Subtle line markers for player & AI zones
    ctx.save();
    ctx.setLineDash([4, 6]);
    ctx.strokeStyle = "rgba(56, 189, 248, 0.14)";
    ctx.beginPath();
    ctx.moveTo(10, player.y + player.h / 2);
    ctx.lineTo(W - 10, player.y + player.h / 2);
    ctx.stroke();

    ctx.strokeStyle = "rgba(250, 204, 21, 0.14)";
    ctx.beginPath();
    ctx.moveTo(10, ai.y + ai.h / 2);
    ctx.lineTo(W - 10, ai.y + ai.h / 2);
    ctx.stroke();
    ctx.restore();
  }

  function draw3DBlock(blk) {
    const { x, y, w, h, hp, maxHp, colorIndex, indestructible } = blk;
    const bevel = 5;

    // Drop shadow
    ctx.fillStyle = "rgba(0, 0, 0, 0.48)";
    ctx.fillRect(x + 4, y + 6, w, h);

    if (indestructible) {
      ctx.save();
      if (blk.hitGlow > 0) {
        ctx.shadowColor = "#38bdf8";
        ctx.shadowBlur = 20 * blk.hitGlow;
      }
      // Heavy black metallic 3D block
      const faceGrad = ctx.createLinearGradient(x, y, x, y + h);
      faceGrad.addColorStop(0, "#334155");
      faceGrad.addColorStop(0.25, "#1e293b");
      faceGrad.addColorStop(1, "#090d16");
      ctx.fillStyle = faceGrad;
      ctx.fillRect(x, y, w, h);

      // Top & left bevel
      ctx.fillStyle = "rgba(148, 163, 184, 0.35)";
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + w, y);
      ctx.lineTo(x + w - bevel, y + bevel);
      ctx.lineTo(x + bevel, y + bevel);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = "rgba(148, 163, 184, 0.18)";
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + bevel, y + bevel);
      ctx.lineTo(x + bevel, y + h - bevel);
      ctx.lineTo(x, y + h);
      ctx.closePath();
      ctx.fill();

      // Bottom & right bevel
      ctx.fillStyle = "rgba(0, 0, 0, 0.65)";
      ctx.beginPath();
      ctx.moveTo(x, y + h);
      ctx.lineTo(x + bevel, y + h - bevel);
      ctx.lineTo(x + w - bevel, y + h - bevel);
      ctx.lineTo(x + w, y + h);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = "rgba(0, 0, 0, 0.48)";
      ctx.beginPath();
      ctx.moveTo(x + w, y);
      ctx.lineTo(x + w, y + h);
      ctx.lineTo(x + w - bevel, y + h - bevel);
      ctx.lineTo(x + w - bevel, y + bevel);
      ctx.closePath();
      ctx.fill();

      // Metallic border
      ctx.strokeStyle = "#475569";
      ctx.lineWidth = 1.4;
      ctx.strokeRect(x + 0.7, y + 0.7, w - 1.4, h - 1.4);

      // Corner rivets
      ctx.fillStyle = "#64748b";
      const rx = [x + 6, x + w - 6];
      const ry = [y + 6, y + h - 6];
      for (const px of rx) {
        for (const py of ry) {
          ctx.beginPath();
          ctx.arc(px, py, 1.4, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      if (blk.vx) {
        ctx.fillStyle = "rgba(226, 232, 240, 0.72)";
        ctx.font = "bold 9px sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("◄ ►", x + w / 2, y + h / 2 + 0.5);
      }
      if (blk.hitGlow > 0) {
        ctx.fillStyle = `rgba(125, 211, 252, ${blk.hitGlow * 0.45})`;
        ctx.fillRect(x, y, w, h);
      }
      ctx.restore();
      return;
    }

    const p = BLOCK_COLORS[colorIndex];
    ctx.save();
    if (blk.hitGlow > 0) {
      ctx.shadowColor = p.light;
      ctx.shadowBlur = 26 * blk.hitGlow;
    }

    // Main face
    const faceGrad = ctx.createLinearGradient(x, y, x, y + h);
    faceGrad.addColorStop(0, p.light);
    faceGrad.addColorStop(0.28, p.main);
    faceGrad.addColorStop(1, p.dark);
    ctx.fillStyle = faceGrad;
    ctx.fillRect(x, y, w, h);

    // Top bevel
    ctx.fillStyle = "rgba(255, 255, 255, 0.42)";
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + w, y);
    ctx.lineTo(x + w - bevel, y + bevel);
    ctx.lineTo(x + bevel, y + bevel);
    ctx.closePath();
    ctx.fill();

    // Left bevel
    ctx.fillStyle = "rgba(255, 255, 255, 0.22)";
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + bevel, y + bevel);
    ctx.lineTo(x + bevel, y + h - bevel);
    ctx.lineTo(x, y + h);
    ctx.closePath();
    ctx.fill();

    // Bottom bevel
    ctx.fillStyle = "rgba(0, 0, 0, 0.34)";
    ctx.beginPath();
    ctx.moveTo(x, y + h);
    ctx.lineTo(x + bevel, y + h - bevel);
    ctx.lineTo(x + w - bevel, y + h - bevel);
    ctx.lineTo(x + w, y + h);
    ctx.closePath();
    ctx.fill();

    // Right bevel
    ctx.fillStyle = "rgba(0, 0, 0, 0.24)";
    ctx.beginPath();
    ctx.moveTo(x + w, y);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x + w - bevel, y + h - bevel);
    ctx.lineTo(x + w - bevel, y + bevel);
    ctx.closePath();
    ctx.fill();

    // Metallic rim for high-HP blocks
    if (maxHp >= 2) {
      ctx.strokeStyle = maxHp === 3 ? "rgba(253, 224, 71, 0.85)" : "rgba(255, 255, 255, 0.65)";
      ctx.lineWidth = 1.6;
      ctx.strokeRect(x + 0.8, y + 0.8, w - 1.6, h - 1.6);
    }

    // Cracks when damaged
    if (hp < maxHp) {
      ctx.strokeStyle = "rgba(10, 14, 28, 0.72)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x + w * 0.25, y + 2);
      ctx.lineTo(x + w * 0.45, y + h * 0.5);
      ctx.lineTo(x + w * 0.32, y + h - 2);
      if (maxHp - hp >= 2) {
        ctx.moveTo(x + w * 0.7, y + 2);
        ctx.lineTo(x + w * 0.52, y + h * 0.58);
        ctx.lineTo(x + w * 0.8, y + h - 3);
      }
      ctx.stroke();
    }

    if (blk.hitGlow > 0) {
      ctx.fillStyle = `rgba(255, 255, 255, ${blk.hitGlow * 0.6})`;
      ctx.fillRect(x, y, w, h);
    }
    ctx.restore();
  }

  function drawPaddle(x, y, w, h, main1, main2, glowColor, label, flash) {
    ctx.save();
    // Shadow
    ctx.fillStyle = "rgba(0, 0, 0, 0.45)";
    roundRect(x + 2, y + 5, w, h, h / 2);
    ctx.fill();

    // Glow
    ctx.shadowColor = glowColor;
    ctx.shadowBlur = flash > 0 ? 22 : 12;

    const grad = ctx.createLinearGradient(x, y, x, y + h);
    grad.addColorStop(0, flash > 0 ? "#ffffff" : main1);
    grad.addColorStop(0.55, main2);
    grad.addColorStop(1, "#0f172a");
    ctx.fillStyle = grad;
    roundRect(x, y, w, h, h / 2);
    ctx.fill();

    // Top specular highlight
    ctx.shadowBlur = 0;
    ctx.fillStyle = "rgba(255, 255, 255, 0.45)";
    roundRect(x + 6, y + 2, Math.max(8, w - 12), h * 0.3, h / 4);
    ctx.fill();

    // Label
    if (label && w >= 34) {
      ctx.fillStyle = "rgba(255,255,255,0.92)";
      ctx.font = "bold 9px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, x + w / 2, y + h / 2 + 1);
    }
    ctx.restore();
  }

  function drawBalls() {
    for (const b of balls) {
      // Trail
      for (let i = 0; i < b.trail.length; i++) {
        const t = b.trail[i];
        const ratio = (i + 1) / b.trail.length;
        ctx.fillStyle =
          player.pierceTimer > 0
            ? `rgba(251, 113, 133, ${ratio * 0.35})`
            : `rgba(125, 211, 252, ${ratio * 0.28})`;
        ctx.beginPath();
        ctx.arc(t.x, t.y, b.r * ratio * 0.85, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.save();
      ctx.shadowColor = player.pierceTimer > 0 ? "#fb7185" : "#38bdf8";
      ctx.shadowBlur = 14;
      const g = ctx.createRadialGradient(b.x - b.r * 0.35, b.y - b.r * 0.35, 1, b.x, b.y, b.r);
      if (player.pierceTimer > 0) {
        g.addColorStop(0, "#ffffff");
        g.addColorStop(0.45, "#fda4af");
        g.addColorStop(1, "#be123c");
      } else {
        g.addColorStop(0, "#ffffff");
        g.addColorStop(0.5, "#bae6fd");
        g.addColorStop(1, "#0284c7");
      }
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawItems() {
    for (const it of items) {
      const { x, y, w, h, def } = it;
      ctx.save();
      ctx.shadowColor = def.color;
      ctx.shadowBlur = 10;
      const g = ctx.createLinearGradient(x, y - h / 2, x, y + h / 2);
      g.addColorStop(0, "#ffffff");
      g.addColorStop(0.28, def.color);
      g.addColorStop(1, def.dark);
      ctx.fillStyle = g;
      roundRect(x - w / 2, y - h / 2, w, h, h / 2);
      ctx.fill();

      ctx.shadowBlur = 0;
      ctx.strokeStyle = "rgba(255,255,255,0.7)";
      ctx.lineWidth = 1;
      roundRect(x - w / 2, y - h / 2, w, h, h / 2);
      ctx.stroke();

      ctx.fillStyle = def.target === "ai" && def.type !== "a_expand" ? "#1e1b08" : "#ffffff";
      ctx.font = "bold 10px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(def.label, x, y + 0.5);
      ctx.restore();
    }
  }

  function drawLasers() {
    for (const l of lasers) {
      ctx.save();
      ctx.shadowColor = "#c084fc";
      ctx.shadowBlur = 14;
      ctx.fillStyle = "#d8b4fe";
      ctx.fillRect(l.x - 3, l.y - 16, 6, 20);
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(l.x - 1.2, l.y - 15, 2.4, 18);
      ctx.restore();
    }
  }

  function drawPlayerTurret() {
    if (player.laserTimer <= 0) return;
    const cx = player.x + player.w / 2;
    const py = player.y;
    ctx.save();
    ctx.shadowColor = "#c084fc";
    ctx.shadowBlur = 12;
    // Turret base
    ctx.fillStyle = "#7c3aed";
    roundRect(cx - 11, py - 6, 22, 8, 3);
    ctx.fill();
    // Turret barrel
    ctx.fillStyle = "#e9d5ff";
    ctx.fillRect(cx - 3.5, py - 15, 7, 10);
    // Glowing muzzle tip
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(cx, py - 15, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawShockwaves() {
    for (const sw of shockwaves) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, sw.life);
      ctx.shadowColor = sw.color;
      ctx.shadowBlur = 16;
      ctx.strokeStyle = sw.color;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, sw.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawParticles() {
    for (const p of particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.75);
      ctx.restore();
    }
  }

  function drawFloatingTexts() {
    for (const ft of floatingTexts) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, ft.life);
      ctx.font = `bold ${ft.size}px sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.strokeStyle = "rgba(0,0,0,0.75)";
      ctx.lineWidth = 3;
      ctx.strokeText(ft.text, ft.x, ft.y);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    }
  }

  function roundRect(x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  function render() {
    drawBackground();

    for (const blk of blocks) {
      draw3DBlock(blk);
    }

    drawItems();
    drawLasers();

    // Player paddle
    drawPaddle(
      player.x,
      player.y,
      player.w,
      player.h,
      player.laserTimer > 0 ? "#d8b4fe" : "#7dd3fc",
      player.laserTimer > 0 ? "#7c3aed" : "#0284c7",
      player.laserTimer > 0 ? "#a855f7" : "#38bdf8",
      "自分",
      player.hitFlash
    );
    drawPlayerTurret();

    // AI paddle (slightly below, shorter & slower initially)
    const effAiW = getEffectiveAiWidth();
    const effAiX = getEffectiveAiX(effAiW);
    drawPaddle(
      effAiX,
      ai.y,
      effAiW,
      ai.h,
      ai.awakeTimer > 0 ? "#fef08a" : "#fcd34d",
      ai.awakeTimer > 0 ? "#f59e0b" : "#b45309",
      ai.awakeTimer > 0 ? "#fde047" : "#f59e0b",
      ai.awakeTimer > 0 ? "AI覚醒" : "AI",
      ai.hitFlash
    );

    drawBalls();
    drawShockwaves();
    drawParticles();
    drawFloatingTexts();
  }

  function loop(now) {
    const dt = Math.min(0.05, (now - lastTime) / 1000 || 0.016);
    lastTime = now;
    update(dt);
    render();
    requestAnimationFrame(loop);
  }

  // Events
  window.addEventListener("keydown", (e) => {
    if (e.code === "ArrowLeft" || e.code === "KeyA") {
      keys.left = true;
      controlMode = "keyboard";
    }
    if (e.code === "ArrowRight" || e.code === "KeyD") {
      keys.right = true;
      controlMode = "keyboard";
    }
    if (e.code === "Space") {
      e.preventDefault();
      if (gameState === "playing") {
        launchStuckBalls();
        fireLaser();
      }
    }
    if (e.code === "KeyP" && (gameState === "playing" || gameState === "paused")) {
      togglePause();
    }
  });

  window.addEventListener("keyup", (e) => {
    if (e.code === "ArrowLeft" || e.code === "KeyA") keys.left = false;
    if (e.code === "ArrowRight" || e.code === "KeyD") keys.right = false;
  });

  window.addEventListener("mousemove", (e) => {
    if (controlMode === "keyboard") {
      if (lastMouseClientX === null) {
        lastMouseClientX = e.clientX;
        return;
      }
      if (Math.abs(e.clientX - lastMouseClientX) < 12) return;
      controlMode = "mouse";
    }
    lastMouseClientX = e.clientX;
    const rect = canvas.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    pointerX = ratio * W;
  });

  canvas.addEventListener("mousedown", () => {
    if (gameState === "playing") {
      launchStuckBalls();
      fireLaser();
    }
  });

  function setGameMode(mode) {
    gameMode = mode;
    if (modeUnlimitedBtn) modeUnlimitedBtn.classList.toggle("active", mode === "unlimited");
    if (modeLimitedBtn) modeLimitedBtn.classList.toggle("active", mode === "limited");
    updateHud();
  }

  if (modeUnlimitedBtn) modeUnlimitedBtn.addEventListener("click", () => setGameMode("unlimited"));
  if (modeLimitedBtn) modeLimitedBtn.addEventListener("click", () => setGameMode("limited"));

  btnStart.addEventListener("click", () => {
    ensureAudio();
    if (gameState === "paused") {
      togglePause();
      return;
    }
    resetAll();
    gameState = "playing";
    btnPause.textContent = "一時停止";
    hideOverlay();
    lastTime = performance.now();
  });

  btnPause.addEventListener("click", () => {
    if (gameState === "playing" || gameState === "paused") {
      togglePause();
    }
  });

  btnMute.addEventListener("click", () => {
    muted = !muted;
    btnMute.textContent = muted ? "音: OFF" : "音: ON";
  });

  btnRestart.addEventListener("click", () => {
    ensureAudio();
    resetAll();
    gameState = "playing";
    btnPause.textContent = "一時停止";
    hideOverlay();
    lastTime = performance.now();
  });

  // Init
  initStars();
  resetAll();
  render();
  lastTime = performance.now();
  requestAnimationFrame(loop);
})();
