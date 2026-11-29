// Controle remoto da cadeira -> comando "drive x y".
//
// Dois modos de controle:
//   analogico: joystick livre (anda e curva ao mesmo tempo)
//   setas    : frente, ré ou girar no lugar, uma direção por vez, como
//              cadeiras de rodas costumam ser conduzidas
//
// Segurança ("homem-morto"): o comando só é enviado enquanto o joystick
// está sendo usado, e é reenviado a cada SEND_MS. Ao soltar (ou se o app
// perder o foco) o app manda "stop". Se o app travar, o watchdog do
// firmware (500 ms) para as rodas sozinho.

const SEND_MS = 100;
const DEAD_ZONE = 0.12;   // ignora toques muito perto do centro
const TURN_FACTOR = 0.6;  // curva mais suave que a reta: mais fácil de controlar
const JOY_TRAVEL = 32;    // % = 50% da área - metade do botão (36% / 2), ver CSS

const $ = (s) => document.querySelector(s);

let send = () => {};
let timer = null;
let joy = { x: 0, y: 0 };  // -1..1, y positivo = frente
let source = null;         // 'pointer' | 'keys' | null
const keys = new Set();     // em ordem de pressionamento
let mode = 'analogico';    // 'analogico' | 'setas'
const MODE_KEY = 'autowheels.mode';

function speedLimit() {
  return Number($('#speed').value);
}

// ---- Envio -----------------------------------------------------------------

function command() {
  const lim = speedLimit();
  const x = Math.round(joy.x * TURN_FACTOR * lim);
  const y = Math.round(joy.y * lim);
  return `drive ${x} ${y}`;
}

function startSending() {
  if (timer) return;
  send(command());
  timer = setInterval(() => send(command()), SEND_MS);
}

function stopSending(sendStop = true) {
  const wasActive = timer !== null;
  clearInterval(timer);
  timer = null;
  source = null;
  keys.clear();
  setJoy(0, 0);
  if (wasActive && sendStop) send('stop');
}

// ---- Joystick --------------------------------------------------------------

function setJoy(x, y) {
  const mag = Math.hypot(x, y);
  if (mag > 1) { x /= mag; y /= mag; }
  const dead = mag < DEAD_ZONE;
  joy = dead ? { x: 0, y: 0 } : { x, y };

  // O centro do botão percorre até JOY_TRAVEL% da área a partir do meio
  const thumb = $('#joy-thumb');
  thumb.style.left = `${50 + x * JOY_TRAVEL}%`;
  thumb.style.top = `${50 - y * JOY_TRAVEL}%`;
  thumb.parentElement.classList.toggle('active', source !== null);

  document.querySelectorAll('#pad [data-x]').forEach((b) => {
    b.classList.toggle('active', source !== null && Number(b.dataset.x) === joy.x && Number(b.dataset.y) === joy.y);
  });

  $('#joy-readout').textContent = readout();
}

function readout() {
  if (!source) return mode === 'setas' ? 'Segure uma seta para mover' : 'Arraste para mover';
  if (mode === 'analogico') return `curva ${Math.round(joy.x * 100)}% · frente ${Math.round(joy.y * 100)}%`;
  if (joy.y > 0) return 'Frente';
  if (joy.y < 0) return 'Ré';
  if (joy.x < 0) return 'Girando à esquerda';
  if (joy.x > 0) return 'Girando à direita';
  return 'Parado';
}

function pointerToJoy(e) {
  const r = $('#joy').getBoundingClientRect();
  const radius = (r.width * JOY_TRAVEL) / 100;
  const x = (e.clientX - (r.left + r.width / 2)) / radius;
  const y = -(e.clientY - (r.top + r.height / 2)) / radius;
  setJoy(x, y);
}

function initJoystick() {
  const area = $('#joy');
  area.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    area.setPointerCapture(e.pointerId);
    source = 'pointer';
    pointerToJoy(e);
    startSending();
  });
  area.addEventListener('pointermove', (e) => {
    if (source === 'pointer') pointerToJoy(e);
  });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    area.addEventListener(ev, () => { if (source === 'pointer') stopSending(); });
  }
  area.addEventListener('contextmenu', (e) => e.preventDefault());
}

// ---- Setas -----------------------------------------------------------------

function initArrows() {
  document.querySelectorAll('#pad [data-x]').forEach((btn) => {
    const x = Number(btn.dataset.x), y = Number(btn.dataset.y);
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      btn.setPointerCapture(e.pointerId);
      if (source === 'pointer') return;  // já tem outra seta pressionada
      source = 'pointer';
      setJoy(x, y);
      startSending();
    });
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      btn.addEventListener(ev, () => { if (source === 'pointer') stopSending(); });
    }
    btn.addEventListener('contextmenu', (e) => e.preventDefault());
  });
}

// ---- Modo ------------------------------------------------------------------

function setMode(m) {
  stopSending();
  mode = m === 'setas' ? 'setas' : 'analogico';
  $('#joy').hidden = mode !== 'analogico';
  $('#pad').hidden = mode !== 'setas';
  document.querySelectorAll('#mode-toggle button').forEach((b) => {
    b.classList.toggle('active', b.dataset.mode === mode);
    b.setAttribute('aria-pressed', b.dataset.mode === mode);
  });
  setJoy(0, 0);
  try { localStorage.setItem(MODE_KEY, mode); } catch {}
}

function initMode() {
  document.querySelectorAll('#mode-toggle button').forEach((b) => {
    b.addEventListener('click', () => setMode(b.dataset.mode));
  });
  let saved = null;
  try { saved = localStorage.getItem(MODE_KEY); } catch {}
  setMode(saved ?? 'analogico');
}

// ---- Teclado (setas ou WASD), útil para testar no PC -----------------------

const KEY_DIRS = {
  ArrowUp: [0, 1], KeyW: [0, 1],
  ArrowDown: [0, -1], KeyS: [0, -1],
  ArrowLeft: [-1, 0], KeyA: [-1, 0],
  ArrowRight: [1, 0], KeyD: [1, 0],
};

function keysToJoy() {
  if (mode === 'setas') {
    // Sem diagonal: vale só a última tecla pressionada
    const last = [...keys].pop();
    setJoy(...KEY_DIRS[last]);
    return;
  }
  let x = 0, y = 0;
  for (const k of keys) { x += KEY_DIRS[k][0]; y += KEY_DIRS[k][1]; }
  setJoy(x, y);
}

function controlActive() {
  return document.body.classList.contains('connected') && !$('#page-controle').hidden;
}

function initKeyboard() {
  document.addEventListener('keydown', (e) => {
    if (e.code === 'Space' && controlActive()) { e.preventDefault(); emergencyStop(); return; }
    if (!KEY_DIRS[e.code] || !controlActive() || e.target.closest?.('input[type=text]')) return;
    e.preventDefault();
    if (source === 'pointer' || e.repeat) return;
    keys.delete(e.code);
    keys.add(e.code);
    source = 'keys';
    keysToJoy();
    startSending();
  });
  document.addEventListener('keyup', (e) => {
    if (!keys.has(e.code)) return;
    keys.delete(e.code);
    if (keys.size === 0) stopSending();
    else keysToJoy();
  });
}

// ---- API do módulo ---------------------------------------------------------

function emergencyStop() {
  stopSending(false);
  send('stop');
}

export function initControl(sendFn) {
  send = sendFn;
  initJoystick();
  initArrows();
  initKeyboard();

  $('#btn-stop').addEventListener('click', emergencyStop);

  const showSpeed = () => { $('#speed-value').textContent = `${speedLimit()}%`; };
  $('#speed').addEventListener('input', showSpeed);
  showSpeed();
  initMode();

  // Saiu da tela (trocou de app, bloqueou o celular): para tudo
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopSending(); });
  window.addEventListener('blur', () => stopSending());
}

// Chamado quando a conexão cai ou o usuário troca de aba do app
export function releaseControl() {
  stopSending(false);
}

function setWheel(side, speed, target) {
  const bar = $(`#wheel-${side} .wheel-bar`);
  bar.style.bottom = speed >= 0 ? '50%' : `${50 + speed / 2}%`;
  bar.style.height = `${Math.abs(speed) / 2}%`;
  bar.classList.toggle('reverse', speed < 0);
  // Traço do alvo só aparece quando a roda deve se mover
  const mark = $(`#wheel-${side} .wheel-target`);
  mark.hidden = target === 0;
  mark.style.bottom = `${50 + target / 2}%`;
  $(`#wheel-${side} .wheel-value`).textContent = `${speed > 0 ? '+' : ''}${speed}%`;
}

function describe(l, r) {
  if (l === 0 && r === 0) return 'Parado';
  if (Math.sign(l) !== Math.sign(r) && l !== 0 && r !== 0) return l > r ? 'Girando à direita' : 'Girando à esquerda';
  const fwd = l + r >= 0 ? 'Frente' : 'Ré';
  if (Math.abs(l - r) < 5) return fwd;
  return `${fwd} · ${Math.abs(l) > Math.abs(r) ? 'direita' : 'esquerda'}`;
}

// msg: {l, r, lt, rt, reason?}
export function onMotor(msg) {
  setWheel('l', msg.l, msg.lt ?? msg.l);
  setWheel('r', msg.r, msg.rt ?? msg.r);
  $('#drive-state').textContent = describe(msg.l, msg.r);

  const alert = $('#motor-alert');
  if (msg.reason === 'watchdog') {
    alert.textContent = 'Rodas paradas pelo watchdog: o ESP32 ficou sem receber comandos do app.';
    alert.hidden = false;
  } else if (msg.lt || msg.rt) {
    alert.hidden = true;
  }
}
