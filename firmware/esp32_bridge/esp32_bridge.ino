// ESP32 Bridge - Fase 2 (USB/Serial + Bluetooth LE)
//
// Protocolo (igual para todos os transportes: USB, BLE, Wi-Fi):
//   App -> ESP32 : comandos de texto, um por linha (\n)
//   ESP32 -> App : JSON, um objeto por linha (\n)
//
// BLE: Nordic UART Service (NUS)
//   service 6e400001-b5a3-f393-e0a9-e50e24dcca9e
//   RX (app escreve)   6e400002-...
//   TX (app recebe)    6e400003-...  (notify)
//
// Comandos:
//   ping                  -> {"type":"pong"}
//   info                  -> {"type":"info", chip, mac, ...}
//   status                -> {"type":"status", uptime, heap, led, ble}
//   led on|off|toggle     -> {"type":"led","on":bool}
//   telemetry on|off      -> liga/desliga envio de status a cada 2s
//   help                  -> lista de comandos

#include <Arduino.h>
#include <BLE.h>
#include <esp_mac.h>

#define FW_VERSION "0.2.0"
#define BLE_NAME "ESP32-Bridge"
#define LED_PIN 2  // LED azul onboard da maioria dos DevKit ESP32

static BLEStream bleSerial;
static bool bleReady = false;
static bool ledOn = false;
static bool telemetry = true;
static unsigned long lastTelemetry = 0;

// Buffer de linha separado por transporte, para comandos não se misturarem
struct LineReader {
  String buf;
  template <typename F> void feed(Stream &s, F onLine) {
    while (s.available()) {
      int c = s.read();
      if (c < 0) break;
      if (c == '\n' || c == '\r') {
        if (buf.length()) onLine(buf);
        buf = "";
      } else if (buf.length() < 256) {
        buf += (char)c;
      }
    }
  }
};
static LineReader serialRx, bleRx;

// Envia para todos os transportes conectados
void send(const String &json) {
  String line = json + "\n";
  Serial.print(line);
  if (bleReady && bleSerial.isConnected()) {
    bleSerial.write((const uint8_t *)line.c_str(), line.length());
  }
}

String statusJson() {
  return String("{\"type\":\"status\",\"uptime\":") + millis() / 1000 +
         ",\"heap\":" + ESP.getFreeHeap() +
         ",\"led\":" + (ledOn ? "true" : "false") +
         ",\"ble\":" + (bleReady && bleSerial.isConnected() ? "true" : "false") + "}";
}

void setLed(bool on) {
  ledOn = on;
  digitalWrite(LED_PIN, on ? HIGH : LOW);
  send(String("{\"type\":\"led\",\"on\":") + (on ? "true" : "false") + "}");
}

void handleCommand(String line) {
  line.trim();
  if (line.isEmpty()) return;

  String cmd = line, arg;
  int sp = line.indexOf(' ');
  if (sp > 0) {
    cmd = line.substring(0, sp);
    arg = line.substring(sp + 1);
    arg.trim();
  }
  cmd.toLowerCase();
  arg.toLowerCase();

  if (cmd == "ping") {
    send("{\"type\":\"pong\"}");
  } else if (cmd == "info") {
    uint8_t m[6];
    esp_efuse_mac_get_default(m);
    char mac[18];
    snprintf(mac, sizeof(mac), "%02x:%02x:%02x:%02x:%02x:%02x", m[0], m[1], m[2], m[3], m[4], m[5]);
    int rev = ESP.getChipRevision();  // formato major*100 + minor (ex: 301 = v3.1)
    send(String("{\"type\":\"info\",\"fw\":\"" FW_VERSION "\",\"chip\":\"") + ESP.getChipModel() +
         "\",\"rev\":\"v" + rev / 100 + "." + rev % 100 + "\",\"cores\":" + ESP.getChipCores() +
         ",\"mhz\":" + ESP.getCpuFreqMHz() + ",\"flash\":" + ESP.getFlashChipSize() +
         ",\"mac\":\"" + mac + "\",\"ble\":\"" BLE_NAME "\"}");
  } else if (cmd == "status") {
    send(statusJson());
  } else if (cmd == "led") {
    if (arg == "on") setLed(true);
    else if (arg == "off") setLed(false);
    else setLed(!ledOn);
  } else if (cmd == "telemetry") {
    telemetry = (arg != "off");
    send(String("{\"type\":\"telemetry\",\"on\":") + (telemetry ? "true" : "false") + "}");
  } else if (cmd == "help") {
    send("{\"type\":\"help\",\"commands\":[\"ping\",\"info\",\"status\",\"led on|off|toggle\",\"telemetry on|off\"]}");
  } else {
    send(String("{\"type\":\"error\",\"msg\":\"comando desconhecido: ") + cmd + "\"}");
  }
}

void setup() {
  Serial.begin(115200);
  pinMode(LED_PIN, OUTPUT);
  digitalWrite(LED_PIN, LOW);
  delay(200);

  bleSerial.onConnect([](const BLEConnInfo &) { send("{\"type\":\"ble\",\"connected\":true}"); });
  bleSerial.onDisconnect([](const BLEConnInfo &, uint8_t) { send("{\"type\":\"ble\",\"connected\":false}"); });
  BTStatus st = bleSerial.begin(BLE_NAME);
  bleReady = (bool)st;
  if (!bleReady) {
    send(String("{\"type\":\"error\",\"msg\":\"BLE falhou: ") + st.toString() + "\"}");
  }

  send("{\"type\":\"hello\",\"fw\":\"" FW_VERSION "\"}");
}

void loop() {
  serialRx.feed(Serial, handleCommand);
  if (bleReady) bleRx.feed(bleSerial, handleCommand);

  if (telemetry && millis() - lastTelemetry >= 2000) {
    lastTelemetry = millis();
    send(statusJson());
  }
  delay(2);
}
