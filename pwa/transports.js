// Cada transporte expõe a mesma interface:
//   connect(), disconnect(), send(text), onLine(cb), onClose(cb), name
// Assim o app não sabe se está falando via USB, BLE ou Wi-Fi.

// Junta pedaços recebidos e entrega linhas completas
function lineSplitter(cb) {
  let buf = '';
  return (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (line) cb(line);
    }
  };
}

// Nordic UART Service (o mesmo do firmware)
const NUS_SERVICE = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';
const NUS_RX = '6e400002-b5a3-f393-e0a9-e50e24dcca9e'; // app escreve
const NUS_TX = '6e400003-b5a3-f393-e0a9-e50e24dcca9e'; // app recebe (notify)

export class BleTransport {
  name = 'Bluetooth';

  static supported() {
    return 'bluetooth' in navigator;
  }

  constructor() {
    this._lineCb = () => {};
    this._closeCb = () => {};
    this._queue = Promise.resolve();
  }

  onLine(cb) { this._lineCb = cb; }
  onClose(cb) { this._closeCb = cb; }

  async connect() {
    this.device = await navigator.bluetooth.requestDevice({
      filters: [{ services: [NUS_SERVICE] }, { namePrefix: 'ESP32' }],
      optionalServices: [NUS_SERVICE],
    });
    this.name = `Bluetooth · ${this.device.name ?? 'ESP32'}`;
    this.device.addEventListener('gattserverdisconnected', () => this._closeCb());

    const server = await this.device.gatt.connect();
    const service = await server.getPrimaryService(NUS_SERVICE);
    this._rx = await service.getCharacteristic(NUS_RX);
    const tx = await service.getCharacteristic(NUS_TX);

    const decoder = new TextDecoder();
    const split = lineSplitter((l) => this._lineCb(l));
    tx.addEventListener('characteristicvaluechanged', (e) => {
      split(decoder.decode(e.target.value, { stream: true }));
    });
    await tx.startNotifications();
  }

  // Envia em pedaços de 20 bytes (MTU mínimo do BLE), um de cada vez
  send(text) {
    const data = new TextEncoder().encode(text + '\n');
    this._queue = this._queue.then(async () => {
      for (let i = 0; i < data.length; i += 20) {
        await this._rx.writeValueWithoutResponse(data.slice(i, i + 20));
      }
    });
    return this._queue;
  }

  async disconnect() {
    this.device?.gatt.disconnect();
  }
}

export class SerialTransport {
  name = 'USB (Serial)';

  static supported() {
    return 'serial' in navigator;
  }

  constructor() {
    this._lineCb = () => {};
    this._closeCb = () => {};
  }

  onLine(cb) { this._lineCb = cb; }
  onClose(cb) { this._closeCb = cb; }

  async connect() {
    // Filtra pelo conversor CP210x (Silicon Labs) usado na sua placa
    this.port = await navigator.serial.requestPort({
      filters: [{ usbVendorId: 0x10c4 }, { usbVendorId: 0x1a86 }],
    });
    await this.port.open({ baudRate: 115200 });

    const encoder = new TextEncoderStream();
    this._writableClosed = encoder.readable.pipeTo(this.port.writable).catch(() => {});
    this._writer = encoder.writable.getWriter();

    const decoder = new TextDecoderStream();
    this._readableClosed = this.port.readable.pipeTo(decoder.writable).catch(() => {});
    this._reader = decoder.readable.getReader();

    this._readLoop();
  }

  async _readLoop() {
    const split = lineSplitter((l) => this._lineCb(l));
    try {
      while (true) {
        const { value, done } = await this._reader.read();
        if (done) break;
        split(value);
      }
    } catch (e) {
      console.warn('serial read:', e);
    } finally {
      this._closeCb();
    }
  }

  async send(text) {
    await this._writer.write(text + '\n');
  }

  // A porta só fecha de verdade depois que os dois pipes terminam;
  // sem esperar por eles o Chrome continua segurando a COM.
  async disconnect() {
    try { await this._reader?.cancel(); } catch {}
    await this._readableClosed;
    try { await this._writer?.close(); } catch {}
    await this._writableClosed;
    try { await this.port?.close(); } catch (e) { console.warn('serial close:', e); }
  }
}
