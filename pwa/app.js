import { SerialTransport, BleTransport } from './transports.js';

const $ = (s) => document.querySelector(s);
let transport = null;

// Log com linhas repetidas agrupadas ("×N") e texto não-JSON em cinza
let lastLine = null;
function log(dir, text, kind = dir) {
  const box = $('#log');
  const content = `${dir === 'tx' ? '→' : '←'} ${text}`;
  if (lastLine && lastLine.dataset.content === content) {
    const n = Number(lastLine.dataset.count) + 1;
    lastLine.dataset.count = n;
    lastLine.textContent = `${content}  ×${n}`;
    return;
  }
  const el = document.createElement('div');
  el.className = `line ${kind}`;
  el.dataset.content = content;
  el.dataset.count = 1;
  el.textContent = content;
  box.appendChild(el);
  lastLine = el;
  while (box.childElementCount > 300) box.firstChild.remove();
  box.scrollTop = box.scrollHeight;
}

function setConnected(on) {
  document.body.classList.toggle('connected', on);
  $('#state').textContent = on ? `Conectado · ${transport.name}` : 'Desconectado';
  $('#btn-usb').hidden = on || !SerialTransport.supported();
  $('#btn-ble').hidden = on || !BleTransport.supported();
  $('#btn-disconnect').hidden = !on;
}

function handleMessage(line) {
  // Ignora lixo antes do JSON (ex: bytes do bootloader logo após o reset)
  const start = line.indexOf('{');
  if (start > 0) line = line.slice(start);
  let msg;
  try { msg = JSON.parse(line); } catch { log('rx', line, 'noise'); return; }

  if (msg.type !== 'status') log('rx', line);

  switch (msg.type) {
    case 'status':
      $('#uptime').textContent = `${msg.uptime}s`;
      $('#heap').textContent = `${(msg.heap / 1024).toFixed(1)} KB`;
      $('#led').checked = msg.led;
      break;
    case 'led':
      $('#led').checked = msg.on;
      break;
    case 'info':
      $('#chip').textContent = `${msg.chip} ${msg.rev} · ${msg.cores} cores · ${msg.mhz} MHz`;
      $('#fw').textContent = msg.fw;
      $('#mac').textContent = msg.mac;
      break;
    case 'hello':
      send('info');
      break;
  }
}

async function send(cmd) {
  if (!transport) return;
  log('tx', cmd);
  try {
    await transport.send(cmd);
  } catch (e) {
    log('rx', `erro ao enviar: ${e.message}`, 'noise');
  }
}

async function connect(Transport) {
  const t = new Transport();
  t.onLine(handleMessage);
  t.onClose(() => {
    if (transport === t) { transport = null; setConnected(false); }
  });
  try {
    $('#state').textContent = 'Conectando…';
    await t.connect();
    transport = t;
    setConnected(true);
    send('info');
  } catch (e) {
    setConnected(false);
    if (e.name !== 'NotFoundError') log('rx', `erro: ${e.message}`, 'noise');
  }
}

$('#btn-usb').addEventListener('click', () => connect(SerialTransport));
$('#btn-ble').addEventListener('click', () => connect(BleTransport));
$('#btn-disconnect').addEventListener('click', async () => {
  const t = transport;
  transport = null;
  setConnected(false);
  await t?.disconnect();
});

$('#led').addEventListener('change', (e) => send(`led ${e.target.checked ? 'on' : 'off'}`));
$('#btn-ping').addEventListener('click', () => send('ping'));
$('#btn-info').addEventListener('click', () => send('info'));
$('#cmd-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const v = $('#cmd').value.trim();
  if (v) send(v);
  $('#cmd').value = '';
});

setConnected(false);
if (!SerialTransport.supported() && !BleTransport.supported()) {
  $('#state').textContent = 'Este navegador não suporta USB nem Bluetooth. Use o Chrome.';
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
