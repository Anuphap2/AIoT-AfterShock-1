#pragma once

// Prototype threshold for local vibration only. Not a conversion to MMI.
struct VibrationDetector {
  static constexpr float thresholdMg = 60;
  bool active = false;
  unsigned consecutive = 0;

  bool update(float rmsMg, bool valid, bool buzzerNoise) {
    if (!valid) {
      consecutive = 0;
      active = false;
    } else if (buzzerNoise) {
      // Ignore the box's own sound and never count it towards a trigger.
      consecutive = 0;
    } else if (active ? rmsMg < thresholdMg / 2 : rmsMg >= thresholdMg) {
      if (++consecutive >= 2) {
        active = !active;
        consecutive = 0;
      }
    } else {
      consecutive = 0;
    }
    return active;
  }
};
