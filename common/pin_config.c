/* SPDX-License-Identifier: Apache-2.0 */

#include "pin_config.h"

#include <stdio.h>
#include <string.h>

#include "esp_log.h"
#include "sdkconfig.h"

static const char *TAG = "pin_config";

static settings_pins_t s_pins;
static bool s_ready;

static int value_of(const settings_pins_t *p, pin_id_t id) {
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

static const char *pin_name(pin_id_t id) {
  switch (id) {
    case PIN_I2S_BCLK: return "I2S BCLK";
    case PIN_I2S_LRCK: return "I2S LRCK";
    case PIN_I2S_DOUT: return "I2S DATA OUT";
    case PIN_I2S_MCLK: return "I2S MCLK";
    case PIN_AMP_ENABLE: return "Amplifier enable";
    case PIN_LED: return "WS2812 LED";
    case PIN_LATENCY_ADC: return "latency loopback";
    case PIN_SYNC_PULSE: return "Sync pulse";
    default: return "?";
  }
}

bool pin_config_built(pin_id_t id) {
  switch (id) {
    case PIN_I2S_BCLK:
    case PIN_I2S_LRCK:
    case PIN_I2S_DOUT:
    case PIN_I2S_MCLK:
      return true;
    case PIN_AMP_ENABLE:
#if defined(CONFIG_AIRPLAY_AMP_CONTROL) && CONFIG_AIRPLAY_AMP_CONTROL
      return true;
#else
      return false;
#endif
    case PIN_LED:
#if defined(CONFIG_ENABLE_RGB_AUDIO_LED) && CONFIG_ENABLE_RGB_AUDIO_LED
      return true;
#else
      return false;
#endif
    case PIN_LATENCY_ADC:
#if defined(CONFIG_AIRPLAY_LATENCY_CAL) && CONFIG_AIRPLAY_LATENCY_CAL
      return true;
#else
      return false;
#endif
    case PIN_SYNC_PULSE:
#if defined(CONFIG_AIRPLAY_SURROUND_SYNC_PULSE) && CONFIG_AIRPLAY_SURROUND_SYNC_PULSE
      return true;
#else
      return false;
#endif
    default:
      return false;
  }
}

bool pin_config_editable(pin_id_t id) { return pin_config_built(id); }

void pin_config_defaults(settings_pins_t *pins) { settings_default_pins(pins); }

void pin_config_get_all(settings_pins_t *pins) {
  if (pins == NULL) return;
  if (s_ready) {
    *pins = s_pins;
  } else {
    settings_default_pins(pins);
  }
}

int pin_config_get(pin_id_t id) {
  if (s_ready) return value_of(&s_pins, id);
  settings_pins_t d;
  settings_default_pins(&d);
  return value_of(&d, id);
}

/* Pins that are never free on an ESP32-S3 board: flash/PSRAM, USB, UART0
 * and the strapping pins. 22-25 do not exist on the S3. */
static const char *reserved_reason(int g) {
  if (g < 0 || g > 48) return "not a GPIO of the ESP32-S3";
  if (g >= 22 && g <= 25) return "not available on the ESP32-S3";
  if (g >= 26 && g <= 37) return "used by Flash / PSRAM";
  if (g == 19 || g == 20) return "used by the native USB port";
  if (g == 43 || g == 44) return "used by the UART0 console";
  if (g == 0 || g == 3 || g == 45 || g == 46) return "a strapping pin";
  return NULL;
}

static bool general_gpio_ok(int g) { return reserved_reason(g) == NULL; }

size_t pin_config_valid_gpios(int *out, size_t cap) {
  size_t n = 0;
  for (int g = 0; g <= 48; g++) {
    if (!general_gpio_ok(g)) continue;
    if (out && n < cap) out[n] = g;
    n++;
  }
  return n;
}

size_t pin_config_adc_gpios(int *out, size_t cap) {
  size_t n = 0;
  for (int g = 1; g <= 10; g++) {
    if (!general_gpio_ok(g)) continue;
    if (out && n < cap) out[n] = g;
    n++;
  }
  return n;
}

bool pin_config_validate(const settings_pins_t *pins, char *err,
                         size_t errlen) {
  if (err && errlen) err[0] = '\0';
  if (pins == NULL) return false;
  for (int i = 0; i < PIN_COUNT; i++) {
    const pin_id_t id = (pin_id_t)i;
    if (!pin_config_built(id)) continue;
    const int g = value_of(pins, id);
    const bool allow_off = (id == PIN_I2S_MCLK);
    if (g == -1) {
      if (allow_off) continue;
      if (err && errlen) snprintf(err, errlen, "%s needs a GPIO", pin_name(id));
      return false;
    }
    if (id == PIN_LATENCY_ADC) {
      if (!(g >= 1 && g <= 10) || !general_gpio_ok(g)) {
        if (err && errlen)
          snprintf(err, errlen,
                   "The latency loopback must be an ADC1 pin (GPIO 1-10; 3 is a strapping pin)");
        return false;
      }
    } else if (!general_gpio_ok(g)) {
      const char *why = reserved_reason(g);
      if (err && errlen) {
        if (why) snprintf(err, errlen, "GPIO %d is reserved: %s", g, why);
        else snprintf(err, errlen, "GPIO %d is not valid for %s", g, pin_name(id));
      }
      return false;
    }
    for (int j = 0; j < i; j++) {
      const pin_id_t other = (pin_id_t)j;
      if (!pin_config_built(other)) continue;
      if (value_of(pins, other) == g) {
        if (err && errlen)
          snprintf(err, errlen, "GPIO %d is used by both %s and %s", g,
                   pin_name(other), pin_name(id));
        return false;
      }
    }
  }
  return true;
}

bool pin_config_has_pending(void) {
  settings_pins_t saved;
  settings_get_pins(&saved);
  char err[96];
  if (!pin_config_validate(&saved, err, sizeof(err))) return false;
  if (!s_ready) {
    settings_pins_t d;
    settings_default_pins(&d);
    for (int i = 0; i < PIN_COUNT; i++) {
      const pin_id_t id = (pin_id_t)i;
      if (pin_config_built(id) && value_of(&saved, id) != value_of(&d, id))
        return true;
    }
    return false;
  }
  for (int i = 0; i < PIN_COUNT; i++) {
    const pin_id_t id = (pin_id_t)i;
    if (pin_config_built(id) && value_of(&saved, id) != value_of(&s_pins, id))
      return true;
  }
  return false;
}

esp_err_t pin_config_init(void) {
  settings_pins_t pins;
  settings_get_pins(&pins);
  char err[96];
  if (!pin_config_validate(&pins, err, sizeof(err))) {
    ESP_LOGW(TAG, "saved pin configuration is not usable (%s); using the build defaults", err);
    settings_clear_pins();
    settings_default_pins(&pins);
  }
  s_pins = pins;
  s_ready = true;
  ESP_LOGI(TAG,
           "GPIO map: I2S BCLK=%d LRCK=%d DOUT=%d MCLK=%d | amp=%d LED=%d ADC=%d sync=%d",
           pins.i2s_bclk, pins.i2s_lrck, pins.i2s_dout, pins.i2s_mclk,
           pins.amp_enable, pins.led, pins.latency_adc, pins.sync_pulse);
  return ESP_OK;
}
