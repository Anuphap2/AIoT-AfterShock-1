#pragma once
#include <atomic>

// One GPIO owner. Local alerts remain responsive during HTTPS and NTP waits.
namespace Alarm {
constexpr int green = 25, yellow = 26, orange = 33, red = 27;
constexpr int buzzer = 14, button = 13;
std::atomic<int> apiLed{-1};  // -1 means stale, 0 means all off during a bench test
std::atomic<bool> apiTone{false}, local{false}, sounding{false}, testing{false};

void drive(void *) {
  bool previous = false, chirp = false, haveChirped = false;
  unsigned long started = 0;
  while (true) {
    const unsigned long now = millis();
    const bool active = local.load() && !testing.load();
    const bool pressed = digitalRead(button) == LOW;
    const bool remote = apiTone.load();
    if (active && !previous && !pressed && !remote &&
        (!haveChirped || now - started >= 30000)) {
      started = now;
      haveChirped = chirp = true;
    }
    previous = active;
    if (pressed || !active || remote || now - started >= 200) chirp = false;
    sounding = !pressed && (remote || chirp);
    digitalWrite(buzzer, sounding.load() ? HIGH : LOW);
    int pin = apiLed.load();
    if (active && pin != red) pin = orange;
    if (pin == -1) pin = (now / 500) % 2 ? yellow : 0;
    for (int output : {green, yellow, orange, red}) digitalWrite(output, output == pin ? HIGH : LOW);
    vTaskDelay(pdMS_TO_TICKS(10));
  }
}
} // namespace Alarm
