/*
 * ASEAN Earthquake & Aftershock AIoT Alert Node (ESP32 / ESP8266)
 * Polls Cloudflare Workers REST API (/api/iot/status) over HTTPS every 15 seconds.
 *
 * Level-1 Safety Hardening:
 *   - One-shot deduplicated buzzer via alertId persisted in NVS across reboots
 *   - Fail-safe blinking YELLOW stale/offline indicator (distinct from solid L1 WATCH)
 *   - Verified TLS via ISRG Root X2 (Let's Encrypt ECDSA root, expires 2040-09-17)
 *   - Hardware task watchdog (60s) + non-blocking WiFi reconnect retry
 *   - Physical mute button support (active-low GPIO 13)
 *
 * Dependencies (Arduino Library Manager):
 *   - ArduinoJson (v7+)
 *   - Adafruit_SSD1306 + Adafruit_GFX for 128x64 I2C OLED
 */

#include "Motion.h"
#include <WiFi.h>
#include <HTTPClient.h>
#include <WiFiClientSecure.h>
#include <ArduinoJson.h>
#include <Preferences.h>
#include <esp_task_wdt.h>
#include <time.h>

// Set to 1 ONLY for local lab debugging behind an intercepting proxy.
#define USE_INSECURE_TLS 0
#define WDT_TIMEOUT_SEC  60

// Verified root CA for asean-aftershock-api.syncspace-api.workers.dev (ISRG Root X2)
// Thumbprint (SHA-1): BDB1B93CD5978D45C6261455F8DB95C75AD153AF | Valid until: 2040-09-17
static const char* ROOT_CA_PEM =
"-----BEGIN CERTIFICATE-----\n"
"MIICGzCCAaGgAwIBAgIQQdKd0XLq7qeAwSxs6S+HUjAKBggqhkjOPQQDAzBPMQsw\n"
"CQYDVQQGEwJVUzEpMCcGA1UEChMgSW50ZXJuZXQgU2VjdXJpdHkgUmVzZWFyY2gg\n"
"R3JvdXAxFTATBgNVBAMTDElTUkcgUm9vdCBYMjAeFw0yMDA5MDQwMDAwMDBaFw00\n"
"MDA5MTcxNjAwMDBaME8xCzAJBgNVBAYTAlVTMSkwJwYDVQQKEyBJbnRlcm5ldCBT\n"
"ZWN1cml0eSBSZXNlYXJjaCBHcm91cDEVMBMGA1UEAxMMSVNSRyBSb290IFgyMHYw\n"
"EAYHKoZIzj0CAQYFK4EEACIDYgAEzZvVn4CDCuwJSvMWSj5cz3es3mcFDR0HttwW\n"
"+1qLFNvicWDEukWVEYmO6gbf9yoWHKS5xcUy4APgHoIYOIvXRdgKam7mAHf7AlF9\n"
"ItgKbppbd9/w+kHsOdx1ymgHDB/qo0IwQDAOBgNVHQ8BAf8EBAMCAQYwDwYDVR0T\n"
"AQH/BAUwAwEB/zAdBgNVHQ4EFgQUfEKWrt5LSDv6kviejM9ti6lyN5UwCgYIKoZI\n"
"zj0EAwMDaAAwZQIwe3lORlCEwkSHRhtFcP9Ymd70/aTSVaYgLXTWNLxBo1BfASdW\n"
"tL4ndQavEi51mI38AjEAi/V3bNTIZargCyzuFJ0nN6T5U6VR5CmD1/iQMVtCnwr1\n"
"/q4AaOeMSQ+2b1tbFfLn\n"
"-----END CERTIFICATE-----\n";

// --- User Configuration ---
#if __has_include("secrets.h")
#include "secrets.h"
#else
const char* WIFI_SSID     = "YOUR_WIFI_SSID";
const char* WIFI_PASS     = "YOUR_WIFI_PASSWORD";
const char* API_BASE_URL  = "https://asean-aftershock-api.syncspace-api.workers.dev";
const char* DEVICE_ID     = "esp32-node-01";
// Match the Worker secret IOT_DEVICE_TOKEN. Empty disables telemetry upload.
const char* DEVICE_TOKEN  = "";
#endif
#ifndef MOTION_UPLOAD_TOKEN
#define MOTION_UPLOAD_TOKEN DEVICE_TOKEN
#endif
const float DEVICE_LAT    = 13.7563;   // Default: Bangkok soft-soil basin
const float DEVICE_LON    = 100.5018;
const unsigned long POLL_INTERVAL_MS = 15000;
const unsigned long WIFI_CONNECT_TIMEOUT_MS = 20000;
const unsigned long WIFI_RETRY_INTERVAL_MS = 30000;
Preferences prefs;
unsigned long lastPollMs = 0;
unsigned long lastWifiRetryMs = 0;
bool timeSynced = false;
String lastAlertId = "";
bool muted = false;

// Persistent 4-entry NVS ring buffer for ACK retries so newer events never overwrite
// older unsent ACKs, and flushing sends at most 1 ACK per poll cycle off the critical path.
#define ACK_QUEUE_CAP 4

struct PendingAckSlot {
  String alertId;
  String eventId;
  String ackStatus;
  bool buzzerFired;
  long long devMs;
  long long srvMs;
};

PendingAckSlot ackQueue[ACK_QUEUE_CAP];
int ackHead = 0; // oldest entry
int ackCount = 0;
unsigned long ackDroppedCount = 0;

void persistLastAlertId(const String& alertId) {
  lastAlertId = alertId;
  prefs.putString("lastAlertId", alertId);
}

void setAlertLifecycleState(const char* state, const String& alertId) {
  prefs.putString("alertState", state);
  prefs.putString("activeAlert", alertId);
}

void persistAckEntry(int idx, const PendingAckSlot& slot) {
  String p = String("q") + String(idx);
  prefs.putString((p + "Id").c_str(), slot.alertId);
  prefs.putString((p + "Ev").c_str(), slot.eventId);
  prefs.putString((p + "St").c_str(), slot.ackStatus);
  prefs.putBool((p + "Bz").c_str(), slot.buzzerFired);
  prefs.putLong64((p + "Dm").c_str(), slot.devMs);
  prefs.putLong64((p + "Sm").c_str(), slot.srvMs);
}

void persistAckMeta() {
  prefs.putInt("qHead", ackHead);
  prefs.putInt("qCnt", ackCount);
  prefs.putULong("qDrop", ackDroppedCount);
}

void enqueueAck(
  const String& alertId,
  const String& eventId,
  const char* ackStatus,
  bool buzzerFired,
  long long devMs,
  long long srvMs
) {
  if (alertId.length() == 0) return;
  // Deduplicate inside the queue by (alertId, ackStatus)
  for (int i = 0; i < ackCount; i++) {
    int idx = (ackHead + i) % ACK_QUEUE_CAP;
    if (ackQueue[idx].alertId == alertId && ackQueue[idx].ackStatus == ackStatus) {
      return;
    }
  }
  int writeIdx;
  if (ackCount < ACK_QUEUE_CAP) {
    writeIdx = (ackHead + ackCount) % ACK_QUEUE_CAP;
    ackCount++;
  } else {
    // Ring full: overwrite oldest entry explicitly and persist drop count.
    writeIdx = ackHead;
    ackDroppedCount++;
    Serial.printf("[WARN] ACK ring full; dropped oldest alertId=%s status=%s totalDropped=%lu\n",
                  ackQueue[writeIdx].alertId.c_str(), ackQueue[writeIdx].ackStatus.c_str(), ackDroppedCount);
    ackHead = (ackHead + 1) % ACK_QUEUE_CAP;
  }
  ackQueue[writeIdx] = { alertId, eventId, String(ackStatus), buzzerFired, devMs, srvMs };
  persistAckEntry(writeIdx, ackQueue[writeIdx]);
  persistAckMeta();
}

void loadAckQueue() {
  ackHead = prefs.getInt("qHead", 0);
  ackCount = prefs.getInt("qCnt", 0);
  ackDroppedCount = prefs.getULong("qDrop", 0);
  if (ackHead < 0 || ackHead >= ACK_QUEUE_CAP) ackHead = 0;
  if (ackCount < 0 || ackCount > ACK_QUEUE_CAP) ackCount = 0;
  for (int i = 0; i < ackCount; i++) {
    int idx = (ackHead + i) % ACK_QUEUE_CAP;
    String p = String("q") + String(idx);
    ackQueue[idx].alertId = prefs.getString((p + "Id").c_str(), "");
    ackQueue[idx].eventId = prefs.getString((p + "Ev").c_str(), "");
    ackQueue[idx].ackStatus = prefs.getString((p + "St").c_str(), "received");
    ackQueue[idx].buzzerFired = prefs.getBool((p + "Bz").c_str(), false);
    ackQueue[idx].devMs = prefs.getLong64((p + "Dm").c_str(), 0LL);
    ackQueue[idx].srvMs = prefs.getLong64((p + "Sm").c_str(), 0LL);
  }
}

long long currentUnixMs() {
  time_t nowSec = time(nullptr);
  if (nowSec < 1700000000) return 0LL;
  return (long long)nowSec * 1000LL;
}

void ensureTimeSynced() {
  if (timeSynced || USE_INSECURE_TLS) return;
  time_t now = time(nullptr);
  if (now >= 1700000000) {
    timeSynced = true;
    return;
  }
  configTime(0, 0, "pool.ntp.org", "time.google.com");
  unsigned long start = millis();
  while (time(nullptr) < 1700000000 && millis() - start < 8000) {
    esp_task_wdt_reset();
    delay(200);
  }
  timeSynced = (time(nullptr) >= 1700000000);
  if (!timeSynced) {
    Serial.println("[WARN] NTP sync pending; TLS certificate date check may fail until synced.");
  }
}

void setStaleFailSafe() {
  Alarm::apiLed = -1;
  Alarm::apiTone = false;
}

bool waitResponsive(unsigned long durationMs) {
  unsigned long start = millis();
  while (millis() - start < durationMs) {
    if (digitalRead(Alarm::button) == LOW) {
      muted = true;
      Alarm::apiTone = false;
      return false;
    }
    delay(10);
  }
  return true;
}

void playOneShotTone(int buzzerMode) {
  if (muted || buzzerMode <= 0) {
    Alarm::apiTone = false;
    return;
  }
  if (buzzerMode >= 3) {
    // Critical 3-pulse warning pattern
    for (int i = 0; i < 3 && !muted; i++) {
      Alarm::apiTone = true;
      if (!waitResponsive(350)) break;
      Alarm::apiTone = false;
      if (!waitResponsive(100)) break;
    }
  } else {
    // Alert 2-pulse warning pattern
    for (int i = 0; i < 2 && !muted; i++) {
      Alarm::apiTone = true;
      if (!waitResponsive(220)) break;
      Alarm::apiTone = false;
      if (!waitResponsive(80)) break;
    }
  }
  Alarm::apiTone = false;
}

bool sendAlertAck(
  const String& alertId,
  const String& eventId,
  const char* ackStatus,
  bool buzzerFired,
  long long deviceReceivedMs,
  long long serverSentMs
) {
  if (WiFi.status() != WL_CONNECTED || alertId.length() == 0) return false;

  WiFiClientSecure client;
#if USE_INSECURE_TLS
  client.setInsecure();
#else
  client.setCACert(ROOT_CA_PEM);
#endif

  HTTPClient http;
  String url = String(API_BASE_URL) + "/api/iot/ack";
  http.setTimeout(3000);
  if (!http.begin(client, url)) {
    Serial.println("[ACK] HTTP begin failed");
    return false;
  }
  http.addHeader("Content-Type", "application/json");
  const char* ackToken = strlen(DEVICE_TOKEN) > 0 ? DEVICE_TOKEN : MOTION_UPLOAD_TOKEN;
  if (strlen(ackToken) > 0) {
    http.addHeader("Authorization", String("Bearer ") + ackToken);
  }

  JsonDocument ackDoc;
  ackDoc["alertId"] = alertId;
  ackDoc["deviceId"] = DEVICE_ID;
  ackDoc["eventId"] = eventId;
  ackDoc["ackStatus"] = ackStatus;
  ackDoc["buzzerFired"] = buzzerFired;
  if (serverSentMs > 0) {
    ackDoc["serverSentMs"] = serverSentMs;
  }
  if (deviceReceivedMs > 0) {
    ackDoc["deviceReceivedMs"] = deviceReceivedMs;
  }

  String body;
  serializeJson(ackDoc, body);
  int code = http.POST(body);
  http.end();
  Serial.printf("[ACK] status=%s alertId=%s http=%d\n", ackStatus, alertId.c_str(), code);
  return (code >= 200 && code < 300);
}

void flushOneQueuedAck() {
  if (ackCount <= 0 || WiFi.status() != WL_CONNECTED) return;
  PendingAckSlot& slot = ackQueue[ackHead];
  if (slot.alertId.length() == 0 ||
      sendAlertAck(slot.alertId, slot.eventId, slot.ackStatus.c_str(),
                   slot.buzzerFired, slot.devMs, slot.srvMs)) {
    slot.alertId = "";
    persistAckEntry(ackHead, slot);
    ackHead = (ackHead + 1) % ACK_QUEUE_CAP;
    ackCount--;
    persistAckMeta();
  }
}

void setAlertOutputs(
  int level,
  const char* tier,
  const char* led,
  bool shouldAlert,
  const String& alertId,
  const String& eventId,
  const char* deliveryPhase,
  int buzzerMode,
  long long deviceReceivedMs,
  long long serverSentMs
) {
  bool isElevatedTier = (strcmp(tier, "ELEVATED") == 0);
  bool isWatchTier    = (strcmp(tier, "WATCH") == 0);
  bool ledRed         = (strcmp(led, "RED") == 0) || level >= 3 || isElevatedTier;
  bool ledOrange      = !ledRed && (strcmp(led, "ORANGE") == 0 || level == 2);
  bool ledYellow      = !ledRed && !ledOrange && ((strcmp(led, "YELLOW") == 0) || level == 1 || isWatchTier);
  Alarm::apiLed = ledRed ? Alarm::red : ledOrange ? Alarm::orange :
                  ledYellow ? Alarm::yellow : Alarm::green;

  // Strict 3-tier safety rule: WATCH tier is ALWAYS silent (yellow LED only, buzzer off).
  // Buzzer fires ONLY for ELEVATED tier or a mainshock clearly felt here. The server sets shouldAlert
  // after the shaking (POST_ARRIVAL) only for M5+, with the same alertId so it never sounds twice.
  bool allowBuzzer = shouldAlert && (isElevatedTier || strcmp(deliveryPhase, "PRE_ARRIVAL") == 0 ||
                                     strcmp(deliveryPhase, "POST_ARRIVAL") == 0);

  if (allowBuzzer && alertId.length() > 0 && alertId != lastAlertId) {
    // Critical path: trigger buzzer IMMEDIATELY before any ACK HTTP POST!
    // Persist `buzzer_started` BEFORE sounding so a power cut mid-alarm re-alerts on reboot.
    setAlertLifecycleState("buzzer_started", alertId);
    muted = false;
    Serial.printf("[ALERT] Firing IMMEDIATE buzzer=%d for alertId=%s\n", buzzerMode, alertId.c_str());
    playOneShotTone(buzzerMode);
    long long outcomeMs = currentUnixMs();

    // Mark completed only AFTER buzzer finishes (or user mutes).
    persistLastAlertId(alertId);
    setAlertLifecycleState("completed", alertId);

    // Enqueue both stages persistently; flush at most 1 per poll cycle to avoid blocking.
    enqueueAck(alertId, eventId, "received", false, deviceReceivedMs, serverSentMs);
    enqueueAck(alertId, eventId, muted ? "muted" : "buzzer_fired", !muted, outcomeMs, serverSentMs);
  } else {
    Alarm::apiTone = false;
    if (strcmp(deliveryPhase, "POST_ARRIVAL") == 0 && alertId.length() > 0 && alertId != lastAlertId) {
      persistLastAlertId(alertId);
      setAlertLifecycleState("completed", alertId);
      enqueueAck(alertId, eventId, "received", false, deviceReceivedMs, serverSentMs);
    }
    // Flush at most 1 queued ACK per poll cycle when no buzzer just fired.
    flushOneQueuedAck();
  }
}

void pollAftershockStatus() {
  if (WiFi.status() != WL_CONNECTED) {
    Serial.println("[WARN] WiFi disconnected; entering stale fail-safe.");
    setStaleFailSafe();
    unsigned long now = millis();
    if (now - lastWifiRetryMs >= WIFI_RETRY_INTERVAL_MS) {
      lastWifiRetryMs = now;
      WiFi.disconnect();
      WiFi.begin(WIFI_SSID, WIFI_PASS);
    }
    return;
  }

  ensureTimeSynced();

  WiFiClientSecure client;
#if USE_INSECURE_TLS
  client.setInsecure();
#else
  client.setCACert(ROOT_CA_PEM);
#endif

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

  // Capture pure receipt timestamp immediately after HTTP 200 BEFORE JSON parse or buzzer.
  long long deviceReceivedMs = currentUnixMs();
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
  String eventId     = doc["eventId"].is<const char*>() ? String(doc["eventId"].as<const char*>()) : "";
  const char* reason = doc["alertReason"] | "NORMAL";
  const char* phase  = doc["deliveryPhase"] | "NONE";
  const char* watch  = doc["watchLevel"].is<const char*>() ? doc["watchLevel"].as<const char*>() : "NONE";
  const char* tier   = doc["tier"].is<const char*>() ? doc["tier"].as<const char*>() : watch;
  const char* led    = doc["led"].is<const char*>() ? doc["led"].as<const char*>() : "GREEN";
  long long sentMs   = doc["updatedMs"] | 0LL;
  float mag          = doc["mag"] | 0.0f;
  float mmi          = doc["mmi"] | 1.0f;
  float distKm       = doc["distKm"] | 0.0f;
  int probWinH       = doc["probWindowH"] | 24;
  float displayProb  = (probWinH == 48 && !doc["asProb48hM4"].isNull())
    ? (doc["asProb48hM4"] | 0.0f)
    : (doc["asProb24hM4"] | 0.0f);

  Serial.printf("[AIOT] %s(L%d) Tier=%s LED=%s Watch=%s Phase=%s Reason=%s | M%.1f Dist=%.1fkm MMI=%.2f AS%dh=%.1f%% AlertId=%s DropAck=%lu\n",
                lbl, level, tier, led, watch, phase, reason, mag, distKm, mmi, probWinH, displayProb * 100.0f, alertId.c_str(), ackDroppedCount);

  setAlertOutputs(level, tier, led, shouldAlert, alertId, eventId, phase, buzzer, deviceReceivedMs, sentMs);
}

// HTTPS runs separately from I2C and the existing earthquake polling loop.
void uploadMotion(void *) {
  WiFiClientSecure client;
  client.setCACert(ROOT_CA_PEM);
  HTTPClient http;
  const String url = String(API_BASE_URL) + "/api/iot/motion";
  http.setReuse(true);
  http.setConnectTimeout(3000);
  http.setTimeout(3000);
  Motion::Reading reading;
  while (true) {
    if (xQueueReceive(Motion::latest, &reading, portMAX_DELAY) != pdTRUE) continue;
    const long long age = currentUnixMs() - reading.measuredMs;
    if (WiFi.status() != WL_CONNECTED || reading.measuredMs < 1700000000000LL || age > 1500) continue;
    JsonDocument doc;
    doc["deviceId"] = DEVICE_ID;
    doc["measuredMs"] = reading.measuredMs;
    doc["x"] = reading.x;
    doc["y"] = reading.y;
    doc["z"] = reading.z;
    doc["peakMg"] = reading.peakMg;
    doc["rmsMg"] = reading.rmsMg;
    doc["thresholdMg"] = VibrationDetector::thresholdMg;
    doc["alert"] = reading.alert;
    doc["buzzerNoise"] = reading.buzzerNoise;
    String data;
    serializeJson(doc, data);
    int code = -1;
    if (http.begin(client, url)) {
      http.addHeader("Authorization", String("Bearer ") + MOTION_UPLOAD_TOKEN);
      http.addHeader("Content-Type", "application/json");
      code = http.POST(data);
      http.end();
    }
    if (code != 204) {
      Serial.printf("[MOTION] HTTP %d\n", code);
      client.stop();
      vTaskDelay(pdMS_TO_TICKS(code == 401 || code == 503 ? 30000 : 2000));
    }
  }
}

void setup() {
  Serial.begin(115200);
  for (int pin : {Alarm::green, Alarm::yellow, Alarm::orange, Alarm::red, Alarm::buzzer}) {
    pinMode(pin, OUTPUT);
    digitalWrite(pin, LOW);
  }
  pinMode(Alarm::button, INPUT_PULLUP);
  if (xTaskCreate(Alarm::drive, "outputs", 3072, nullptr, 3, nullptr) != pdPASS) {
    Serial.println("[ERR] Failed to start LED and buzzer task");
  }
  Motion::latest = xQueueCreate(1, sizeof(Motion::Reading));
  if (xTaskCreate(Motion::sample, "motion", 6144, nullptr, 2, nullptr) != pdPASS) {
    Serial.println("[ERR] Cannot start motion sensor task");
  }
  if (strcmp(WIFI_SSID, "YOUR_WIFI_SSID") == 0) {
    Serial.println("[BENCH] Send t to test LEDs and active buzzer. No online alerts.");
    return;
  }

  prefs.begin("aiot-alert", false);
  lastAlertId = prefs.getString("lastAlertId", "");
  String savedState = prefs.getString("alertState", "idle");
  String activeAlert = prefs.getString("activeAlert", "");
  if (savedState == "buzzer_started" && activeAlert.length() > 0) {
    Serial.printf("[NVS] Previous alertId=%s did not complete buzzer; will re-alert if still active.\n",
                  activeAlert.c_str());
  }
  loadAckQueue();
  if (ackCount > 0) {
    Serial.printf("[NVS] Restored %d queued ACK(s)\n", ackCount);
  }
  if (lastAlertId.length() > 0) {
    Serial.printf("[NVS] Restored lastAlertId=%s\n", lastAlertId.c_str());
  }

#if defined(ESP_IDF_VERSION_MAJOR) && ESP_IDF_VERSION_MAJOR >= 5
  esp_task_wdt_config_t wdtConfig = {
    .timeout_ms = WDT_TIMEOUT_SEC * 1000,
    .idle_core_mask = 0,
    .trigger_panic = true,
  };
  esp_task_wdt_init(&wdtConfig);
#else
  esp_task_wdt_init(WDT_TIMEOUT_SEC, true);
#endif
  esp_task_wdt_add(NULL);

  WiFi.begin(WIFI_SSID, WIFI_PASS);
  Serial.print("Connecting to WiFi");
  unsigned long connectStart = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - connectStart < WIFI_CONNECT_TIMEOUT_MS) {
    esp_task_wdt_reset();
    delay(250);
    Serial.print(".");
  }
  if (WiFi.status() == WL_CONNECTED) {
    Serial.println("\nWiFi connected.");
    ensureTimeSynced();
  } else {
    Serial.println("\n[WARN] WiFi connect timeout; continuing in fail-safe retry loop.");
  }
  if (!Motion::latest || !strlen(MOTION_UPLOAD_TOKEN) ||
      xTaskCreate(uploadMotion, "upload", 10240, nullptr, 1, nullptr) != pdPASS) {
    Serial.println("[MOTION] Local only. Check MOTION_UPLOAD_TOKEN and available memory.");
  }
  lastWifiRetryMs = millis();
  pollAftershockStatus();
}

void loop() {
  if (strcmp(WIFI_SSID, "YOUR_WIFI_SSID") == 0) {
    if (Serial.available() && Serial.read() == 't') {
      Alarm::testing = true;
      for (int pin : {Alarm::green, Alarm::yellow, Alarm::orange, Alarm::red}) {
        Alarm::apiLed = pin;
        delay(450);
      }
      Alarm::apiLed = 0;
      muted = digitalRead(Alarm::button) == LOW;
      playOneShotTone(2);
      setStaleFailSafe();
      Alarm::testing = false;
    }
    delay(10);
    return;
  }
  esp_task_wdt_reset();
  if (digitalRead(Alarm::button) == LOW) {
    muted = true;
    Alarm::apiTone = false;
  }
  unsigned long now = millis();
  if (now - lastPollMs >= POLL_INTERVAL_MS) {
    lastPollMs = now;
    pollAftershockStatus();
  }
}
