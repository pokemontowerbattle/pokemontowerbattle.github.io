/* 시작점: 불러오기, 입력, 메인 루프 */
(() => {
  const { $, sound, store } = UI;
  let game, overTimer;

  function handle(event, data) {
    switch (event) {
      case 'reset':
        clearTimeout(overTimer);
        document.querySelector('main').classList.remove('over');
        $('overPanel').hidden = true;
        $('sharePanel').hidden = true;
        break;
      case 'serve':
        if (game) {
          UI.showNext(game.next);
          if (game.next.chance) UI.toast(`다음은 ${game.next.name}!`);
        }
        break;
      case 'drop':
        $('hint').classList.add('gone');
        sound.play('drop.wav', 0.25);
        sound.play('cries/' + data.plugin.animal.cry, 0.3);
        break;
      case 'morph':
        sound.play('morph.wav', 0.35);
        sound.play('cries/' + data.cry, 0.3);
        break;
      case 'rotate':
        sound.play('select.wav', 0.25);
        break;
      case 'impact':
        sound.land(data);
        break;
      case 'best':
        store.set('best', game.best);
        if (data) {
          UI.toast('최고 기록 갱신!');
          sound.play('record.wav', 0.4);
        }
        break;
      case 'score':
        UI.showScore(game.score, game.best);
        break;
      case 'pause':
        $('pausePanel').hidden = !data;
        $('pause').textContent = data ? '계속하기' : '일시정지';
        break;
      case 'over':
        if (game.reason === 'sea') UI.splash(data.position.x);
        sound.play('over.wav', 0.5);
        overTimer = setTimeout(() => UI.showOver(game, UI.subject((data.plugin.origin || data.plugin.animal).name)), 1300);
        break;
    }
  }

  function refresh() {
    UI.showScore(game.score, game.best);
    UI.showNext(game.next);
  }

  function restart() {
    game.reset();
    refresh();
  }

  // 누른 뒤 포커스를 돌려주어 스페이스바가 버튼을 다시 누르지 않게 합니다
  const click = (id, action) => $(id).addEventListener('click', e => { e.currentTarget.blur(); action(); });
  const goHome = () => { location.href = 'index.html'; };

  function bindInput() {
    const canvas = $('canvas');
    let pressed = null;

    canvas.addEventListener('pointerdown', e => {
      if (e.button !== 0 || pressed !== null) return;
      pressed = e.pointerId;
      canvas.setPointerCapture(e.pointerId);
      game.aim(UI.worldX(e.clientX));
    });
    canvas.addEventListener('pointermove', e => {
      if (pressed === null || pressed === e.pointerId) game.aim(UI.worldX(e.clientX));
    });
    canvas.addEventListener('pointerup', e => {
      if (pressed !== e.pointerId) return;
      pressed = null;
      game.aim(UI.worldX(e.clientX));
      game.drop();
    });
    canvas.addEventListener('pointercancel', () => { pressed = null; });
    canvas.addEventListener('contextmenu', e => { e.preventDefault(); if (e.button === 2) game.rotate(); });
    let wheel = 0;
    canvas.addEventListener('wheel', e => {
      e.preventDefault();
      if (e.timeStamp - wheel < 140) return;
      wheel = e.timeStamp;
      game.rotate(Math.sign(e.deltaY) || 1);
    }, { passive: false });

    addEventListener('keydown', e => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code === 'Escape' && !$('sharePanel').hidden) return Share.close();
      if (e.code === 'KeyP' || e.code === 'Escape') return game.setPaused(!game.paused);
      if (e.target.closest?.('button') && (e.code === 'Space' || e.code === 'Enter')) return;
      if (e.code === 'ArrowLeft') game.aim(game.aimX - 10);
      else if (e.code === 'ArrowRight') game.aim(game.aimX + 10);
      else if (e.code === 'KeyR' || e.code === 'ArrowUp') game.rotate();
      else if ((e.code === 'Space' || e.code === 'ArrowDown') && !e.repeat) game.drop();
      else return;
      e.preventDefault();
    });

    click('rotate', () => game.rotate());
    click('pause', () => game.setPaused(!game.paused));
    click('resume', () => game.setPaused(false));
    click('restart', restart);
    click('share', () => Share.open(game));
    click('shareClose', Share.close);
    click('shareSend', Share.send);
    click('shareCopy', Share.copy);
    click('shareSave', Share.save);
    click('pauseHome', goHome);
    click('overHome', goHome);
    document.addEventListener('visibilitychange', () => { if (document.hidden) game.setPaused(true); });
  }

  function showMute() {
    $('mute').textContent = sound.muted ? '소리 끔' : '소리 켬';
    $('mute').setAttribute('aria-pressed', sound.muted);
  }

  /* 첫 화면에서 혼자 하기를 골랐을 때 */
  function play() {
    $('home').hidden = true;
    $('pause').hidden = false;
    document.querySelector('main').classList.remove('home');
    game = new Game(handle, Number(store.get('best')) || 0);
    window.game = game;   // 콘솔에서 상태를 확인할 때 씁니다
    refresh();
    bindInput();
  }

  async function start() {
    try {
      await UI.loadSprites(p => { $('loadingText').textContent = `포켓몬을 불러오는 중 ${Math.round(p * 100)}%`; });
    } catch (error) {
      $('loadingText').textContent = `이미지를 불러오지 못했습니다: assets/animals/${error.message}`;
      return;
    }
    $('loading').hidden = true;
    UI.resize();
    new ResizeObserver(UI.resize).observe($('canvas'));
    UI.showScore(0, Number(store.get('best')) || 0);
    showMute();
    click('mute', () => {
      sound.muted = !sound.muted;
      store.set('muted', sound.muted ? '1' : '0');
      showMute();
    });
    click('solo', play);
    click('versus', () => { location.href = 'versus.html'; });
    const credits = $('credits');
    click('creditsOpen', () => credits.showModal());
    click('creditsClose', () => credits.close());
    credits.addEventListener('click', e => { if (e.target === credits) credits.close(); });   // 창 바깥을 누르면 닫습니다
    $('home').hidden = false;
    ['drop', 'over', 'record', 'select', 'morph'].forEach(name => sound.prepare(name + '.wav'));
    sound.prepare('land.wav', 4);

    // 첫 화면 뒤에 보여 줄 빈 섬
    const empty = { state: 'aim', bodies: [], held: null, towerTop: 0, resting: true, paused: false };
    let last = performance.now();
    requestAnimationFrame(function frame(now) {
      const ms = Math.min(100, Math.max(0, now - last));
      last = now;
      game?.update(ms);
      UI.render(game || empty, ms);
      requestAnimationFrame(frame);
    });
  }

  start();
})();
