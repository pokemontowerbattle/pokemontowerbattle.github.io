/* 캔버스 렌더링, 소리, DOM 표시 */
window.UI = (() => {
  const $ = id => document.getElementById(id);
  const F = Physics.FIELD;

  /* ---------- 저장 ---------- */
  const store = {
    get(key) { try { return localStorage.getItem('pokemonTower.' + key); } catch { return null; } },
    set(key, value) { try { localStorage.setItem('pokemonTower.' + key, value); } catch { /* 저장 불가 환경 */ } }
  };

  /* ---------- 소리 ---------- */
  const sound = {
    muted: store.get('muted') === '1',
    pool: {},
    lastLand: 0,
    /* 재생할 때마다 새로 만들지 않도록 파일마다 플레이어를 몇 개만 두고 돌려 씁니다. */
    prepare(file, copies = 1) {
      return this.pool[file] ||= {
        turn: 0,
        players: Array.from({ length: copies }, () => {
          const audio = new Audio('assets/sounds/' + file);
          audio.preload = 'auto';
          return audio;
        })
      };
    },
    play(file, volume = 0.5) {
      if (this.muted) return;
      const { players, turn } = this.prepare(file);
      this.pool[file].turn = (turn + 1) % players.length;
      const audio = players[turn];
      audio.volume = volume;
      audio.currentTime = 0;
      audio.play().catch(() => { /* 첫 조작 전에는 브라우저가 재생을 막습니다 */ });
    },
    land(speed) {
      const now = performance.now();
      if (now - this.lastLand < 90) return;
      this.lastLand = now;
      this.play('land.wav', Math.min(0.5, speed * 0.05));
    }
  };

  /* ---------- 이미지 ---------- */
  const sprites = {};
  const PIXEL = 4;   // 첫 프레임을 정수배로 키워 두면 회전해도 도트가 선명합니다

  const background = {};
  const loadBackground = () => Promise.all(Object.entries(BACKGROUND).map(([name, src]) => {
    background[name] = new Image();
    background[name].src = src;
    return background[name].decode();
  }));

  function loadSprites(onProgress) {
    let done = 0;
    return Promise.all([loadBackground(), ...ANIMALS.map(animal => new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const [x0, y0, x1, y1] = COLLIDERS[animal.id].box;
        const c = document.createElement('canvas');
        c.width = (x1 - x0) * PIXEL;
        c.height = (y1 - y0) * PIXEL;
        const g = c.getContext('2d');
        g.imageSmoothingEnabled = false;
        g.drawImage(img, x0, y0, x1 - x0, y1 - y0, 0, 0, c.width, c.height);
        sprites[animal.id] = c;
        onProgress(++done / ANIMALS.length);
        resolve();
      };
      img.onerror = () => reject(new Error(animal.file));
      img.src = SPRITES[animal.id];
    }))]);
  }

  /* ---------- 카메라 ---------- */
  const canvas = $('canvas'), screen = canvas.getContext('2d', { alpha: false });
  // 하늘, 섬, 멈춘 포켓몬은 이 층에 한 번만 그려 두고 카메라가 움직일 때만 다시 그립니다
  const layer = document.createElement('canvas'), layerCtx = layer.getContext('2d', { alpha: false });
  let ctx = screen, layerKey = '';
  const VIEW_W = 590, VIEW_H = 640, GROUND = 0.8;
  const cam = { scale: 1, bottom: 0, ready: false };   // bottom: 화면 아래 끝의 월드 y
  let cssW = 0, cssH = 0;

  // 해상도: 아주 큰 화면은 총 픽셀 수를 제한하고, 그래도 느리면 단계적으로 낮춥니다
  const MAX_PIXELS = 2.2e6;
  let quality = 1, slowFrames = 0, frames = 0;

  function resize() {
    const r = canvas.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 2);
    cssW = r.width;
    cssH = r.height;
    const ratio = Math.min(dpr, Math.sqrt(MAX_PIXELS / Math.max(1, cssW * cssH))) * quality;
    canvas.width = layer.width = Math.max(1, Math.round(cssW * ratio));
    canvas.height = layer.height = Math.max(1, Math.round(cssH * ratio));
    cam.ready = false;
    layerKey = '';
    scaled = {};
  }

  function watchSpeed(ms) {
    frames++;
    if (ms > 24) slowFrames++;
    if (frames < 40) return;
    if (slowFrames > 20 && quality > 0.5) {
      quality -= 0.25;
      resize();
    }
    frames = slowFrames = 0;
  }

  const baseScale = () => Math.min(cssW / VIEW_W, cssH / VIEW_H);

  function moveCamera(game, ms) {
    let scale = baseScale();
    let bottom = cssH * (1 - GROUND) / scale;
    if (game.state === 'over') {
      // 탑 전체가 보이도록 물러납니다
      scale = Math.min(scale, cssH / (-game.towerTop + 330));
      bottom = Math.max(150, cssH * (1 - GROUND) / scale);
    } else {
      const held = game.held ? game.held.bounds.max.y - game.held.bounds.min.y : 0;
      const headroom = Math.max(215, held + 30);
      bottom = Math.min(bottom, game.towerTop - Game.DROP_GAP - headroom + cssH / scale);
    }
    const k = cam.ready ? 1 - Math.exp(-ms / 260) : 1;
    const ease = (from, to, snap) => Math.abs(to - from) < snap ? to : from + (to - from) * k;
    cam.scale = ease(cam.scale, scale, 0.0005);
    cam.bottom = ease(cam.bottom, bottom, 0.3);
    cam.ready = true;
  }

  const worldX = clientX => (clientX - canvas.getBoundingClientRect().left - cssW / 2) / cam.scale;

  /* ---------- 배경 ---------- */
  const SKY = [   // 높이별 하늘색 [높이, 위, 아래]
    [0, [66, 170, 240], [190, 236, 255]],
    [1100, [72, 104, 200], [255, 190, 150]],
    [2200, [16, 20, 62], [70, 60, 130]]
  ];
  const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
  const rgb = c => `rgb(${c})`;
  const CLOUDS = Array.from({ length: 26 }, (_, i) => ({
    x: ((i * 397) % 1900) - 950, y: -170 - i * 92, w: 5 + (i * 7) % 6
  }));
  const STARS = Array.from({ length: 160 }, (_, i) => ({ x: ((i * 733) % 2000) - 1000, y: -1500 - ((i * 1187) % 3600) }));

  function drawSky(top, bottom, left, right) {
    const altitude = Math.max(0, -(top + bottom) / 2 - 200);
    let i = 0;
    while (i < SKY.length - 2 && altitude > SKY[i + 1][0]) i++;
    const t = Math.min(1, Math.max(0, (altitude - SKY[i][0]) / (SKY[i + 1][0] - SKY[i][0])));
    const g = ctx.createLinearGradient(0, top, 0, bottom);
    g.addColorStop(0, rgb(mix(SKY[i][1], SKY[i + 1][1], t)));
    g.addColorStop(1, rgb(mix(SKY[i][2], SKY[i + 1][2], t)));
    ctx.fillStyle = g;
    ctx.fillRect(left, top, right - left, bottom - top);

    ctx.fillStyle = '#fff';
    for (const s of STARS) if (s.y > top && s.y < bottom) ctx.fillRect(s.x, s.y, 4, 4);
    ctx.fillStyle = 'rgba(255,255,255,.72)';
    for (const { x, y, w } of CLOUDS) {
      if (y < top - 60 || y > bottom + 60) continue;
      ctx.fillRect(x, y, w * 16, 16);
      ctx.fillRect(x + 16, y - 16, (w - 3) * 16, 16);
      ctx.fillRect(x + 32, y - 32, (w >> 1) * 8, 16);
    }
  }

  function drawIsland() {
    const { island } = background;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(island, -F.platformHalf, 0, island.width * 2, island.height * 2);
    ctx.restore();
  }

  function drawWalls() {
    for (const side of [-1, 1]) {
      const a = side * F.wallInner, b = side * (F.wallInner + F.wallWidth);
      ctx.fillStyle = '#c98f55';
      ctx.beginPath();
      ctx.moveTo(a, F.wallTop); ctx.lineTo(b, F.wallTop + 26); ctx.lineTo(b, 420); ctx.lineTo(a, 420);
      ctx.fill();
      ctx.fillStyle = '#e3352f';
      ctx.fillRect(Math.min(a, b), F.wallTop + 40, F.wallWidth, 14);
      ctx.fillStyle = '#fffdf5';
      ctx.fillRect(Math.min(a, b), F.wallTop + 54, F.wallWidth, 14);
    }
  }

  const WATER_FRAMES = 32;
  const waterTile = document.createElement('canvas'), waterCtx = waterTile.getContext('2d');
  waterTile.width = waterTile.height = 32;

  /* 물 타일의 한 장면을 2배 크기로 이어 붙여 칠합니다. 무늬로 칠해야 반투명 타일 사이에 줄이 생기지 않습니다. */
  function fillWater(image, frame, x, y, w, h) {
    waterCtx.clearRect(0, 0, 32, 32);
    waterCtx.drawImage(image, frame * 32, 0, 32, 32, 0, 0, 32, 32);
    ctx.save();
    ctx.translate(0, y);
    ctx.scale(2, 2);
    ctx.fillStyle = ctx.createPattern(waterTile, 'repeat');
    ctx.fillRect(x / 2, 0, w / 2, h / 2);
    ctx.restore();
  }

  function drawSea(left, right, bottom, time) {
    if (bottom < F.seaY) return;
    const frame = Math.floor(time / 130) % WATER_FRAMES, width = right - left;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.globalAlpha = 0.86;   // 빠진 포켓몬이 비쳐 보이게 합니다
    fillWater(background.sea, frame, left, F.seaY, width, bottom - F.seaY);
    ctx.globalAlpha = 1;
    const depth = ctx.createLinearGradient(0, F.seaY, 0, F.seaY + 260);
    depth.addColorStop(0, 'rgba(4,30,90,0)');
    depth.addColorStop(1, 'rgba(4,30,90,.6)');
    ctx.fillStyle = depth;
    ctx.fillRect(left, F.seaY, width, bottom - F.seaY);
    fillWater(background.foam, frame, left, F.seaY - 8, width, 64);   // 물결 꼭대기: 이 선 아래가 패배 영역
    ctx.restore();
  }

  /* ---------- 포켓몬 ---------- */
  let scaled = {};   // 화면에 찍히는 크기로 미리 줄여 둔 그림. 매 프레임 큰 그림을 줄이지 않게 합니다

  const silhouettes = {};
  /* 변신 중에 겹쳐 그리는 메타몽 색 그림자 */
  function silhouette(id) {
    if (silhouettes[id]) return silhouettes[id];
    const c = document.createElement('canvas');
    c.width = sprites[id].width;
    c.height = sprites[id].height;
    const g = c.getContext('2d');
    g.drawImage(sprites[id], 0, 0);
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = '#c58be8';
    g.fillRect(0, 0, c.width, c.height);
    return silhouettes[id] = c;
  }

  function fitted(animal, w, h) {
    if (scaled[animal.id]) return scaled[animal.id];
    const pixel = canvas.width / cssW * baseScale();
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * pixel));
    c.height = Math.max(1, Math.round(h * pixel));
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(sprites[animal.id], 0, 0, c.width, c.height);
    return scaled[animal.id] = c;
  }

  function drawAnimal(body, image) {
    const { animal, scale, offset, growth, morphing, fade = 0 } = body.plugin, source = sprites[animal.id];
    const w = source.width / PIXEL * scale, h = source.height / PIXEL * scale;
    const sprite = image || fitted(animal, w / growth, h / growth);
    ctx.save();
    ctx.translate(body.position.x, body.position.y);
    ctx.rotate(body.angle);
    ctx.globalAlpha = 1 - fade;
    ctx.drawImage(sprite, offset.x - w / 2, offset.y - h / 2, w, h);
    if (morphing > 0) {
      ctx.globalAlpha = morphing;
      ctx.drawImage(silhouette(animal.id), offset.x - w / 2, offset.y - h / 2, w, h);
    }
    ctx.restore();
  }

  function drawGuide(game) {
    const { min, max } = game.held.bounds;
    ctx.fillStyle = 'rgba(29,43,79,.08)';
    ctx.fillRect(min.x, max.y, max.x - min.x, F.seaY - max.y);
    ctx.fillStyle = 'rgba(255,255,255,.85)';
    const x = (min.x + max.x) / 2;
    for (let y = max.y + 10; y < -4; y += 20) ctx.fillRect(x - 2, y, 4, 10);
  }

  /* 높이 경주의 결승선. goal 은 m 단위입니다 */
  function drawGoal(goal, left, right) {
    const y = -goal * Physics.PIXELS_PER_METER;
    for (let x = Math.floor(left / 24) * 24, i = Math.round(x / 24); x < right; x += 24, i++) {
      ctx.fillStyle = i % 2 ? '#e3352f' : '#fffdf5';
      ctx.fillRect(x, y - 5, 24, 10);
    }
  }

  /* ---------- 물보라 ---------- */
  let drops = [];
  function splash(x) {
    for (let i = 0; i < 26; i++) {
      drops.push({ x: x + (Math.random() - 0.5) * 60, y: F.seaY, vx: (Math.random() - 0.5) * 0.35, vy: -0.25 - Math.random() * 0.45 });
    }
  }
  function drawDrops(ms) {
    ctx.fillStyle = '#eafaff';
    drops = drops.filter(d => d.y < F.seaY + 10);
    for (const d of drops) {
      d.vy += 0.0011 * ms;
      d.x += d.vx * ms;
      d.y += d.vy * ms;
      ctx.fillRect(d.x - 4, d.y - 4, 8, 8);
    }
  }

  /* 배경 층에 그려 둔 자세에서 눈에 띄게 움직였는지 */
  function moved(body) {
    const p = body.plugin.baked;
    return Math.abs(p.x - body.position.x) > 0.25 || Math.abs(p.y - body.position.y) > 0.25 || Math.abs(p.angle - body.angle) > 0.004;
  }

  /* 안착해서 투명해지는 포켓몬을 서서히 지웁니다. */
  const VANISH_MS = 500;
  function vanish(bodies, ms) {
    for (const { plugin } of bodies) if (plugin.hidden) plugin.fade = Math.min(1, (plugin.fade || 0) + ms / VANISH_MS);
  }

  let clock = 0, bakedBodies = [];
  function render(game, ms) {
    watchSpeed(ms);
    moveCamera(game, ms);
    if (!game.paused) clock += ms;
    const pixel = canvas.width / cssW * cam.scale;
    const bottom = cam.bottom, top = bottom - cssH / cam.scale;
    const right = cssW / 2 / cam.scale, left = -right;
    const view = g => {
      ctx = g;
      ctx.setTransform(pixel, 0, 0, pixel, canvas.width / 2, -top * pixel);
    };

    // 탑이 멈추면 전부 배경 층으로 옮기고, 다시 움직인 포켓몬만 층에서 꺼내 매 프레임 그립니다
    // 투명해지는 중인 포켓몬은 다 사라질 때까지 매 프레임 그립니다
    vanish(game.bodies, game.paused ? 0 : ms);
    const solid = game.bodies.filter(b => !b.plugin.hidden);
    const baked = game.resting ? solid : bakedBodies.filter(b => solid.includes(b) && !moved(b));
    const key = [cam.scale, top].join();
    if (key !== layerKey || baked.length !== bakedBodies.length || (game.resting && baked.some(b => !bakedBodies.includes(b) || !b.plugin.baked || moved(b)))) {
      layerKey = key;
      view(layerCtx);
      drawSky(top, bottom, left, right);
      drawWalls();
      drawIsland();
      for (const body of baked) {
        drawAnimal(body);
        body.plugin.baked = { x: body.position.x, y: body.position.y, angle: body.angle };
      }
    }
    bakedBodies = baked.slice();

    screen.setTransform(1, 0, 0, 1, 0, 0);
    screen.drawImage(layer, 0, 0);
    view(screen);
    if (game.goal) drawGoal(game.goal, left, right);
    for (const body of game.bodies) if (!baked.includes(body) && !(body.plugin.fade >= 1)) drawAnimal(body);
    if (game.held) {
      drawGuide(game);
      drawAnimal(game.held);
    }
    drawDrops(game.paused ? 0 : ms);
    drawSea(left, right, bottom, clock);
  }

  /* 다른 캔버스에 탑 전체를 그립니다. frame: 그릴 영역(px)과 화면에 담을 월드 범위 */
  function paintTower(g, bodies, { y, width, height, scale, bottom, centerX, goal }) {
    const top = bottom - height / scale, left = centerX - width / 2 / scale, right = centerX + width / 2 / scale;
    const previous = ctx;
    ctx = g;
    g.save();
    g.beginPath();
    g.rect(0, y, width, height);
    g.clip();
    g.setTransform(scale, 0, 0, scale, -left * scale, y - top * scale);
    g.imageSmoothingQuality = 'high';
    drawSky(top, bottom, left, right);
    drawWalls();
    drawIsland();
    if (goal) drawGoal(goal, left, right);
    for (const body of bodies) if (!body.plugin.hidden) drawAnimal(body, sprites[body.plugin.animal.id]);
    drawSea(left, right, bottom, 0);
    g.restore();
    ctx = previous;
  }

  /* ---------- DOM ---------- */
  function showNext(animal) {
    const c = $('next'), g = c.getContext('2d'), s = sprites[animal.id];
    const k = (c.width - 8) / Math.max(s.width, s.height);
    g.clearRect(0, 0, c.width, c.height);
    $('nextName').textContent = animal.name;
    $('nextHeight').textContent = animal.height + 'm' + (animal.drawHeight ? ' (축소)' : '');
    g.drawImage(s, (c.width - s.width * k) / 2, (c.height - s.height * k) / 2, s.width * k, s.height * k);
  }

  function showScore(score, best) {
    $('score').textContent = score;
    $('best').textContent = best;
  }

  let toastTimer;
  function toast(text) {
    $('toast').textContent = text;
    $('toast').classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $('toast').classList.remove('show'), 1600);
  }

  function showOver(game, name) {
    $('overReason').textContent = name + { sea: ' 바다에 빠졌어요', out: ' 밖으로 떨어졌어요', stuck: ' 발판 밖에 걸렸어요' }[game.reason];
    $('finalScore').textContent = game.score;
    $('finalBest').textContent = game.record ? '최고 기록 갱신!' : `최고 기록 ${game.best}마리`;
    $('finalBest').classList.toggle('record', game.record);
    document.querySelector('main').classList.add('over');
    $('overPanel').hidden = false;
    $('restart').focus({ preventScroll: true });
  }

  /* 받침에 맞는 주격 조사를 붙입니다. */
  function subject(name) {
    const code = name.charCodeAt(name.length - 1) - 0xac00;
    return name + (code >= 0 && code < 11172 && code % 28 ? '이' : '가');
  }

  return { $, store, sound, loadSprites, resize, worldX, render, paintTower, splash, showNext, showScore, toast, showOver, subject };
})();
