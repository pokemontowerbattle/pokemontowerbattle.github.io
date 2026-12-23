/*
 * 친구와 대전. 방식은 세 가지입니다.
 *   turn   번갈아 쌓기: 같은 탑에 번갈아 쌓고, 무너뜨린 사람이 집니다
 *   count  많이 쌓기: 각자 쌓고, 무너질 때까지 더 많이 쌓은 사람이 이깁니다
 *   height 높이 경주: 각자 쌓고, 목표 높이에 먼저 닿은 사람이 이깁니다. 떨어져도 계속합니다
 *
 * 기기마다 물리 계산 결과가 조금씩 달라질 수 있습니다.
 * turn 은 방을 만든 쪽(0번)만 계산하고, 들어온 쪽(1번)은 조작을 보내고 받은 자세를 그대로 그립니다.
 * count 와 height 는 각자 자기 탑을 계산해 서로에게 보여 주고, 승패는 방을 만든 쪽이 정합니다.
 */
(() => {
  const { $, sound, store } = UI;
  const { Body, Composite } = Matter;
  const FRAME_MS = 33;       // 자세를 보내는 간격
  const DELAY_MS = 100;      // 받은 자세를 이만큼 늦게 그려 통신이 들쭉날쭉해도 부드럽게 보이게 합니다
  const OVER_MS = 1300;
  const TURN_MS = 10000;     // 한 차례의 제한 시간. 지나면 그 자리에서 떨어집니다
  const GRACE_MS = 1500;     // 들어온 쪽의 조작이 통신으로 늦게 도착하는 것을 기다려 주는 시간
  const IN_KAKAO = /KAKAOTALK/i.test(navigator.userAgent);   // 대화방으로 돌아가면 이 화면이 닫힙니다
  const PUBLIC_URL = 'https://pokemontowerbattle.github.io/versus.html';

  const COUNT_IN_MS = 3000;  // 각자 쌓는 방식에서 규칙을 보여 주고 함께 시작하기까지
  const TIE_MS = 600;        // 거의 동시에 목표에 닿았을 때 친구의 기록을 기다려 비교하는 시간
  const GOAL = 5;            // 높이 경주의 목표(m)
  const MODES = {
    turn: { name: '번갈아 쌓기' },
    count: { name: '많이 쌓기', rule: '무너질 때까지 더 많이 쌓으면 이겨요' },
    height: { name: '높이 경주', rule: `${GOAL}m에 먼저 닿으면 이겨요. 떨어져도 계속해요` }
  };

  let me = 0, game = null, myX = 0, dropped = -1;
  let nextMode = 'turn', wins = [0, 0], first = 0, fresh = true, waitingToShow = false;
  let race = null, rival = null;   // 각자 쌓는 방식일 때만 씁니다
  let matches = crypto.getRandomValues(new Uint32Array(1))[0];   // 판 번호. 방을 다시 열어도 지난 판과 겹치지 않게 합니다
  let away = false, ended = false, overTimer, overAt = 0;
  let ready = [false, false];
  let timeLeft = TURN_MS, shownSecond = 0;

  const round = (n, digits) => Number(n.toFixed(digits));
  const number = (n, limit) => Number.isFinite(n) ? Math.max(-limit, Math.min(limit, n)) : 0;
  const steps = body => Math.round(body.angle / Game.ROTATE);

  function pose(target, x, r) {
    if (target.held) Body.setAngle(target.held, r * Game.ROTATE);
    target.aim(x);
  }

  /* ---------- 방을 만든 쪽: 실제 계산 ---------- */
  class HostGame extends Game {
    get turn() { return (first + this.score) % 2; }

    finish(reason, body) {
      // 차례가 넘어간 뒤 뒤늦게 무너져도 마지막으로 떨어뜨린 사람이 집니다
      this.loser = this.state === 'fall' ? this.turn : 1 - this.turn;
      wins[1 - this.loser] += 1;
      super.finish(reason, body);
    }
  }

  const pack = body => {
    const { animal, growth, morphing, origin, hidden } = body.plugin;
    const flat = [round(body.position.x, 2), round(body.position.y, 2), round(body.angle, 4), ANIMALS.indexOf(animal)];
    if (origin || hidden || growth !== 1 || morphing) flat.push(growth, morphing || 0, ANIMALS.indexOf(origin), hidden ? 1 : 0);
    return flat;
  };

  /* 지금 판 전체. 차례가 바뀔 때와 끊겼다 다시 이어질 때 보냅니다. */
  const whole = () => ({
    t: 'sync', m: race?.id, n: performance.now(), first, wins, score: game.score, state: game.state,
    held: game.held ? ANIMALS.indexOf(game.held.plugin.animal) : -1, next: ANIMALS.indexOf(game.next),
    x: game.aimX, r: game.held ? steps(game.held) : 0, rest: game.resting,
    reason: game.reason, loser: game.loser, fell: game.fell, b: game.bodies.map(pack)
  });

  let remote = null, sentAt = 0, moving = false;

  const tell = data => Net.send({ m: race?.id, n: performance.now(), ...data });

  /* 내 기기에서 계산하는 탑에 일어난 일을 보여 주고 친구에게도 알립니다. */
  function localEvent(event, data) {
    if (!game) return;   // 첫 판을 만드는 중
    if (event === 'serve') {
      remote = null;
      Net.send(whole());
      race ? raceServed() : served();
    } else if (event === 'drop') {
      tell({ t: 'drop', x: game.aimX, r: steps(data) });
      showDrop(data);
    } else if (event === 'morph') {
      tell({ t: 'morph', i: ANIMALS.indexOf(data) });
      showMorph(data);
    } else if (event === 'impact') {
      tell({ t: 'hit', v: round(data, 1) });
      sound.land(data);
    } else if (event === 'over') {
      game.fell = ANIMALS.indexOf(data.plugin.origin || data.plugin.animal);
      tell({ t: 'over', reason: game.reason, loser: game.loser, wins, fell: game.fell, x: data.position.x });
      race ? raceFell(data.position.x) : showFall(data.position.x);
    } else if (event === 'lost') {
      UI.splash(data.position.x);
      sound.play('over.wav', 0.2);
    }
  }

  /* 방을 만든 쪽에서 새 판을 시작합니다. */
  function startMatch() {
    if (nextMode !== 'turn' && document.hidden) {
      waitingToShow = true;   // 링크를 보내러 간 사이 경주가 시작되지 않게 돌아올 때까지 기다립니다
      return;
    }
    waitingToShow = false;
    first = fresh ? 0 : 1 - first;   // 판마다 먼저 하는 사람을 바꿉니다
    if (fresh) wins = [0, 0];
    fresh = false;
    if (nextMode !== 'turn') {
      const id = ++matches, seed = crypto.getRandomValues(new Uint32Array(1))[0];
      Net.send({ t: 'race', id, mode: nextMode, seed, wins });
      return startRace(id, nextMode, seed);
    }
    endRace();
    game = null;
    game = new HostGame(localEvent);
    window.game = game;   // 콘솔에서 상태를 확인할 때 씁니다
    Net.send(whole());
    served();
  }

  function hostUpdate(ms) {
    if (remote && game.state === 'aim' && game.turn === 1) {
      pose(game, game.aimX + (remote.x - game.aimX) * (1 - Math.exp(-ms / 50)), remote.r);
    }
    game.update(ms);
    stream();
  }

  /* 움직이는 동안 자세를 계속 보냅니다. */
  function stream() {
    const now = performance.now();
    const active = !game.resting && (game.state !== 'over' || now - overAt < 4000);
    if (now - sentAt < FRAME_MS && active) return;
    if (active || moving) {
      tell({ t: 'pose', rest: game.resting, b: game.bodies.map(pack) });
      sentAt = now;
    }
    moving = active;
  }

  /* ---------- 각자 쌓기 ---------- */
  /* 씨앗이 같으면 같은 순서로 나오는 난수(mulberry32) */
  function seeded(seed) {
    return () => {
      seed = seed + 0x6d2b79f5 | 0;
      let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  class RaceGame extends Game {
    random() { return race.random(); }

    get turn() { return me; }

    /* 높이 경주에서는 떨어진 포켓몬만 치우고 계속합니다. */
    finish(reason, body) {
      if (race.mode !== 'height') return super.finish(reason, body);
      Composite.remove(this.engine.world, body);
      this.bodies = this.bodies.filter(b => b !== body);
      this.morphs = this.morphs.filter(m => m.body !== body);
      this.emit('lost', body);
    }
  }

  const metres = top => Math.floor(-top / Physics.PIXELS_PER_METER * 100) / 100;

  function startRace(id, mode, seed) {
    endRace();
    nextMode = mode;
    race = {
      id, mode, random: seeded(seed), startsAt: performance.now() + COUNT_IN_MS, over: false,
      stats: [0, 1].map(() => ({ score: 0, top: 0, done: false, at: 0 }))
    };
    rival = new Replica();
    game = null;
    game = new RaceGame(localEvent);
    if (mode === 'height') game.goal = GOAL;
    window.game = game;
    Net.send(whole());
    $('scoreName').textContent = mode === 'height' ? '높이' : '쌓은 수';
    $('briefName').textContent = MODES[mode].name;
    $('briefRule').textContent = MODES[mode].rule;
    clearTimeout(overTimer);
    ready = [false, false];
    document.querySelector('main').classList.remove('over');
    panel(null);
    raceServed();
  }

  function endRace() {
    race = rival = null;
    for (const id of ['rival', 'brief']) $(id).hidden = true;
    $('rival').classList.remove('big');
    $('turn').classList.remove('wide');
    $('scoreName').textContent = '쌓은 수';
  }

  function raceServed() {
    const stat = race.stats[me];
    stat.score = game.score;
    stat.top = metres(game.towerTop);
    if (race.mode === 'height' && stat.top >= GOAL && game.resting) {   // 무너지는 중에 스친 높이는 치지 않습니다
      stat.done = true;
      stat.at = performance.now() - race.startsAt;
    }
    timeLeft = TURN_MS;
    showWins();
    $('score').textContent = race.mode === 'height' ? stat.top.toFixed(1) + 'm' : stat.score;
    UI.showNext(game.next);
    if (game.next.chance) UI.toast(`다음은 ${game.next.name}!`);
    game.aim(myX);
    report();
  }

  function raceFell(x) {
    overAt = performance.now();
    if (game.reason === 'sea') UI.splash(x);
    sound.play('over.wav', 0.45);
    race.stats[me].done = true;
    report();
  }

  function report() {
    tell({ t: 'stat', ...race.stats[me] });
    judge();
  }

  /* 승패 판정. 방을 만든 쪽만 합니다. */
  function judge(waited = false) {
    if (me !== 0 || !race || race.over) return;
    const [a, b] = race.stats;
    if (race.mode === 'count') {
      if (a.done && b.done) {
        const gap = a.score - b.score || a.top - b.top;
        return declare(gap > 0 ? 0 : gap < 0 ? 1 : -1);
      }
      if (a.done && b.score > a.score) return declare(1);
      if (b.done && a.score > b.score) return declare(0);
      return;
    }
    if (!a.done && !b.done) return;
    if (!waited && !(a.done && b.done)) {
      const { id } = race;
      setTimeout(() => { if (race?.id === id) judge(true); }, TIE_MS);
      return;
    }
    declare(!b.done || (a.done && a.at <= b.at) ? 0 : 1);
  }

  function declare(winner) {
    if (winner >= 0) wins[winner] += 1;
    race.winner = winner;
    sendResult();
    showResult();
  }

  const sendResult = () => tell({ t: 'result', winner: race.winner, wins, stats: race.stats });

  function showResult() {
    race.over = true;
    overAt = performance.now();
    const fell = game.state === 'over';
    game.state = 'over';
    game.held = null;
    $('brief').hidden = true;
    sound.play(race.winner === 1 - me ? 'over.wav' : 'record.wav', 0.45);
    showWins();
    clearTimeout(overTimer);
    overTimer = setTimeout(showOver, fell ? OVER_MS : 900);
  }

  function describeResult() {
    const mine = race.stats[me], other = race.stats[1 - me], draw = race.winner < 0;
    $('result').textContent = draw ? '비겼어요' : race.winner === me ? '이겼어요!' : '졌어요';
    if (race.mode === 'height') {
      $('overReason').textContent = race.winner === me ? `${GOAL}m에 먼저 닿았어요` : `친구가 ${GOAL}m에 먼저 닿았어요`;
      $('finalScore').textContent = mine.top.toFixed(1);
      $('finalUnit').textContent = 'm';
    } else {
      $('overReason').textContent = mine.score !== other.score ? `친구는 ${other.score}마리를 쌓았어요`
        : draw ? '마릿수와 탑 높이가 똑같아요'
        : `마릿수가 같아서 더 높은 탑이 이겼어요 (나 ${mine.top.toFixed(1)}m, 친구 ${other.top.toFixed(1)}m)`;
      $('finalScore').textContent = mine.score;
      $('finalUnit').textContent = '마리';
    }
  }

  /* 친구 탑. 내 탑이 먼저 무너지면 크게 키워 끝까지 지켜봅니다. */
  let rivalDrawnAt = 0, rivalScale = 0;
  function drawRival(now) {
    const box = $('rival'), canvas = $('rivalCanvas'), stat = race.stats[1 - me];
    if (box.hidden) box.hidden = false;
    const watching = race.stats[me].done && !race.over && now - overAt > OVER_MS;
    box.classList.toggle('big', watching);
    $('turn').classList.toggle('wide', watching);
    if (now - rivalDrawnAt < 45 || race.over) return;
    rivalDrawnAt = now;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(canvas.clientWidth * ratio), h = Math.round(canvas.clientHeight * ratio);
    if (!w || !h) return;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      rivalScale = 0;
    }
    const caption = 26 * ratio, below = 120;
    const top = Math.min(rival.towerTop - Game.DROP_GAP - 180, race.mode === 'height' ? -GOAL * Physics.PIXELS_PER_METER - 30 : 0);
    const scale = Math.min(w / 350, (h - caption) / (below - top));
    rivalScale = rivalScale ? rivalScale + (scale - rivalScale) * 0.2 : scale;
    UI.paintTower(canvas.getContext('2d'), rival.held ? [...rival.bodies, rival.held] : rival.bodies, {
      y: 0, width: w, height: h, scale: rivalScale, bottom: below + caption / rivalScale, centerX: 0, goal: race.mode === 'height' ? GOAL : 0
    });
    const text = !Net.linked ? '연결 끊김' : away ? '친구 자리 비움'
      : '친구 ' + (race.mode === 'height' ? stat.top.toFixed(1) + 'm' : stat.score + '마리' + (stat.done ? '에서 끝' : ''));
    if ($('rivalText').textContent !== text) $('rivalText').textContent = text;
  }

  function showCountIn(now) {
    const left = Math.ceil((race.startsAt - now) / 1000);
    $('brief').hidden = left <= 0 || race.over;
    if (left > 0 && $('briefCount').textContent !== String(left)) $('briefCount').textContent = left;
  }

  /* 높이 경주: 차례가 바뀐 뒤 탑이 마저 움직였으면 멈춘 높이로 고칩니다. */
  function remeasure() {
    if (race.mode !== 'height' || race.over || race.stats[me].done || !game.resting) return;
    const top = Math.min(0, ...game.bodies.map(b => b.bounds.min.y));
    if (metres(top) === race.stats[me].top && metres(top) < GOAL) return;
    const left = timeLeft;
    game.towerTop = top;
    Net.send(whole());
    raceServed();
    timeLeft = left;
  }

  function raceUpdate(ms) {
    const now = performance.now();
    game.update(ms);
    remeasure();
    stream();
    rival.update(ms);
    showCountIn(now);
    drawRival(now);
  }

  /* ---------- 친구 기기에서 계산한 탑을 받은 대로 그리기 ---------- */
  class Replica extends Game {
    reset() {
      this.bodies = [];
      this.queue = [];
      this.last = null;
      this.offset = Infinity;
      this.held = null;
      this.next = ANIMALS[0];
      this.score = this.towerTop = this.aimX = 0;
      this.state = 'wait';
      this.settled = true;
      this.paused = false;
    }

    get turn() { return (first + this.score) % 2; }

    push(message) {
      // 보낸 쪽 시계와의 차이. 가장 빨리 도착한 것을 기준으로 삼되 조금씩 따라갑니다
      this.offset = Math.min(this.offset + 0.05, performance.now() - message.n);
      this.queue.push(message);
    }

    update(ms) {
      const time = performance.now() - this.offset - DELAY_MS;
      while (this.queue.length && this.queue[0].n <= time) this.play(this.queue.shift());
      const next = this.queue[0], last = this.last;
      if (last && next?.t === 'pose' && next.b.length === last.b.length && next.n - last.n < 250) {
        const k = Math.max(0, Math.min(1, (time - last.n) / (next.n - last.n)));
        next.b.forEach((to, i) => {
          const from = last.b[i];
          if (from[3] === to[3]) this.put(i, [0, 1, 2].map(j => from[j] + (to[j] - from[j]) * k).concat(from.slice(3)));
        });
        this.settled = false;
      }
      if (this.target && this.state === 'aim' && (race || this.turn !== me)) {
        pose(this, this.aimX + (this.target.x - this.aimX) * (1 - Math.exp(-ms / 50)), this.target.r);
      }
    }

    put(i, [x, y, angle, kind, growth = 1, morphing = 0, origin, hidden]) {
      const animal = ANIMALS[kind];
      if (!animal || ![x, y, angle, growth].every(Number.isFinite)) return;
      let body = this.bodies[i];
      if (!body || body.plugin.animal !== animal || body.plugin.growth !== growth) {
        body = this.bodies[i] = Physics.createAnimal(animal, growth);
        if (hidden) body.plugin.fade = 1;   // 다시 들어온 사람에게 숨은 자리를 보여 주지 않습니다
      }
      body.plugin.origin = ANIMALS[origin];
      body.plugin.morphing = morphing;
      body.plugin.hidden = !!hidden;
      Body.setAngle(body, angle);
      Body.setPosition(body, { x, y });
    }

    putAll(message) {
      this.bodies.length = Math.min(this.bodies.length, message.b.length);
      message.b.forEach((flat, i) => this.put(i, flat));
      this.settled = message.rest;
      this.last = message;
    }

    play(m) {
      switch (m.t) {
        case 'sync':
          if (!race) [first, wins] = [m.first, m.wins];
          Object.assign(this, { score: m.score, state: m.state, reason: m.reason, loser: m.loser, fell: m.fell });
          this.putAll(m);
          this.next = ANIMALS[m.next];
          this.held = m.held < 0 ? null : Physics.createAnimal(ANIMALS[m.held]);
          this.towerTop = Math.min(0, ...this.bodies.map(b => b.bounds.min.y));
          this.target = null;
          pose(this, m.x, m.r);
          this.emit('serve');
          break;
        case 'aim':
          this.target = m;
          break;
        case 'drop':
          if (!this.held) return;
          pose(this, m.x, m.r);
          this.bodies.push(this.held);
          this.held = null;
          this.state = 'fall';
          this.last = null;
          this.emit('drop', this.bodies[this.bodies.length - 1]);
          break;
        case 'pose':
          this.putAll(m);
          break;
        case 'morph':
          this.emit('morph', ANIMALS[m.i]);
          break;
        case 'hit':
          this.emit('impact', m.v);
          break;
        case 'over':
          Object.assign(this, { state: 'over', held: null, reason: m.reason, loser: m.loser, fell: m.fell });
          if (!race) wins = m.wins;
          this.emit('over', m.x);
          break;
      }
    }
  }

  /* 번갈아 쌓기에서 들어온 쪽의 화면과 소리 */
  function guestEvent(event, data) {
    if (event === 'serve') served();
    else if (event === 'drop') showDrop(data);
    else if (event === 'morph') showMorph(data);
    else if (event === 'impact') sound.land(data);
    else if (event === 'over') showFall(data);
  }

  /* ---------- 화면 표시 ---------- */
  const PANELS = ['loading', 'lobby', 'invite', 'join', 'overPanel', 'leftPanel'];
  function panel(id) {
    for (const name of PANELS) $(name).hidden = name !== id;
    document.querySelector('main').classList.toggle('waiting', !!id && id !== 'overPanel');
  }

  function served() {
    clearTimeout(overTimer);
    $('score').textContent = game.score;
    showWins();
    if (game.state === 'over') return showOver();
    ready = [false, false];
    timeLeft = TURN_MS;
    document.querySelector('main').classList.remove('over');
    panel(null);
    UI.showNext(game.next);
    if (game.next.chance) UI.toast(`다음은 ${game.next.name}!`);
    if (game.state === 'aim' && game.turn === me) {
      dropped = -1;
      game.aim(myX);
      sendAim(true);
    }
  }

  const showWins = () => { $('wins').textContent = `${wins[me]} : ${wins[1 - me]}`; };

  function showDrop(body) {
    sound.play('drop.wav', 0.25);
    sound.play('cries/' + body.plugin.animal.cry, 0.3);
  }

  function showMorph(animal) {
    sound.play('morph.wav', 0.35);
    sound.play('cries/' + animal.cry, 0.3);
  }

  function showFall(x) {
    overAt = performance.now();
    if (game.reason === 'sea') UI.splash(x);
    sound.play(game.loser === me ? 'over.wav' : 'record.wav', 0.45);
    showWins();
    overTimer = setTimeout(showOver, OVER_MS);
  }

  function showOver() {
    if (ended) return;
    if (race) describeResult();
    else {
      $('result').textContent = game.loser !== me ? '이겼어요!' : '졌어요';
      $('overReason').textContent = UI.subject(ANIMALS[game.fell].name) +
        { sea: ' 바다에 빠졌어요', out: ' 밖으로 떨어졌어요', stuck: ' 발판 밖에 걸렸어요' }[game.reason];
      $('finalScore').textContent = game.score;
      $('finalUnit').textContent = '마리';
    }
    $('nextMode').value = nextMode;
    document.querySelector('main').classList.add('over');
    panel('overPanel');
    showReady();
  }

  const playing = () => race ? race.mode : 'turn';

  function showReady() {
    $('nextModeRow').hidden = me !== 0;   // 방식은 방을 만든 사람이 고릅니다
    $('again').disabled = ready[me];
    $('again').textContent = ready[me] ? '기다리는 중' : '한 판 더';
    $('againStatus').textContent = ready[me] ? '친구가 누르면 시작해요' : ready[1 - me] ? '친구가 한 판 더 하고 싶어해요'
      : me === 1 && nextMode !== playing() ? `다음 판은 ${MODES[nextMode].name}` : '';
  }

  /* 왼쪽 위 안내. 상태가 여러 곳에서 바뀌므로 매 프레임 다시 정하고, 달라졌을 때만 고칩니다. */
  function showTurn() {
    if (race) return showRaceTurn();
    const mine = game.turn === me;
    const text = !Net.linked ? '연결이 끊겨 다시 잇는 중이에요'
      : away ? '친구가 잠시 화면을 떠났어요'
      : game.state === 'over' ? '' : mine ? '내 차례' : '친구 차례';
    showClock(text, Net.linked && game.state === 'aim', mine);
    document.querySelector('main').classList.toggle('watching', !mine);
  }

  function showRaceTurn() {
    const { done, score } = race.stats[me], act = canAct();
    showClock(race.over ? '' : !Net.linked ? '연결이 끊겨 다시 잇는 중이에요'
      : done ? race.mode === 'count' ? `친구가 ${score + 1}마리를 쌓으면 져요` : ''
      : '남은 시간', act, act);
    document.querySelector('main').classList.toggle('watching', done || race.over);
  }

  function showClock(text, running, mine) {
    const second = running ? Math.max(0, Math.ceil(timeLeft / 1000)) : '';
    const hurry = mine && second !== '' && second <= 3;
    if ($('turnText').textContent !== text) $('turnText').textContent = text;
    if (second !== shownSecond) {
      shownSecond = second;
      $('time').textContent = second;
      if (hurry && second > 0) sound.play('select.wav', 0.35);
    }
    $('turn').classList.toggle('blank', !text);
    $('turn').classList.toggle('mine', text === '내 차례');
    $('turn').classList.toggle('hurry', hurry);
  }

  function end(title, text) {
    if (ended) return;
    ended = true;
    clearTimeout(overTimer);
    $('leftTitle').textContent = title;
    $('leftText').textContent = text;
    panel('leftPanel');
  }

  /* ---------- 내 조작 ---------- */
  const started = () => !race || (!race.over && !race.stats[me].done && performance.now() >= race.startsAt);
  const canAct = () => game && !ended && started() && Net.linked && game.state === 'aim' && game.turn === me && dropped !== game.score;

  let aimSentAt = 0, aimSent = '';
  function sendAim(now) {
    if (!canAct()) return;
    const r = steps(game.held), key = [game.score, Math.round(game.aimX), r].join();
    if (key === aimSent || (!now && performance.now() - aimSentAt < 50)) return;
    aimSent = key;
    aimSentAt = performance.now();
    Net.send({ t: 'aim', m: race?.id, n: aimSentAt, s: game.score, x: round(game.aimX, 1), r });
  }

  function aim(x) {
    myX = Math.max(-Physics.FIELD.aimLimit, Math.min(Physics.FIELD.aimLimit, x));
    if (canAct()) game.aim(myX);
  }

  function rotate(direction = 1) {
    if (!canAct()) return;
    game.rotate(direction);
    sound.play('select.wav', 0.25);
  }

  function drop() {
    if (!canAct()) return;
    if (me === 0 || race) return game.drop();
    dropped = game.score;   // 방을 만든 쪽이 떨어뜨렸다고 알려 올 때까지 들고 있습니다
    Net.send({ t: 'drop', s: game.score, x: game.aimX, r: steps(game.held) });
  }

  /* 제한 시간. 각자 자기 차례를 재고, 들어온 쪽이 응답하지 않으면 방을 만든 쪽이 대신 떨어뜨립니다. */
  function countDown(ms) {
    if (ended || !Net.linked || game.state !== 'aim' || !started()) return;
    timeLeft -= ms;
    if (timeLeft > 0) return;
    if (game.turn === me) return drop();
    if (!race && me === 0 && timeLeft <= -GRACE_MS) {
      if (remote) pose(game, remote.x, remote.r);
      game.drop();
    }
  }

  function bindInput() {
    const canvas = $('canvas');
    let pressed = null, pressedAt = 0;
    canvas.addEventListener('pointerdown', e => {
      if (e.button !== 0 || pressed !== null) return;
      aim(UI.worldX(e.clientX));
      if (!canAct()) return;   // 친구 차례에 누른 손가락을 떼면서 떨어뜨리지 않게 합니다
      pressed = e.pointerId;
      pressedAt = game.score;
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', e => {
      if (pressed === null || pressed === e.pointerId) aim(UI.worldX(e.clientX));
    });
    canvas.addEventListener('pointerup', e => {
      if (pressed !== e.pointerId) return;
      pressed = null;
      aim(UI.worldX(e.clientX));
      if (pressedAt === game.score) drop();   // 누르고 있는 사이 시간이 다 됐으면 다음 차례에 떨어뜨리지 않습니다
    });
    canvas.addEventListener('pointercancel', () => { pressed = null; });
    canvas.addEventListener('contextmenu', e => { e.preventDefault(); if (e.button === 2) rotate(); });
    let wheel = 0;
    canvas.addEventListener('wheel', e => {
      e.preventDefault();
      if (e.timeStamp - wheel < 140) return;
      wheel = e.timeStamp;
      rotate(Math.sign(e.deltaY) || 1);
    }, { passive: false });
    addEventListener('keydown', e => {
      if (e.ctrlKey || e.metaKey || e.altKey || !game) return;
      if (e.target.closest?.('button, input, select') && (e.code === 'Space' || e.code === 'Enter')) return;
      if (e.code === 'ArrowLeft') aim(myX - 10);
      else if (e.code === 'ArrowRight') aim(myX + 10);
      else if (e.code === 'KeyR' || e.code === 'ArrowUp') rotate();
      else if ((e.code === 'Space' || e.code === 'ArrowDown') && !e.repeat) drop();
      else return;
      e.preventDefault();
    });
  }

  /* ---------- 연결 ---------- */
  function forget(replica) {
    replica.queue = [];
    replica.offset = Infinity;
    replica.last = null;
  }

  /* 각자 쌓기에서 잠깐 끊겼다 이어졌을 때: 내 탑은 그대로 두고 서로의 상태만 다시 보냅니다. */
  function resume() {
    forget(rival);
    Net.send(whole());
    tell({ t: 'stat', ...race.stats[me] });
    if (me === 0 && race.over) sendResult();
    if (ready[me]) Net.send({ t: 'again' });
    panel(race.over ? 'overPanel' : null);
  }

  function raceMessage(m) {
    if (m.t === 'result' && me === 1) {
      if (race.over) return;
      race.winner = m.winner;
      race.stats = m.stats;
      wins = m.wins;
      return showResult();
    }
    if (m.t !== 'stat') return Number.isFinite(m.n) && rival.push(m);
    const before = race.stats[1 - me];
    race.stats[1 - me] = { score: number(m.score, 1e4), top: number(m.top, 1e4), done: !!m.done, at: number(m.at, 1e9) };
    if (race.mode === 'count' && m.done && !before.done && !race.stats[me].done && race.stats[me].score <= m.score) {
      UI.toast(`친구 탑이 무너졌어요! ${m.score + 1}마리면 이겨요`);
    }
    judge();
  }

  const handlers = {
    ready(room) {
      if (game) return;
      const base = location.protocol === 'file:' ? PUBLIC_URL : location.origin + location.pathname;
      $('code').textContent = room;
      $('link').value = `${base}?room=${room}`;
      $('send').hidden = !navigator.share;
      $('inviteStatus').textContent = IN_KAKAO
        ? '링크를 복사해 카톡방에 보낸 뒤, 보낸 링크를 직접 눌러 주세요. 이 방으로 돌아와요.'
        : '친구가 코드를 입력하거나 링크를 열면 바로 시작해요. 이 화면을 닫지 마세요.';
      panel('invite');
    },
    open(back) {
      away = false;
      ended = false;
      if (me === 0) {
        if (!back) fresh = true;
        if ((fresh ? nextMode : playing()) !== 'turn') return;   // 들어온 쪽이 'here' 로 자기 상태를 알려 오면 정합니다
        if (fresh || !game) return startMatch();
        Net.send(whole());
        if (ready[0]) Net.send({ t: 'again' });
        remote = null;
        served();
      } else {
        dropped = -1;
        ready = [false, false];
        if (!game) $('joinStatus').textContent = '친구가 게임 화면으로 돌아오면 시작해요.';
        if (game && !race) forget(game);   // 끊긴 사이의 내용은 버리고, 방을 만든 쪽이 보내는 전체 상태부터 다시 그립니다
        Net.send({ t: 'here', id: race?.id });
        if (race) resume();
      }
      if (document.hidden) Net.send({ t: 'away', on: true });
    },
    lost() { away = false; },
    data(m) {
      if (m.t === 'bye') return m.closed
        ? end('친구 화면이 닫혔어요', '친구가 같은 링크로 돌아오면 바로 시작해요. 이 화면을 켜 두세요.')
        : end('친구가 나갔어요', '다시 하려면 새 초대 코드를 만들어 주세요.');
      if (m.t === 'away') { away = !!m.on; return; }
      if (m.t === 'again') {
        ready[1 - me] = true;
        if (!$('overPanel').hidden) showReady();
        return tryAgain();
      }
      if (m.t === 'mode' && me === 1 && MODES[m.mode]) {
        nextMode = m.mode;
        return showReady();
      }
      if (m.t === 'here' && me === 0) {
        if ((fresh ? nextMode : playing()) === 'turn') return;
        return !fresh && race && m.id === race.id ? resume() : startMatch();
      }
      if (m.t === 'race' && me === 1 && MODES[m.mode]?.rule) {
        wins = m.wins;
        return startRace(m.id, m.mode, m.seed);
      }
      if (race && m.m === race.id) return raceMessage(m);
      if (m.m !== undefined) return;   // 지난 판의 내용
      if (me === 1) {
        if (race || !game) {
          if (m.t !== 'sync') return;
          endRace();
          nextMode = 'turn';
          game = window.game = new Replica(guestEvent);
        }
        return game.push(m);
      }
      if (race || !game) return;
      if (game.state !== 'aim' || game.turn !== 1 || m.s !== game.score) return;
      const x = number(m.x, Physics.FIELD.aimLimit), r = Math.round(number(m.r, 1e6));
      if (m.t === 'aim') remote = { x, r };
      if (m.t === 'drop') {
        pose(game, x, r);
        game.drop();
      }
    },
    trouble(kind) {
      const text = {
        server: '연결 서비스에 닿지 않아요. 인터넷을 확인해 주세요. 계속 다시 시도하고 있어요.',
        absent: '아직 방이 열려 있지 않아요. 코드가 맞는지, 친구가 게임 화면을 켜 두었는지 확인해 주세요. 열리면 바로 들어가요.',
        unreachable: '두 기기가 연결되지 않아요. 친구가 게임 화면을 켜 두었는지 확인하고, 그래도 안 되면 와이파이와 모바일 데이터를 바꿔 보세요. 계속 다시 시도하고 있어요.',
        returning: '만들어 둔 방을 다시 여는 중이에요. 최대 1분쯤 걸려요.',
        full: '이미 두 명이 대전 중인 방이에요.',
        version: '게임이 새로 바뀌었어요. 두 사람 모두 화면을 새로고침해 주세요.',
        browser: '이 브라우저에서는 대전을 할 수 없어요. 크롬이나 사파리로 열어 주세요.'
      }[kind];
      for (const id of ['lobbyStatus', 'inviteStatus', 'joinStatus']) $(id).textContent = text;
    }
  };

  function tryAgain() {
    if (me === 0 && ready[0] && ready[1] && game.state === 'over') startMatch();
  }

  /* 만들어 둔 방을 같은 초대 코드로 다시 엽니다. */
  function comeBack(mine) {
    if (MODES[mine.mode]) nextMode = mine.mode;
    $('joinStatus').textContent = '만들어 둔 방을 다시 여는 중이에요.';
    panel('join');
    Net.host(handlers, nextMode, mine);
  }

  function bindButtons() {
    const click = (id, action) => $(id).addEventListener('click', e => { e.currentTarget.blur(); action(); });
    click('create', () => {
      nextMode = document.querySelector('[name=mode]:checked').value;
      $('create').disabled = true;
      $('create').textContent = '방을 여는 중';
      Net.host(handlers, nextMode);
    });
    click('back', async () => {
      const mine = await Net.saved();
      if (mine) comeBack(mine);
      else {
        $('back').hidden = true;
        $('lobbyStatus').textContent = '이미 열려 있거나 오래된 방이에요. 새 초대 코드를 만들어 주세요.';
      }
    });
    click('copy', async () => {
      try {
        await navigator.clipboard.writeText($('link').value);
        $('inviteStatus').textContent = IN_KAKAO
          ? '복사했어요. 카톡방에 붙여넣어 보낸 뒤, 보낸 링크를 직접 눌러 이 방으로 돌아와 주세요.'
          : '복사했어요. 친구에게 붙여넣어 보내고 이 화면으로 돌아와 주세요.';
      } catch {
        $('link').select();
        $('inviteStatus').textContent = '복사하지 못했어요. 위 주소를 길게 눌러 복사해 주세요.';
      }
    });
    click('send', async () => {
      try {
        await navigator.share({ title: '쌓아라! 포켓몬 타워! 친구와 대전', url: $('link').value });
        $('inviteStatus').textContent = '친구가 들어오면 바로 시작해요. 이 화면을 켜 두세요.';
      } catch (error) {
        if (error.name !== 'AbortError') $('inviteStatus').textContent = '공유 창을 열지 못했어요. 링크를 복사해 보내 주세요.';
      }
    });
    $('nextMode').addEventListener('change', e => {
      nextMode = e.target.value;
      e.target.blur();
      Net.setMode(nextMode);
      Net.send({ t: 'mode', mode: nextMode });
    });
    click('rotate', () => rotate());
    click('again', () => {
      ready[me] = true;
      Net.send({ t: 'again' });
      showReady();
      tryAgain();
    });
    $('codeForm').addEventListener('submit', e => {
      e.preventDefault();
      const code = $('codeInput').value.replace(/\D/g, '');
      if (code.length === 6) location.href = `versus.html?room=${code}`;
      else $('lobbyStatus').textContent = '숫자 6자리를 입력해 주세요.';
    });
    for (const [id, page] of [['leave', 'index.html'], ['home', 'index.html'], ['ownRoom', 'versus.html'], ['newRoom', 'versus.html']]) {
      click(id, () => { Net.leave(); setTimeout(() => { location.href = page; }, 350); });
    }
    click('mute', () => {
      sound.muted = !sound.muted;
      store.set('muted', sound.muted ? '1' : '0');
      showMute();
    });
    document.addEventListener('visibilitychange', () => {
      Net.send({ t: 'away', on: document.hidden });
      if (!document.hidden && waitingToShow && Net.linked) startMatch();
    });
    addEventListener('pagehide', () => Net.send({ t: 'bye', closed: true }));
    addEventListener('pageshow', e => { if (e.persisted) location.reload(); });
  }

  function showMute() {
    $('mute').textContent = sound.muted ? '소리 끔' : '소리 켬';
    $('mute').setAttribute('aria-pressed', sound.muted);
  }

  async function start() {
    bindButtons();
    showMute();
    try {
      await UI.loadSprites(p => { $('loadingText').textContent = `포켓몬을 불러오는 중 ${Math.round(p * 100)}%`; });
    } catch (error) {
      $('loadingText').textContent = `이미지를 불러오지 못했습니다: assets/animals/${error.message}`;
      return;
    }
    UI.resize();
    new ResizeObserver(UI.resize).observe($('canvas'));
    bindInput();
    ['drop', 'over', 'record', 'select', 'morph'].forEach(name => sound.prepare(name + '.wav'));
    sound.prepare('land.wav', 4);

    const room = new URLSearchParams(location.search).get('room');
    const mine = await Net.saved();
    if (mine && mine.room === room) comeBack(mine);   // 자기가 보낸 링크를 눌러 돌아온 경우
    else if (room && /^[a-z0-9]{4,20}$/.test(room)) {
      me = 1;
      $('joinStatus').textContent = '친구의 방을 찾고 있어요.';
      panel('join');
      Net.join(room, handlers);
    } else {
      $('back').hidden = !mine;
      panel('lobby');
    }

    // 상대를 기다리는 동안 보여 줄 빈 섬
    const empty = { state: 'aim', bodies: [], held: null, towerTop: 0, resting: true, paused: false };
    let last = performance.now();
    requestAnimationFrame(function frame(now) {
      const passed = Math.max(0, now - last), ms = Math.min(100, passed);
      last = now;
      if (game && game.state !== 'wait') {
        countDown(race ? passed : ms);   // 각자 쌓을 때는 화면을 떠나 시간을 벌 수 없게 합니다
        if (!ended) sendAim();
        if (race) raceUpdate(ms);
        else if (me === 0) hostUpdate(ms);
        showTurn();
      }
      if (me === 1 && !race) game?.update(ms);
      UI.render(game && game.state !== 'wait' ? game : empty, ms);
      requestAnimationFrame(frame);
    });
  }

  start();
})();
