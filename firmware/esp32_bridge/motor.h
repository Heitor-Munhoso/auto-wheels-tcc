#pragma once
// Controle de um motor DC via ponte H, com rampa e watchdog.
//
// Velocidade em % de -100 (ré) a 100 (frente). O app precisa reenviar o
// comando enquanto o botão estiver pressionado: sem comando novo por
// MOTOR_WATCHDOG_MS o motor desacelera até parar (cadeira não pode
// continuar andando se o celular travar ou a conexão cair).

#include <Arduino.h>

// ---- Tipo de driver -------------------------------------------------------
// DIR_PWM : L298N, L293D, TB6612, MDD10A...  IN1/IN2 = direção, EN = PWM
// DUAL_PWM: BTS7960 / IBT-2                   RPWM/LPWM = PWM, EN = R_EN+L_EN
#define DRIVER_DIR_PWM 1
#define DRIVER_DUAL_PWM 2
#define MOTOR_DRIVER DRIVER_DIR_PWM

// Mesma fiação nos dois modos:
//   GPIO25 -> ENA (L298N)        | R_EN + L_EN (BTS7960)
//   GPIO26 -> IN1 (L298N)        | RPWM (BTS7960)
//   GPIO27 -> IN2 (L298N)        | LPWM (BTS7960)
#define MOTOR_PIN_EN 25
#define MOTOR_PIN_A 26
#define MOTOR_PIN_B 27

#define MOTOR_PWM_FREQ 20000  // 20 kHz: fora da faixa audível
#define MOTOR_PWM_BITS 10     // duty 0..1023
#define MOTOR_ACCEL 100.0f    // %/s ao acelerar (0 -> 100% em 1 s)
#define MOTOR_DECEL 250.0f    // %/s ao frear (100% -> 0 em 0,4 s)
#define MOTOR_WATCHDOG_MS 500

class Motor {
public:
  void begin() {
    pinMode(MOTOR_PIN_A, OUTPUT);
    pinMode(MOTOR_PIN_B, OUTPUT);
    pinMode(MOTOR_PIN_EN, OUTPUT);
    digitalWrite(MOTOR_PIN_A, LOW);
    digitalWrite(MOTOR_PIN_B, LOW);
    digitalWrite(MOTOR_PIN_EN, LOW);
#if MOTOR_DRIVER == DRIVER_DIR_PWM
    ledcAttach(MOTOR_PIN_EN, MOTOR_PWM_FREQ, MOTOR_PWM_BITS);
#else
    ledcAttach(MOTOR_PIN_A, MOTOR_PWM_FREQ, MOTOR_PWM_BITS);
    ledcAttach(MOTOR_PIN_B, MOTOR_PWM_FREQ, MOTOR_PWM_BITS);
    digitalWrite(MOTOR_PIN_EN, HIGH);
#endif
    apply(0);
    lastTick = millis();
  }

  void setTarget(int pct) {
    target = constrain(pct, -100, 100);
    lastCmd = millis();
  }

  void stop() { target = 0; }

  // Chamar no loop. Retorna true se o watchdog acabou de disparar.
  bool update() {
    unsigned long now = millis();
    float dt = (now - lastTick) / 1000.0f;
    lastTick = now;

    bool timedOut = false;
    if (target != 0 && now - lastCmd > MOTOR_WATCHDOG_MS) {
      target = 0;
      timedOut = true;
    }

    // Frear (inclusive inverter o sentido) usa a rampa mais rápida
    bool braking = (speed > 0 && target < speed) || (speed < 0 && target > speed);
    float step = (braking ? MOTOR_DECEL : MOTOR_ACCEL) * dt;
    if (target > speed) speed = min(speed + step, (float)target);
    else if (target < speed) speed = max(speed - step, (float)target);

    apply(speed);
    return timedOut;
  }

  int getTarget() const { return target; }
  int getSpeed() const { return (int)roundf(speed); }
  bool isMoving() const { return target != 0 || speed != 0; }

private:
  int target = 0;
  float speed = 0;
  unsigned long lastCmd = 0, lastTick = 0;

  void apply(float pct) {
    uint32_t duty = (uint32_t)(fabsf(pct) * ((1 << MOTOR_PWM_BITS) - 1) / 100.0f);
#if MOTOR_DRIVER == DRIVER_DIR_PWM
    // Parado: IN1 = IN2 = LOW (roda solta)
    digitalWrite(MOTOR_PIN_A, pct > 0 ? HIGH : LOW);
    digitalWrite(MOTOR_PIN_B, pct < 0 ? HIGH : LOW);
    ledcWrite(MOTOR_PIN_EN, duty);
#else
    ledcWrite(MOTOR_PIN_A, pct > 0 ? duty : 0);
    ledcWrite(MOTOR_PIN_B, pct < 0 ? duty : 0);
#endif
  }
};
