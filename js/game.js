/* 게임 규칙: 조준 → 낙하 → 안정 → 다음 포켓몬. 화면과 소리는 이벤트로만 알립니다. */
window.Game = class Game {
  static DROP_GAP = 150;        // 탑 꼭대기와 잡고 있는 포켓몬 사이 거리
  static STILL_MS = 350;        // 이만큼 멈춰 있으면 성공
  static MAX_WAIT_MS = 3000;    // 계속 흔들려도 이 시간을 버티면 성공
  static STUCK_MS = 8000;       // 발판 아래에 걸린 채 이 시간이 지나면 패배
  static MORPH_TICKS = 30;      // 변신해서 다 커지기까지의 계산 횟수(0.25초)
  static ROTATE = Math.PI / 4;

  constructor(emit = () => {}, best = 0) {
    this.emit = emit;
    this.best = best;
    this.reset();
  }

  reset() {
    this.snapshot = [];   // 마지막으로 성공한 탑의 자세. 공유 이미지에 씁니다
    this.engine = Physics.createWorld(speed => this.emit('impact', speed), (a, b) => this.touch(a, b));
    this.morphs = [];
    this.bodies = [];
    this.score = 0;
    this.record = false;
    this.paused = false;
    this.reason = null;
    this.towerTop = 0;
    this.aimX = 0;
    this.accumulator = 0;
    this.settled = true;
    this.next = this.secret = null;
    this.draw();
    this.serve();
    this.emit('reset');
  }

  /* 등장 순서를 정하는 난수. 대전에서는 두 사람이 같은 순서를 쓰도록 바꿔 끼웁니다. */
  random() {
    return Math.random();
  }

  /* 다음 포켓몬을 정합니다. 정체를 숨기는 포켓몬이면 next 는 흉내 낼 모습, secret 은 정체입니다. */
  draw() {
    const shown = this.next, animal = this.pick(this.secret || shown, shown);
    this.secret = animal.disguise ? animal : null;
    this.next = this.secret ? this.pickDisguise(shown) : animal;
  }

  /* 특별한 동작이 없는 보통 포켓몬 가운데 고릅니다. 같은 모습이 잇따라 나오면 들통나므로 직전 모습은 뺍니다. */
  pickDisguise(shown) {
    const looks = ANIMALS.filter(a => !a.chance && !a.morph && !a.vanish && !a.disguise && a !== shown);
    return looks[Math.floor(this.random() * looks.length)];
  }

  /* previous 에 적은 포켓몬은 잇따라 나오지 않게 뺍니다. */
  pick(...previous) {
    let roll = this.random();
    for (const rare of ANIMALS) {
      if (!rare.chance || previous.includes(rare)) continue;
      if (roll < rare.chance) return rare;
      roll -= rare.chance;
    }
    const common = ANIMALS.filter(animal => !animal.chance && !previous.includes(animal));
    return common[Math.floor(this.random() * common.length)];
  }

  /* 다음 포켓몬을 손에 올립니다. */
  serve() {
    for (const { plugin } of this.bodies) if (plugin.animal.vanish) plugin.hidden = true;
    this.held = Physics.createAnimal(this.next);
    this.held.plugin.secret = this.secret;
    this.draw();
    this.towerTop = Math.min(0, ...this.bodies.map(b => b.bounds.min.y));
    this.snapshot = this.bodies.map(({ position, angle, bounds, plugin }) => ({
      position: { ...position }, angle, plugin, bounds: { min: { ...bounds.min }, max: { ...bounds.max } }
    }));
    this.state = 'aim';
    this.aim(this.aimX);
    this.emit('serve');
  }

  aim(x) {
    this.aimX = Math.max(-Physics.FIELD.aimLimit, Math.min(Physics.FIELD.aimLimit, x));
    if (this.state !== 'aim' || this.paused) return;
    const half = (this.held.bounds.max.x - this.held.bounds.min.x) / 2;
    const limit = Physics.FIELD.aimLimit - half;
    Physics.place(this.held, Math.max(-limit, Math.min(limit, this.aimX)), this.towerTop - Game.DROP_GAP);
  }

  rotate(direction = 1) {
    if (this.state !== 'aim' || this.paused) return;
    Physics.rotate(this.held, direction * Game.ROTATE);
    this.aim(this.aimX);
    this.emit('rotate');
  }

  drop() {
    if (this.state !== 'aim' || this.paused) return;
    Physics.release(this.engine, this.held);
    this.bodies.push(this.held);
    this.falling = this.held;
    this.held = null;
    this.state = 'fall';
    this.waited = this.still = 0;
    this.emit('drop', this.falling);
  }

  /* 아직 변신하지 않은 메타몽이 다른 포켓몬에 닿으면 변신을 시작합니다. */
  touch(a, b) {
    for (const [body, other] of [[a, b], [b, a]]) {
      const from = body.plugin.animal, to = other.plugin.animal;
      if (!from.morph || to.morph || this.morphs.some(m => m.body === body)) continue;
      this.morph(body, to, from);
    }
  }

  /* origin: 변신한 뒤에도 원래 이름으로 부를 포켓몬(메타몽) */
  morph(body, to, origin) {
    const size = animal => animal.drawHeight || animal.height;
    this.morphs.push({ body, to, origin, start: Math.min(1, size(body.plugin.animal) / size(to)), tick: 0 });
    this.emit('morph', to);
  }

  /* 갑자기 커지면 탑이 튕겨 나가므로 짧은 시간에 걸쳐 키웁니다. */
  grow() {
    for (const m of this.morphs) {
      m.tick += 1;
      const growth = m.start + (1 - m.start) * m.tick / Game.MORPH_TICKS;
      const next = Physics.reshape(this.engine, m.body, m.to, m.tick >= Game.MORPH_TICKS ? 1 : growth);
      next.plugin.origin = m.origin;
      next.plugin.morphing = 1 - m.tick / Game.MORPH_TICKS;
      this.bodies[this.bodies.indexOf(m.body)] = next;
      if (this.falling === m.body) this.falling = next;
      m.body = next;
    }
    this.morphs = this.morphs.filter(m => m.tick < Game.MORPH_TICKS);
  }

  setPaused(paused) {
    if (this.state === 'over' || this.paused === paused) return;
    this.paused = paused;
    this.emit('pause', paused);
  }

  update(ms) {
    if (this.paused) return;
    this.accumulator = Math.min(this.accumulator + ms, 50);   // 느린 기기에서 계산이 밀려 쌓이지 않게 합니다
    while (this.accumulator >= Physics.STEP) {
      this.accumulator -= Physics.STEP;
      this.tick();
    }
  }

  /* 탑이 완전히 멈춘 채 조준 중이면 계산할 것이 없습니다. */
  get resting() {
    return this.state === 'aim' && this.settled;
  }

  tick() {
    if (this.resting) return;
    Physics.step(this.engine);
    this.grow();
    if (this.state === 'over') return;

    for (const body of this.bodies) {
      const reason = Physics.failure(body);
      if (reason) return this.finish(reason, body);
    }
    if (this.state !== 'fall') {
      this.still = this.bodies.every(Physics.isStill) ? this.still + Physics.STEP : 0;
      this.settled = this.still >= Game.STILL_MS;
      return;
    }

    if (this.morphs.length) {
      this.still = 0;
      return;
    }
    this.waited += Physics.STEP;
    this.still = this.bodies.every(Physics.isStill) ? this.still + Physics.STEP : 0;
    if (this.still >= Game.STILL_MS || (this.waited >= Game.MAX_WAIT_MS && this.falling.plugin.touched)) {
      const stuck = this.bodies.find(Physics.wedged);
      if (stuck) {
        // 아직 미끄러지는 중이면 점수를 주지 않고 떨어질 때까지 기다립니다
        if (this.still >= Game.STILL_MS || this.waited >= Game.STUCK_MS) this.finish('stuck', stuck);
        return;
      }
      const { secret } = this.falling.plugin;
      if (secret && this.bodies.includes(this.falling)) {
        // 정체를 드러내고, 제 모습으로 다시 안착할 때까지 기다립니다
        this.morph(this.falling, secret);
        this.waited = this.still = 0;
        return;
      }
      this.settled = this.still >= Game.STILL_MS;
      this.score += 1;
      if (this.score > this.best) {
        const first = !this.record && this.best > 0;
        this.best = this.score;
        this.record = true;
        this.emit('best', first);
      }
      this.emit('score', this.score);
      this.serve();
    }
  }

  finish(reason, body) {
    this.state = 'over';
    this.reason = reason;
    this.held = null;
    this.emit('over', body);
  }
};
