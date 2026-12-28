# NEON RAIN / 雨夜一闪

在本目录执行 `npm ci`（首次安装）和 `npm run dev`，用支持 WebGL 2 的浏览器打开 Vite 地址。要在同一局域网的手机上访问，可用 `npm run dev -- --host 0.0.0.0` 并访问终端显示的 Network 地址。默认预览只监听本机。用 `npm run build` 生成 dist，部署至静态服务器根路径。避免直接双击 HTML。

## 新宿四轨音游（默认）

定稿的凑企鹅是唯一默认主角。点击 **START**，按 `D / F / J / K` 对应四条轨道，长条持续按住，滑条跟随换轨，重斩可按 `Space` 或触屏上划。`Esc` 暂停，`R` 重开。当前默认游玩 **SHORT · 1:35** 短版（旧谱完整段文件仍保留在 `public/audio/charts/`），支持简单（`simple`）和高难（`hard`）两档。

- **计分与判定（无血条纯得分）**：统一单权重计分（`PERFECT` 100 / `GREAT` 70 / `GOOD` 30 / `BAD` 0 / `MISS` 0，无连击倍率或按 tick 加分），`GOOD` 及以下断连，断长按改记 `MISS`。早/晚不对称收紧窗口，含 48 ms 防抖与空按惩罚。新规则排行键为 `neon_rain_best_v2`。
- **流速**：仅调节音符出现到判定的提前时间，默认简单 `9.0`（850 ms）、高难 `10.0`（700 ms），范围 `1.0–12.0`。
- **预览页**：雪地模型预览独立保留在 `/penguin-preview.html`。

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

## 七波战斗（访问 /?classic=1）

点 PLAY / 拔刀，或在标题页按 Enter。第一只面具按 J 直接斩。随后等待青色闪光，按 K 弹反，听到金属声后按 J 冲刺瞬斩。触屏用「反」「斩」。过早操作会有短暂硬直，漏防或未及时反击扣一点生命。三次失误结束。击破七只并无伤、至少四次完美弹反为 S，其余通关为 A，战败为 B。结算可再战或返回标题。右上角可切换音效和全屏。浏览器需用户手势才启动 Web Audio。

## 模型与渲染

使用 Blender 5.3 在**新的后台进程**中执行以下命令。脚本清空该进程的初始场景并重新生成 public/rain.glb。

```powershell
& 'D:/Program Files/Blender Foundation/Blender 5.3/blender.exe' -b --factory-startup --python-exit-code 1 -P model.py
```

GLB 为 分件顶点色网格。每组拆为 Solid / Light，运行时分别赋予分阶着色和自亮材质。街巷约 28.23 × 61.81 × 28.23 米，武士主体约 1.16 × 1.07 × 2.11 米。world.js 添加描边、灯牌文字、柔光、雾、雨滴与水纹，使用平面反射和扰动着色器覆盖柏油路。单独打开 GLB 与浏览器成片会有差别。main.js 控制机位、战斗和自适应像素比，audio.js 合成雨声及打击音效。

## VRM 1.0 联调样本

默认 `public/avatar.vrm` 是本项目武士硬甲的独立测试版本 Rain Rig。基于 model.py 的原创顶点生成，17 根骨骼，刚性权重，不含第三方角色与 SpringBone 链。使用时署名 NEON RAIN project，样本按 VRM 文件内元数据设为个人非商业用途，允许修改和再分发。发布商业游戏前请移出样本。访问 `/?classic=1&vrm=1`，执行 `node verify-rig.mjs` 实测右手握点、左右换位、正行列式和鬼面分裂。

重建样本时在上面的 Blender 命令后追加 `-- --sample`，脚本使用独占创建以防覆盖用户角色，先将现有 VRM 另存移出。仅重建雨巷时不需要该参数。默认 GLB 含独立飘带，VRM 测试版只保留围领。

## 使用 VRoid Hub 角色

1. 先备份内置样本，再将有权下载和使用的 VRM 文件放在 public/avatar.vrm。发布前检查作者对再分发及游戏使用的许可，public 下的文件会被原样复制到 dist。
2. 打开 `http://127.0.0.1:5173/?classic=1&vrm=1`。保留 classic=1、去掉 vrm=1 并刷新即可恢复经典武士。加载失败时保留默认角色并在控制台提示。
3. vrm.js 导出 replaceRonin(url, actor, blade, scene)，使用 @pixiv/three-vrm，校正 VRM 0.x 朝向、身高和落地位置，太刀跟随标准化右手骨骼。不同体型可调上臂角度和握柄偏移。接口提供基础站姿和整体冲刺，没有为特定 VRM 制作骨骼动作。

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

如需完整视觉报告可继续跑 `node scripts/capture_game.mjs`、`npm.cmd run inspect:canvas` 和 `npm.cmd run verify:visual`。经典版及 VRM 检查另用 5173 开发服务器执行 `node check-classic.mjs` 与 `node verify-rig.mjs`。


### 曲库与浏览器本地上传

在 localhost 或 HTTPS 打开首页，选择「上传歌曲」，选取有权使用的本地音频，等候 BPM 和时长显示，再选简单或高难并点击 START。可在标题页切回 AIZO。音频和谱面只驻留本页内存，刷新后需重选文件。浏览器需能解码该格式，限制 48 MiB、8 秒至 10 分钟。当前采用固定 BPM 和能量分段估计，变速曲可能漂移。

正式曲目在 `song-catalog.js` 注册。缺少已验收文件的条目不可选。新曲目录放置 manifest.json、两档谱面和短版音频，audioUrl 使用该目录下的站内绝对路径。录入实际测量的 BPM、首拍、shortEndSec 和 mastering.sourceDurationSec、mastering.measuredLUFS 后，核验文件再配置 directory。AIZO 沿用历史成绩，正式新曲按稳定 ID、本地上传按文件内容哈希分开保存，均按难度区分。

`node scripts/catalog_report.mjs` 输出曲库与密度统计。运行 `node scripts/test_catalog.mjs`、`node scripts/test_chart_engine.mjs`、`node scripts/test_density.mjs` 做离线检查。启动 5188 生产预览后，运行 `node scripts/verify_custom_song.mjs` 与 `node scripts/verify_song_routes.mjs`。这两个脚本默认使用 Edge，也可用 CHROMIUM_PATH 指定 Chromium 可执行文件。测试 WAV 只在内存中生成。

本地批量导入见 [tools/INGEST.md](tools/INGEST.md)。先运行 `node tools/ingest.mjs ../jobs.json` 查看候选值。人工核实后使用 `--install` 安装，成功条目由 catalog-ready.json 启用，不需要再编辑 JS。
