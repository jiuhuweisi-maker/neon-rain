# NEON RAIN 云端接力 · 2026-12-27 北京时间

工作分支 dot/catalog-v1，已核对 origin/main 为 0ef1e4a。08:00 北京时间硬停止。没有推送、合并、部署或修改定稿模型。正式曲库仍为原 AIZO 可用，其余十首缺可访问的用户原件。详见 HANDOFF.md 的逐曲清单。

## 已完成的独立流程

- 5b10a54、7a29633、cf7f782、4812473 完成本地扫描、人工确认、双遍响度、MP3 复测、双难度生成、注册与隔离预览。操作在 tools/INGEST.md。测试用非音乐脉冲，临时包实际预览 SIMPLE 120、HARD 262，未加入正式曲库。
- 参考研究见 tools/CHART_STYLE.md 第六节。Bestdori API 返回 403，仅核对公开标题、等级、总判定和可得的局部汇总。KiLLKiSS 与 SAVIOR OF SONG 为 EXPERT 28。无其他三曲同口径按键类型与手部负载数据，不外推。新曲 HARD 以实际秒数计起音，标准短版 700–900 键与 7–9 NPS 取交集。
- 后续没有用户音频时继续手感/流程、视觉档位、角色配置和回归，避免修改 AIZO 既有谱面。已确认存在 Offset、R 重开和暂停恢复三段倒数。现有每段 650 ms，总时长约 1.95 秒，需与产品要求的 3 秒区分。原 check.mjs 在 2.2 秒时要求进入 fight。

## 第一优先 · 输入与时钟

1. 两端相同 Linux Chromium 158 / SwiftShader，DPR 0.25，生产预览 5188。原版 0ef1e4a 和工作分支 840e312 同步采样都为 0（999 是无样本哨兵）。原脚本以 rAF 等待并在回调中创建事件，检测到派发前迟到 61–2689 / 56–1236 ms。手机 Flick 两端均未达到前五击预期，桌面未执行。日志在 artifacts/round3。不能将未按时创建的事件追溯为玩家准时按键。
2. 92936e1 新增 verify_audio_clock.mjs。浏览器解码原 AIZO，−45 dB 首次越阈 0.82873 s，与 FFmpeg 检测一致。首拍网格原点 0.2886 s，首个简单 / 高难目标 5.15182 / 5.07583 s。网格原点可以处于静音中，不对整张谱面额外加静音时长。未由此推定所有音乐重音均对齐。
3. 实际时钟使用 Web Audio getOutputTimestamp 和 context.currentTime，对照 BufferSource 计划播放起点。独立测试阻塞主线程约 220 ms 时，时钟从 0.57683 s 到 0.77826 s，与上下文推进量相差 12.76 ms，设置 75 ms 实测偏移 74.9 ms，暂停变化 0，续播继续前进。无 WebGL 的独立时钟验证不替代完整场景测试。
4. verify_input_queue.mjs 使用真实 DOM 事件创建时间和可控歌曲时钟，主线程停顿 165 ms，先执行一次过期扫描再送达事件。原主线普通按键、Space、上划三者准时排队均被漏判。修复将事件恢复上限设为 300 ms，超过上限或跨开局/恢复边界的旧输入不得命中新音符。超过 40 ms 的扫描间隔第一次跨过截止点时允许队列在下次扫描前送达，结尾不延迟。实际等级仍由原始窗口和时间戳决定。
5. 29b6124 修复后的 INPUT_QUEUE_OK 覆盖 6 例。165 ms 排队按键、Space、触屏上划各一次 Perfect，误差均四舍五入为 0 ms；165 ms 后才创建的三项均未命中，目标照常 Miss。第一版测试在调用处理函数时冻结模拟时钟，出现 −17 ms 误差，已使测试时钟在该段继续流逝，保留 ≤10 ms 断言。verify_judgement 全 18 组通过。生产构建成功，企鹅哈希不变。
6. 原 verify_response、verify_sync、verify_flick 在修复后仍失败。响应测试首帧耗时 503–2346 ms，后续排程跨过了目标时刻。同步仅采到 2/28，手机 Flick 前 5 击均未获 Perfect。日志在 artifacts/queue-results/。不要以受控测试代替真机同步验收。下一步在硬件加速浏览器复测，同时在视觉档位工作中分析软件渲染成本。现阶段不放宽窗口，也不宣称解决了迟创建输入。
7. 云端命令：独立时钟用 node scripts/verify_audio_clock.mjs（自启 5198）；生产预览 5188 后运行 node scripts/verify_input_queue.mjs。两个新增脚本支持 CHROMIUM_PATH，旧脚本此次通过临时 artifacts/v1-qa.mjs 适配，断言未修改。公开参考聚合已核对，十首原件仍不可用，下一独立可做项为手感与流程。

## 第四轮 · 手感与流程
ececc9e、8bcaf6e。保留 Offset、R、音量和判定窗口。增加减闪/减震及系统减弱动态效果联动，按等级反馈，深色背板修正局部坐标，结算统计有效头判 FAST/正中/LATE 与平均偏移。Tap 音高倍率 0.95–1.05，Flick 调亮。暂停恢复 3、2、1、GO 实测 3005 ms。
Linux Chromium SwiftShader 下 artifacts/feel/results 六项均退出 0，包括 verify_hit_bank、verify_mix、verify_judgement、check、verify_input_queue、verify_feel。桌面及触控受控样例 FAST 1、正中 0、LATE 2，平均 +59.1 ms。混音 121 次打击，峰值 0.43407，削波 0。未通过的真机实时同步与上划仍须硬件复验。
十首原件已核对，本地测试仅在并列工作树 neon-private（dot/private-catalog）。禁止把该分支推送到公开仓库。后续代码分支只择取无音源的提交。

## 私有曲库预览 · 不可发布
原件均在共享 audio-originals，逐件大小、SHA256 与 ffprobe 核对。../private-audio/ 内 check.py、features.py、inspect_beats.py、review.py 和 jobs.json 供复验。以混音正向谱通量、约 16 拍分窗峰值相位差和 8 拍频谱纹理相似度判读，无本地 Demucs，未听审。偏差指分窗相位，非单键误差，±90 ms 搜索边缘可能低估。confirmed 仅表示本地预览切点已按结构检查。AIZO 保持原状。

|曲目|解码秒 / LUFS|候选 BPM / 相位秒|窗口偏差绝对峰值 ms|处理|
|---|---|---|---|---|
|520AM|120.79 / -15.70|128 / .004|10|67.504–90.004，低频骤降并回归重复纹理，中等置信|
|酒鬼女神的酒诡|278.47 / -6.07|127 / .010|5|57.175–87.412，64 拍强段后低频下降，后段同型过渡，中等置信|
|That Girl|243.88 / -18.54|183.4 / .204|90|开头漂移触边|
|如果可以|82.90 / -9.73|146.43 / .392|70|原容器 82.944 秒，约 79 秒低频退场，开头不稳，不延长|
|雨爱|139.86 / -9.49|162 / .292|20|约 74 和 98 秒均有重复段交界，待辨认副歌|
|All My People|181.27 / -14.62|130 / .460|70|60 秒附近断拍及起始相位待核|
|东南苦行山|206.34 / -16.03|129.2 / .220|90|分段漂移触边|
|心似烟火|133.65 / -9.01|159 / .244|90|多次漂移触边|
|朋友的酒|236.10 / -9.50|130 / .178|90|首尾明显漂移|
|Light Dance|188.22 / -19.87|129 / .100|70|前两窗不稳，63.4 和 96.8 秒低频退场均需听审|

两首已做三拍淡出、两遍 loudnorm。520AM 成品容器 90.044 秒，-14.26 LUFS，-2.93 dBTP，Simple 181，Hard 699（7.77 NPS，较下限少 1），左右 350/349。酒鬼成品容器 87.458 秒，-14.25 LUFS，-5.96 dBTP，Simple 174，Hard 606（6.93 NPS，少 6），左右 303/303。两曲 Hard 峰值 2，长条比例低，仍需复核。未用填充键。
测试 test_chart_engine、test_density、test_tap_pitch、test_clicks、test_catalog、catalog_report、npm run build 通过，构建有包体提示。企鹅 SHA256 fcffa851e721dc998ce23d7e8192d1b85cd7791a0598819b664ba4274f0b6ea2。
node --import ../neon-rain/artifacts/v1-qa.mjs scripts/verify_private.mjs 自建预览，真实选择播放两曲双难度，受控时钟键盘完整输入均 100 万，随机输入 63765/170721/64399/152830，四项独立成绩，INGEST_UI_OK。日志 ../private-audio/final-ui。此项不验证实时 Flick。下一步优先处理漂移及听审，再继续角色和画质。

## 五角色私有预览
f126560 四个原始 ZIP 的 SHA256 与移交值相符。tools/import_cast.py 在内存中读取固定条目并嵌入原图，保留 glTF 骨骼及动画。8c34bb3 注册、选角和独立动作层。企鹅原文件 SHA256 仍为 fcffa851e721dc998ce23d7e8192d1b85cd7791a0598819b664ba4274f0b6ea2。
Linux Chromium SwiftShader 844×390 触屏模拟选角。灭霸、浣熊、奶蛙、Matina 高度分别为 2、1.65、1.70、2，静态脚底误差均低于 0.001，带底色贴图的网格分别 3、3、1、10。浣熊三件蒙皮网格，额外调整朝向后复测正面，奶蛙一件蒙皮及唯一原生 clip。企鹅保留 idle/waddle。角色动作以整体倾斜、弹跳和局部灯光表达，浣熊高分增加前臂动作。静态角色没有独立肩、手臂或脚部动画，动态脚底未逐帧验收。80 万分为高分动作阈值。
verify_cast 对五角色逐一加载、切回默认并检查七态函数、减动和高低分差异。verify_cast_flow 在 390×844 模拟触控浏览器用灭霸跑通 select、intro、idle、hit、miss、chorus、result 及经典入口，使用受控时钟。未做五人逐状态真机验收。构建通过，有大包提示。verify_judgement 和 verify_input_queue 通过。音效报告目录首次缺失，补齐后 verify_hit_bank 峰值 0.44825，verify_mix 121 击峰值 0.43866，削波 0。下一步仍有八首待复核、移动端完整交互与画质分档。未公开分发。
仅私有非商业试玩。修改为嵌入贴图 GLB，运行时缩放、接地及程序动作。模型许可不代表角色 IP 授权。

Model Information:
* title:	奶蛙
* source:	https://sketchfab.com/3d-models/7e4cabca55cf4a1cacb0aa9754c5811e
* author:	BalancedBonobo17 (https://sketchfab.com/BalancedBonobo17)

Model License:
* license type:	CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/)
* requirements:	Author must be credited. Commercial use is allowed.

If you use this 3D model in your project be sure to copy paste this credit wherever you share it:
This work is based on "奶蛙" (https://sketchfab.com/3d-models/7e4cabca55cf4a1cacb0aa9754c5811e) by BalancedBonobo17 (https://sketchfab.com/BalancedBonobo17) licensed under CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/)

Model Information:
* title:	Matina?
* source:	https://sketchfab.com/3d-models/matina-649dfca914f343b5a8957e5ed4af9398
* author:	Duc (https://sketchfab.com/DUCCUTE)

Model License:
* license type:	CC-BY-NC-4.0 (http://creativecommons.org/licenses/by-nc/4.0/)
* requirements:	Author must be credited. No commercial use.

If you use this 3D model in your project be sure to copy paste this credit wherever you share it:
This work is based on "Matina?" (https://sketchfab.com/3d-models/matina-649dfca914f343b5a8957e5ed4af9398) by Duc (https://sketchfab.com/DUCCUTE) licensed under CC-BY-NC-4.0 (http://creativecommons.org/licenses/by-nc/4.0/)

Model Information:
* title:	Rocket Racoon(Textured)(Rigged)
* source:	https://sketchfab.com/3d-models/rocket-racoontexturedrigged-c30870023979455eb0af26b5442afa35
* author:	CAPTAAINR (https://sketchfab.com/CAPTAAINR)

Model License:
* license type:	CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/)
* requirements:	Author must be credited. Commercial use is allowed.

If you use this 3D model in your project be sure to copy paste this credit wherever you share it:
This work is based on "Rocket Racoon(Textured)(Rigged)" (https://sketchfab.com/3d-models/rocket-racoontexturedrigged-c30870023979455eb0af26b5442afa35) by CAPTAAINR (https://sketchfab.com/CAPTAAINR) licensed under CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/)

Model Information:
* title:	Thanos
* source:	https://sketchfab.com/3d-models/thanos-c055f1a591634ec49996c140669f2457
* author:	connorsturgis (https://sketchfab.com/connorsturgis)

Model License:
* license type:	CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/)
* requirements:	Author must be credited. Commercial use is allowed.

If you use this 3D model in your project be sure to copy paste this credit wherever you share it:
This work is based on "Thanos" (https://sketchfab.com/3d-models/thanos-c055f1a591634ec49996c140669f2457) by connorsturgis (https://sketchfab.com/connorsturgis) licensed under CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/)

## 第六轮 · 两首实测分段拍格预览
8ab1666、e93d5e0。当前私有分支 5/11，上一包 cf4adaf 仍为 3/11。无 Demucs，混音信号分频、重复纹理及低频能量转折判断，未人工听审歌词。两首结构判断均为中等置信，保留原速度及原文件，三拍淡出，两遍 loudnorm。原始文件路径见共享目录 manifest，生成配置和验证在 ../private-audio/jobs2.json、refine.py、check2.py、ui2、result2。
- All My People（Common_Cause_Failure）181.269 秒 −14.62 LUFS，基准 130.05 BPM，首拍 0.360 秒。30.925 秒进入强段，37–44 秒纹理在后段再次出现，60.923 秒低频从约 −8 降至 −47 dB。成品容器 60.970 秒，−14.18 LUFS，−2.00 dBTP。Simple 121，Hard 425，6.976 NPS，左右 213/212，双押时刻 22.48%，Flick 10.35%。
- ライトダンス (Light Dance) 司凤版（skeleton7382）188.224 秒 −19.87 LUFS，基准 129 BPM，首拍 0.030 秒。48.470 秒强段与 82 秒后重复，63.354 秒低频从约 −10 降至 −52 dB，采用第一次退场。成品容器 63.399 秒，−14.24 LUFS，−2.16 dBTP。Simple 125，Hard 442，6.977 NPS，左右 220/222，双押时刻 16.01%，Flick 10.86%。
- 两首均比动态下限少 2 键，长条比例仍低。按 16 拍窗、步进 8 拍，±150 ms 搜索混音通量平均峰位，含首窗最大绝对偏差分别从 130、75 ms 降至 5、10 ms。属同源拟合复核，不能证明每键踩中鼓点。
- 余六首沿用上表原件时长与响度。That Girl 67.6 秒断奏与 86.6–107.5 秒双重复，需听辨哪段为副歌。雨爱 162 BPM 高频拍格稳，72.5 秒低频未明显退场，需辨认 74/98 秒交界。如果可以约 79 秒退场但前 7–16 秒相位多峰，需确认弱拍，禁止补长。东南苦行山约 63 秒退场后 67/82 秒强重复，开头疑半拍错位。朋友的酒 70–96 秒与尾段对应，前奏超出 ±150 ms，需解开半拍歧义。心似烟火 87 秒后多次换相，建议重估局部速率。均未启用。
- Linux Chromium 软件渲染，verify_private.mjs light-dance all-my-people 实际选歌、播放、暂停和返回通过，受控完整输入四项均 100 万，随机 62331/158566/49211/169231，四条独立记录。test_ingest、test_catalog、test_chart_engine、test_density、test_beat_grid、catalog_report 和构建通过。企鹅哈希不变。尚待手机真机、实时 Flick 及平衡性复测。

## 第七轮 · 手机控件、输入和画质预算
私有分支 6e3c479、cff25b2。横屏 844×390 原 START 左边缘 -48 px，桌面 1280×760 曲库挡住按钮。横屏拆开按钮和面板，桌面同列排列，WebKit 原生白底浅字改成深色下拉框。100dvh 和四边安全区适配，主要工具 44px，选歌控件至少 40px，轨道热区横屏 56px、竖屏 88px。实测 390×844、844×390、412×915 和三种桌面尺寸的 START 均在视口内、与面板分离且可点。
- 同一组 PointerEvent 测试在修复前轻微横向越界后上划三个尺寸全部漏判。现在仅保留已匹配待判 Flick 的触点起点，横移达一条轨宽仍允许换轨。未改方向、时间窗或得分。受控时钟下 Chromium 与 WebKit 三尺寸均为双押 2 Perfect、长按加另一指 2 Perfect、越界上划 1 Perfect、0 多余输入、取消后 0 指针。另以 Chromium 浏览器触控注入确认两枚可信 pointerId 独立按下和释放。
- 真实 START 触摸解锁 AudioContext。解码期间离开、重开和倒计时切后台现在可停止旧任务或返回暂停。无头 Chromium 冻结指令未产生 visibilitychange，原生切后台项未通过验证。另行模拟 hidden/visible 和倒计时 pagehide，真实 AIZO 时钟在 3.855402 秒冻结并在手势恢复后前进至 3.936054 秒。不能替代手机系统后台中断与音画同步验收。
- 粗指针默认低档，支持手动切换并存储。低档 700 条雨、30 个波纹、20 条速度线、320×256 反射，高档 2000/90/56，均未开启实时阴影图。WebKit DPR 3 下三个尺寸低/高/低切换渲染倍率依次 1/1.35/1。软件渲染不报告手机 FPS。
- Linux Chromium SwiftShader（截图 DPR .5，按 CSS 尺寸输出）及 Playwright WebKit Linux WPE（截图 DPR 1）实测，三个尺寸各有菜单、brass 普通打歌、chorus1 副歌、结算。页面、面板、结果框未检出溢出，目标中心未被遮挡，无 console error 或 pageerror。非 iOS/Android 真机，刘海安全区实值未模拟。原 verify_judgement、verify_input_queue、check.mjs 最终通过，倒计时 3002 ms。构建通过，企鹅哈希不变，仍有大包提示。
- 复现先 npm run build。node scripts/verify_mobile.mjs、node scripts/verify_mobile_input.mjs、node scripts/verify_start_layout.mjs。Chromium 使用 CHROMIUM_PATH=/tmp/chromium。WebKit 使用 WEBKIT=1 和工作树旁 ../mobile-deps/local/usr/lib/x86_64-linux-gnu 的绝对路径作 LD_LIBRARY_PATH，另运行 DPR=3 WEBKIT=1 node scripts/verify_quality.mjs。模拟后台用 SIMULATE_VISIBILITY=1 node scripts/verify_mobile_lifecycle.mjs。原始排错日志和截图位于 artifacts/mobile，验收证据另存 ../NEON-RAIN-mobile-evidence.zip。仍为 5/11 首，后续优先真实设备核验、演出和曲目复核。

## 第八轮 · 雨夜反射与副歌演出
26b6ac8。stage-cue.js 按音频秒数及原始清单取区间，两拍渐入渐出。AIZO 的 24–44、75–95 秒来自既有清单。其他谱包要求段落显式 confirmed=true；当前四首试听和自动分析曲均不会触发副歌演出，切点仍待听审。无逐帧累积或手动时间 override。游戏判定与音频未修改。
- 演出在两侧 2.29 米以外，六束软边光合成一批，角色配色与轨边波、雨雾、路面联动。企鹅冰蓝、灭霸粉紫、浣熊薄荷暖橙、奶蛙三拍淡金、Matina 红橙双拍。只对街景做不超过 0.9% 的镜头呼吸，轨道投影不变。高档额外 96 个粒子、角色菜单接触阴影、四点反射扩散和局部高光 Bloom，水洼边沿用 fwidth 抗锯齿。非全屏后处理。低档保留单次反射采样与既有轻量雨幕，无新增阴影贴图。
- test_stage_cue 通过。Chromium 实际点 START 播放 AIZO，Web Audio 输出时间戳可用，6.125 秒无光束、25.050 秒 6 束 fever 0.932、45.026 秒退回 0。第二段仅验证边界逻辑。verify_judgement、verify_input_queue、构建均通过。企鹅 SHA256 仍为 fcffa851e721dc998ce23d7e8192d1b85cd7791a0598819b664ba4274f0b6ea2。
- Linux WPE WebKit 受控时钟对比五人两档，同拍 242308 分与四条判定线投影一致，三种视口分配到五人。减闪时强度、光束、粒子、镜头呼吸均为零。仅减震时停用呼吸、光束摆动与粒子。系统减弱动态效果同时约束两项。无控制台错误或 pageerror。
- 每场景连续取 7 个 rAF 间隔，软件渲染高/低档中位毫秒分别为企鹅 119/95（390×844）、灭霸 78/64（844×390）、浣熊 103/123（412×915）、奶蛙 140/86（390×844）、Matina 152/145（844×390）。最大单帧 431 ms。动态 DPR 0.86–1、并行任务和软件渲染影响大，不能说明低档总是更快或手机达标。
- 复现先 npm run build。WebKit 环境同上轮，WEBKIT=1 node scripts/verify_stage.mjs 和 WEBKIT=1 node scripts/verify_stage_comfort.mjs。Chromium 用 DPR=.25 node scripts/verify_live_cue.mjs。14 张截图和日志位于 artifacts/stage，证据包 ../NEON-RAIN-stage-evidence.zip。仍需实机帧耗、六首复核及最新私有整包。


## 第九轮与中断后复核
# 本次私有试玩 checkpoint

提交：9249f7d273a003187799ccc3e1ecfda252ef7769（dot/private-catalog）

11 首可玩、5 个角色。AIZO 保留旧正式谱；10 首新增仅为算法辅助本地测试，非正式审核，禁止公开分发或部署。所有新增副歌起止仍需人工听审，暂不启用其副歌特效。云端不能 Demucs 分轨。

|曲目|SHORT 秒|BPM|Simple|Hard|NPS|LUFS|
|---|---:|---:|---:|---:|---:|---:|
|AIZO|95.00|197.40|263|520|5.47|旧版未归一化|
|520AM|90.00|128.00|181|699|7.77|-14.26|
|酒鬼女神的酒诡|87.41|127.00|174|606|6.93|-14.25|
|That Girl|107.48|183.29|313|857|7.97|-14.26|
|如果可以|79.05|146.41|152|552|6.98|-14.26|
|雨爱|74.37|161.98|187|519|6.98|-14.25|
|All My People|60.92|130.05|121|425|6.98|-14.18|
|东南苦行山|63.39|128.79|125|443|6.99|-14.28|
|心似烟火|87.69|158.76|208|614|7.00|-14.25|
|朋友的酒|96.14|129.82|197|728|7.57|-14.26|
|ライトダンス (Light Dance) 司凤版|63.35|129.00|125|442|6.98|-14.24|

额度中断前两次小提交 aee7ad2、9249f7d 已真实落盘。复核最新提交：npm run build、test_beat_grid、test_catalog、test_chart_engine、test_density、test_stage_cue、test_tap_pitch 均通过；新曲10首成品 ffmpeg 复测 -14.18 至 -14.28 LUFS，无削波。11首输入自动化日志显示每首 tap/flick 各1成功、无多余输入及悬挂指针；批次受控满分和独立成绩日志保留。未宣称通过真实手机性能、真实系统后台恢复、正式听审或 Demucs 分轨。部分试听曲长条/陪打/双押比例不足, 90秒附近 520AM 略低于700键。

企鹅原件 SHA256：fcffa851e721dc998ce23d7e8192d1b85cd7791a0598819b664ba4274f0b6ea2。工作树未公开推送、未合并主分支、未部署。

解压后参照 PLAY_PRIVATE.md；dist 已构建，可使用 Python 本地静态服务器直接试玩。移动与演出截图证据位于 evidence/；截图为此前对应阶段提交，不冒充最终版本逐屏重拍。
