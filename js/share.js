/* 점수와 전체 탑을 한 장에 담은 결과 이미지를 만들고 공유합니다. */
window.Share = (() => {
  const { $ } = UI;
  const W = 1080, H = 1350, HEADER = 330;
  const INK = '#1d2b4f', PAPER = '#fffdf5', RED = '#e3352f';
  const FILE_NAME = 'pokemon-tower.png';
  let file = null, url = null, text = '';

  function draw(game) {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const g = canvas.getContext('2d');
    const bodies = game.snapshot;

    // 탑 전체와 발판이 들어가도록 축소합니다
    const top = Math.min(0, ...bodies.map(b => b.bounds.min.y));
    const half = Math.max(Physics.FIELD.platformHalf, ...bodies.map(b => Math.max(b.bounds.max.x, -b.bounds.min.x)));
    const below = 150, height = H - HEADER;
    const scale = Math.min(1.9, height / (below - top + 70), W / (half * 2 + 80));
    UI.paintTower(g, bodies, { y: HEADER, width: W, height, scale, bottom: below, centerX: 0 });

    g.fillStyle = PAPER;
    g.fillRect(0, 0, W, HEADER);
    g.fillStyle = INK;
    g.fillRect(0, HEADER - 10, W, 10);

    const font = size => { g.font = `${size}px Galmuri, "Malgun Gothic", "Apple SD Gothic Neo", sans-serif`; };
    g.textBaseline = 'alphabetic';
    font(60);
    g.fillText('쌓아라! 포켓몬 타워!', 56, 96);
    font(150);
    g.fillStyle = RED;
    g.fillText(game.score, 50, 284);
    const x = 50 + g.measureText(game.score).width + 20;
    font(60);
    g.fillStyle = INK;
    g.fillText('마리', x, 284);

    g.textAlign = 'right';
    font(44);
    g.fillText(`탑 높이 ${(-top / Physics.PIXELS_PER_METER).toFixed(1)}m`, W - 56, 284);
    if (game.record) {
      const label = '최고 기록 갱신!', w = g.measureText(label).width + 40;
      g.fillStyle = RED;
      g.fillRect(W - 56 - w, 158, w, 66);
      g.fillStyle = PAPER;
      g.fillText(label, W - 76, 207);
    }
    return canvas;
  }

  const status = message => { $('shareStatus').textContent = message; };

  async function open(game) {
    await document.fonts.load('60px Galmuri', '쌓').catch(() => {});
    const blob = await new Promise(resolve => draw(game).toBlob(resolve, 'image/png'));
    if (game.state !== 'over') return;   // 만드는 사이 다시 시작한 경우
    file = new File([blob], FILE_NAME, { type: 'image/png' });
    text = `포켓몬 ${game.score}마리를 쌓았어요! 쌓아라! 포켓몬 타워!`;
    if (url) URL.revokeObjectURL(url);
    url = URL.createObjectURL(blob);
    $('shareImage').src = url;
    $('shareSend').hidden = !navigator.canShare?.({ files: [file] });
    $('shareCopy').hidden = !(navigator.clipboard?.write && window.ClipboardItem);
    status('');
    $('sharePanel').hidden = false;
    $('overPanel').hidden = true;
  }

  function close() {
    $('sharePanel').hidden = true;
    $('overPanel').hidden = false;
  }

  async function send() {
    try {
      await navigator.share({ files: [file], text });
    } catch (error) {
      if (error.name !== 'AbortError') status('공유 창을 열지 못했어요. 이미지를 저장해 보내 주세요.');
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': file })]);
      status('복사했어요. 채팅창에 붙여넣으세요.');
    } catch {
      status('복사하지 못했어요. 이미지를 저장해 보내 주세요.');
    }
  }

  function save() {
    const a = document.createElement('a');
    a.href = url;
    a.download = FILE_NAME;
    a.click();
    status('이미지를 저장했어요.');
  }

  return { open, close, send, copy, save };
})();
