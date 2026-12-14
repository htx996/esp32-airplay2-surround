# Releases

Prebuilt firmware for this fork, compiled with **ESP-IDF v6.1** for the
**ESP32-S3 N16R8** (16 MB flash, 8 MB PSRAM).

| Release | Firmware |
|---|---|
| [v4.5.145](v4.5.145/) | Streamer + Speaker, full-flash and OTA `.bin` (4 files), Simplified Chinese / English web UI, Speaker pin definitions page |

Each release directory holds:

- `airplay-streamer_<version>_esp32s3_n16r8_full.bin` — Streamer, flash at `0x0` (USB, first time)
- `airplay-streamer_<version>_esp32s3_n16r8_ota.bin` — Streamer, web OTA update
- `airplay-speaker_<version>_esp32s3_n16r8_full.bin` — Speaker, flash at `0x0` (USB, first time)
- `airplay-speaker_<version>_esp32s3_n16r8_ota.bin` — Speaker, web OTA update
- `SHA256SUMS.txt` — checksums (`shasum -a 256 -c SHA256SUMS.txt`)
- `README.md` — flashing and partition notes (Chinese)
