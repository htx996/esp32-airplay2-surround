/* SPDX-License-Identifier: Apache-2.0 */

#pragma once

/* The GPIOs the speaker actually uses at run time: the build's menuconfig
 * defaults, overridden by the pins saved from the Pin Definitions page.
 *
 * pin_config_init() loads (and validates) the saved map once, after
 * settings_init(). The drivers ask for their pins through pin_config_get()
 * while they start, so a saved change takes effect after a restart. */

#include <stdbool.h>
#include <stddef.h>

#include "esp_err.h"
#include "settings.h"

#ifdef __cplusplus
extern "C" {
#endif

typedef enum {
  PIN_I2S_BCLK = 0,
  PIN_I2S_LRCK,
  PIN_I2S_DOUT,
  PIN_I2S_MCLK,
  PIN_AMP_ENABLE,
  PIN_LED,
  PIN_LATENCY_ADC,
  PIN_SYNC_PULSE,
  PIN_COUNT,
} pin_id_t;

/* Load the saved pins (after settings_init); invalid saved values fall back
 * to the build defaults. Also callable on the Streamer, where the defaults
 * are kept. */
esp_err_t pin_config_init(void);

/* The GPIO of one function (-1 = not used). Before pin_config_init() this
 * is the build default. */
int pin_config_get(pin_id_t id);

/* All pins currently in use (the running configuration). */
void pin_config_get_all(settings_pins_t *pins);

/* The build defaults (the menuconfig values). */
void pin_config_defaults(settings_pins_t *pins);

/* True when this function exists in this build and can be changed on the
 * web page. */
bool pin_config_editable(pin_id_t id);

/* True when this build has the function at all (compiled in). */
bool pin_config_built(pin_id_t id);

/* True when the saved pins differ from the running ones: a restart applies
 * them. Invalid saved data does not count (the next start falls back). */
bool pin_config_has_pending(void);

/* Checks a complete map: ranges, reserved pins and duplicates. On false
 * err holds an English explanation (errlen > 0). */
bool pin_config_validate(const settings_pins_t *pins, char *err, size_t errlen);

/* The GPIOs that may be used for a general function (no flash/PSRAM, USB,
 * UART0 or strapping pins): used by the web page for its hints. */
size_t pin_config_valid_gpios(int *out, size_t cap);
/* The ADC1 GPIOs for the latency loopback (1-10, without GPIO 3). */
size_t pin_config_adc_gpios(int *out, size_t cap);

#ifdef __cplusplus
}
#endif
