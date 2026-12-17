/*
 * ASEAN Earthquake & Aftershock AIoT Alert Node (ESP32 / ESP8266)
 * Polls Cloudflare Workers REST API (/api/iot/status) over HTTPS every 15 seconds.
 * No dedicated MQTT broker required; fits within Cloudflare Free tier.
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
const char* API_BASE_URL  = "https://asean-aftershock-api.YOUR_SUBDOMAIN.workers.dev";
const float DEVICE_LAT    = 13.7563;   // Default: Bangkok soft-soil basin
const float DEVICE_LON    = 100.5018;
const unsigned long POLL_INTERVAL_MS = 15000;

// --- GPIO Pinout (ESP32 DevKit v1) ---
const int PIN_LED_GREEN   = 25;
const int PIN_LED_YELLOW  = 26;
const int PIN_LED_RED     = 27;
const int PIN_BUZZER      = 14;

unsigned long lastPollMs = 0;

void setAlertOutputs(int level, int buzzerMode) {
  digitalWrite(PIN_LED_GREEN,  level == 0 ? HIGH : LOW);
  digitalWrite(PIN_LED_YELLOW, (level == 1 || level == 2) ? HIGH : LOW);
  digitalWrite(PIN_LED_RED,    (level >= 2) ? HIGH : LOW);

  if (buzzerMode >= 3) {
    tone(PIN_BUZZER, 1000, 600);
  } else if (buzzerMode == 2) {
    tone(PIN_BUZZER, 700, 250);
  } else {
    noTone(PIN_BUZZER);
  }
}

void pollAftershockStatus() {
  if (WiFi.status() != WL_CONNECTED) {
    Serial.println("[WARN] WiFi disconnected; keeping safe fallback state.");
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
    return;
  }

  int code = http.GET();
  if (code != HTTP_CODE_OK) {
    Serial.printf("[ERR] HTTP %d\n", code);
    http.end();
    return;
  }

  String payload = http.getString();
  http.end();

  JsonDocument doc;
  DeserializationError err = deserializeJson(doc, payload);
  if (err) {
    Serial.printf("[ERR] JSON parse failed: %s\n", err.c_str());
    return;
  }

  int level        = doc["level"] | 0;
  int buzzer       = doc["buzzer"] | 0;
  const char* lbl  = doc["label"] | "NORMAL";
  float mag        = doc["mag"] | 0.0f;
  float mmi        = doc["mmi"] | 1.0f;
  float distKm     = doc["distKm"] | 0.0f;
  float asProb24h  = doc["asProb24hM4"] | 0.0f;

  Serial.printf("[AIOT] Status=%s (L%d) | M%.1f | Dist=%.1fkm | MMI=%.2f | AS24h=%.1f%%\n",
                lbl, level, mag, distKm, mmi, asProb24h * 100.0f);

  setAlertOutputs(level, buzzer);
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_LED_GREEN, OUTPUT);
  pinMode(PIN_LED_YELLOW, OUTPUT);
  pinMode(PIN_LED_RED, OUTPUT);
  pinMode(PIN_BUZZER, OUTPUT);

  setAlertOutputs(0, 0);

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
  unsigned long now = millis();
  if (now - lastPollMs >= POLL_INTERVAL_MS) {
    lastPollMs = now;
    pollAftershockStatus();
  }
}
