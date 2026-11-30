#pragma once
// Controle de motor DC via ponte H, com rampa e watchdog.
//
// Velocidade em % de -100 (ré) a 100 (frente). O app precisa reenviar o
// comando enquanto o joystick estiver em uso: sem comando novo por
// MOTOR_WATCHDOG_MS o motor desacelera até parar (cadeira não pode
// continuar andando se o celular travar ou a conexão cair).

#include <Arduino.h>

// ---- Tipo de driver -------------------------------------------------------
// DIR_PWM : L298N, L293D, TB6612, MDD10A...  IN1/IN2 = direção, EN = PWM
// DUAL_PWM: BTS7960 / IBT-2                   RPWM/LPWM = PWM, EN = R_EN+L_EN
#define DRIVER_DIR_PWM 1
#define DRIVER_DUAL_PWM 2
#define MOTOR_DRIVER DRIVER_DUAL_PWM  // a cadeira usa duas pontes BTS7960

// Pinos = fiação já montada na cadeira (mesma do código anterior com Bluepad32).
//                 EN                   A (frente)        B (ré)
//   BTS7960:      R_EN + L_EN          RPWM              LPWM
//   L298N:        ENA/ENB (PWM)        IN1/IN3           IN2/IN4
#define MOTOR_L_EN 14  // motor A (esquerdo)
#define MOTOR_L_A 27
#define MOTOR_L_B 26
#define MOTOR_R_EN 32  // motor B (direito)
#define MOTOR_R_A 25
#define MOTOR_R_B 33

#define MOTOR_PWM_FREQ 20000  // 20 kHz: fora da faixa audível
#define MOTOR_PWM_BITS 10     // duty 0..1023
#define MOTOR_ACCEL 100.0f    // %/s ao acelerar (0 -> 100% em 1 s)
#define MOTOR_DECEL 250.0f    // %/s ao frear (100% -> 0 em 0,4 s)
#define MOTOR_WATCHDOG_MS 500

class Motor {
public:
  Motor(uint8_t en, uint8_t a, uint8_t b) : pinEn(en), pinA(a), pinB(b) {}

  void begin() {
    pinMode(pinA, OUTPUT);
    pinMode(pinB, OUTPUT);
    pinMode(pinEn, OUTPUT);
    digitalWrite(pinA, LOW);
    digitalWrite(pinB, LOW);
    digitalWrite(pinEn, LOW);
#if MOTOR_DRIVER == DRIVER_DIR_PWM
    ledcAttach(pinEn, MOTOR_PWM_FREQ, MOTOR_PWM_BITS);
#else
    ledcAttach(pinA, MOTOR_PWM_FREQ, MOTOR_PWM_BITS);
    ledcAttach(pinB, MOTOR_PWM_FREQ, MOTOR_PWM_BITS);
    digitalWrite(pinEn, HIGH);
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
  uint8_t pinEn, pinA, pinB;
  int target = 0;
  float speed = 0;
  unsigned long lastCmd = 0, lastTick = 0;

  void apply(float pct) {
    uint32_t duty = (uint32_t)(fabsf(pct) * ((1 << MOTOR_PWM_BITS) - 1) / 100.0f);
#if MOTOR_DRIVER == DRIVER_DIR_PWM
    // Parado: IN1 = IN2 = LOW (roda solta)
    digitalWrite(pinA, pct > 0 ? HIGH : LOW);
    digitalWrite(pinB, pct < 0 ? HIGH : LOW);
    ledcWrite(pinEn, duty);
#else
    ledcWrite(pinA, pct > 0 ? duty : 0);
    ledcWrite(pinB, pct < 0 ? duty : 0);
#endif
  }
};

// Tração diferencial: joystick (x = curva, y = frente/ré) -> rodas L/R.
// Se a soma passar de 100%, reduz as duas na mesma proporção para manter
// o raio da curva.
inline void mixDrive(int x, int y, int &left, int &right) {
  x = constrain(x, -100, 100);
  y = constrain(y, -100, 100);
  int l = y + x, r = y - x;
  int m = max(abs(l), abs(r));
  if (m > 100) {
    l = l * 100 / m;
    r = r * 100 / m;
  }
  left = l;
  right = r;
}
