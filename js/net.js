/* 두 브라우저의 연결. 처음 만날 때만 PeerJS 의 무료 서버를 거치고, 게임 내용은 둘 사이에서 직접 오갑니다. */
window.Net = (() => {
  const PREFIX = 'jh-pokemon-tower-';   // 같은 서버를 쓰는 다른 게임과 방 이름이 겹치지 않게 합니다
  const VERSION = 6;                    // 주고받는 내용이 바뀌면 올립니다
  const PING_MS = 2000, LOST_MS = 9000, JOIN_MS = 15000, RETRY_MS = 3000;
  const SAVED = 'pokemonTower.room', KEEP_MS = 60 * 60 * 1000;   // 만든 방을 이만큼 기억합니다

  let peer, link, on, room, hosting, guest, lastSeen, lastTick, joinTimer, retryTimer, beat, blocked;
  let token, returning = false, mode;

  const random = length => Array.from(crypto.getRandomValues(new Uint8Array(length)), n => 'abcdefghjkmnpqrstuvwxyz23456789'[n % 31]).join('');

  /* 새로고침해도 같은 사람으로 알아보고 하던 판을 잇기 위한 표시 */
  function identity() {
    try {
      const saved = sessionStorage.getItem('pokemonTower.guest') || random(16);
      sessionStorage.setItem('pokemonTower.guest', saved);
      return saved;
    } catch { return identity.value ||= random(16); }
  }

  /* 카카오톡 안에서 연 화면은 대화방으로 돌아가면 닫힙니다. 다시 열었을 때 같은 코드로 방을 열 수 있게 적어 둡니다. */
  function remember() {
    try { localStorage.setItem(SAVED, JSON.stringify({ room, token, mode, at: Date.now() })); } catch {}
  }

  function forget() {
    try { localStorage.removeItem(SAVED); } catch {}
  }

  /* 이 기기에서 만들었다가 화면이 닫힌 방. 다른 탭에서 아직 열려 있으면 없는 것으로 봅니다. */
  async function saved() {
    try {
      const mine = JSON.parse(localStorage.getItem(SAVED));
      if (!mine || !/^\d{6}$/.test(mine.room) || !mine.token || !(Date.now() - mine.at < KEEP_MS)) return null;
      const locks = await navigator.locks?.query();
      return locks?.held.some(lock => lock.name === SAVED) ? null : mine;
    } catch { return null; }
  }

  /* handlers: ready(방 이름), open(같은 사람이 돌아왔는지), lost(), data(내용), trouble(종류) */
  function begin(handlers) {
    on = handlers;
    lastTick = Date.now();
    beat = setInterval(checkAlive, PING_MS);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) revive(); });
    addEventListener('online', revive);
  }

  /* back: saved() 가 돌려준 방. 있으면 새로 만들지 않고 그 방을 다시 엽니다. */
  function host(handlers, nextMode, back) {
    begin(handlers);
    hosting = true;
    mode = nextMode;
    room = back?.room;
    returning = !!back;
    token = back?.token || random(16);   // 서버가 같은 사람으로 알아보고 방 이름을 돌려줍니다
    navigator.locks?.request(SAVED, () => new Promise(() => {})).catch(() => {});
    openRoom();
  }

  function join(name, handlers) {
    begin(handlers);
    hosting = false;
    room = name;
    openGuest();
  }

  function openRoom() {
    room ||= String(crypto.getRandomValues(new Uint32Array(1))[0] % 1e6).padStart(6, '0');   // 불러 주고 입력하기 쉽게 숫자 6자리
    const mine = peer = new Peer(PREFIX + room, { token });
    mine.on('open', () => {
      remember();
      on.ready(room);
    });
    mine.on('connection', conn => {
      conn.on('data', data => {
        if (conn === link) return receive(data);
        if (data?.t === 'hello') greet(conn, data);
      });
      conn.on('close', () => lose(conn));
      conn.on('error', () => lose(conn));
    });
    watch(mine, openRoom);
  }

  /* 들어온 사람이 누구인지 보고 자리를 내줍니다. 방은 두 명까지입니다. */
  function greet(conn, { v, who }) {
    const refuse = reason => { conn.send({ t: 'refused', reason }); setTimeout(() => conn.close(), 1000); };
    if (v !== VERSION) return refuse('version');
    if (link && who !== guest) return refuse('full');
    const old = link, back = who === guest;
    guest = who;
    link = conn;
    old?.close();
    lastSeen = Date.now();
    conn.send({ t: 'welcome' });
    on.open(back);
  }

  function openGuest() {
    const mine = peer = new Peer();
    mine.on('open', connect);
    watch(mine, openGuest);
  }

  function connect() {
    clearTimeout(retryTimer);
    clearTimeout(joinTimer);
    if (link || blocked || peer.destroyed) return;
    if (peer.disconnected) return peer.reconnect();   // 다시 이어지면 open 이벤트로 돌아옵니다
    const conn = peer.connect(PREFIX + room, { reliable: true, serialization: 'json' });
    const again = kind => {
      if (conn !== connect.trying) return;
      connect.trying = null;
      clearTimeout(joinTimer);
      conn.close();
      on.trouble(kind);
      retryTimer = setTimeout(connect, RETRY_MS);
    };
    connect.trying = conn;
    connect.again = again;
    joinTimer = setTimeout(() => again('unreachable'), JOIN_MS);
    conn.on('open', () => conn.send({ t: 'hello', v: VERSION, who: identity() }));
    conn.on('data', data => {
      if (data?.t === 'welcome' && conn === connect.trying) {
        connect.trying = null;
        clearTimeout(joinTimer);
        link = conn;
        lastSeen = Date.now();
        on.open(true);
      } else if (data?.t === 'refused') {
        blocked = true;
        connect.trying = null;
        clearTimeout(joinTimer);
        on.trouble(data.reason === 'version' ? 'version' : 'full');
      } else if (conn === link) receive(data);
    });
    conn.on('close', () => conn === link ? lose(conn) : again('unreachable'));
    conn.on('error', () => conn === link ? lose(conn) : again('unreachable'));
  }

  /* 서버와의 연결이 끊기면 다시 잇습니다. 이미 만난 두 사람의 연결에는 영향이 없습니다. */
  function watch(mine, reopen) {
    let waiting;
    const retry = () => {
      if (mine !== peer || waiting) return;
      waiting = setTimeout(() => {
        waiting = null;
        if (mine !== peer) return;
        if (mine.destroyed) reopen();
        else if (mine.disconnected) mine.reconnect();
      }, RETRY_MS);
    };
    mine.on('disconnected', retry);
    mine.on('close', retry);
    mine.on('error', ({ type }) => {
      if (mine !== peer) return;
      if (type === 'peer-unavailable') return connect.again?.('absent');
      if (type === 'browser-incompatible') return on.trouble('browser');
      if (type === 'unavailable-id' && returning) on.trouble('returning');   // 서버가 닫힌 화면을 정리할 때까지 기다립니다
      else if (type === 'unavailable-id' && !guest && !watch.opened) room = null;   // 이름이 겹치면 새 이름으로 엽니다
      if (!link && type !== 'unavailable-id' && type !== 'webrtc') on.trouble('server');
      retry();
    });
    mine.on('open', () => { watch.opened = true; });
  }

  function revive() {
    if (!peer || peer.destroyed) return;
    if (peer.disconnected) peer.reconnect();
  }

  function receive(data) {
    lastSeen = Date.now();
    if (data && data.t !== 'ping') on.data(data);
    if (data?.t === 'bye') lose(link);   // 바로 다시 들어올 수 있게 자리를 비웁니다
  }

  function lose(conn) {
    if (!conn || conn !== link) return;
    link = null;
    conn.close();
    on.lost();
    if (!hosting) retryTimer = setTimeout(connect, 500);
  }

  function checkAlive() {
    const now = Date.now();
    if (now - lastTick > PING_MS * 2.5) lastSeen = now;   // 이 화면이 잠들어 있던 시간은 세지 않습니다
    lastTick = now;
    if (hosting && watch.opened) remember();
    if (!link) return;
    send({ t: 'ping' });
    if (now - lastSeen > LOST_MS) lose(link);
  }

  function send(data) {
    if (link?.open) link.send(data);
  }

  function setMode(next) {
    mode = next;
  }

  function leave() {
    if (hosting) forget();
    send({ t: 'bye' });
    clearInterval(beat);
    clearTimeout(joinTimer);
    clearTimeout(retryTimer);
    const old = peer;
    peer = link = null;
    blocked = true;
    setTimeout(() => old?.destroy(), 300);   // 작별 인사가 나갈 틈을 둡니다
  }

  return { host, join, saved, setMode, send, leave, get linked() { return !!link; } };
})();
