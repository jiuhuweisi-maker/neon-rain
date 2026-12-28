# 正式曲目本地批量导入

要求 Node 24、带 libmp3lame 和 loudnorm 的 FFmpeg 及本地授权原件。将任务 JSON 和原件放在仓库外。路径相对任务 JSON，支持 WAV、MP3、FLAC、OGG、M4A，长于 60 秒且不超过 10 分钟。

1. 每首填入 song-catalog.js 中尚未启用的 id 和原件 file。下例只展示字段，不表示已收到文件。

```json
[{"id":"light-dance","file":"待选择的原件.mp3"}]
```

2. 运行 `node tools/ingest.mjs ../jobs.json` 只读扫描。每行输出一个任务的 JSON。candidate.beatSupport 是候选主拍前后 35 ms 内有明显瞬态的比例，并非统计意义上的正确率。energyDrops 是 1 秒分辨率、前后 4 秒能量下降的候选边界，relativeDrop 表示下降比例。静音、鼓点稀疏和变速都可能误判。
3. 听原件，核对整曲固定速度 bpm、首拍 firstBeatSec 和目标副歌起点 chorusStartSec。选择满 60 秒后第一段副歌自然收束处。补充 endBeat（首拍为第 0 拍的整数拍号）或 endSec（距整数拍最多 45 ms，会吸附到拍点）。确认后加 confirmed 为 true。无法判断或存在明显拍速漂移时先不导入。
4. 单进程运行 `node tools/ingest.mjs ../jobs.json --install`。每项独立，失败继续处理其他项，任一失败返回非零。重跑时只保留失败条目。工具禁止覆盖已有包和 AIZO。仅在本地原件上读，三拍淡出最长 2 秒；两遍 loudnorm 目标 −14 LUFS、−2 dBTP。再解码 MP3 验证时长偏差 ≤40 ms、实际综合响度误差 ≤0.6 LU、真峰值 <0 dBTP。超限或谱面失败就不注册。
5. 成功输出 public/audio/songs/曲目ID/ 下的短英文 MP3、双难度 JSON 和 manifest.json，最后更新 catalog-ready.json。若写入索引时发生磁盘故障，可能留下未启用目录，先检查文件再决定恢复方式。不要同时运行多个安装进程。执行 `node scripts/catalog_report.mjs`、`npm run build` 后从首页复听副歌衔接、核对首拍和排行隔离。低密度警告保留，不能用无依据的音符补齐。

临时目录验收使用 `node scripts/test_master.mjs` 和 `node scripts/test_ingest.mjs`。后者在临时副本中生成非音乐噪声脉冲，运行真实 CLI，验证失败隔离、文件保护和成品。当前只分析混音，不下载分轨模型。实际段落确认与人工听感验收仍需原件。

浏览器验收可运行 `node scripts/verify_ingested_pack.mjs <test_ingest输出的临时目录>`，需空闲 5188 端口。脚本将脉冲包复制到 artifacts 下的独立构建目录，选择临时测试条目，分别启动两档并切回默认曲目。此测试使用注册表中的 ID 验证选择逻辑，与该 ID 对应的正式歌曲无关。

### 分段校正
有可核验的实测漂移时，任务可选填 phaseMs，按拍号递增的 [整数拍号, 相对名义拍格的累计偏移毫秒] 数组。首项必须是 [0,0]，基准由 firstBeatSec 与 bpm 定义。相邻点线性插值，末项以后保持偏移。用 endBeat 标记结束，chorusStartSec 仍为音频绝对秒。禁止用它增减特定音符或调判定窗口。仅覆盖平缓漂移，绝对偏移超过 250 ms 或局部拍长变化超过 3% 将拒绝。存盘谱面保留分拍，加载时统一投影头、尾及滑条节点，音频原速不变。运行 node scripts/test_beat_grid.mjs 验证。

## 隔离试听

可用 Python、NumPy、SciPy 和 FFmpeg 执行 `python tools/fit_phase.py 原件.mp3 BPM 首拍秒 候选起秒 候选止秒`。限本地 MP3。由人工指定初值，每四拍拟合平滑的局部漂移。reviewFromBeats 列出高频和混合瞬态都偏离超过 25 ms 的窗口起拍。contrastDB 是边界前后四拍低频与中频变化，similarity 是八拍频带片段的最佳非邻近匹配中位数。它们不能判定歌词结构。

仅在私有分支对已复核拍格但副歌仍存疑的任务使用 previewOnly 和 gridReviewed 均为 true，保留候选 chorusStartSec 和 endBeat。可附 phaseMs 及整数 gridStartBeat 跳过不稳定前奏。此路径只允许试听，candidateEndSec 记录候选边界，正式确认仍须听审。运行 node scripts/test_beat_grid.mjs 核查投影后的安全间隔。正式发布前另核分发许可。
