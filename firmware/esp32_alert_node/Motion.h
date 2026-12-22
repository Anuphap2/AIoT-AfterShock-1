#pragma once
#include <Wire.h>
#include <Adafruit_SSD1306.h>

// Only this task touches I2C. Network retries must not stop local measurements.
#include "Alarm.h"
#include "VibrationDetector.h"
#include <sys/time.h>
namespace Motion {
struct Reading {
  int64_t measuredMs;
  float x, y, z, peakMg, rmsMg;
  bool alert, buzzerNoise;
};
// Capacity one. A slow upload must never create a backlog of stale alerts.
QueueHandle_t latest = nullptr;
constexpr uint8_t address = 0x53;
Adafruit_SSD1306 oled(128, 64, &Wire, -1);

bool readBytes(uint8_t reg, uint8_t *dst, size_t count) {
  Wire.beginTransmission(address);
  Wire.write(reg);
  if (Wire.endTransmission(false) != 0 || Wire.requestFrom(address, count) != count) return false;
  for (size_t i = 0; i < count; i++) dst[i] = Wire.read();
  return true;
}

bool writeByte(uint8_t reg, uint8_t value) {
  Wire.beginTransmission(address);
  Wire.write(reg);
  Wire.write(value);
  return Wire.endTransmission() == 0;
}

bool configure() {
  uint8_t id = 0;
  return readBytes(0x00, &id, 1) && id == 0xE5 &&
         writeByte(0x2D, 0) &&       // standby
         writeByte(0x31, 0x08) &&    // full resolution, +/-2 g
         writeByte(0x2C, 0x0A) &&    // 100 Hz
         writeByte(0x2D, 0x08);      // measurement mode
}

bool startScreen() {
  for (uint8_t addr : {0x3C, 0x3D}) {
    Wire.beginTransmission(addr);
    if (Wire.endTransmission() == 0 && oled.begin(SSD1306_SWITCHCAPVCC, addr, false, false)) {
      oled.setTextColor(SSD1306_WHITE);
      return true;
    }
  }
  return false;
}

void sample(void *) {
  Wire.begin(21, 22, 400000);
  Wire.setTimeOut(30);
  bool screen = startScreen();
  bool online = configure();
  bool settled = false;
  float baseline[3] = {}, axis[3] = {}, peak = 0;
  VibrationDetector detector;
  float energy = 0;
  unsigned samples = 0;
  bool contaminated = false;
  unsigned long lastReport = millis(), lastSample = lastReport;
  while (true) {
    const unsigned long now = millis();
    if (Alarm::sounding || Alarm::testing) contaminated = true;
    uint8_t status = 0, raw[6];
    if (online) {
      if (!readBytes(0x30, &status, 1)) {
        online = false;
      } else if (status & 0x80) {
        online = readBytes(0x32, raw, sizeof(raw));
        if (online) {
          lastSample = now;
          float magnitudeSquared = 0;
          for (int i = 0; i < 3; ++i) {
            const int16_t counts = int16_t(raw[2*i] | (raw[2*i+1] << 8));
            axis[i] = counts * 3.9f; // typical mg/LSB
            if (!settled) baseline[i] = axis[i];
            const float delta = axis[i] - baseline[i];
            baseline[i] += 0.03f * delta;
            magnitudeSquared += delta * delta;
          }
          settled = true;
          energy += magnitudeSquared;
          ++samples;
          peak = fmaxf(peak, sqrtf(magnitudeSquared));
        }
      }
      if (now - lastSample > 250) online = false;
    }
    if (!online) Alarm::local = detector.update(0, false, false);
    if (now - lastReport >= 1000) {
      const bool valid = online && settled && samples >= 60 && now - lastReport <= 1300;
      const float rms = valid ? sqrtf(energy / samples) : 0;
      Alarm::local = detector.update(rms, valid, contaminated);
      lastReport = now;
      char line[96] = "ADXL345 OFFLINE";
      if (valid) {
        timeval tv;
        gettimeofday(&tv, nullptr);
        const Reading reading{int64_t(tv.tv_sec)*1000 + tv.tv_usec/1000, axis[0], axis[1],
                              axis[2], peak, rms, detector.active, contaminated};
        if (latest) xQueueOverwrite(latest, &reading);
        snprintf(line, sizeof(line), "X%5.0f Y%5.0f\nZ%5.0f mg\nRMS %4.0f Peak %4.0f\n%s",
                 axis[0], axis[1], axis[2], rms, peak,
                 detector.active ? "LOCAL VIBRATION!" : contaminated ? "BUZZER ACTIVE" : "");
      } else {
        settled = false;
        online = configure();
        lastSample = millis();
      }
      Serial.printf("[LOCAL] %s\n", line);
      if (screen) {
        oled.clearDisplay();
        oled.setCursor(0, 0);
        oled.println("LOCAL / ADXL345");
        oled.println();
        oled.println(line);
        oled.display();
      }
      peak = energy = 0;
      samples = 0;
      contaminated = false;
    }
    vTaskDelay(pdMS_TO_TICKS(5));
  }
}
} // namespace Motion
