# Auto Wheels TCC

Cadeira de rodas controlada remotamente. PWA que controla um ESP32 via **USB (Web Serial)** e **Bluetooth LE (Web Bluetooth)**. Suporte a Wi-Fi está planejado.

```
firmware/esp32_bridge/   Firmware Arduino do ESP32 (motor.h = driver do motor)
pwa/                     App web instalável (hospedado na Vercel)
vercel.json              Publica a pasta pwa/ como site estático
```

## Protocolo

O mesmo em todos os transportes:

- **App → ESP32:** comandos de texto, um por linha (`\n`)
- **ESP32 → App:** um objeto JSON por linha

| Comando | Resposta |
|---|---|
| `ping` | `{"type":"pong"}` |
| `info` | chip, revisão, cores, MHz, flash, MAC |
| `status` | uptime, heap livre, LED, BLE conectado (também enviado sozinho a cada 2 s) |
| `led on\|off\|toggle` | `{"type":"led","on":true}` |
| `telemetry on\|off` | liga/desliga o status automático |
| `motor <-100..100>` | velocidade alvo em % (negativo = ré); reenviar a cada <500 ms |
| `stop` | para o motor |
| `help` | lista de comandos |

Eventos do motor: `{"type":"motor","target":40,"speed":23}` a 10 Hz enquanto se move.

### Segurança do motor

- **Watchdog:** sem comando `motor` por 500 ms, o firmware para o motor (o app reenvia a cada 150 ms enquanto o botão está pressionado).
- **Bluetooth caiu:** para imediatamente.
- **Rampa:** acelera a 100 %/s e freia a 250 %/s, sem trancos.
- **App:** botões de "homem-morto" (soltou, parou); trocar de aba ou de app manda `stop`.

### Ligação do motor (`firmware/esp32_bridge/motor.h`)

| ESP32 | L298N / TB6612 (`DRIVER_DIR_PWM`) | BTS7960 (`DRIVER_DUAL_PWM`) |
|---|---|---|
| GPIO25 | ENA (PWM) | R_EN + L_EN |
| GPIO26 | IN1 | RPWM |
| GPIO27 | IN2 | LPWM |
| GND | GND | GND |

O GND do ESP32 precisa estar ligado ao GND do driver/bateria.

Bluetooth: **Nordic UART Service**, nome do dispositivo `ESP32-Bridge`.

| | UUID |
|---|---|
| Serviço | `6e400001-b5a3-f393-e0a9-e50e24dcca9e` |
| RX (app escreve) | `6e400002-b5a3-f393-e0a9-e50e24dcca9e` |
| TX (notify) | `6e400003-b5a3-f393-e0a9-e50e24dcca9e` |

## Gravar o firmware

Requer [arduino-cli](https://arduino.github.io/arduino-cli/) com o core `esp32:esp32` (testado com 4.0.0).

```sh
arduino-cli config add board_manager.additional_urls https://espressif.github.io/arduino-esp32/package_esp32_index.json
arduino-cli core install esp32:esp32
arduino-cli compile --fqbn esp32:esp32:esp32:PartitionScheme=min_spiffs --upload --port COM3 firmware/esp32_bridge
```

A partição `min_spiffs` é necessária: com BLE o firmware não cabe na partição padrão de 1,25 MB.

## Rodar o PWA localmente

```sh
python -m http.server 8080 --directory pwa
```

Abra `http://localhost:8080` (rotas: `#/controle` e `#/diagnostico`) no **Chrome ou Edge**. Web Serial e Web Bluetooth só funcionam em `localhost` ou HTTPS.

| Navegador | USB | Bluetooth |
|---|---|---|
| Chrome/Edge (PC) | ✅ | ✅ (se o PC tiver Bluetooth) |
| Chrome (Android) | — | ✅ |
| Safari / iOS | ❌ | ❌ |
