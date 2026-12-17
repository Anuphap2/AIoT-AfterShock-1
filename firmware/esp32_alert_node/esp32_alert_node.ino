/*
 * ASEAN Earthquake & Aftershock AIoT Alert Node (ESP32 / ESP8266)
 * Polls Cloudflare Workers REST API (/api/iot/status) over HTTPS every 15 seconds.
 *
 * Level-1 Safety Hardening:
 *   - One-shot deduplicated buzzer via alertId (never re-buzzes every 15s on same event)
 *   - Fail-safe stale/offline indicator (never shows GREEN when feed is stale or offline)
 *   - Physical mute button support (active-low GPIO 13)
 *
 * Dependencies (Arduino Library Manager):
 *   - ArduinoJson (v7+)
 *   - Optional: Adafruit_SSD1306 + Adafruit_GFX for 128x64 I2C OLED
 */

#include <WiFi.h>
#include <HTTPClient.h>
#include <WiFiClientSecure.h>
#include <ArduinoJson.h>

// --- User Configuration ---
const char* WIFI_SSID     = "YOUR_WIFI_SSID";
const char* WIFI_PASS     = "YOUR_WIFI_PASSWORD";
const char* API_BASE_URL  = "https://asean-aftershock-api.syncspace-api.workers.dev";
const float DEVICE_LAT    = 13.7563;   // Default: Bangkok soft-soil basin
const float DEVICE_LON    = 100.5018;
const unsigned long POLL_INTERVAL_MS = 15000;

// --- GPIO Pinout (ESP32 DevKit v1) ---
const int PIN_LED_GREEN   = 25;
const int PIN_LED_YELLOW  = 26;
const int PIN_LED_RED     = 27;
const int PIN_BUZZER      = 14;
const int PIN_BTN_MUTE    = 13;        // Active-low tactile button to silence alarm

unsigned long lastPollMs = 0;
String lastAlertId = "";
bool muted = false;

void setStaleFailSafe() {
  // Never display GREEN safe state when upstream data is stale or unreachable.
  digitalWrite(PIN_LED_GREEN, LOW);
  digitalWrite(PIN_LED_YELLOW, HIGH);
  digitalWrite(PIN_LED_RED, LOW);
  noTone(PIN_BUZZER);
}

void playOneShotTone(int buzzerMode) {
  if (muted || buzzerMode <= 0) {
    noTone(PIN_BUZZER);
    return;
  }
  if (buzzerMode >= 3) {
    // Critical 3-pulse warning pattern
    for (int i = 0; i < 3; i++) {
      tone(PIN_BUZZER, 1100, 350);
      delay(450);
    }
  } else {
    // Alert 2-pulse warning pattern
    for (int i = 0; i < 2; i++) {
      tone(PIN_BUZZER, 780, 220);
      delay(300);
    }
  }
  noTone(PIN_BUZZER);
}

void setAlertOutputs(int level, bool shouldAlert, const String& alertId, int buzzerMode) {
  digitalWrite(PIN_LED_GREEN,  level == 0 ? HIGH : LOW);
  digitalWrite(PIN_LED_YELLOW, (level == 1 || level == 2) ? HIGH : LOW);
  digitalWrite(PIN_LED_RED,    (level >= 2) ? HIGH : LOW);

  if (shouldAlert && alertId.length() > 0 && alertId != lastAlertId) {
    lastAlertId = alertId;
    muted = false;
    Serial.printf("[ALERT] Firing one-shot buzzer=%d for alertId=%s\n", buzzerMode, alertId.c_str());
    playOneShotTone(buzzerMode);
  } else {
    noTone(PIN_BUZZER);
  }
}

void pollAftershockStatus() {
  if (WiFi.status() != WL_CONNECTED) {
    Serial.println("[WARN] WiFi disconnected; entering stale fail-safe.");
    setStaleFailSafe();
    return;
  }

  WiFiClientSecure client;
  client.setInsecure(); // Replace with Cloudflare root CA certificate for production

  HTTPClient http;
  String url = String(API_BASE_URL) + "/api/iot/status?lat=" + String(DEVICE_LAT, 4) +
               "&lon=" + String(DEVICE_LON, 4);
  http.setTimeout(8000);

  if (!http.begin(client, url)) {
    Serial.println("[ERR] HTTP begin failed");
    setStaleFailSafe();
    return;
  }

  int code = http.GET();
  if (code != HTTP_CODE_OK) {
    Serial.printf("[ERR] HTTP %d\n", code);
    http.end();
    setStaleFailSafe();
    return;
  }

  String payload = http.getString();
  http.end();

  JsonDocument doc;
  DeserializationError err = deserializeJson(doc, payload);
  if (err) {
    Serial.printf("[ERR] JSON parse failed: %s\n", err.c_str());
    setStaleFailSafe();
    return;
  }

  bool stale         = doc["stale"] | true;
  const char* lbl    = doc["label"] | "STALE";
  if (stale || doc["eventId"].isNull()) {
    Serial.printf("[AIOT] Feed stale or empty (%s); LEDs in fail-safe, buzzer off.\n", lbl);
    setStaleFailSafe();
    return;
  }

  int level          = doc["level"] | 0;
  int buzzer         = doc["buzzer"] | 0;
  bool shouldAlert   = doc["shouldAlert"] | false;
  String alertId     = doc["alertId"].is<const char*>() ? String(doc["alertId"].as<const char*>()) : "";
  const char* reason = doc["alertReason"] | "NORMAL";
  const char* watch  = doc["watchLevel"].is<const char*>() ? doc["watchLevel"].as<const char*>() : "NONE";
  float mag          = doc["mag"] | 0.0f;
  float mmi          = doc["mmi"] | 1.0f;
  float distKm       = doc["distKm"] | 0.0f;
  float asProb24h    = doc["asProb24hM4"] | 0.0f;

  Serial.printf("[AIOT] %s(L%d) Watch=%s Reason=%s | M%.1f Dist=%.1fkm MMI=%.2f AS24h=%.1f%% AlertId=%s\n",
                lbl, level, watch, reason, mag, distKm, mmi, asProb24h * 100.0f, alertId.c_str());

  setAlertOutputs(level, shouldAlert, alertId, buzzer);
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_LED_GREEN, OUTPUT);
  pinMode(PIN_LED_YELLOW, OUTPUT);
  pinMode(PIN_LED_RED, OUTPUT);
  pinMode(PIN_BUZZER, OUTPUT);
  pinMode(PIN_BTN_MUTE, INPUT_PULLUP);

  setStaleFailSafe();

  WiFi.begin(WIFI_SSID, WIFI_PASS);
  Serial.print("Connecting to WiFi");
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
  }
  Serial.println("\nWiFi connected.");
  pollAftershockStatus();
}

void loop() {
  if (digitalRead(PIN_BTN_MUTE) == LOW) {
    muted = true;
    noTone(PIN_BUZZER);
  }
  unsigned long now = millis();
  if (now - lastPollMs >= POLL_INTERVAL_MS) {
    lastPollMs = now;
    pollAftershockStatus();
  }
}
