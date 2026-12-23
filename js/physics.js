/* Matter.js 월드, 포켓몬별 충돌체, 이탈·패배 판정. 화면(DOM)에는 의존하지 않습니다. */
window.Physics = (() => {
  const { Engine, Bodies, Body, Composite, Vertices, Events } = Matter;

  // 좌표계: 발판 윗면 가운데가 (0, 0), 위쪽이 -y
  const FIELD = {
    platformHalf: 140,   // 발판 윗면 반폭
    platformDepth: 60,
    aimLimit: 275,       // 조준할 수 있는 좌우 끝
    wallInner: 385,      // 벽 안쪽 면까지의 거리. 발판과의 틈이 가장 큰 포켓몬보다 넓어야 합니다
    wallWidth: 18,
    wallTop: -40,        // 이보다 높은 곳은 벽이 없어 옆으로 이탈할 수 있습니다
    wallBottom: 420,
    seaY: 92,            // 수면
    loseY: 112           // 포켓몬 일부가 이 아래로 내려가면 패배
  };

  const PIXELS_PER_METER = 85;   // 도감 키 1m 를 게임에서 그리는 크기
  const STEP = 1000 / 120;
  const MATERIAL = { friction: 0.9, frictionStatic: 1.1, frictionAir: 0.012, restitution: 0.02, slop: 0.04 };
  const DENSITY = 0.001;
  const ROLLING_DAMP = 0.94;   // 닿은 뒤의 구름 저항. 1이면 둥근 포켓몬이 끝없이 구릅니다

  function createWorld(onImpact, onTouch = () => {}) {
    const engine = Engine.create({ positionIterations: 12, velocityIterations: 10 });
    engine.gravity.y = 1;

    const h = FIELD.platformHalf, d = FIELD.platformDepth;
    const top = [{ x: -h, y: 0 }, { x: h, y: 0 }, { x: h - 30, y: d }, { x: -h + 30, y: d }];
    const platform = Body.create({
      label: 'platform', isStatic: true, vertices: top, position: Vertices.centre(top),
      friction: 0.9, frictionStatic: 1.2, restitution: 0.02
    });
    const wall = side => {
      const a = side * FIELD.wallInner, b = side * (FIELD.wallInner + FIELD.wallWidth);
      // 윗면을 바깥쪽으로 기울여 벽 위에 얹히지 않게 합니다
      const v = Vertices.clockwiseSort([
        { x: a, y: FIELD.wallTop }, { x: b, y: FIELD.wallTop + 26 },
        { x: b, y: FIELD.wallBottom }, { x: a, y: FIELD.wallBottom }
      ]);
      return Body.create({
        label: 'wall', isStatic: true, vertices: v, position: Vertices.centre(v),
        friction: 0, frictionStatic: 0, restitution: 0.3
      });
    };
    Composite.add(engine.world, [platform, wall(-1), wall(1)]);

    Events.on(engine, 'collisionStart', e => {
      let hit = 0;
      for (const { bodyA, bodyB } of e.pairs) {
        const a = bodyA.parent, b = bodyB.parent;
        hit = Math.max(hit, Math.hypot(a.velocity.x - b.velocity.x, a.velocity.y - b.velocity.y));
        a.plugin.touched = b.plugin.touched = true;
        if (a.plugin.animal && b.plugin.animal) onTouch(a, b);
      }
      if (hit > 1) onImpact(hit);
    });
    return engine;
  }

  /* 포켓몬 한 마리의 복합 충돌체. 원본 픽셀 좌표의 볼록 조각들을 게임 크기로 키워 합칩니다. */
  function createAnimal(animal, growth = 1) {
    const { box, parts } = COLLIDERS[animal.id];
    const w = box[2] - box[0], h = box[3] - box[1];
    const scale = (animal.drawHeight || animal.height) * PIXELS_PER_METER / (animal.body || h) * growth;
    const cx = (box[0] + box[2]) / 2, cy = (box[1] + box[3]) / 2;

    const pieces = parts.map(flat => {
      const v = [];
      for (let i = 0; i < flat.length; i += 2) v.push({ x: (flat[i] - cx) * scale, y: (flat[i + 1] - cy) * scale });
      return Body.create({ vertices: v, position: Vertices.centre(v), density: DENSITY, ...MATERIAL });
    });
    const body = pieces.length === 1 ? pieces[0] : Body.create({ parts: pieces, ...MATERIAL });

    // Matter.js 는 복합체의 관성에 평행축 항을 빼고 더하므로 직접 바로잡습니다
    if (pieces.length > 1) {
      Body.setInertia(body, pieces.reduce((sum, p) =>
        sum + p.inertia + 4 * p.mass * ((p.position.x - body.position.x) ** 2 + (p.position.y - body.position.y) ** 2), 0));
    }
    body.label = animal.id;
    // 그림 중심이 무게중심에서 얼마나 떨어져 있는지: 렌더링에 씁니다
    body.plugin = { animal, scale, growth, offset: { x: -body.position.x, y: -body.position.y }, touched: false };
    return body;
  }

  /* 몸을 다른 포켓몬 모양으로 바꿉니다. 바닥 위치와 움직임은 그대로 이어받습니다. */
  function reshape(engine, body, animal, growth) {
    const next = createAnimal(animal, growth);
    Body.setAngle(next, body.angle);
    place(next, (body.bounds.min.x + body.bounds.max.x) / 2, body.bounds.max.y);
    Body.setVelocity(next, Body.getVelocity(body));
    Body.setAngularVelocity(next, Body.getAngularVelocity(body));
    next.plugin.touched = true;
    Composite.remove(engine.world, body);
    Composite.add(engine.world, next);
    return next;
  }

  /* 잡고 있는 포켓몬을 가로 중심 x, 바닥 y 에 맞춥니다. */
  function place(body, x, bottom) {
    const b = body.bounds;
    Body.translate(body, { x: x - (b.min.x + b.max.x) / 2, y: bottom - b.max.y });
  }

  function rotate(body, angle) {
    Body.setAngle(body, body.angle + angle);
  }

  function release(engine, body) {
    Body.setVelocity(body, { x: 0, y: 0 });
    Body.setAngularVelocity(body, 0);
    Composite.add(engine.world, body);
  }

  function isStill(body) {
    return body.plugin.touched && Body.getSpeed(body) < 0.22 && Math.abs(Body.getAngularVelocity(body)) < 0.006;
  }

  /* 패배 사유: 'sea' 패배 영역 진입, 'out' 경기장 밖으로 완전 이탈, null 정상 */
  function failure(body) {
    const { min, max } = body.bounds, edge = FIELD.wallInner + FIELD.wallWidth;
    if (max.y > FIELD.loseY) return 'sea';
    if (min.x > edge || max.x < -edge) return 'out';
    return null;
  }

  /* 발판을 벗어나 옆면이나 벽에 걸린 경우. 벽은 낮아서 정상적인 탑은 닿지 않습니다. */
  function wedged(body) {
    const { min, max } = body.bounds;
    if (max.y > 0 && Math.abs(body.position.x) > FIELD.platformHalf) return true;
    return max.y > FIELD.wallTop && (max.x > FIELD.wallInner - 3 || min.x < 3 - FIELD.wallInner);
  }

  function step(engine) {
    Engine.update(engine, STEP);
    for (const body of engine.world.bodies) {
      if (!body.isStatic && body.plugin.touched) {
        Body.setAngularVelocity(body, Body.getAngularVelocity(body) * ROLLING_DAMP);
      }
    }
  }

  return { FIELD, STEP, PIXELS_PER_METER, createWorld, createAnimal, reshape, place, rotate, release, isStill, failure, wedged, step };
})();
