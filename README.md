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
| `status` | uptime, heap livre, LED, rodas `l`/`r`, BLE conectado (também enviado sozinho a cada 2 s) |
| `led on\|off\|toggle` | `{"type":"led","on":true}` |
| `telemetry on\|off` | liga/desliga o status automático |
| `drive <x> <y>` | joystick em %: `x` = curva (+ direita), `y` = frente/ré; reenviar a cada <500 ms |
| `motor <-100..100>` | atalho para `drive 0 <v>` (as duas rodas iguais) |
| `stop` | para as duas rodas |
| `help` | lista de comandos |

Eventos das rodas: `{"type":"motor","l":23,"r":10,"lt":40,"rt":17}` a 10 Hz enquanto se movem (`l`/`r` = velocidade atual com rampa, `lt`/`rt` = alvo).

O app tem dois modos de controle (a escolha fica salva no aparelho):

- **Analógico:** joystick livre, anda e curva ao mesmo tempo.
- **Setas:** frente, ré ou girar no lugar, uma direção por vez (`drive 0 ±v` ou `drive ±v 0`), como uma cadeira de rodas é conduzida.

Tração diferencial: `esquerda = y + x`, `direita = y - x`, reduzidas na mesma proporção se passarem de 100%. No app a curva é atenuada (×0,6) para facilitar o controle.

### Segurança

- **Watchdog:** sem comando por 500 ms, o firmware para as rodas (o app reenvia a cada 100 ms enquanto o joystick está em uso).
- **Bluetooth caiu:** para imediatamente.
- **Rampa:** acelera a 100 %/s e freia a 250 %/s, sem trancos.
- **App:** joystick de "homem-morto" (soltou, parou); trocar de aba ou de app manda `stop`.

### Ligação dos motores (`firmware/esp32_bridge/motor.h`)

A cadeira usa **duas pontes BTS7960**, uma por motor, com `R_EN` e `L_EN` de cada ponte ligados juntos. Os pinos são os da fiação já montada pela equipe:

| ESP32 | Ponte BTS7960 | Função |
|---|---|---|
| **Motor A (esquerdo)** | | |
| GPIO14 | R_EN + L_EN | habilita a ponte |
| GPIO27 | RPWM | PWM para frente |
| GPIO26 | LPWM | PWM para trás |
| **Motor B (direito)** | | |
| GPIO32 | R_EN + L_EN | habilita a ponte |
| GPIO25 | RPWM | PWM para frente |
| GPIO33 | LPWM | PWM para trás |
| GND | GND | terra comum |

Para usar um driver tipo L298N/TB6612 em vez disso, troque `MOTOR_DRIVER` para `DRIVER_DIR_PWM` no `motor.h` (EN vira o PWM, A/B viram IN1/IN2).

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
