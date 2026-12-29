# NEON RAIN / 雨夜一闪

- **在线完整试玩**：[https://jiuhuweisi.com/play/neon-rain](https://jiuhuweisi.com/play/neon-rain)（桌面端键盘 / 手机横屏全屏触控）
- **Windows 本地可玩版下载**：[GitHub Releases 最新版 (`NeonRain-Windows-x64.zip`)](https://github.com/jiuhuweisi-maker/neon-rain/releases/latest)（解压后双击 `NeonRain.exe` 即可在浏览器自动打开）
- **音乐作者署名**：曲库中标注「司冯版」的音乐及编排来源见 B 站主页 [https://space.bilibili.com/295034799](https://space.bilibili.com/295034799) —— **仅供学习交流 / 非商业试玩**。

> 本地源码运行：在本目录执行 `npm ci`（首次安装）和 `npm run dev`，用支持 WebGL 2 的浏览器打开 Vite 地址。要在同一局域网的手机上访问，可用 `npm run dev -- --host 0.0.0.0` 并访问终端显示的 Network 地址。用 `npm run build` 生成 `dist/`，支持根路径或子路径静态部署（避免直接双击 HTML）。

## 新宿四轨音游（默认）

定稿的凑企鹅（`minato-penguin.glb`）为默认主角，同时内置 **11 首双难度曲库** 与 **5 位可切换角色**，支持两侧无遮挡激光灯、常驻切全屏、右上角 `hey?` 提示、`60Hz / 120Hz` 帧率切换、低延迟触控与手机横屏适配。点击 **START**，按 `D / F / J / K` 对应四条轨道，长条持续按住，滑条跟随换轨，重斩可按 `Space` 或触屏上划。`Esc` 暂停，`R` 重开。当前默认游玩 **SHORT · 1:35** 短版（旧谱完整段文件仍保留在 `public/audio/charts/`），支持简单（`simple`）和高难（`hard`）两档。

- **计分与判定（无血条纯得分）**：统一单权重计分（`PERFECT` 100 / `GREAT` 70 / `GOOD` 30 / `BAD` 0 / `MISS` 0，无连击倍率或按 tick 加分），`GOOD` 及以下断连，断长按改记 `MISS`。早/晚不对称收紧窗口，含 48 ms 防抖与空按惩罚。新规则排行键为 `neon_rain_best_v2`。
- **流速与帧率**：流速仅调节音符出现到判定的提前时间，默认简单 `9.0`（850 ms）、高难 `10.0`（700 ms），范围 `1.0–12.0`；设置页支持 `60Hz / 120Hz` 切换与节拍延迟校准。
- **预览页**：雪地模型预览独立保留在 `/penguin-preview.html`。
- **音乐作者与模型署名**：曲库中标注「司冯版」的音乐及编排来源见 B 站主页 [https://space.bilibili.com/295034799](https://space.bilibili.com/295034799)；第三方角色/场景模型署名见 `public/models/credits.txt`。本项目与发行包**仅供学习交流 / 非商业试玩**。

### 文档索引
- [tools/CHART_STYLE.md](tools/CHART_STYLE.md) & [tools/chart_rules.json](tools/chart_rules.json)：全局写谱偏好与手感规范（基于 `BV1U46nYjEBu`《KiLLKiSS》Lv.28 量化基准，供后续新曲自动转谱与编谱共用）
- [tools/CHART.md](tools/CHART.md)：局部手写精修谱面指南（查看/导出/校验/回退）
- [CODEX_OVERNIGHT_GUIDE.md](CODEX_OVERNIGHT_GUIDE.md)：通宵自治打磨、上传歌曲自动转谱路线与自测闭环指南
- [HANDOFF.md](HANDOFF.md)：历轮改动与实测验收交接记录

### 重建与精修谱面

需要 FFmpeg、Python 3.12、numpy、scipy、soundfile 和 librosa。短谱重生成默认复用 `artifacts/demucs-short/` 分轨缓存，并自动保留 `tools/aizo.overrides.json` 中的手写覆盖段落。

```powershell
# 查看指定小节或秒数（不改动文件）
py -3.12 -B tools/chart_segment.py hard --bars 10 12
py -3.12 -B tools/chart_segment.py easy --seconds 24 28

# 导出并追加到 tools/aizo.overrides.json
py -3.12 -B tools/chart_segment.py hard --bars 10 12 --edit

# 重生成正式谱面（自动应用手写覆盖并校验合法性）
py -3.12 -B tools/make_chart.py
py -3.12 -B tools/make_chart.py --bpm 197.4 --offset 0.2886
```

默认从本地 `public/audio/aizo.mp3` 分析节拍和相位。可分别覆盖 BPM 和第 0 拍在音频中的绝对秒数。游戏内延迟校准另用毫秒。输出到 `public/audio/charts/`，可用 `--out` 指定测试目录，`--overrides` 指定测试覆盖文件。`manifest.json` 描述节拍和文件，`easy.json` 对应界面的 `simple`，`hard.json` 对应 `hard`。旧合并文件仅作对照。

## 回归检查

```powershell
npm.cmd run build
node scripts/verify_chart.mjs
py -3.12 -B scripts/verify_overrides.py
py -3.12 -B scripts/verify_stems.py
```

在另一终端运行 `npm exec -- vite preview --host 127.0.0.1 --port 5188` 后，执行以下全部前端回归（均使用 Edge）：

```powershell
node check.mjs
node scripts/verify_judgement.mjs
node scripts/verify_response.mjs
node scripts/verify_flick.mjs
node scripts/verify_sync.mjs
node scripts/verify_visibility.mjs
node scripts/smoke_fever.mjs
```

如需完整视觉报告可继续跑 `node scripts/capture_game.mjs`、`npm.cmd run inspect:canvas` 和 `npm.cmd run verify:visual`。

### 曲库与本地上传

在 localhost 或 HTTPS 的设置中选择本地音频（8 秒至 10 分钟，最多 48 MiB）。分析和游玩均在当前浏览器完成，刷新后需重新选择。自动写谱使用短时频谱、局部拍位跟踪和起音分类。分类器按 8 个频带的能量、起音和谐波对比度估计人声与伴奏的起音强度，时间窗口为前后各 50 ms。人声与乐器重叠、变速和弱起段仍可能误判。建议先用观谱试听。
