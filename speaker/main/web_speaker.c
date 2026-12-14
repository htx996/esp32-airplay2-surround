/* The speaker's own pages and APIs: EQ, loudness, its role, output latency
 * and output mute. */
#include "web_server_internal.h"

#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "aac_decoder.h"
#include "airplay_log.h"
#include "audio_eq.h"
#include "audio_loudness.h"
#include "latency_cal.h"
#include "pin_config.h"
#include "sound_engine.h"
#include "cJSON.h"
#include "esp_app_desc.h"
#include "esp_http_server.h"
#include "esp_log.h"
#include "sdkconfig.h"
#include "settings.h"
#include "spk_link.h"
#if CONFIG_SPK_AMP_TAS5805M
#include "web_amp.h"
#endif

static const char *TAG = "web_speaker";

extern const uint8_t web_eq_start[] asm("_binary_web_eq_html_start");
extern const uint8_t web_eq_end[] asm("_binary_web_eq_html_end");
extern const uint8_t web_pins_start[] asm("_binary_web_pins_html_start");
extern const uint8_t web_pins_end[] asm("_binary_web_pins_html_end");

static esp_err_t eq_page_handler(httpd_req_t *req) {
  return web_serve_page(req, web_eq_start, web_eq_end);
}

static esp_err_t pins_page_handler(httpd_req_t *req) {
  return web_serve_page(req, web_pins_start, web_pins_end);
}

/* ---- Pin definitions and configuration ----
 *
 * The GPIOs this speaker runs with: the menuconfig defaults, overridden by
 * the map saved on this page (settings "pins", loaded by pin_config_init()).
 * A change is saved to NVS and takes effect after a restart; the page says
 * so. Only the functions built into this firmware and wired to a driver in
 * pin_config are editable: I2S, the amplifier enable, the LED, the latency
 * loopback and (when enabled) the sync pulse. The TAS5805M I2C pins and the
 * playback buttons stay compile-time values of their driver. */
static void pin_add(cJSON *pins, const char *id, const char *name, int gpio,
                    int def, int saved, bool editable, bool allow_off,
                    int min, int max, const char *note) {
  cJSON *o = cJSON_CreateObject();
  if (!o) return;
  cJSON_AddStringToObject(o, "id", id);
  cJSON_AddStringToObject(o, "name", name);
  cJSON_AddNumberToObject(o, "gpio", gpio);
  cJSON_AddNumberToObject(o, "default", def);
  cJSON_AddNumberToObject(o, "saved", saved);
  cJSON_AddBoolToObject(o, "editable", editable);
  cJSON_AddBoolToObject(o, "allow_off", allow_off);
  cJSON_AddNumberToObject(o, "min", min);
  cJSON_AddNumberToObject(o, "max", max);
  if (note && note[0]) cJSON_AddStringToObject(o, "note", note);
  cJSON_AddItemToArray(pins, o);
}

/* The ids the page may change, mapped to their setting field. */
typedef struct {
  const char *id;
  pin_id_t pin;
} pin_field_t;

static const pin_field_t PIN_FIELDS[] = {
    {"i2s_bclk", PIN_I2S_BCLK},
    {"i2s_lrck", PIN_I2S_LRCK},
    {"i2s_dout", PIN_I2S_DOUT},
    {"i2s_mclk", PIN_I2S_MCLK},
    {"amp_enable", PIN_AMP_ENABLE},
    {"led", PIN_LED},
    {"latency_adc", PIN_LATENCY_ADC},
    {"sync_pulse", PIN_SYNC_PULSE},
};

static int pin_field_get(const settings_pins_t *p, pin_id_t id) {
  switch (id) {
    case PIN_I2S_BCLK: return p->i2s_bclk;
    case PIN_I2S_LRCK: return p->i2s_lrck;
    case PIN_I2S_DOUT: return p->i2s_dout;
    case PIN_I2S_MCLK: return p->i2s_mclk;
    case PIN_AMP_ENABLE: return p->amp_enable;
    case PIN_LED: return p->led;
    case PIN_LATENCY_ADC: return p->latency_adc;
    case PIN_SYNC_PULSE: return p->sync_pulse;
    default: return -1;
  }
}

static void pin_field_set(settings_pins_t *p, pin_id_t id, int v) {
  switch (id) {
    case PIN_I2S_BCLK: p->i2s_bclk = (int8_t)v; break;
    case PIN_I2S_LRCK: p->i2s_lrck = (int8_t)v; break;
    case PIN_I2S_DOUT: p->i2s_dout = (int8_t)v; break;
    case PIN_I2S_MCLK: p->i2s_mclk = (int8_t)v; break;
    case PIN_AMP_ENABLE: p->amp_enable = (int8_t)v; break;
    case PIN_LED: p->led = (int8_t)v; break;
    case PIN_LATENCY_ADC: p->latency_adc = (int8_t)v; break;
    case PIN_SYNC_PULSE: p->sync_pulse = (int8_t)v; break;
    default: break;
  }
}

static esp_err_t pins_get_handler(httpd_req_t *req) {
  cJSON *r = cJSON_CreateObject();
  cJSON_AddBoolToObject(r, "success", true);
  cJSON_AddStringToObject(r, "chip", "ESP32-S3");

  const esp_app_desc_t *app = esp_app_get_description();
  char version[sizeof(app->version) + 1];
  snprintf(version, sizeof(version), "%.*s",
           (int)strnlen(app->version, sizeof(app->version)), app->version);
  cJSON_AddStringToObject(r, "version", version);
  cJSON_AddBoolToObject(r, "restart_required", pin_config_has_pending());

  settings_pins_t def, saved, run;
  settings_default_pins(&def);
  settings_get_pins(&saved);
  pin_config_get_all(&run);
  char verr[96];
  if (!pin_config_validate(&saved, verr, sizeof(verr))) saved = run;
  const bool amp_high =
#if defined(CONFIG_AIRPLAY_AMP_ACTIVE_HIGH) && CONFIG_AIRPLAY_AMP_ACTIVE_HIGH
      true;
#else
      false;
#endif

  cJSON *pins = cJSON_AddArrayToObject(r, "pins");
  const int v_bclk = pin_config_get(PIN_I2S_BCLK);
  const int v_lrck = pin_config_get(PIN_I2S_LRCK);
  const int v_dout = pin_config_get(PIN_I2S_DOUT);
  const int v_mclk = pin_config_get(PIN_I2S_MCLK);
  pin_add(pins, "i2s_bclk", "I2S BCLK (bit clock)", v_bclk, def.i2s_bclk,
          saved.i2s_bclk, true, false, 0, 48,
          "I2S output to the DAC or amplifier");
  pin_add(pins, "i2s_lrck", "I2S LRCK / WS (word clock)", v_lrck,
          def.i2s_lrck, saved.i2s_lrck, true, false, 0, 48,
          "I2S output to the DAC or amplifier");
  pin_add(pins, "i2s_dout", "I2S DATA OUT", v_dout, def.i2s_dout,
          saved.i2s_dout, true, false, 0, 48,
          "I2S output to the DAC or amplifier");
  pin_add(pins, "i2s_mclk", "I2S MCLK (master clock)", v_mclk, def.i2s_mclk,
          saved.i2s_mclk, true, true, -1, 48,
          "Master clock for a DAC that needs one (-1 = not used)");
#if defined(CONFIG_AIRPLAY_AMP_CONTROL) && CONFIG_AIRPLAY_AMP_CONTROL
  pin_add(pins, "amp_enable", "Amplifier enable / standby",
          pin_config_get(PIN_AMP_ENABLE), def.amp_enable, saved.amp_enable,
          true, false, 0, 48, amp_high ? "Active HIGH" : "Active LOW");
#endif
#if defined(CONFIG_ENABLE_RGB_AUDIO_LED) && CONFIG_ENABLE_RGB_AUDIO_LED
  pin_add(pins, "led", "WS2812 RGB LED data", pin_config_get(PIN_LED),
          def.led, saved.led, true, false, 0, 48, "WS2812 data input");
#endif
#if defined(CONFIG_AIRPLAY_LATENCY_CAL) && CONFIG_AIRPLAY_LATENCY_CAL
  pin_add(pins, "latency_adc", "Output latency loopback (ADC)",
          pin_config_get(PIN_LATENCY_ADC), def.latency_adc, saved.latency_adc,
          true, false, 1, 10,
          "DAC/DSP line output through a capacitor and bias divider");
#endif
#if defined(CONFIG_AIRPLAY_SURROUND_SYNC_PULSE) && CONFIG_AIRPLAY_SURROUND_SYNC_PULSE
  pin_add(pins, "sync_pulse", "Sync test pulse", pin_config_get(PIN_SYNC_PULSE),
          def.sync_pulse, saved.sync_pulse, true, false, 0, 48,
          "One pulse at every whole second of the sender's clock");
#endif
#if defined(CONFIG_SPK_AMP_TAS5805M) && CONFIG_SPK_AMP_TAS5805M
  pin_add(pins, "tas_sda", "TAS5805M I2C SDA", CONFIG_SPK_TAS5805M_SDA_GPIO,
          CONFIG_SPK_TAS5805M_SDA_GPIO, CONFIG_SPK_TAS5805M_SDA_GPIO, false,
          false, 0, 48, "I2C to the TAS5805M");
  pin_add(pins, "tas_scl", "TAS5805M I2C SCL", CONFIG_SPK_TAS5805M_SCL_GPIO,
          CONFIG_SPK_TAS5805M_SCL_GPIO, CONFIG_SPK_TAS5805M_SCL_GPIO, false,
          false, 0, 48, "I2C to the TAS5805M");
#if defined(CONFIG_SPK_TAS5805M_FAULT_GPIO) && CONFIG_SPK_TAS5805M_FAULT_GPIO >= 0
  pin_add(pins, "tas_fault", "TAS5805M ADR/FAULT", CONFIG_SPK_TAS5805M_FAULT_GPIO,
          CONFIG_SPK_TAS5805M_FAULT_GPIO, CONFIG_SPK_TAS5805M_FAULT_GPIO, false,
          false, 0, 48, "Fault output of the TAS5805M");
#endif
#endif
#if defined(CONFIG_AIRPLAY_HARDWARE_BUTTONS) && CONFIG_AIRPLAY_HARDWARE_BUTTONS
#if defined(CONFIG_AIRPLAY_BUTTON_PLAY_PAUSE_GPIO) && CONFIG_AIRPLAY_BUTTON_PLAY_PAUSE_GPIO >= 0
  pin_add(pins, "btn_play_pause", "Play / pause button", CONFIG_AIRPLAY_BUTTON_PLAY_PAUSE_GPIO,
          CONFIG_AIRPLAY_BUTTON_PLAY_PAUSE_GPIO, CONFIG_AIRPLAY_BUTTON_PLAY_PAUSE_GPIO,
          false, false, 0, 48, "Button to GND");
#endif
#if defined(CONFIG_AIRPLAY_BUTTON_NEXT_GPIO) && CONFIG_AIRPLAY_BUTTON_NEXT_GPIO >= 0
  pin_add(pins, "btn_next", "Next button", CONFIG_AIRPLAY_BUTTON_NEXT_GPIO,
          CONFIG_AIRPLAY_BUTTON_NEXT_GPIO, CONFIG_AIRPLAY_BUTTON_NEXT_GPIO,
          false, false, 0, 48, "Button to GND");
#endif
#if defined(CONFIG_AIRPLAY_BUTTON_PREVIOUS_GPIO) && CONFIG_AIRPLAY_BUTTON_PREVIOUS_GPIO >= 0
  pin_add(pins, "btn_previous", "Previous button", CONFIG_AIRPLAY_BUTTON_PREVIOUS_GPIO,
          CONFIG_AIRPLAY_BUTTON_PREVIOUS_GPIO, CONFIG_AIRPLAY_BUTTON_PREVIOUS_GPIO,
          false, false, 0, 48, "Button to GND");
#endif
#if defined(CONFIG_AIRPLAY_BUTTON_VOLUME_DOWN_GPIO) && CONFIG_AIRPLAY_BUTTON_VOLUME_DOWN_GPIO >= 0
  pin_add(pins, "btn_volume_down", "Volume - button", CONFIG_AIRPLAY_BUTTON_VOLUME_DOWN_GPIO,
          CONFIG_AIRPLAY_BUTTON_VOLUME_DOWN_GPIO, CONFIG_AIRPLAY_BUTTON_VOLUME_DOWN_GPIO,
          false, false, 0, 48, "Button to GND");
#endif
#if defined(CONFIG_AIRPLAY_BUTTON_VOLUME_UP_GPIO) && CONFIG_AIRPLAY_BUTTON_VOLUME_UP_GPIO >= 0
  pin_add(pins, "btn_volume_up", "Volume + button", CONFIG_AIRPLAY_BUTTON_VOLUME_UP_GPIO,
          CONFIG_AIRPLAY_BUTTON_VOLUME_UP_GPIO, CONFIG_AIRPLAY_BUTTON_VOLUME_UP_GPIO,
          false, false, 0, 48, "Button to GND");
#endif
#endif

  /* The GPIOs the page validates against (the same rule as the firmware):
   * any free GPIO, or an ADC1 GPIO for the latency loopback. */
  cJSON *valid = cJSON_AddArrayToObject(r, "valid");
  if (valid) {
    int list[49];
    size_t n = pin_config_valid_gpios(list, 49);
    for (size_t i = 0; i < n; i++) cJSON_AddItemToArray(valid, cJSON_CreateNumber(list[i]));
  }
  cJSON *adc = cJSON_AddArrayToObject(r, "adc_valid");
  if (adc) {
    int list[10];
    size_t n = pin_config_adc_gpios(list, 10);
    for (size_t i = 0; i < n; i++) cJSON_AddItemToArray(adc, cJSON_CreateNumber(list[i]));
  }

  /* Pins the firmware itself uses or that the module does not bring out. */
  cJSON *reserved = cJSON_AddArrayToObject(r, "reserved");
  if (reserved) {
    static const char *const names[] = {"Flash / PSRAM", "Native USB",
                                        "UART0 console", "Strapping pins",
                                        "Not available on ESP32-S3"};
    static const char *const ranges[] = {"26-37", "19-20", "43 (TX), 44 (RX)",
                                         "0, 3, 45, 46", "22-25"};
    for (size_t i = 0; i < sizeof(names) / sizeof(names[0]); i++) {
      cJSON *o = cJSON_CreateObject();
      if (!o) continue;
      cJSON_AddStringToObject(o, "name", names[i]);
      cJSON_AddStringToObject(o, "pins", ranges[i]);
      cJSON_AddItemToArray(reserved, o);
    }
  }
  web_send_json(req, r);
  return ESP_OK;
}

/* Saves a pin map (or restores the defaults) for the next start. The page
 * sends {"pins": {"i2s_bclk": 5, ...}} or {"reset": true}. */
static esp_err_t pins_post_handler(httpd_req_t *req) {
  if (!web_admin_ok(req)) return ESP_OK;
  char b[512];
  if (web_recv_json(req, b, sizeof(b)) != ESP_OK) {
    httpd_resp_send_err(req, HTTPD_400_BAD_REQUEST, "Invalid body");
    return ESP_FAIL;
  }
  cJSON *j = cJSON_Parse(b);
  cJSON *r = cJSON_CreateObject();
  cJSON_AddBoolToObject(r, "success", false);
  if (!j) {
    cJSON_AddStringToObject(r, "error", "Invalid JSON");
    web_send_json(req, r);
    return ESP_OK;
  }
  cJSON *reset = cJSON_GetObjectItem(j, "reset");
  esp_err_t e = ESP_ERR_INVALID_ARG;
  char err[128] = "";
  if (reset && cJSON_IsTrue(reset)) {
    e = settings_clear_pins();
    if (e != ESP_OK) snprintf(err, sizeof(err), "%s", esp_err_to_name(e));
  } else {
    cJSON *jp = cJSON_GetObjectItem(j, "pins");
    if (!jp || !cJSON_IsObject(jp)) {
      snprintf(err, sizeof(err), "Missing pins");
    } else {
      settings_pins_t p;
      pin_config_get_all(&p);
      bool ok = true;
      for (size_t i = 0; i < sizeof(PIN_FIELDS) / sizeof(PIN_FIELDS[0]); i++) {
        const pin_id_t id = PIN_FIELDS[i].pin;
        if (!pin_config_editable(id)) continue;
        cJSON *v = cJSON_GetObjectItem(jp, PIN_FIELDS[i].id);
        if (!v) continue; /* not sent: keep what is running */
        if (!cJSON_IsNumber(v)) {
          snprintf(err, sizeof(err), "%s must be a number", PIN_FIELDS[i].id);
          ok = false;
          break;
        }
        long g = 0;
        if (!web_json_int(v, 1.0, -1, 48, &g)) {
          snprintf(err, sizeof(err), "GPIO for %s is out of range", PIN_FIELDS[i].id);
          ok = false;
          break;
        }
        pin_field_set(&p, id, (int)g);
      }
      if (ok && !pin_config_validate(&p, err, sizeof(err))) ok = false;
      if (ok) {
        e = settings_set_pins(&p);
        if (e != ESP_OK) snprintf(err, sizeof(err), "%s", esp_err_to_name(e));
      }
    }
  }
  cJSON_Delete(j);
  const bool ok = (e == ESP_OK);
  cJSON_ReplaceItemInObject(r, "success", cJSON_CreateBool(ok));
  cJSON_AddBoolToObject(r, "restart_required", pin_config_has_pending());
  if (!ok) cJSON_AddStringToObject(r, "error", err[0] ? err : "Save failed");
  web_send_json(req, r);
  return ESP_OK;
}

/* ---- Output latency (manual value + optional wired measurement) ---- */
/* ---- Output latency (manual value + optional wired measurement) ---- */
#ifndef CONFIG_AIRPLAY_OUTPUT_LATENCY_US
#define CONFIG_AIRPLAY_OUTPUT_LATENCY_US 0
#endif
static void add_latency_state(cJSON *r) {
  cJSON_AddNumberToObject(r, "latency_us", sound_engine_get_output_latency_us());
  cJSON_AddNumberToObject(r, "default_us", CONFIG_AIRPLAY_OUTPUT_LATENCY_US);
#if CONFIG_AIRPLAY_LATENCY_CAL
  cJSON_AddBoolToObject(r, "measure_available", true);
  cJSON_AddNumberToObject(r, "measure_gpio", pin_config_get(PIN_LATENCY_ADC));
  int32_t chirp_db = LATENCY_CAL_LEVEL_DEFAULT_DB;
  (void)settings_get_latency_chirp_db(&chirp_db, LATENCY_CAL_LEVEL_DEFAULT_DB);
  cJSON_AddNumberToObject(r, "chirp_db", chirp_db);
#else
  cJSON_AddBoolToObject(r, "measure_available", false);
#endif
}
static esp_err_t latency_get_handler(httpd_req_t *req) {
  cJSON *r = cJSON_CreateObject();
  cJSON_AddBoolToObject(r, "success", true);
  add_latency_state(r);
  web_send_json(req, r);
  return ESP_OK;
}
static esp_err_t latency_post_handler(httpd_req_t *req) {
  if (!web_admin_ok(req)) return ESP_OK;
  char b[128];
  if (web_recv_json(req, b, sizeof(b)) != ESP_OK) {
    httpd_resp_send_err(req, HTTPD_400_BAD_REQUEST, "Invalid body");
    return ESP_FAIL;
  }
  cJSON *j = cJSON_Parse(b);
  cJSON *r = cJSON_CreateObject();
  esp_err_t e = ESP_ERR_INVALID_ARG;
  cJSON *reset = j ? cJSON_GetObjectItem(j, "reset") : NULL;
  cJSON *v = j ? cJSON_GetObjectItem(j, "latency_us") : NULL;
  cJSON *chirp = j ? cJSON_GetObjectItem(j, "chirp_db") : NULL;
  if (chirp && cJSON_IsNumber(chirp)) {
    long db;
    if (web_json_int(chirp, 1.0, LATENCY_CAL_LEVEL_MIN_DB, LATENCY_CAL_LEVEL_MAX_DB, &db))
      e = settings_set_latency_chirp_db((int32_t)db);
  } else if (reset && cJSON_IsTrue(reset)) {
    e = settings_clear_output_latency();
    if (e == ESP_OK)
      e = sound_engine_set_output_latency_us(CONFIG_AIRPLAY_OUTPUT_LATENCY_US, false);
  } else if (v && cJSON_IsNumber(v)) {
    long us;
    if (web_json_int(v, 1.0, INT32_MIN, INT32_MAX, &us))
      e = sound_engine_set_output_latency_us((int32_t)us, true);
  }
  cJSON_AddBoolToObject(r, "success", e == ESP_OK);
  if (e != ESP_OK)
    cJSON_AddStringToObject(r, "error", e == ESP_ERR_INVALID_ARG
                                            ? (chirp ? "chirp level -40..-12 dBFS"
                                                     : "value out of range (-100000..150000 us)")
                                            : esp_err_to_name(e));
  add_latency_state(r);
  if (j) cJSON_Delete(j);
  web_send_json(req, r);
  return ESP_OK;
}
/* Loudness compensation: settings plus the live state (the page polls it
 * while open and draws the curve from the filter parameters given here). */
static void add_loudness_state(cJSON *r) {
  audio_loudness_status_t st;
  audio_loudness_get_status(&st);
  cJSON_AddBoolToObject(r, "enabled", st.enabled);
  cJSON_AddNumberToObject(r, "reference_db", st.reference_db);
  cJSON_AddNumberToObject(r, "reference_max_db", AUDIO_LOUDNESS_REF_MAX_DB);
  if (st.output_silent) cJSON_AddNullToObject(r, "output_db");
  else cJSON_AddNumberToObject(r, "output_db", roundf(st.output_db * 10.0f) / 10.0f);
  cJSON_AddNumberToObject(r, "correction_db", roundf(st.correction_db * 100.0f) / 100.0f);
  cJSON_AddNumberToObject(r, "sample_rate", AUDIO_LOUDNESS_SAMPLE_RATE);
  cJSON *lo = cJSON_AddObjectToObject(r, "low");
  if (lo) {
    cJSON_AddNumberToObject(lo, "hz", AUDIO_LOUDNESS_LOW_HZ);
    cJSON_AddNumberToObject(lo, "slope", AUDIO_LOUDNESS_LOW_SLOPE);
    cJSON_AddNumberToObject(lo, "db_per_db", AUDIO_LOUDNESS_LOW_DB_PER_DB);
  }
  cJSON *hi = cJSON_AddObjectToObject(r, "high");
  if (hi) {
    cJSON_AddNumberToObject(hi, "hz", AUDIO_LOUDNESS_HIGH_HZ);
    cJSON_AddNumberToObject(hi, "slope", AUDIO_LOUDNESS_HIGH_SLOPE);
    cJSON_AddNumberToObject(hi, "db_per_db", AUDIO_LOUDNESS_HIGH_DB_PER_DB);
  }
}
static esp_err_t loudness_get_handler(httpd_req_t *req) {
  cJSON *r = cJSON_CreateObject();
  cJSON_AddBoolToObject(r, "success", true);
  add_loudness_state(r);
  web_send_json(req, r);
  return ESP_OK;
}
static esp_err_t loudness_post_handler(httpd_req_t *req) {
  char b[96];
  if (web_recv_json(req, b, sizeof(b)) != ESP_OK) {
    httpd_resp_send_err(req, HTTPD_400_BAD_REQUEST, "Invalid body");
    return ESP_FAIL;
  }
  cJSON *j = cJSON_Parse(b);
  cJSON *en = j ? cJSON_GetObjectItem(j, "enabled") : NULL;
  cJSON *ref = j ? cJSON_GetObjectItem(j, "reference_db") : NULL;
  esp_err_t e = ESP_ERR_INVALID_ARG;
  long ref_db;
  if (cJSON_IsBool(en) && web_json_int(ref, 1.0, INT32_MIN, INT32_MAX, &ref_db)) {
    e = audio_loudness_set(cJSON_IsTrue(en), (int32_t)ref_db, true);
  }
  if (j) cJSON_Delete(j);
  cJSON *r = cJSON_CreateObject();
  cJSON_AddBoolToObject(r, "success", e == ESP_OK);
  if (e != ESP_OK)
    cJSON_AddStringToObject(r, "error", e == ESP_ERR_INVALID_ARG
                                            ? "reference out of range (0..20 dB)"
                                            : esp_err_to_name(e));
  add_loudness_state(r);
  web_send_json(req, r);
  return ESP_OK;
}
/* Multichannel experiment: which 5.1/7.1 speaker this receiver plays.
 * {"available", "speaker", "speakers":[{"id","name"}], "active",
 *  "channel", "channels", "label"} */
static void add_speaker_state(cJSON *r) {
#if defined(CONFIG_AIRPLAY_MULTICHANNEL) && CONFIG_AIRPLAY_MULTICHANNEL
  cJSON_AddBoolToObject(r, "available", true);
#else
  cJSON_AddBoolToObject(r, "available", false);
#endif
  cJSON_AddNumberToObject(r, "speaker", aac_decoder_get_speaker());
  cJSON *list = cJSON_AddArrayToObject(r, "speakers");
  for (int s = AAC_SPEAKER_MIX; s < AAC_SPEAKER_COUNT; ++s) {
    cJSON *o = cJSON_CreateObject();
    cJSON_AddNumberToObject(o, "id", s);
    cJSON_AddStringToObject(o, "name", aac_speaker_name(s));
    cJSON_AddItemToArray(list, o);
  }
  int channel = -1, channels = 0;
  char label[16];
  const bool active =
      aac_decoder_get_mc_status(&channel, &channels, label, sizeof(label));
  cJSON_AddBoolToObject(r, "active", active);
  if (active) {
    cJSON_AddNumberToObject(r, "channel", channel);
    cJSON_AddNumberToObject(r, "channels", channels);
    cJSON_AddStringToObject(r, "label", label);
  }
}
static esp_err_t speaker_get_handler(httpd_req_t *req) {
  cJSON *r = cJSON_CreateObject();
  cJSON_AddBoolToObject(r, "success", true);
  add_speaker_state(r);
  web_send_json(req, r);
  return ESP_OK;
}
static esp_err_t speaker_post_handler(httpd_req_t *req) {
  char b[64];
  if (web_recv_json(req, b, sizeof(b)) != ESP_OK) {
    httpd_resp_send_err(req, HTTPD_400_BAD_REQUEST, "Invalid body");
    return ESP_FAIL;
  }
  cJSON *j = cJSON_Parse(b);
  cJSON *sp = j ? cJSON_GetObjectItem(j, "speaker") : NULL;
  esp_err_t e = ESP_ERR_INVALID_ARG;
  if (cJSON_IsNumber(sp) && sp->valueint >= AAC_SPEAKER_MIX &&
      sp->valueint < AAC_SPEAKER_COUNT) {
    aac_decoder_set_speaker(sp->valueint);
    e = settings_set_mc_speaker(sp->valueint);
    spk_link_config_changed();
  }
  if (j) cJSON_Delete(j);
  cJSON *r = cJSON_CreateObject();
  cJSON_AddBoolToObject(r, "success", e == ESP_OK);
  if (e != ESP_OK)
    cJSON_AddStringToObject(r, "error", e == ESP_ERR_INVALID_ARG
                                            ? "speaker out of range"
                                            : esp_err_to_name(e));
  add_speaker_state(r);
  web_send_json(req, r);
  return ESP_OK;
}
static esp_err_t latency_measure_handler(httpd_req_t *req) {
  if (!web_admin_ok(req)) return ESP_OK;
  /* optional body {"audible":false}; default: switch the amplifier on */
  bool audible = true;
  if (req->content_len > 0 && req->content_len < 64) {
    char b[64];
    if (web_recv_json(req, b, sizeof(b)) == ESP_OK) {
      cJSON *j = cJSON_Parse(b);
      cJSON *a = j ? cJSON_GetObjectItem(j, "audible") : NULL;
      if (a && cJSON_IsBool(a)) audible = cJSON_IsTrue(a);
      if (j) cJSON_Delete(j);
    }
  }
  /* Same lifecycle as the Wi-Fi scan: stop the link to the Streamer,
   * release the audio memory, measure, restore. */
  bool restore = false;
  if (web_audio_pause(req, "Latency test", &restore) != ESP_OK) {
    return ESP_FAIL;
  }
  if (restore) web_log_memory("latency-test-released");
  latency_cal_result_t res;
  /* The chirp's level from the page (NVS, read here in the HTTP task). */
  int32_t chirp_db = LATENCY_CAL_LEVEL_DEFAULT_DB;
  (void)settings_get_latency_chirp_db(&chirp_db, LATENCY_CAL_LEVEL_DEFAULT_DB);
  latency_cal_set_level_db((int)chirp_db);
  ESP_LOGI(TAG, "latency test chirps at %d dBFS peak", (int)chirp_db);
  esp_err_t e = sound_engine_measure_output_latency(&res, audible);
  if (restore && web_audio_resume(req, "Latency test") != ESP_OK) {
    return ESP_FAIL;
  }
  cJSON *r = cJSON_CreateObject();
  cJSON_AddBoolToObject(r, "success", e == ESP_OK && res.ok);
  if (e == ESP_OK && res.ok) {
    /* A successful measurement becomes the saved value. */
    esp_err_t se = sound_engine_set_output_latency_us(res.latency_us, true);
    cJSON_AddBoolToObject(r, "saved", se == ESP_OK);
  }
  cJSON_AddNumberToObject(r, "measured_us", res.latency_us);
  cJSON_AddNumberToObject(r, "spread_us", res.spread_us);
  cJSON_AddNumberToObject(r, "valid_bursts", res.valid_bursts);
  cJSON_AddNumberToObject(r, "bursts_total", LATENCY_CAL_BURSTS);
  cJSON_AddNumberToObject(r, "correlation", res.corr);
  cJSON_AddNumberToObject(r, "amplitude", res.amplitude);
  cJSON_AddBoolToObject(r, "inverted", res.inverted);
  if (!(e == ESP_OK && res.ok))
    cJSON_AddStringToObject(r, "error", res.error ? res.error : esp_err_to_name(e));
  add_latency_state(r);
  web_send_json(req, r);
  return ESP_OK;
}

static void eq_output_to_json(const audio_eq_output_config_t *output,
                              cJSON *array) {
  for (uint8_t i = 0; i < output->filter_count; ++i) {
    const audio_eq_filter_config_t *f = &output->filters[i];
    cJSON *item = cJSON_CreateObject();
    cJSON_AddBoolToObject(item, "enabled", f->enabled != 0);
    cJSON_AddStringToObject(
        item, "type",
        audio_eq_filter_type_name((audio_eq_filter_type_t)f->type));
    cJSON_AddNumberToObject(item, "frequency_hz", f->frequency_hz);
    cJSON_AddNumberToObject(item, "gain_db", f->gain_db);
    cJSON_AddNumberToObject(item, "q", f->q);
    cJSON_AddItemToArray(array, item);
  }
}

static void eq_config_to_json(const audio_eq_config_t *cfg, cJSON *root) {
  /* What the bands mean (audio_eq.h): the RBJ Cookbook's, as in REW. A
   * Streamer page that computes filters checks this before it sends any. */
  cJSON_AddStringToObject(root, "biquads", "rbj");
  cJSON_AddBoolToObject(root, "enabled", cfg->enabled != 0);
  cJSON_AddStringToObject(
      root, "channel_mode",
      audio_eq_channel_mode_name((audio_eq_channel_mode_t)cfg->channel_mode));
  cJSON_AddNumberToObject(root, "left_preamp_db", cfg->left_preamp_db);
  cJSON_AddNumberToObject(root, "right_preamp_db", cfg->right_preamp_db);
  cJSON *left = cJSON_AddArrayToObject(root, "left_filters");
  cJSON *right = cJSON_AddArrayToObject(root, "right_filters");
  eq_output_to_json(&cfg->left, left);
  eq_output_to_json(&cfg->right, right);
  /* The amplifier outputs (used in bi-amp only, always reported). */
  cJSON_AddStringToObject(
      root, "output_mode",
      audio_eq_output_mode_name((audio_eq_output_mode_t)cfg->output_mode));
  cJSON_AddStringToObject(root, "tweeter_output",
                          cfg->tweeter_output ? "right" : "left");
  cJSON_AddNumberToObject(root, "crossover_hz", cfg->xover_hz);
  cJSON_AddNumberToObject(root, "crossover_slope_db", cfg->xover_slope_db);
  cJSON_AddBoolToObject(root, "left_invert", (cfg->invert_mask & 1U) != 0U);
  cJSON_AddBoolToObject(root, "right_invert", (cfg->invert_mask & 2U) != 0U);
  cJSON_AddNumberToObject(root, "left_delay_ms", cfg->left_delay_ms);
  cJSON_AddNumberToObject(root, "right_delay_ms", cfg->right_delay_ms);
}

static void output_mute_to_json(cJSON *root) {
  const uint32_t mask = sound_engine_get_output_mute_mask();
  cJSON_AddBoolToObject(root, "left_muted", (mask & 1U) != 0U);
  cJSON_AddBoolToObject(root, "right_muted", (mask & 2U) != 0U);
}

static esp_err_t output_mute_post_handler(httpd_req_t *req) {
  char body[128];
  if (web_recv_json(req, body, sizeof(body)) != ESP_OK) {
    httpd_resp_send_err(req, HTTPD_400_BAD_REQUEST, "Invalid mute body");
    return ESP_ERR_INVALID_ARG;
  }
  cJSON *root = cJSON_Parse(body);
  const cJSON *channel = cJSON_GetObjectItemCaseSensitive(root, "channel");
  const cJSON *muted = cJSON_GetObjectItemCaseSensitive(root, "muted");
  const bool valid = cJSON_IsObject(root) && cJSON_IsString(channel) &&
      cJSON_IsBool(muted) &&
      (strcmp(channel->valuestring, "left") == 0 ||
       strcmp(channel->valuestring, "right") == 0);
  if (!valid) {
    cJSON_Delete(root);
    httpd_resp_send_err(req, HTTPD_400_BAD_REQUEST, "Invalid mute settings");
    return ESP_ERR_INVALID_ARG;
  }
  const uint32_t ch = strcmp(channel->valuestring, "left") == 0 ? 0U : 1U;
  const bool mute = cJSON_IsTrue(muted);
  cJSON_Delete(root);
  root = cJSON_CreateObject();
  if (!root) {
    httpd_resp_send_err(req, HTTPD_500_INTERNAL_SERVER_ERROR, "Out of memory");
    return ESP_ERR_NO_MEM;
  }
  sound_engine_set_output_muted(ch, mute);
  cJSON_AddBoolToObject(root, "success", true);
  output_mute_to_json(root);
  web_send_json(req, root);
  return ESP_OK;
}

static esp_err_t eq_get_handler(httpd_req_t *req) {
  audio_eq_config_t cfg;
  esp_err_t err = audio_eq_get_active_config(&cfg);
  if (err != ESP_OK) {
    httpd_resp_send_err(req, HTTPD_500_INTERNAL_SERVER_ERROR,
                        esp_err_to_name(err));
    return err;
  }

  cJSON *root = cJSON_CreateObject();
  cJSON_AddBoolToObject(root, "success", true);
  eq_config_to_json(&cfg, root);
  output_mute_to_json(root);
  char *out = cJSON_PrintUnformatted(root);
  httpd_resp_set_type(req, "application/json");
  httpd_resp_set_hdr(req, "Cache-Control", "no-store");
  esp_err_t send_err = httpd_resp_sendstr(req, out ? out : "{}");
  free(out);
  cJSON_Delete(root);
  return send_err;
}

static bool json_number(const cJSON *obj, const char *name, float *out) {
  const cJSON *v = cJSON_GetObjectItemCaseSensitive((cJSON *)obj, name);
  if (!cJSON_IsNumber(v) || !out) return false;
  *out = (float)v->valuedouble;
  return true;
}

/* Optional fields of the amplifier outputs: absent = keep the active value,
 * present with a wrong type or value = the whole request is refused (the
 * ranges are checked by audio_eq_validate_config). */
static bool opt_number(const cJSON *obj, const char *name, float *out) {
  const cJSON *v = cJSON_GetObjectItemCaseSensitive((cJSON *)obj, name);
  if (!v) return true;
  if (!cJSON_IsNumber(v)) return false;
  *out = (float)v->valuedouble;
  return true;
}

static bool opt_invert(const cJSON *obj, const char *name, uint8_t bit,
                       uint8_t *mask) {
  const cJSON *v = cJSON_GetObjectItemCaseSensitive((cJSON *)obj, name);
  if (!v) return true;
  if (!cJSON_IsBool(v)) return false;
  if (cJSON_IsTrue(v)) *mask |= bit;
  else *mask &= (uint8_t)~bit;
  return true;
}

static bool parse_eq_outputs(const cJSON *root, audio_eq_config_t *cfg) {
  const cJSON *mode = cJSON_GetObjectItemCaseSensitive((cJSON *)root, "output_mode");
  if (mode) {
    audio_eq_output_mode_t m;
    if (!cJSON_IsString(mode) ||
        !audio_eq_output_mode_from_name(mode->valuestring, &m))
      return false;
    cfg->output_mode = (uint8_t)m;
  }
  const cJSON *tw = cJSON_GetObjectItemCaseSensitive((cJSON *)root, "tweeter_output");
  if (tw) {
    if (!cJSON_IsString(tw)) return false;
    if (strcmp(tw->valuestring, "left") == 0) cfg->tweeter_output = 0U;
    else if (strcmp(tw->valuestring, "right") == 0) cfg->tweeter_output = 1U;
    else return false;
  }
  const cJSON *slope =
      cJSON_GetObjectItemCaseSensitive((cJSON *)root, "crossover_slope_db");
  if (slope) {
    if (!cJSON_IsNumber(slope)) return false;
    const double s = slope->valuedouble;
    if (s != 12.0 && s != 24.0 && s != 48.0) return false;
    cfg->xover_slope_db = (uint8_t)s;
  }
  return opt_number(root, "crossover_hz", &cfg->xover_hz) &&
         opt_invert(root, "left_invert", 1U, &cfg->invert_mask) &&
         opt_invert(root, "right_invert", 2U, &cfg->invert_mask) &&
         opt_number(root, "left_delay_ms", &cfg->left_delay_ms) &&
         opt_number(root, "right_delay_ms", &cfg->right_delay_ms);
}

static bool parse_eq_output(cJSON *array, audio_eq_output_config_t *output) {
  if (!cJSON_IsArray(array) || !output) return false;
  const int count = cJSON_GetArraySize(array);
  if (count < 0 || count > (int)AUDIO_EQ_MAX_FILTERS_PER_CHANNEL) return false;
  output->filter_count = (uint8_t)count;

  for (int i = 0; i < count; ++i) {
    cJSON *item = cJSON_GetArrayItem(array, i);
    if (!cJSON_IsObject(item)) return false;
    cJSON *f_enabled = cJSON_GetObjectItemCaseSensitive(item, "enabled");
    cJSON *type = cJSON_GetObjectItemCaseSensitive(item, "type");
    audio_eq_filter_type_t parsed_type;
    audio_eq_filter_config_t *f = &output->filters[i];
    if (!cJSON_IsBool(f_enabled) || !cJSON_IsString(type) ||
        !audio_eq_filter_type_from_name(type->valuestring, &parsed_type) ||
        !json_number(item, "frequency_hz", &f->frequency_hz) ||
        !json_number(item, "gain_db", &f->gain_db) ||
        !json_number(item, "q", &f->q)) {
      return false;
    }
    f->enabled = cJSON_IsTrue(f_enabled) ? 1U : 0U;
    f->type = (uint8_t)parsed_type;
  }
  return true;
}

static esp_err_t eq_post_handler(httpd_req_t *req) {
  if (req->content_len <= 0 || req->content_len > 16384) {
    httpd_resp_send_err(req, HTTPD_400_BAD_REQUEST, "Invalid EQ body");
    return ESP_FAIL;
  }

  char *body = malloc((size_t)req->content_len + 1U);
  if (!body) {
    httpd_resp_send_err(req, HTTPD_500_INTERNAL_SERVER_ERROR, "Out of memory");
    return ESP_ERR_NO_MEM;
  }
  esp_err_t recv_err = web_recv_json(req, body, (size_t)req->content_len + 1U);
  if (recv_err != ESP_OK) {
    free(body);
    httpd_resp_send_err(req, HTTPD_400_BAD_REQUEST, "Invalid EQ body");
    return recv_err;
  }

  cJSON *root = cJSON_Parse(body);
  free(body);
  if (!root) {
    httpd_resp_send_err(req, HTTPD_400_BAD_REQUEST, "Invalid JSON");
    return ESP_FAIL;
  }

  /* Start from the active config: what the body leaves out is kept (a page
   * that does not know the bi-amp fields must not turn the crossover off). */
  audio_eq_config_t cfg;
  if (audio_eq_get_active_config(&cfg) != ESP_OK ||
      cfg.version != AUDIO_EQ_CONFIG_VERSION)
    audio_eq_default_config(&cfg);
  cJSON *enabled = cJSON_GetObjectItemCaseSensitive(root, "enabled");
  cJSON *mode = cJSON_GetObjectItemCaseSensitive(root, "channel_mode");
  cJSON *left = cJSON_GetObjectItemCaseSensitive(root, "left_filters");
  cJSON *right = cJSON_GetObjectItemCaseSensitive(root, "right_filters");
  audio_eq_channel_mode_t parsed_mode;

  bool valid = cJSON_IsBool(enabled) && cJSON_IsString(mode) &&
               audio_eq_channel_mode_from_name(mode->valuestring, &parsed_mode) &&
               json_number(root, "left_preamp_db", &cfg.left_preamp_db) &&
               json_number(root, "right_preamp_db", &cfg.right_preamp_db) &&
               parse_eq_output(left, &cfg.left) &&
               parse_eq_output(right, &cfg.right) &&
               parse_eq_outputs(root, &cfg);

  if (valid) {
    cfg.enabled = cJSON_IsTrue(enabled) ? 1U : 0U;
    cfg.channel_mode = (uint8_t)parsed_mode;
    valid = audio_eq_validate_config(&cfg);
  }
  cJSON_Delete(root);

  if (!valid) {
    httpd_resp_send_err(req, HTTPD_400_BAD_REQUEST, "Invalid EQ settings");
    return ESP_ERR_INVALID_ARG;
  }

  char action[12] = "both";
  char query[48];
  if (httpd_req_get_url_query_str(req, query, sizeof(query)) == ESP_OK) {
    (void)httpd_query_key_value(query, "action", action, sizeof(action));
  }

  const bool do_apply = strcmp(action, "save") != 0;
  const bool do_save = strcmp(action, "apply") != 0;
  esp_err_t err = ESP_OK;
  if (do_apply) err = audio_eq_apply_config(&cfg);
  if (err == ESP_OK && do_save) err = audio_eq_save_config(&cfg);
  if (err != ESP_OK) {
    httpd_resp_send_err(req, HTTPD_500_INTERNAL_SERVER_ERROR,
                        esp_err_to_name(err));
    return err;
  }

  AP_LOGI(TAG, "EQ %s%s", do_apply ? "applied" : "",
           do_save ? (do_apply ? " + saved" : "saved") : "");
  httpd_resp_set_type(req, "application/json");
  char response[96];
  snprintf(response, sizeof(response),
           "{\"success\":true,\"applied\":%s,\"saved\":%s,\"restarting\":false}",
           do_apply ? "true" : "false", do_save ? "true" : "false");
  return httpd_resp_sendstr(req, response);
}

const char *web_role_name(void) { return "speaker"; }

/* A speaker only looks for the Streamer on mDNS: no name of its own. */
bool web_role_local_name(char *out, size_t len) {
  (void)out;
  (void)len;
  return false;
}

/* A speaker's home page is its settings page. */
esp_err_t web_role_home(httpd_req_t *req) { return web_serve_settings(req); }

/* Before the audio engine is released, the link to the Streamer drops, so no
 * forwarded call reaches the released engine; it reconnects afterwards. */
esp_err_t web_role_source_stop(void) { return spk_link_suspend(); }

bool web_role_source_idle(void) { return spk_link_idle(); }

esp_err_t web_role_source_start(void) {
  spk_link_resume();
  return ESP_OK;
}

void web_role_register(httpd_handle_t server) {
#define REG(U, M, H)                                                     \
  do {                                                                   \
    httpd_uri_t x = {.uri = U, .method = M, .handler = H};               \
    ESP_ERROR_CHECK(httpd_register_uri_handler(server, &x));             \
  } while (0)
  REG("/eq", HTTP_GET, eq_page_handler);
  REG("/pins", HTTP_GET, pins_page_handler);
  REG("/api/pins", HTTP_GET, pins_get_handler);
  REG("/api/pins", HTTP_POST, pins_post_handler);
  REG("/api/eq", HTTP_GET, eq_get_handler);
  REG("/api/eq", HTTP_POST, eq_post_handler);
  REG("/api/audio/mute", HTTP_POST, output_mute_post_handler);
  REG("/api/audio/latency", HTTP_GET, latency_get_handler);
  REG("/api/audio/latency", HTTP_POST, latency_post_handler);
  REG("/api/audio/latency/measure", HTTP_POST, latency_measure_handler);
  REG("/api/audio/loudness", HTTP_GET, loudness_get_handler);
  REG("/api/audio/loudness", HTTP_POST, loudness_post_handler);
  REG("/api/audio/speaker", HTTP_GET, speaker_get_handler);
  REG("/api/audio/speaker", HTTP_POST, speaker_post_handler);
#undef REG
#if CONFIG_SPK_AMP_TAS5805M
  web_amp_register(server);
#endif
}
