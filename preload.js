const { contextBridge, ipcRenderer } = require('electron');

// 렌더러(웹 페이지)에서 호출할 수 있는 안전한 API
contextBridge.exposeInMainWorld('electronApi', {
  minimize:     () => ipcRenderer.send('window-minimize'),
  maximize:     () => ipcRenderer.send('window-maximize'),
  close:        () => ipcRenderer.send('window-close'),
  hideToTray:   () => ipcRenderer.send('window-hide-to-tray'),
  switchGame:   (key) => ipcRenderer.send('switch-game', key),
  zoomByApp:    true,   // v1.2.1+: 화면 크기는 앱이 맞춤 (페이지가 스스로 줄이지 말 것)
  isElectron:   true
});

// 맨 위 막대 28px — 왼쪽 게임 이름(게임이 2개 이상일 때만 누르면 목록), 가운데 끌어서 창 이동, 오른쪽 최소화·닫기.
// 막대 높이는 --gt-h 로 페이지에 알려 sticky 요소가 막대 밑으로 오게 함. v1.3.0: 조포 컴퍼니 전용, 스크롤바 숨김
const BAR_H = 28;
const GAMES = [
  { key: 'company', path: '/g/company', label: '조포 컴퍼니', keyHint: 'Ctrl+1' }
];
const MULTI = GAMES.length > 1;

window.addEventListener('DOMContentLoaded', () => {
  document.documentElement.classList.add('electron');
  const cur = GAMES.find(g => g.path === location.pathname);

  const style = document.createElement('style');
  style.textContent = `
    html.electron { --gt-h: ${BAR_H}px !important; }
    html.electron ::-webkit-scrollbar { width: 0 !important; height: 0 !important; }   /* 스크롤은 휠로, 막대는 안 보이게 */
    html.electron { scrollbar-width: none; }
    #__eb { position: fixed; top: 0; left: 0; right: 0; height: ${BAR_H}px; z-index: 2147483000; display: flex; align-items: stretch;
      background: rgba(20, 14, 36, 0.92); color: #d9d4ff; font: 600 13px/1 -apple-system, 'Segoe UI', 'Malgun Gothic', sans-serif; user-select: none; }
    #__eb button { -webkit-app-region: no-drag; background: transparent; border: 0; color: inherit; font: inherit; cursor: pointer; padding: 0 12px; }
    #__eb button:hover { background: rgba(255, 255, 255, 0.1); }
    #__eb-game { display: flex; align-items: center; gap: 6px; }
    #__eb-name { display: flex; align-items: center; padding: 0 12px; -webkit-app-region: drag; }
    #__eb-game i { font-style: normal; font-size: 10px; opacity: 0.7; }
    #__eb-drag { flex: 1; -webkit-app-region: drag; }
    #__eb-close:hover { background: #c4314b !important; color: #fff; }
    #__eb-list { position: fixed; top: ${BAR_H}px; left: 4px; z-index: 2147483001; min-width: 200px; padding: 4px; border-radius: 8px;
      background: #1d1830; border: 1px solid #3b3360; box-shadow: 0 10px 28px rgba(0, 0, 0, 0.5); font: 600 14px/1.2 -apple-system, 'Segoe UI', 'Malgun Gothic', sans-serif; }
    #__eb-list[hidden] { display: none; }
    #__eb-list button { display: flex; width: 100%; justify-content: space-between; align-items: center; gap: 16px; padding: 10px 12px;
      background: transparent; border: 0; border-radius: 6px; color: #e8e4ff; font: inherit; cursor: pointer; text-align: left; }
    #__eb-list button:hover { background: rgba(255, 255, 255, 0.1); }
    #__eb-list button[aria-current="true"] { color: #ffd66b; }
    #__eb-list small { font-size: 11px; color: #9d96c8; font-weight: 500; }
  `;
  document.head.appendChild(style);

  const bar = document.createElement('div');
  bar.id = '__eb';
  bar.innerHTML = `
    ${MULTI ? `<button id="__eb-game" title="게임 고르기">${cur ? cur.label : '게임 고르기'} <i>▼</i></button>`
            : `<span id="__eb-name">${GAMES[0].label}</span>`}
    <div id="__eb-drag"></div>
    <button id="__eb-min" title="최소화">─</button>
    <button id="__eb-close" title="닫기">✕</button>`;
  const list = document.createElement('div');
  list.id = '__eb-list';
  list.hidden = true;
  list.innerHTML = GAMES.map(g => `<button data-key="${g.key}" aria-current="${!!cur && cur.key === g.key}">${g.label}<small>${cur && cur.key === g.key ? '지금 게임' : g.keyHint}</small></button>`).join('');
  document.body.appendChild(bar);
  document.body.appendChild(list);
  document.body.style.paddingTop = BAR_H + 'px';

  // 주의: preload 안에서는 window.electronApi 가 없음(contextBridge 는 페이지 쪽에만 보임) → ipcRenderer 를 직접 씀
  const send = (ch, arg) => ipcRenderer.send(ch, arg);
  if (MULTI) document.getElementById('__eb-game').onclick = (e) => { e.stopPropagation(); list.hidden = !list.hidden; };
  list.onclick = (e) => {
    const b = e.target.closest('button[data-key]');
    if (!b) return;
    list.hidden = true;
    if (!cur || cur.key !== b.dataset.key) send('switch-game', b.dataset.key);
  };
  document.addEventListener('click', () => { list.hidden = true; });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') list.hidden = true; });
  document.getElementById('__eb-min').onclick = () => send('window-minimize');
  document.getElementById('__eb-close').onclick = () => send('window-close');
  // 단축키: (게임 여러 개일 때) Ctrl+1~ 게임 바꾸기, Ctrl+= / Ctrl+- 글자 크기, Ctrl+0 기본 크기 (캡처 단계라 게임이 키를 막아도 동작)
  window.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    let hit = true;
    if (MULTI && !e.shiftKey && /^[1-9]$/.test(e.key) && GAMES[Number(e.key) - 1]) send('switch-game', GAMES[Number(e.key) - 1].key);
    else if (e.key === '=' || e.key === '+') send('zoom', 1);
    else if (e.key === '-') send('zoom', -1);
    else if (!e.shiftKey && e.key === '0') send('zoom', 0);
    else hit = false;
    if (hit) { e.preventDefault(); e.stopPropagation(); }
  }, true);
});
