// Tela de controle do motor.
//
// Segurança: os botões funcionam como "homem-morto". Enquanto estão
// pressionados, o comando é reenviado a cada SEND_MS. Ao soltar (ou se a
// aba perder o foco) o app manda "stop". Se o app travar, o watchdog do
// firmware (500 ms) para o motor sozinho.

const SEND_MS = 150;
const $ = (s) => document.querySelector(s);

let send = () => {};
let holdTimer = null;
let holdDir = 0;

function speedPct() {
  return Number($('#speed').value);
}

function startHold(dir) {
  if (holdDir === dir) return;
  stopHold(false);
  holdDir = dir;
  document.querySelector(`[data-dir="${dir}"]`).classList.add('active');
  const tick = () => send(`motor ${dir * speedPct()}`);
  tick();
  holdTimer = setInterval(tick, SEND_MS);
}

function stopHold(sendStop = true) {
  if (holdTimer) clearInterval(holdTimer);
  holdTimer = null;
  if (holdDir !== 0 && sendStop) send('stop');
  holdDir = 0;
  document.querySelectorAll('.hold.active').forEach((b) => b.classList.remove('active'));
}

export function initControl(sendFn) {
  send = sendFn;

  document.querySelectorAll('.hold').forEach((btn) => {
    const dir = Number(btn.dataset.dir);
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      btn.setPointerCapture(e.pointerId);
      startHold(dir);
    });
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      btn.addEventListener(ev, () => stopHold());
    }
    btn.addEventListener('contextmenu', (e) => e.preventDefault());
  });

  $('#btn-stop').addEventListener('click', () => { stopHold(false); send('stop'); });

  $('#speed').addEventListener('input', () => {
    $('#speed-value').textContent = `${speedPct()}%`;
  });
  $('#speed-value').textContent = `${speedPct()}%`;

  // Saiu da tela (trocou de app, bloqueou o celular): para tudo
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopHold();
  });
  window.addEventListener('blur', () => stopHold());
}

// Chamado quando a conexão cai ou o usuário troca de aba do app
export function releaseControl() {
  stopHold(false);
}

export function onMotor(msg) {
  const bar = $('#gauge-bar');
  const s = msg.speed;
  bar.style.left = s >= 0 ? '50%' : `${50 + s / 2}%`;
  bar.style.width = `${Math.abs(s) / 2}%`;
  bar.classList.toggle('reverse', s < 0);
  $('#gauge-target').style.left = `${50 + msg.target / 2}%`;
  $('#motor-speed').textContent = `${s > 0 ? '+' : ''}${s}%`;
  $('#motor-dir').textContent = s > 0 ? 'Frente' : s < 0 ? 'Ré' : 'Parado';

  if (msg.reason === 'watchdog') {
    $('#motor-alert').textContent = 'Motor parado pelo watchdog (sem comando do app)';
    $('#motor-alert').hidden = false;
  } else if (msg.target !== 0) {
    $('#motor-alert').hidden = true;
  }
}
