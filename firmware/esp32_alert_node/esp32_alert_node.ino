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
 *   - Optional: Adafruit_SSD1306 + Adafruit_GFX for 128x64 I2C OLED
 */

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
const char* WIFI_SSID     = "YOUR_WIFI_SSID";
const char* WIFI_PASS     = "YOUR_WIFI_PASSWORD";
const char* API_BASE_URL  = "https://asean-aftershock-api.syncspace-api.workers.dev";
const char* DEVICE_ID     = "esp32-node-01";
// Optional Bearer token matching Cloudflare Worker secret IOT_DEVICE_TOKEN (leave empty if unset).
const char* DEVICE_TOKEN  = "";
const float DEVICE_LAT    = 13.7563;   // Default: Bangkok soft-soil basin
const float DEVICE_LON    = 100.5018;
const unsigned long POLL_INTERVAL_MS = 15000;
const unsigned long WIFI_CONNECT_TIMEOUT_MS = 20000;
const unsigned long WIFI_RETRY_INTERVAL_MS = 30000;
const unsigned long FAILSAFE_BLINK_MS = 500;

// --- GPIO Pinout (ESP32 DevKit v1) ---
const int PIN_LED_GREEN   = 25;
const int PIN_LED_YELLOW  = 26;
const int PIN_LED_RED     = 27;
const int PIN_BUZZER      = 14;
const int PIN_BTN_MUTE    = 13;        // Active-low tactile button to silence alarm

Preferences prefs;
unsigned long lastPollMs = 0;
unsigned long lastWifiRetryMs = 0;
unsigned long lastBlinkMs = 0;
bool failSafeActive = true;
bool failSafeBlinkOn = false;
bool timeSynced = false;
String lastAlertId = "";
bool muted = false;

// Two-slot NVS-persisted ACK retry queue so Stage 2 (`buzzer_fired`/`muted`)
// NEVER overwrites Stage 1 (`received`), and failed POSTs never delay or re-fire buzzer.
struct PendingAckSlot {
  String alertId;
  String eventId;
  String ackStatus;
  bool buzzerFired;
  long long devMs;
  long long srvMs;
};

PendingAckSlot pendingRec; // Slot 0: pure pre-buzzer `received`
PendingAckSlot pendingOut; // Slot 1: post-buzzer `buzzer_fired` / `muted`

void persistLastAlertId(const String& alertId) {
  lastAlertId = alertId;
  prefs.putString("lastAlertId", alertId);
}

void setAlertLifecycleState(const char* state, const String& alertId) {
  prefs.putString("alertState", state);
  prefs.putString("activeAlert", alertId);
}

void saveAckSlot(const char* prefix, PendingAckSlot& slot,
                 const String& alertId, const String& eventId,
                 const String& ackStatus, bool buzzerFired,
                 long long devMs, long long srvMs) {
  slot = { alertId, eventId, ackStatus, buzzerFired, devMs, srvMs };
  String p(prefix);
  prefs.putString((p + "Id").c_str(), alertId);
  prefs.putString((p + "Ev").c_str(), eventId);
  prefs.putString((p + "St").c_str(), ackStatus);
  prefs.putBool((p + "Bz").c_str(), buzzerFired);
  prefs.putLong64((p + "Dm").c_str(), devMs);
  prefs.putLong64((p + "Sm").c_str(), srvMs);
}

void clearAckSlot(const char* prefix, PendingAckSlot& slot) {
  slot = { "", "", "", false, 0LL, 0LL };
  String p(prefix);
  prefs.putString((p + "Id").c_str(), "");
}

void loadAckSlot(const char* prefix, PendingAckSlot& slot) {
  String p(prefix);
  slot.alertId = prefs.getString((p + "Id").c_str(), "");
  if (slot.alertId.length() > 0) {
    slot.eventId = prefs.getString((p + "Ev").c_str(), "");
    slot.ackStatus = prefs.getString((p + "St").c_str(), "received");
    slot.buzzerFired = prefs.getBool((p + "Bz").c_str(), false);
    slot.devMs = prefs.getLong64((p + "Dm").c_str(), 0LL);
    slot.srvMs = prefs.getLong64((p + "Sm").c_str(), 0LL);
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
    serviceFailSafeBlink(millis());
    delay(200);
  }
  timeSynced = (time(nullptr) >= 1700000000);
  if (!timeSynced) {
    Serial.println("[WARN] NTP sync pending; TLS certificate date check may fail until synced.");
  }
}

void setStaleFailSafe() {
  // Never display GREEN safe state or solid YELLOW (L1 WATCH) when stale/offline.
  failSafeActive = true;
  digitalWrite(PIN_LED_GREEN, LOW);
  digitalWrite(PIN_LED_RED, LOW);
  digitalWrite(PIN_LED_YELLOW, failSafeBlinkOn ? HIGH : LOW);
  noTone(PIN_BUZZER);
}

void serviceFailSafeBlink(unsigned long now) {
  if (!failSafeActive) return;
  if (now - lastBlinkMs >= FAILSAFE_BLINK_MS) {
    lastBlinkMs = now;
    failSafeBlinkOn = !failSafeBlinkOn;
    digitalWrite(PIN_LED_YELLOW, failSafeBlinkOn ? HIGH : LOW);
  }
}

bool waitResponsive(unsigned long durationMs) {
  unsigned long start = millis();
  while (millis() - start < durationMs) {
    if (digitalRead(PIN_BTN_MUTE) == LOW) {
      muted = true;
      noTone(PIN_BUZZER);
      return false;
    }
    delay(10);
  }
  return true;
}

void playOneShotTone(int buzzerMode) {
  if (muted || buzzerMode <= 0) {
    noTone(PIN_BUZZER);
    return;
  }
  if (buzzerMode >= 3) {
    // Critical 3-pulse warning pattern
    for (int i = 0; i < 3 && !muted; i++) {
      tone(PIN_BUZZER, 1100);
      if (!waitResponsive(350)) break;
      noTone(PIN_BUZZER);
      if (!waitResponsive(100)) break;
    }
  } else {
    // Alert 2-pulse warning pattern
    for (int i = 0; i < 2 && !muted; i++) {
      tone(PIN_BUZZER, 780);
      if (!waitResponsive(220)) break;
      noTone(PIN_BUZZER);
      if (!waitResponsive(80)) break;
    }
  }
  noTone(PIN_BUZZER);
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
  http.setTimeout(5000);
  if (!http.begin(client, url)) {
    Serial.println("[ACK] HTTP begin failed");
    return false;
  }
  http.addHeader("Content-Type", "application/json");
  if (strlen(DEVICE_TOKEN) > 0) {
    http.addHeader("Authorization", String("Bearer ") + DEVICE_TOKEN);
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

void sendOrQueueSlot(
  const char* prefix,
  PendingAckSlot& slot,
  const String& alertId,
  const String& eventId,
  const char* ackStatus,
  bool buzzerFired,
  long long deviceReceivedMs,
  long long serverSentMs
) {
  // Always persist first so a crash/reset mid-POST never loses the ACK record.
  saveAckSlot(prefix, slot, alertId, eventId, String(ackStatus), buzzerFired, deviceReceivedMs, serverSentMs);
  if (sendAlertAck(alertId, eventId, ackStatus, buzzerFired, deviceReceivedMs, serverSentMs)) {
    clearAckSlot(prefix, slot);
  } else {
    Serial.printf("[ACK] Queued for retry: slot=%s status=%s alertId=%s\n", prefix, ackStatus, alertId.c_str());
  }
}

void retryPendingSlot(const char* prefix, PendingAckSlot& slot) {
  if (slot.alertId.length() == 0 || WiFi.status() != WL_CONNECTED) return;
  if (sendAlertAck(slot.alertId, slot.eventId, slot.ackStatus.c_str(),
                   slot.buzzerFired, slot.devMs, slot.srvMs)) {
    Serial.printf("[ACK] Retry succeeded: slot=%s alertId=%s status=%s\n",
                  prefix, slot.alertId.c_str(), slot.ackStatus.c_str());
    clearAckSlot(prefix, slot);
  }
}

void retryAllPendingAcks() {
  retryPendingSlot("rA", pendingRec);
  retryPendingSlot("oA", pendingOut);
}

void setAlertOutputs(
  int level,
  bool shouldAlert,
  const String& alertId,
  const String& eventId,
  const char* deliveryPhase,
  int buzzerMode,
  long long deviceReceivedMs,
  long long serverSentMs
) {
  failSafeActive = false;
  digitalWrite(PIN_LED_GREEN,  level == 0 ? HIGH : LOW);
  digitalWrite(PIN_LED_YELLOW, (level == 1 || level == 2) ? HIGH : LOW);
  digitalWrite(PIN_LED_RED,    (level >= 2) ? HIGH : LOW);

  if (shouldAlert && alertId.length() > 0 && alertId != lastAlertId) {
    // Critical path: trigger buzzer IMMEDIATELY before any ACK HTTP POST!
    // Persist `buzzer_started` BEFORE sounding so a power cut mid-alarm re-alerts on reboot
    // (only mark lastAlertId COMPLETED after playOneShotTone finishes or is muted).
    setAlertLifecycleState("buzzer_started", alertId);
    muted = false;
    Serial.printf("[ALERT] Firing IMMEDIATE buzzer=%d for alertId=%s\n", buzzerMode, alertId.c_str());
    playOneShotTone(buzzerMode);
    long long outcomeMs = currentUnixMs();

    // Mark completed only AFTER buzzer finishes (or user mutes).
    persistLastAlertId(alertId);
    setAlertLifecycleState("completed", alertId);

    // Now send both ACKs off the critical path (Stage 1 keeps pure pre-buzzer deviceReceivedMs).
    sendOrQueueSlot("rA", pendingRec, alertId, eventId, "received", false, deviceReceivedMs, serverSentMs);
    sendOrQueueSlot("oA", pendingOut, alertId, eventId, muted ? "muted" : "buzzer_fired", !muted, outcomeMs, serverSentMs);
  } else {
    noTone(PIN_BUZZER);
    if (strcmp(deliveryPhase, "POST_ARRIVAL") == 0 && alertId.length() > 0 && alertId != lastAlertId) {
      persistLastAlertId(alertId);
      setAlertLifecycleState("completed", alertId);
      sendOrQueueSlot("rA", pendingRec, alertId, eventId, "received", false, deviceReceivedMs, serverSentMs);
    }
    // Retry previously failed ACKs ONLY when no fresh buzzer was just triggered on the critical path.
    retryAllPendingAcks();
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
  long long sentMs   = doc["updatedMs"] | 0LL;
  float mag          = doc["mag"] | 0.0f;
  float mmi          = doc["mmi"] | 1.0f;
  float distKm       = doc["distKm"] | 0.0f;
  float asProb24h    = doc["asProb24hM4"] | 0.0f;

  Serial.printf("[AIOT] %s(L%d) Watch=%s Phase=%s Reason=%s | M%.1f Dist=%.1fkm MMI=%.2f AS24h=%.1f%% AlertId=%s\n",
                lbl, level, watch, phase, reason, mag, distKm, mmi, asProb24h * 100.0f, alertId.c_str());

  setAlertOutputs(level, shouldAlert, alertId, eventId, phase, buzzer, deviceReceivedMs, sentMs);
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_LED_GREEN, OUTPUT);
  pinMode(PIN_LED_YELLOW, OUTPUT);
  pinMode(PIN_LED_RED, OUTPUT);
  pinMode(PIN_BUZZER, OUTPUT);
  pinMode(PIN_BTN_MUTE, INPUT_PULLUP);

  setStaleFailSafe();

  prefs.begin("aiot-alert", false);
  lastAlertId = prefs.getString("lastAlertId", "");
  String savedState = prefs.getString("alertState", "idle");
  String activeAlert = prefs.getString("activeAlert", "");
  if (savedState == "buzzer_started" && activeAlert.length() > 0) {
    Serial.printf("[NVS] Previous alertId=%s did not complete buzzer; will re-alert if still active.\n",
                  activeAlert.c_str());
  }
  loadAckSlot("rA", pendingRec);
  loadAckSlot("oA", pendingOut);
  if (pendingRec.alertId.length() > 0) {
    Serial.printf("[NVS] Restored pending received ACK for alertId=%s\n", pendingRec.alertId.c_str());
  }
  if (pendingOut.alertId.length() > 0) {
    Serial.printf("[NVS] Restored pending outcome ACK for alertId=%s status=%s\n",
                  pendingOut.alertId.c_str(), pendingOut.ackStatus.c_str());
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
    serviceFailSafeBlink(millis());
    delay(250);
    Serial.print(".");
  }
  if (WiFi.status() == WL_CONNECTED) {
    Serial.println("\nWiFi connected.");
    ensureTimeSynced();
  } else {
    Serial.println("\n[WARN] WiFi connect timeout; continuing in fail-safe retry loop.");
  }
  lastWifiRetryMs = millis();
  pollAftershockStatus();
}

void loop() {
  esp_task_wdt_reset();
  if (digitalRead(PIN_BTN_MUTE) == LOW) {
    muted = true;
    noTone(PIN_BUZZER);
  }
  unsigned long now = millis();
  serviceFailSafeBlink(now);
  if (now - lastPollMs >= POLL_INTERVAL_MS) {
    lastPollMs = now;
    pollAftershockStatus();
  }
}
