# v4.5.145 — ESP32-S3 N16R8 简体中文版固件

本目录是 **v4.5.145** 的发布固件，编译目标为 **ESP32-S3 N16R8**
（16 MB Flash，8 MB PSRAM，Octal PSRAM），使用 **ESP-IDF v6.1** 和本项目自带的
`partitions_16mb.csv`（16 MB 分区表，两个 3 MB OTA 槽位）。

## 一、四个 BIN 文件

| 文件 | 用途 | 烧录方式 |
|---|---|---|
| `airplay-streamer_v4.5.145_esp32s3_n16r8_full.bin` | **Streamer 完整烧录版**：bootloader + 分区表 + otadata + 应用 | 首次烧录，`0x0` |
| `airplay-streamer_v4.5.145_esp32s3_n16r8_ota.bin` | **Streamer OTA 版**：只有应用 | 网页 OTA |
| `airplay-speaker_v4.5.145_esp32s3_n16r8_full.bin` | **Speaker 完整烧录版**：bootloader + 分区表 + otadata + 应用 | 首次烧录，`0x0` |
| `airplay-speaker_v4.5.145_esp32s3_n16r8_ota.bin` | **Speaker OTA 版**：只有应用 | 网页 OTA |

- **完整烧录版**适合新板、首次刷写或分区表被改动过的板子；它从 `0x0` 开始写入
  bootloader、分区表、otadata 和应用，会**清空 NVS 中的设置**（Wi-Fi 名称、
  音箱角色/电平/延迟等），烧录后需要重新配置。
- **OTA 版**用于已经运行本项目固件的板子：通过网页更新，保留设置。

## 二、完整烧录（USB，首次）

安装 `esptool`（ESP-IDF 自带）后，把板子接到电脑，确认串口（如 `/dev/cu.usbserial-0001`）。

```bash
# Streamer
esptool --chip esp32s3 -p /dev/cu.usbserial-XXXX -b 460800 \
  write-flash 0x0 airplay-streamer_v4.5.145_esp32s3_n16r8_full.bin

# Speaker（每只音箱都烧同一份 Speaker 固件）
esptool --chip esp32s3 -p /dev/cu.usbserial-XXXX -b 460800 \
  write-flash 0x0 airplay-speaker_v4.5.145_esp32s3_n16r8_full.bin
```

> ESP32-S3 的 Streamer 使用 UART 口（GPIO43/44）烧录和查看日志；原生 USB
> 口（GPIO19/20）预留给 USB 播放器。烧录前按住 BOOT、按一下 RESET 进入下载模式
> （常见 DevKitC 板子）。

## 三、OTA 更新（网页）

1. Streamer 与音箱先刷好上面的**完整烧录版**（16 MB 分区表只能通过 USB 首次写入）。
2. 打开 Streamer 的 `http://<streamer-ip>/`（音箱页面），展开 **固件 / Firmware** 面板：
   - **Streamer** 行选择 `airplay-streamer_..._ota.bin` → **更新串流主机**；
   - **Speakers** 行选择 `airplay-speaker_..._ota.bin` → **更新音箱**，Streamer 会
     逐只更新在线音箱。
3. 单只音箱也可在它自己的页面（`http://<speaker-ip>/`）的 **固件更新** 卡片中
   直接上传 `airplay-speaker_..._ota.bin`。

OTA 只接受本项目对应角色的固件：Streamer 槽位不能放 Speaker 固件，反之亦然。

## 四、分区配置（已包含在完整烧录版中）

`partitions_16mb.csv`（16 MB）：

| 分区 | 偏移 | 大小 | 说明 |
|---|---|---|---|
| nvs | 0x9000 | 64 KB | 设置、Wi-Fi、HomeKit |
| otadata | 0x19000 | 8 KB | OTA 选择 |
| phy_init | 0x1B000 | 4 KB | RF 校准 |
| nvs_key | 0x1C000 | 4 KB | NVS 加密密钥 |
| ota_0 | 0x20000 | 3 MB | 当前固件 |
| ota_1 | 0x320000 | 3 MB | OTA 备份槽 |
| storage | 0x620000 | 3 MB | Streamer 保存的音箱固件 |
| userdata | 0x920000 | 6.875 MB | 预留（Room EQ 卡片等） |

两个 OTA 槽各 3 MB：Streamer 应用约 2.65 MB，剩余约 16%；Speaker 应用约
2.04 MB，剩余约 35%。合并后的完整烧录版中，应用位于 `0x20000`。

## 五、本版本新增 / 修复

- **简体中文 / English 双语网页**：所有页面（Streamer 与 Speaker）右上角都有
  语言切换开关，浏览器会记住选择；也支持 `?lang=zh` / `?lang=en` 临时指定。
  中文文本随固件一起编译，不依赖网络。
- **Speaker 引脚定义与自定义配置**：`http://<speaker-ip>/pins`，从当前固件读取
  实际 GPIO（I2S BCLK/LRCK/DATA、MCLK、功放使能、LED、延迟回环，以及已启用的
  可选引脚），并列出应避免使用的引脚。**现在可以直接在页面上修改引脚**：
  - 修改 GPIO 后点 **保存**，配置写入音箱 NVS，点 **重启设备**（或断电重启）后生效；
  - **恢复默认** 回到 menuconfig 默认值；
  - 保存前会校验：Flash/PSRAM、USB、UART0、启动配置引脚和 22–25 不可用；
    同一 GPIO 不能给两个功能；延迟回环必须是 ADC1 的 GPIO 1–10（3 除外）；
  - 启动时若保存的配置失效（例如换固件后引脚不再适用），会自动回退到默认值；
  - TAS5805M、播放按键、同步脉冲等 menuconfig 中未编译的功能仍不在本页显示。
- Speaker 设置页新增 **引脚定义** 入口。
- **修复实时流（Mac 音乐 / 系统音频 / 屏幕镜像）播放中偶发“卡顿半秒”**：
  实时 ALAC 的接收端播放延迟从 250 ms 增加到 **600 ms**（menuconfig 新选项
  `AIRPLAY_REALTIME_LATENCY_MS`，范围 250–2000 ms）。诊断日志显示，这台
  Streamer→音箱的 Wi-Fi 链路会偶发 300–460 ms 的 UDP 到达停顿（包按序到达，
  所以不会发 NACK）；旧 250 ms 缓冲让 ALAC 暂存提前用尽，每次停顿会插入约
  0.3 s 静音。600 ms 可覆盖这类抖动。AAC 缓冲流不受影响；代价是实时音频整体
  延后约 350 ms（屏幕镜像时音画不同步会更明显，可在 menuconfig 调低）。
- 其余功能与上游 v4.5.145 一致。

> 本发布为修复版（同一版本号 v4.5.145，tag 仍为 `v4.5.145-zh.1`，资产已更新）：
> 1) 修复“引脚定义”无法自定义配置；2) 中英文切换按钮移至页面右上角；
> 3) 实时流卡顿：播放延迟 250 ms → 600 ms。
> **本次只更新了 Streamer 的 full / ota 两个资产，Speaker 资产未变**；如果你
> 之前刷过诊断版音箱（`v4.5.145-zh.1-diag`），请刷回本目录的 Speaker OTA。

## 六、校验

```bash
shasum -a 256 -c SHA256SUMS.txt
```

| 文件 | SHA-256 |
|---|---|
| speaker_full.bin | `fe328dadfc1fd5bcae57bd2cedf374103fa79753077979456571b4d8eda7cdf3` |
| speaker_ota.bin | `9bb7627752eeb2425a1894d28dc689372846d1681c87f9308133edb21311d3ac` |
| streamer_full.bin | `11284e6b55339e17ac566baac349a57fbcefd2b24575956eae2402849b396e9f` |
| streamer_ota.bin | `b4fd6dbbf35f8a11252f86bd56e82411ad515426b4726240259de2b2b504f20e` |

应用镜像信息（`esptool image-info`）：
Streamer `project name: airplay-streamer_v4.5.145`，Speaker
`project name: airplay-speaker_v4.5.145`，版本 `v4.5.145`，Flash 16 MB / DIO / 80 MHz。

## 七、构建环境

- ESP-IDF v6.1（`/Users/han/esp/esp-idf-v6.1`）
- 目标：`esp32s3`
- Flash：16 MB，`CONFIG_ESPTOOLPY_FLASHSIZE_16MB=y`
- 分区表：`partitions_16mb.csv`（Speaker 为 `../partitions_16mb.csv`）
- Streamer：仓库根目录 `idf.py build`
- Speaker：`speaker/` 目录 `idf.py build`

## 八、已知限制

- 完整烧录版会清空 NVS 设置（这是“完整烧录”的定义），升级请用 OTA 版。
- 16 MB 分区表只能通过 USB 首次写入；之后可用 OTA 更新。
- 中文界面的技术单位、品牌名（AirPlay、HomeKit、REW、EQ、dB、Hz 等）保留英文，
  以与音频行业惯例一致；帮助文本为简体中文。
