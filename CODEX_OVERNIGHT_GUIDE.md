# NEON RAIN / 雨夜一闪 — 通宵自治打磨与转谱开发指南（给 dots & Codex）

> 本文档面向 **dots 盯盘 + Codex 通宵迭代**，提供红线边界、手写谱面入口、**上传歌曲自动转可玩谱面** 开发路线、性能优化待办以及每轮必跑的自测闭环命令。

---

## 一、项目红线与协作纪律（每轮开工前必看）

1. **严禁改动定稿主角模型**：`public/characters/minato-penguin.glb`（SHA256 必须保持 `FCFFA851E721DC998CE23D7E8192D1B85CD7791A0598819B664BA4274F0B6EA2`）。
2. **核心玩法与美术边界**：
   - 保持雨夜新宿霓虹基调（勿改回昼间或替换风格）。
   - 保持无血条纯得分结算（统一权重：Perfect 100 / Great 70 / Good 30 / Bad 0 / Miss 0，严禁加回连击倍率或按 tick 加分）。
   - 保持硬性约束 **`maxSimultaneousNotes <= 2`**（含活跃长条/滑条）、前奏 `00:00–00:05` 留空、零同轨重叠。
   - 保持现有输入延迟补偿（`event.timeStamp` 队列补偿）、纯合成层 `.lfx` 闪光（禁止在 WAAPI 里重新引入动态 `inset box-shadow` 模糊动画）、触屏上滑 Flick 与跳劈手感。
   - 保留 `/?classic=1` 与 `/?classic=1&vrm=1` 旧入口不破坏。
3. **版本与记录**：
   - 每完成一个小里程碑立刻跑完「第五节」闭环自测，提交一次清晰的 `git commit`（不要攒一大堆未验证改动）。
   - 每轮结论、实测指标和遗留风险统一追加写入 `HANDOFF.md`。

---

## 二、全局写谱规范（所有新曲目必须复用）与手写精修

- **全局写谱规范（单一事实来源，规则 v2）**：
  - [tools/CHART_STYLE.md](tools/CHART_STYLE.md)：专业 4K（`D/F` 左手、`J/K` 右手）自动写谱语法模板库、严格 BPM 拍格量化与四重防毒瘤门禁；基于 `BV1U46nYjEBu` / `BV1X8Fje4EYd`（Ave Mujica《KiLLKiSS》EXPERT **Lv.28**）。
  - [tools/chart_rules.json](tools/chart_rules.json)：机器可读配置（v2 新增 `quantization` 4/8/12/16 分拍格、`patterns4k` 六大模板 `trill16`/`scatter`/`stairs`/`chords`/`holdAndCounter`/`flick`、`sectionPacing` 9 段弧线与 `minSameHandStepMs: 120` / `maxConsecutiveSameLane: 2` / `allowSameHandChordAuto: false`）。
  - **强制要求**：今后上传任何新曲子（M1 / M2）及 dots 自治优化都必须直接读取 `tools/chart_rules.json` v2，严禁退回非拍点漂移、同手高频纵连或超过双押；`tools/aizo.overrides.json` 仅作可选局部微调。
- **局部手写精修入口**：完整字段说明与示例见 [tools/CHART.md](tools/CHART.md)。常用命令：

```powershell
# 查看当前 AIZO 短谱指定小节或秒数（不修改文件）
py -3.12 -B tools/chart_segment.py hard --bars 10 12
py -3.12 -B tools/chart_segment.py easy --seconds 24 28

# 导出并写入 tools/aizo.overrides.json（校验通过才写）
py -3.12 -B tools/chart_segment.py hard --bars 10 12 --edit

# 重生成正式谱面并构建核验（自动保留手写段落）
py -3.12 -B tools/make_chart.py
npm.cmd run build
node scripts/verify_chart.mjs
py -3.12 -B scripts/verify_overrides.py
```

---

## 三、主线开发任务：上传歌曲 → 自动转换为可玩 4K 谱面

### 里程碑 M1（最高优先级）：纯浏览器端上传即玩（零后端）

**目标**：用户在首屏/选曲面板上传任意本地音频（`.mp3` / `.wav` / `.ogg` / `.m4a`），浏览器自动分析节奏并生成可玩的 `SIMPLE` / `HARD` 双难度 4K 谱面，随时可切回默认曲目 `AIZO`。

**建议模块化实现（最小侵入 `runner.js` / `score.js`）**：
1. **音频解码与 Worker 分析（新建 `custom-chart.js` + `chart-worker.js`）**：
   - 通过 `AudioContext.decodeAudioData` 解码为单声道 Float32 PCM（`22050 Hz` 降采样以节省 Worker 内存与耗时）。
   - 在 Web Worker 内计算：
     - 多频段能量包络与频谱通量起音曲线（低频底鼓 / 中频军鼓与人声 / 高频鑔片）。
     - 自相关 / tempogram 主拍 BPM 估计（避开半倍/倍倍误判，范围建议 `[70, 220]`）与首拍相位 `firstBeatSec`。
     - 生成两份难度谱面：
       - `simple`：主拍单押 + 少量直 `hold`，`maxSimultaneousNotes === 1`。
       - `hard`：鼓点双押 + `hold` + 句尾/重音 `flick` + 少量 `slide`，`maxSimultaneousNotes <= 2`。
     - 复用与 `score.js` 相同的 `validateNotes()` 硬清洗：前 `5.0s` 留空（或至少 2s 短曲兜底）、非同拍相邻间距 `>= 113ms`、同轨释放间隔 `>= 55ms`、无负时长/非法节点。
     - 输出与 `public/audio/charts/manifest.json` 兼容的 `meta` + `{ simple, hard }` 结构（含 `sections` 与 `energy1Hz`，保证副歌 FEVER 正常联动）。
2. **UI 入口与排行榜隔离（`runner.js` / `run.css`）**：
   - `#song-panel` 新增「上传歌曲」按钮（隐藏 `<input type="file" accept="audio/*">`）和「分析中...」进度状态；分析完成后显示文件名/时长/估计 BPM，并提供「切回 AIZO」按钮。
   - 排行键使用 `custom_<hash/name>_<diff>_short`，**不污染** `AIZO` 的 `neon_rain_best_v2`。
   - 可选加「导出谱面 JSON / 导入谱面 JSON」按钮，方便用户导出后手动微调再拖回游玩。
3. **M1 验收脚本（新建 `scripts/verify_custom_song.mjs`）**：
   - 在脚本内用纯 JS 程序合成一段 15–20 秒、明确 120 BPM 带鼓点脉冲的 WAV 文件。
   - 通过 Playwright `setInputFiles` 上传到游戏页面：
     - 断言分析完成、UI 显示曲名与合理 BPM（允许 ±5%）；
     - 断言生成谱面满足 `maxSimultaneousNotes <= 2`、零同轨重叠、音符数 `> 10`；
     - 用真实判定引擎自动准打得高分（`> 850,000`），随机乱按得低分（`< 400,000`）；
     - 点击「切回 AIZO」后 `check.mjs` / `verify_sync.mjs` 零回归、零报错。

### 里程碑 M2（可选增强）：本地离线高质量分轨转谱 CLI

- 扩展 `tools/make_chart.py` 支持 `--audio <path> --id <slug> --title <name> --out public/audio/charts/<slug>`。
- 复用现有 `tools/separate_stems.py`（HTDemucs 分轨缓存）+ `scripts/stem_chart.py` + `tools/chart_segment.py`，支持独立的 `tools/<slug>.overrides.json`。
- 完成后在 `tools/CHART.md` 补充多曲目 CLI 示例。

---

## 四、持续打磨与优化清单（按性价比排序）

1. **判定与反馈可读性**：
   - 区分 `PERFECT` / `GREAT` / `GOOD` / `BAD` / `MISS` 的色相与弹出节奏（尤其是 `BAD` 与 `MISS` 的早/晚提示，避免玩家混淆）。
   - 断长按（`holdBroken`）后在轨道视觉上更明确地变灰+瞬闪提示。
   - 检查 `360×780`、`390×844` 竖屏与 `1280×720` 横屏下，上传曲目 UI 不会遮挡标题/START 按钮或底部 `D/F/J/K` 四键。
2. **手写谱面精修体验**：
   - 在 `tools/chart_segment.py` 或可选小节试听参数（如 `?fromSec=24`）中方便玩家快速定位并反复试打刚改好的区间。
   - 增加 `py -3.12 -B tools/chart_segment.py ... --diff` 或校验报告输出，直观提示该段密度、双押数和最小间隔。
3. **性能与包体优化**：
   - 监控 Vite 提示的 `GLTFLoader` 共享块（压缩前 ~656 kB），可用 `rollupOptions.output.manualChunks` 合理拆分 Three.js / GLTFLoader / VRM。
   - 守护指标：桌面/手机 `calls <= 150`、冷启动桌面 `4.5–12.0s` 无 `> 40ms` 卡顿、两段副歌 `p99 <= 8ms`、`maxDriftPx === 0`。
   - 留意之前手机冷启动在 `9.746s` 观察到的 1 次 `84.8ms` 偶发尖峰（排查是否为首次 `combo >= 20` 触发 `.chain` 样式或 GC）。

---

## 五、dots 盯盘自测闭环（每轮结束必须全部通过）

```powershell
# 1. 静态构建与资产哈希防篡改
npm.cmd run build
Get-FileHash public/characters/minato-penguin.glb, dist/characters/minato-penguin.glb -Algorithm SHA256

# 2. 谱面与手写覆盖校验
node scripts/verify_chart.mjs
py -3.12 -B scripts/verify_overrides.py
py -3.12 -B scripts/verify_stems.py

# 3. 启动生产预览 5188 后跑全量前端回归（测试完关闭临时进程）
node check.mjs
node scripts/verify_judgement.mjs
node scripts/verify_response.mjs
node scripts/verify_flick.mjs
node scripts/verify_sync.mjs
node scripts/verify_visibility.mjs
node scripts/smoke_fever.mjs
```

### 自动化通过门槛

| 脚本 | 必达指标 |
|---|---|
| `npm.cmd run build` | exit 0，零报错 |
| `verify_chart.mjs` | `CHART_ASSERT_OK`，`maxSimultaneousNotes <= 2`，零重叠 |
| `verify_overrides.py` | `OVERRIDES_OK`，非法覆盖非零退出且原谱字节不变 |
| `verify_stems.py` | exit 0，双押与长条均满足分轨约束 |
| `check.mjs` | `CHECK_OK`，桌面/触控零 `pageerror`/`console.error` |
| `verify_judgement.mjs` | `JUDGEMENT_OK`，18 组全过（perfect/bounce=100 万，good=30 万且 0 连，early/mash=0，random/allKeys<40 万） |
| `verify_response.mjs` | exit 0，延迟事件误差 `<= 10ms` |
| `verify_flick.mjs` | exit 0，双端前 6 次 Perfect，上滑箭头仅触发 1 次，净距 `> 0` |
| `verify_sync.mjs` | `SYNC_OK`，28/28 Perfect，`|medianMs| <= 8ms` |
| `verify_visibility.mjs` | exit 0，双端五状态企鹅距判定环净距 `> 0` |
| `smoke_fever.mjs` | `SHORT_FEVER_OK`，`base/chorus <= 150 calls`，0 错误 |
