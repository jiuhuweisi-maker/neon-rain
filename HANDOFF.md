# NEON RAIN / 雨夜一闪 — 双向协作交接文档（HANDOFF）

> **交接方向**：Antigravity（前端三渲二画面、网站质感、打击感与体验精修） → Codex（Blender 模型资产与底层结构配合迭代）  
> **接手时间**：2026-12-26  
> **并发安全确认**：接手修改前已核实无活跃 `blender.exe`、`check.mjs` 或 Codex 写入进程；仅保留本地 Vite 预览服务（`127.0.0.1:5173`）。

## 一、本轮改动范围与协作约定

- **已修改文件**：
  - `world.js`（三渲二 Shader、描边、雾色天幕、霓虹灯牌、连续刀光、双层雨幕、水花涟漪、世界坐标积水倒影）
  - `style.css`（首屏层次与流光按钮、键盘键帽、战斗 HUD 底衬、弹出动画、手机端左右对称拇指热区与安全区）
  - `main.js`（双向视差、拔刀切镜缓动与 FOV 脉冲、分级打击感与闪帧/刀弧/冲击波/火星/震屏、触控按钮脉冲联动、误操颜色修复）
  - `audio.js`（保留 Copilot 原有接口与全部音效，新增 `resumeIfNeeded()` 防静音兜底与 `cue` / `miss` 轻量事件）
  - `vrm.js`（复用向量消除每帧 GC、补充 `actor.updateMatrixWorld(true)` 防高速冲刺脱手、骨骼/身高安全校验与灯光防重复挂载）
- **未修改文件（保留给 Codex 后续迭代）**：
  - `model.py`、`public/rain.glb`、`index.html`、`check.mjs`、`README.md`
  - 完全保留 `ronin` / `blade` / `oni` 三个独立 `THREE.Group` 层级与 `check.mjs` 的全部文案/ID/评级断言契约。

---

## 二、已完成精修项清单

### 1. 三渲二画面与光影（`world.js`）
- **深邃夜景与统一雾色**：`scene.background` 由偏灰蓝 `0x3360a2` 调整为 `0x050b1d`，`FogExp2` 与 Shader 雾色统一至 `0x07152e` / `vec3(0.025, 0.082, 0.18)`；在 `z = -56` 新增低开销垂直渐变天幕，消除远景剪影割裂感。
- **三阶赛璐珞着色器（角色 / 街巷分级）**：
  - 新增 `if (!gl_FrontFacing) n = -n;` 修复 `ronin.scale.x = -1` 时的法线反相隐患。
  - 窄带宽抗锯齿分阶（`smoothstep(0.08, 0.14)` 与 `smoothstep(0.56, 0.63)`），暗部注入冷靛蓝阴影 tint（`0.26, 0.30, 0.50`）避免发灰。
  - 硬边收束青色逆光（`vec3(0.06, 0.94, 1.0)`）与洋红霓虹光（`vec3(1.0, 0.08, 0.38)`），叠加角色专属漆面硬高光与受击/弹反瞬态轮廓光脉冲。
  - 街巷背景适当压暗，将视觉重心稳定落在左侧标题与右侧武士。
- **自发光分层**：新增 `alleyLit` Shader，对街巷自发光引入距离雾衰减，并将前景两侧（尤其是右侧贩卖机灯箱 `P.z > -4.8 && abs(P.x) > 1.9`）柔和压低至约 `0.42`，缓解过曝抢镜。
- **无缝平滑法线反法线描边**：`addOutlineNormals()` 按量化顶点坐标累加平滑法线写入 `aOutlineNormal`，消灭硬边低模棱角裂口；视图空间按距离自适应描边粗细（武士 `1.0`、鬼面 `0.95`、太刀 `0.62`）。
- **巷尾逆光、霓虹灯牌与连续刀光**：
  - 巷尾青光由刺眼白斑改为三层柔和空气光晕。
  - 霓虹灯牌改为深底双框 + 清晰汉字内辉光，大幅收窄外晕（`3.0 × 5.2`，透明度 `0.36`）。
  - 太刀刀光由 12 个分散圆点升级为 20 节连续细长光晕 + 刀尖高亮，并支持 `setFxState()` 随弹反/瞬斩瞬态充能变色。
- **双层景深雨幕 + 平滑淡入淡出水花**：近/远两层斜雨丝（右侧混入洋红折射雨丝）；水花涟漪改为 `InstancedBufferAttribute` + 自定义 Shader 按 `sin(age * PI)` 平滑淡入淡出。
- **世界坐标积水倒影**：`Reflector` 改为基于 `vWorldPos.xz` 计算水洼形状、路面粗糙度与高频雨波纹（替代原先 `gl_FragCoord.xy`），叠加菲涅尔反射与距离雾融合，视差/切镜/震屏时水洼稳固钉在地面。

### 2. 网站质感与手机触控体验（`style.css`）
- 强化左侧标题 `NEON` / `RAIN` 的冷青/绯红辉光层次与 `#shade` 暗角托底。
- `#play` / `#retry` 增加青色微发光与悬停斜切流光扫过动效。
- 键盘提示 `footer` 升级为磨砂深蓝圆角键帽（`J` 绯红框、`K` 青色框）。
- 战斗 `#hud` 增加斜切暗底衬与安全区适配，`#cue` 增加高对比半透明底条，`#hit` 增加弹性弹出动画 `.pop`。
- **手机端（390×844 及触屏）重构**：`#touch` 从右下挤在一起的 72px 双圆钮改为**底部左右拇指对称热区**（左「反」青色、右「斩」绯红，82×82px 双层科技环，留足安全区），并随战斗时机联动 `.pulse-guard` / `.pulse-slash` 高亮脉冲。

### 3. 打击感、镜位与接口（`main.js`、`audio.js`、`vrm.js`）
- **双向首屏视差**：`mouseX` + `mouseY` 平滑追踪与离开窗口回中。
- **拔刀切镜与 FOV 脉冲**：切镜时长收束至 ~`0.85s`，叠加 `sin(z * PI) * 2.8°` 推进感 FOV 脉冲与打击瞬间 FOV 回弹。
- **分级打击感**：
  - `slash`（冲刺瞬斩）：42ms 经典漫画黑白反色闪帧 + 38ms 高反差黑白正片顿帧 + 全屏弧形居合刀光（绯红电晕 + 纯白核心 + 飞溅火星）+ 强力双向震屏 + 武士前倾动势。
  - `parry`（弹反）：32ms 青白爆闪 + 43ms 硬顿帧 + 十字闪光 + 扩张圆形冲击波环 + 高频横向震屏 + 太刀青光充能。
  - `damage`（受击）：暗红全屏边缘暗角闪屏 + 低频钝重抖动 + 95ms 顿帧。
- **音效与 VRM 入口加固**：`audio.js` 保持全部原接口并加 `resumeIfNeeded()` 防静音兜底与 `cue`/`miss` 提示音；`vrm.js` 复用向量、更新前同步 `actor.updateMatrixWorld(true)`，无 `/avatar.vrm` 时优雅回退不阻塞 `#play`。

---

## 三、修复前后视觉与体验对比

| 维度 | 修复前 | 修复后 |
|---|---|---|
| **桌面首屏构图与背景** | 巷尾天空与青光中心偏灰/过曝，右侧贩卖机灯箱亮度压过武士肩臂 | 夜景天幕与雾色深邃统一，贩卖机柔化压暗，左侧标题与右侧武士重心清晰分离 |
| **三渲二明暗与描边** | 硬边棱角处存在描边裂口，主体与街巷材质明暗层次接近 | `aOutlineNormal` 平滑描边无裂口，三阶冷靛暗部 + 青/洋红双侧硬边轮廓光分离锐利 |
| **霓虹灯牌与刀光** | 灯牌外晕过大发糊，太刀光晕略呈分散圆点串珠感 | 灯牌汉字清晰锐利，20 节连续刀光 + 刀尖高亮顺滑饱满 |
| **积水倒影与雨幕** | 基于屏幕坐标 `gl_FragCoord.xy` 采样，镜头移动时水洼跟着漂移；水圈硬闪消失 | 基于世界坐标 `vWorldPos.xz` 钉死地面 + 雨波纹 + 菲涅尔反射；双层雨幕带洋红折射，水圈平滑淡入淡出 |
| **打击感演出** | 弹反/瞬斩/受击共用同一套黑白反色与斜椭圆光效 | 三种反馈完全区分：瞬斩黑白反色+居合刀弧+火星，弹反青白爆闪+十字星+冲击波环，受击血色暗角+钝重震屏 |
| **手机端触控（390×844）** | 「斩」「反」两个 72px 按钮挤在右下角，易误触且无时机引导 | 左右拇指对称 82px 双环大热区 + 安全区适配 + 闪光时机脉冲高亮 |
| **音效与 VRM 接口** | 切屏/键盘后存在 `suspended` 静音风险；`vrm.js` 每帧新建向量且未同步世界矩阵 | `PLAY` 后 `AudioContext.state === 'running'`，无报错；`?vrm=1` 优雅回退默认武士不阻塞开局 |

---

## 四、交回 Codex 配合修复的问题清单（按优先级排序）

### P0（建议优先在 Blender / `model.py` 中处理）
1. **前景右侧自动贩卖机紧贴武士抢镜**（`model.py`）
   - **具体现象**：`[(2.78,-1.22), (-2.77,-4.67), (2.77,-17)]` 中第一台贩卖机位于武士正后方近景，虽然本轮已在 `alleyLit` 中压低亮度，但其高亮瓶身与几何体量仍会切割斗笠右侧与红围巾的剪影。
   - **期望效果**：将 `(2.78, -1.22)` 后移至 `z <= -3.6` 或改为更低矮暗色的街边卷帘门/配电箱，让武士右侧与红围巾拥有干净的负空间。
2. **远景背景大楼随机落在中轴线阻挡透视**（`model.py`）
   - **具体现象**：`for j in range(16): x = R()*26-13; box(x, 8, -42-R()*8, ...)` 会随机生成大楼正对巷尾中央（`x ≈ 0`），在实测截图正中央可以看到一块直挺挺的矩形柱子截断了深邃的巷道天际线。
   - **期望效果**：生成背景建筑时强制避开中轴通道（如 `abs(x) >= 3.2`），让远景形成“V”字或错落天际线剪影，放大巷尾冷青逆光的纵深感。

### P1（建议下一轮资产与底层结构升级）
3. **移除 `ronin.scale.x = -1` 镜像翻转对 VRM 骨骼的隐患**（`main.js` / `model.py`）
   - **具体现象**：目前武士左右换位通过 `ronin.scale.x = -1` 实现。对硬体默认武士可用（本轮已补 `!gl_FrontFacing` 法线翻转兜底），但接入真实 VRM 时负缩放会导致 SpringBone 物理、双面材质与法线异常。
   - **期望效果**：改为绕 Y 轴转身 + 镜像站位/挥刀方向参数，确保 VRM 与默认武士行为一致。
4. **斗笠细分度提升与红围巾拆分为独立组 `Scarf`**（`model.py`）
   - **具体现象**：当前斗笠在近景战斗画面下棱角略明显，红围巾合并在 `RoninSolid` 中保持刚体静止，缺少雨夜疾风飘动感。
   - **期望效果**：提高斗笠圆周分段（如 `24` 段以上）；将红围巾拆为独立 `Scarf` 网格组，便于前端叠加正弦风场摆动与冲刺拖尾。

### P2（体验锦上添花与联调）
5. **机械鬼面（`Oni`）拆分可斩裂左右半面**（`model.py`）
   - **具体现象**：目前鬼面为整体 `OniSolid` + `OniLight`，击破瞬间只能 `scale.setScalar(1-dash)` 缩小消失。
   - **期望效果**：拆为 `OniLeft` / `OniRight`（或带切口），前端即可配合瞬斩做出“一刀两断错位滑落”的招牌居合演出。
6. **合规 VRM 样本实机联调**（`public/avatar.vrm` / `vrm.js`）
   - **具体现象**：当前仓库未包含许可合规的测试用 `avatar.vrm`，本轮仅实测了缺失时的优雅回退流程。
   - **期望效果**：放入授权合规的 VRM 样本后实测 `?vrm=1`，微调握刀偏移 `GRIP_OFFSET`、上臂角度与身高缩放。

---

## 五、实测验证结果汇总

### 已实测通过
- `npm.cmd run build`：Vite 8.4.6 生产构建通过（零报错，`dist/assets/index-BmpIzCag.js` 661.26 kB，`vrm-HEFTDHRo.js` 147.00 kB）。
- `node check.mjs`（Edge 无头浏览器回归）：
  - 零 `pageerror`、零控制台错误。
  - 手机触控（390×844）进入战斗 → 失败 B 评级（击破 2/7，完美弹反 1）→ 重开通过。
  - 桌面键盘（1280×760）通关 S 评级（击破 7/7，完美弹反 6）→ 返回标题通过。
- 增强验证脚本（`verify_polish.mjs`）：
  - 首屏鼠标双向视差渲染正常。
  - **音效验证**：点击 `PLAY` 后 `AudioContext` 创建 1 个实例且状态为 `running`，静音/取消静音按钮 `aria-pressed` 正常切换（`false` ↔ `true`），零报错。
  - **VRM 入口验证**：访问 `/?vrm=1` 在无 `/avatar.vrm` 文件时控制台输出预期 warn 并优雅回退默认武士，`#play` 正常启用，零 `pageerror`。
- **双端视觉截图复检**：已逐张核对更新后的 `1280.jpg`、`390.jpg`、`battle.jpg`、`touch.jpg` 及打击瞬间截图（瞬斩黑白反色闪帧、绯红居合刀弧+火星、青光十字警示、弹反青白爆闪+冲击波环），构图、轮廓光分离、描边、灯牌可读性、积水倒影与手机对称触控均达标。

### 未实测 / 待补充
- 实体手机真机（iOS Safari / Android 微信/抖音内置 WebView）触控延迟与 Web Audio 首次手势解锁未实机测试。
- 真实 `public/avatar.vrm` 骨骼加载与挥刀握点贴合度待提供合规模型后实测。

## 六、Codex 本轮交回记录（覆盖前文待办状态）

- P0 已完成。右侧贩卖机和光晕分别在 z=-9.75、-9.16，已避开对应栏杆。16 栋远楼的中心距中轴至少 3.6 米，越向外侧楼高上限越高。
- P1 已完成。斗笠锥面、顶盖、帽沿均为 48 段。Scarf 组独立变形，领口固定，飘带随风与冲刺摆动。角色换向保留正缩放，刀身通过 YXZ 旋转绕握点转向。GLB 现有 11 个网格，34,032 个三角面。
- P2 已完成斩裂。OniLeft / OniRight 都有独立实体与发光层，切口封闭。切开后两半向中间错位翻转滑落，最后收消。外部继续使用 oni 父组。
- P2 样本使用项目自产 Rain Rig，入口 /?vrm=1。vrm.js 的 GRIP_OFFSET 是角色空间的手部修正量 (0,-0.003,0.002)，world.js 的 grip 才是太刀模型原始握点。样本上臂角为 ±1.343 rad，目标高度 2.11 m。桌面 Edge 无头实测 313 帧，刀柄距手骨最大 4.24 mm，换边前后行列式约 1。不同模型需重新校准。
- 测试入口为 node check.mjs 和 node verify-rig.mjs。后者依赖 Vite 开发服务和内置样本。未实测实体手机、第三方 VRoid 人物或带 SpringBone 的头发与服饰。README.md 记录样本许可和生成方式。

## 七、Codex → Antigravity 音游跑酷版（当前默认）

- 首页由 boot.js 分流，默认 runner.js + run.css，原七波 ACT 在 /?classic=1，保留 main.js、三渲二着色器、ronin / blade / oni、VRM 桥与原 HUD 元素。原七波测试移至 check-classic.mjs，verify-rig.mjs 指向经典模式。
- score.js 为 132 BPM，4 拍准备加 64 拍正谱，38 个判定。用 Web Audio currentTime 计算拍位，drums.js 原创底鼓、军鼓及踩镲每 35ms 提前排入 220ms。切后台暂停，顿帧仅作用于角色。Perfect ±78ms，Great ±175ms，权重 1 / 0.65，S ≥93%，A ≥75%。时间带从右到左撞白线。↑↓ 或 W/S 换轨、空格跳、J 斩、K 闪。移动端左侧上下，右侧跳闪斩。
- model.py 只重导出原占位硬甲的分件与场景。world.js 将八个街段合为 34m 一组循环三份，远景固定，地面扰动随路程移动。makeStride 驱动腿、膝、左臂，track.js 每拍 4 米，六组复用目标，红色面具、紫色横栏、金色栏杆和双层环。主角刀柄仍由 grip 约束。
- 角色最终参考图为 characters/A-pop.png 和 B-pop.png，前版 A.png / B.png 仅存档。外部角色文件约定为 public/characters/A.glb 和 B.glb，存在后在首页开放对应槽位，支持 ?actor=A 或 B。已预留贴图 Toon、身高归一、RightHand 绑定和 Run 片段选择。无骨骼、无动画的 GLB 仍需绑定和跑步动作。?vrm=1 可用原有 Rain Rig。当前没有确认两个外部模型的实物尺寸、轴向、贴图、手骨和刀柄偏移，需以实际导出为准。
- Edge 无头浏览器 npm test 同时模拟两端。桌面全程 38 连、37 Perfect、1 Great、99.1% S，触控前十连后主动漏按 28 个得到 B，再战通过。无控制台错误。实体手机尚未测试。
- 项目根目录 `.agents/skills/` 已就绪 `threejs-game-skills` 与 `blender-game-skills` 两套 Skill，后续视觉精修与角色资产按其验收标准执行。

## 八、音游精修 · 新宿线

角色转模检查：Tripo 技能和环境探针均返回 TRIPO_API_KEY=MISSING。上轮网页显示导出需升级，本轮浏览器列表没有已连接的 Edge 用户会话。public/characters 下没有 A/B GLB。本轮不上传、不购买、不消耗外部转模额度，未产生任务 ID。保持 characters/A-pop.png、B-pop.png 和双槽位；后续有可免费导出带贴图模型的授权会话或本地 GLB 再走预览、骨架检查、握刀校准。游戏继续用原赛博武士，未用 Blender 脚本塑造女角色。

### 交回结果 · shinjuku-01

- 保留 132 BPM、原谱和输入。runner.js 管音频时钟驱动的判定和预备抬刀，score.js 负责前瞻排程和斩击压低鼓组，drums.js 分预备、进场、加速、冲线，audio.js 按五类动作和第八连击触发反馈。Perfect 常态 ±78ms，八连起下一音符 ±90ms，Great 上限 ±175ms；错键或逾时断连。过早的无效输入短提示，不抢走下一个音符。
- line-kit.js 合并道床、门架、紫色悬闸、金色路障、分瓣换轨环。track.js 管实例碎片、地面接触和对象复用，world.js 控制背纹、步态与镜面分层，run.css 管判定菱形、蓄能和触控。?classic=1 的原七波、?classic=1&vrm=1 的握点回归均通过，375 帧握点最大偏差 3.61mm。
- 生产预览 http://127.0.0.1:5188/ 。[完整验收与逐项评分](artifacts/final-evidence.md) · [实跑](artifacts/run.mp4) · [触控模拟](artifacts/touch.mp4) · [击中连续帧](artifacts/run-contact.jpg)。12 组状态检查、21 项证据核验通过。视觉量表自评 1.60 → 2.40 / 3，最低项 2。实际全程键盘 38 连、99.1% S；触控模拟故意漏按后 B 并重开。手机模拟同机位调用 344 → 103；未做实体机或蓝牙延迟测量。
- 反重力接力重点：实体手机验证触控与音频偏移；外部 GLB 到位后补肩肘发力和足部锁定，按角色复测刀柄。继续用真实输入录像确认高速段可读性。表面反射只重绘建筑和灯牌，勿把全部粒子重新加入镜像通道。

## 九、Antigravity 接力精修 · shinjuku-02

> **交接时间**：2026-12-26  
> **红线确认**：严格保留未修改 `characters/`、`public/characters/`、`track.js`、`vrm.js`；未重复提交任何 Tripo / 外部 3D 转模任务；完整保留 132 BPM / 38 音符谱面、`?classic=1`、`?vrm=1`、`?actor=A|B`。

### 1. 本轮改动文件与核心内容
- **`world.js`**：导出共享 uniform `worldFx`；新增 `setTheme('default'|'A'|'B')` 支持太刀基色、面罩微光与角色双侧硬边轮廓光实时联动；强化 `actorToon` 三阶明暗对比与 `edgeRonin` 描边下限（`0.0052`–`0.0125`）。
- **`line-kit.js`**：`floorKit()` 新增上轨湿润三渲二金属甲板 Mesh（仅 **+1 draw call / +12 tris**，严格 4 m z 周期无缝平铺：接缝、防滑菱形纹、铆钉、双导轨暗槽、呼吸 chevron 标线、积水斑块、雨滴微涟漪、青/洋红霓虹反光、菲涅尔冷光）；`hazard()` 接入 `focusBoost` 判定区聚焦提亮与高对比结构加固（悬闸立柱+底沿激光线、跳栏白顶边、换轨环深靛背环+双箭暗底托板+翼标）；`gateway()` 接入 `nearFade` 近距平滑淡出消除叠字。
- **`score.js` / `audio.js`**：`score.js` 升级 `getOutputTimestamp()` + `performance.now()` 锁相时钟与单调保护，新增 `?offset=<ms>` / `localStorage('neon_rain_offset_ms')` 偏移补偿，修复切后台 `pause()`/`resume()` 排程空转；`audio.js` 在 `accent()` 补全 `resumeIfNeeded()` 防静音兜底。
- **`runner.js` / `run.css`**：`#slots` 常驻开放「武士 / 内置」「零 · 青 / 光效」「绯 · 红 / 光效」三槽位（无外部模型时无刷新即切主题光，放入 `.vrm`/`.glb` 自动挂载）；加固 `#timeline` 与 `#cue` 深靛毛玻璃底衬，判定菱形随下一音符着色收束；增加换轨微横滚 `camRoll`、重拍脉动与 `OVERDRIVE` FOV +1.8°；`Perfect` 瞬斩新增菱形冲击环+双层居合弧光+32 颗棱片火星；手机端 `#touch` 重构为左竖排 `上▲/下▼` + 右拇指弧度 `跳/闪/斩`（6 px 扩区热区 + `.pressed` 瞬态反馈）；诊断新增 `actor` / `lastHitMs` / `sync`。

### 2. VRoid Hub 免费女角色候选（未登录未下载，已归档截图）
- **登录状态**：VRoid Hub 未登录（点击下载弹出 `Sign in with pixiv ID`），未阻塞主线。截图已归档至 `artifacts/vroid-candidates/`。
- **角色 A（首选）**：`サイバー少女`（作者：`ギリギリチャンネル`，[直链](https://hub.vroid.com/en/characters/1881064002976884191/models/9209600063985276254)，VRM 0.0）— 免费下载、允许头像/第三方与个人商用、**不允许企业商用/再分发/改模**、**需署名**。
- **角色 A（备选，可企业商用）**：`Robot Cyber style Girl / cyber vers`（作者：`vituzzo`，[直链](https://hub.vroid.com/en/characters/1387115779016578399/models/3046147359859305547)，VRM 0.0）— 免费下载、允许头像/第三方/个人及企业商用、不允许再分发/改模、**需署名**。
- **角色 B（首选）**：`A cyber-style girl（サイバー風少女）ver1.01`（作者：`あずきなお`，[直链](https://hub.vroid.com/en/characters/3232330593934347313/models/3683670379072920029)，VRM 0.0）— 免费下载（BOOTH `IBUKI-PLANET` 同款免费发布）、允许头像/第三方/个人及企业商用/改模/再分发、**需署名**。
- **接入方式**：登录下载后放入 `public/characters/A.vrm`、`public/characters/B.vrm`，即可由既有 `runner.js` + `vrm.js` 自动挂载。

### 3. 验收结果与十项评分（shinjuku-01 → shinjuku-02）
- 详细证据见 [artifacts/final-evidence.md](artifacts/final-evidence.md) · [实跑](artifacts/run.mp4) · [触控模拟](artifacts/touch.mp4) · [击中连续帧](artifacts/run-contact.jpg) · [桌面六状态](artifacts/desktop.jpg) · [手机六状态](artifacts/mobile.jpg)。
- **构建与回归**：`npm run build` 通过；`npm test` 桌面 **38 连 / 99.1% / S**、触控 **10 连 / 25.4% / B** + 重开、零错误；`check-classic.mjs` **CLASSIC_OK**；`verify-rig.mjs` **RIG_OK**（368 帧最大偏差 `3.61 mm`）；`inspect:canvas` 12/12 **PASS**（桌面/手机均为 **104 calls / 122,902 tris**，远低于预算）；`verify:visual` **25/25 确认通过**。
- **十项评分**：均分 **2.40 → 2.58 / 3**（最低项 2.2 ≥ 2，无自动否决项，稳固达标 Premium）：美术方向 `2.5`、主角 `2.2`、威胁 `2.7`、交互 `2.6`、环境 `2.5`、材质 `2.6`（`+0.6`）、照明 `2.6`、特效 `2.4`（`+0.4`）、界面 `2.7`、性能证据 `3.0`。

### 4. 未实测项与 Codex 恢复后接力建议
- **未实测**：实体手机真机（iOS/Android/抖音内置 WebView）多指触控与 Web Audio 解锁；蓝牙耳机音频延迟与 `?offset=<ms>` 实机标定；第三方 VRoid `.vrm` 下载后的实机渲染、SpringBone 物理与握刀偏移（`GRIP_OFFSET`）校准。
- **接力建议**：待用户登录后放入 `A.vrm` / `B.vrm` 实测 `?actor=A|B`，重点校准 `vrm.js` 的手骨偏移、肩肘发力与跑步足部接地；若需进一步冲击 Showcase，可考虑为远景街段增加变体并评估是否引入轻量级选择性泛光。

## 十、Bug 修复与真实 VRoid 角色 A/B 接入 · shinjuku-03

> **交接时间**：2026-12-26  
> **状态**：已正式接入 VRoid Hub 下载的两个真实 `.vrm` 角色并完成手臂/握刀校准；彻底修复用户反馈的换轨穿模、太刀配色与准星遮挡问题。

### 1. 已修复 Bug 清单
1. **换轨后半截陷进上轨甲板与卡死左轨**（`runner.js`）：
   - 根因：连续插值变量 `rail` 传入了离散函数 `xOf(rail)`（`l => l ? -0.9 : 0.9`），回下轨时 `rail` 衰减为极小正数导致 `Boolean(rail)` 恒真，`x` 死锁左轨而 `y` 降回下轨。
   - 修复：新增线性插值 `railX(r)`、收敛吸附（`Math.abs(lane - rail) < 0.002` 时置 `lane`）及换轨跃起抛物线 `hop = Math.sin(clamp(rail) * Math.PI) * 0.42`；同步在 `start()` / `#home` 重置 `lastRail = 0; camRoll = 0`。实测 A/B 换轨（下 → 上 → 下）均精确回归 `rail: 0`。
2. **`?actor=A` 青色主题太刀刀刃仍偏红**（`world.js`）：
   - 根因：`KatanaLight` 自带绯红顶点色，原 `actorLit` 未覆盖。
   - 修复：拆出独立着色器材质 `katanaLit`（`uBladeColor` / `uBladeOverride`），`A` 主题覆盖为纯正电光青 `0x2df6ff`，`B` 主题覆盖为炽绯红 `0xff1654`，`default` 保持原貌。
3. **音符撞线时遮挡判定菱形准星**（`run.css`）：
   - `#timeline:before` 设为 `z-index: 3; background: transparent;`、`#timeline b` 设为 `z-index: 2`，准星边框清晰套在撞线音符外侧。
4. **硬件时钟物理上限保护**（`score.js`）：
   - `getOutputTimestamp()` 插值增加 `Math.min(cur, ...)` 与 `0 <= cur - candidate < 0.16` 约束，实跑音画 `offset` 由 `0.92s / 0.79s` 收敛至 `0.18s / 0.15s`。

### 2. 已接入真实 VRoid 角色 A / B（署名与校准）
- **`public/characters/A.vrm`**（16,689,136 bytes）：`サイバー少女`（作者：`ギリギリチャンネル`，[来源](https://hub.vroid.com/en/characters/1881064002976884191/models/9209600063985276254)，VRM 0.0；允许头像/第三方/个人商用，禁企业商用/再分发/改模，**需署名**）。实测 `runCalls: 101 / runTris: 183,222 / runTex: 55 / errors: 0 / warns: 0`。
- **`public/characters/B.vrm`**（22,438,508 bytes）：`A cyber-style girl ver1.01`（作者：`あずきなお`，[来源](https://hub.vroid.com/en/characters/3232330593934347313/models/3683670379072920029)，VRM 0.0；允许头像/第三方/个人及企业商用/改模/再分发，**需署名**）。实测 `runCalls: 97 / runTris: 171,746 / runTex: 51 / errors: 0 / warns: 0`。
- **骨骼校准（`vrm.js`）**：修正 VRoid VRM 0.0 经 `rotateVRM0` 后与自产 Rain Rig 相反的归一化手臂骨骼 z 轴符号（仅针对 `slot === 'A' || slot === 'B'`：`rightUpper.rotation.z = -1.24`、`leftUpper.rotation.z = 1.24`，前臂微屈，跑步自然摆臂），完全保留经典 Rain Rig 校准不变。
- **实拍证据**：`artifacts/vrm-verify/actor-a-home.png`、`actor-a-run.png`、`actor-b-home.png`、`actor-b-run.png`。

### 3. 全量验证（shinjuku-03）
- `npm run build` 通过；`npm test` 桌面 **38 连 / 99.1% / S**、触控 **10 连 / 25.4% / B** + 重开、零错误。
- `check-classic.mjs` **CLASSIC_OK**；`verify-rig.mjs` **RIG_OK**（345 帧最大偏差 `3.61 mm`，`minDet = 1.0`）。
- `qa/live.mjs` 桌面 **1091 帧 / 11 连 / offset 0.18 s**；触控 **1131 帧 / 11 连 / offset 0.15 s**；峰值 `110 calls / 171,454 tris`，零错误。
- `inspect:canvas` 12/12 **PASS**；`verify:visual` **27/27 确认通过**。
- **未实测项**：实体手机真机多指触控与 Web Audio 解锁；蓝牙耳机延迟实机标定；A/B 角色在移动端 `390×844` 的长时间满谱帧率表现。

## 十一、极简 4 键重构 + 无字教学 + 全身三段式动作模组 · shinjuku-04

> **交接时间**：2026-12-26  
> **重构目标**：“真人 3 秒内无教程就能玩爽”，全面收口为极简 4 键 `D / F / J / K`，并保留 `?classic=1`、`?classic=1&vrm=1` 100% 零回归。

### 1. 本轮核心重构
- **极简 4 键与 4 轨严格一一对应**（`score.js` / `line-kit.js` / `track.js` / `runner.js` / `run.css`）：
  - `lane 0 → D`（电光青 `#2df6ff`，左翼横斩）
  - `lane 1 → F`（幻紫 `#b96eff`，中左斜劈）
  - `lane 2 → J`（炽金 `#ffca3a`，中右凌空跃斩）
  - `lane 3 → K`（绯红 `#ff2864`，右翼居合重斩）
  - 废除多余键位与顶部冗余 `#timeline` / `#cue` 文字条；桌面与手机端均在底部呈现位置和颜色 100% 对应的 `D / F / J / K` 四大键槽（手机端高 92 px 拇指大热区）。
- **前 5 秒无字慢速教学**：
  - 开局 4 个宽间隔（2.5 拍）、`0.68x` 慢速音符依次走 `D → F → J → K`。
  - 迎面目标自带发光 `D/F/J/K` 大键帽牌（教学期放大）；判定线上绘制 **3D 收缩光圈（Approach Ring）** 从大精准收紧至底座环重合，叠加地面流光引导带与底部键帽呼吸脉冲——零文字说明书。
- **宽松三档判定与绝不沉默的明确反馈**（`score.js` / `audio.js` / `runner.js`）：
  - `PERFECT ±115 ms`（8 连超频 `±130 ms`）/ `GREAT ±210 ms` / `GOOD ±310 ms`（不断连）。
  - 命中：4 轨五声音阶递增清脆音效 + 主题色居合刀光 + 3D 楔形碎片 + 分级顿帧震屏。
  - 失误：提前抢按（`-440 ~ -310 ms`）提示 **`偏早`**（不吞音符、不断连）；按错轨提示 **`按错轨`** + 错轨红闪 + 低沉双音；漏击提示 **`偏晚`** + 暗红边缘闪。
- **首屏显眼 A / B 选角卡片与整屏主色联动**（`world.js` / `runner.js` / `run.css`）：
  - 默认直接展示角色 A（`A · 零 · 青`），与 `B · 绯 · 红`、`武 · 浪人` 组成显眼大卡片（兼容 `?actor=A|B`）。
  - 缓存已加载 VRM 实例实现无刷新秒切，同步联动角色待机呼吸、太刀刃/刀光、巷尾 3 层逆光、天空地平线余晕与 `PLAY` 按钮主色。
- **全身三段式动作模组**（`vrm.js` / `world.js`）：
  - 为 `A.vrm` / `B.vrm` 构建标准化全身骨骼动作状态机（待机呼吸、协调疾跑、**预备蓄力 → 爆发挥斩 → 收刀回弹**、切轨侧倾惯性、跳跃腾空与落地缓冲）；保留经典 `!isAB` 路径零改动。

### 2. “新手视角”截图审查与当场修复项
- **已审查 8 张实机截图**（`artifacts/novice-review/01-home-a.png` ~ `08-mobile-play.png`），并当场修复：
  1. `line-kit.js`：`BoxGeometry` 与 `OctahedronGeometry` 索引不一致导致 `mergeGeometries` 报错 → 在 `piece()` 中统一 `toNonIndexed()`。
  2. `run.css`：全局 `i` 样式宽度 `6px` 把底部 4 键发光底条挤成小圆点 → 补 `width: auto` 恢复居中对称霓虹底条。
  3. `run.css`：手机端 `B · 绯 · 红` 副标题换行导致三卡高度不齐 → 补 `white-space: nowrap` 与 `font-size: 7.5px`，并微调斜体字母 `padding-right: 4px` 视觉居中。

### 3. 全量验证与性能取舍（shinjuku-04）
- **构建**：`npm run build` 通过（356 ms，零报错）。
- **双端回归**：`npm test` 桌面 **38 连 / 100% / S**（Perfect 38）、触控 **10 连 / 26.3% / B**（Perfect 10）+ 重开、零错误。
- **经典 & Rig 零回归**：`check-classic.mjs` **CLASSIC_OK**；`verify-rig.mjs` **RIG_OK**（361 帧最大偏差 `3.61 mm`）。
- **未暂停实跑录像**：[run.mp4](artifacts/run.mp4)（967 帧 / 10 连 / **`offset 0.10 s`** / 峰值 `124 calls / 223k tris`）、[touch.mp4](artifacts/touch.mp4)（946 帧 / 10 连 / **`offset 0.09 s`** / 峰值 `126 calls / 223k tris`），零错误。
- **检查器与覆盖校验**：`inspect:canvas` 12/12 **PASS**；`verify:visual` **31/31 确认通过**。
  - *性能取舍记录*：移动视口默认挂载真实 VRoid 角色 `A.vrm`（自带高精贴图）导致 `textures: 57 > 40`（`calls` 与 `triangles` 均远低于预算）；后续若需面向低端移动 WebView 压缩贴图，可在构建管线将 VRM 贴图降采样至 1024 px。
- **未实测项**：实体手机真机多指触控与 Web Audio 解锁；蓝牙耳机延迟实机标定；真实 VRM 在低端移动设备的长时间帧率表现。

## 九、Tripo 双角色已生成，待导出（取代第八节转模状态）

已在 Edge 使用 Tripo H3.5 公开生成两份带贴图的单人 A 姿模型，各 70 积分，余额 60。请勿重复生成。保留三视图，另用无刀单人图输入，太刀由游戏独立挂接。

| 角色与输入 | 成品页 | 三角面 | 顶点 |
| --- | --- | ---: | ---: |
| [A 青发风衣](characters/A-tripo.png) | [Tripo A](https://studio.tripo3d.ai/zh/workspace/generate/3f4a6fda-143b-4af6-8d98-da49b473d88f) | 4,999,076 | 2,561,241 |
| [B 高马尾红围巾](characters/B-tripo.png) | [Tripo B](https://studio.tripo3d.ai/zh/workspace/generate/20cf153d-198a-42ae-8386-38b0a255f3a0) | 4,895,264 | 2,505,125 |

两者均已核对正面彩色预览。A 的双手与衣摆分开，B 的马尾和两条围巾尾端可辨。背面、网格连接、骨骼和运动穿插未验证。A 实测选择 GLB、4K 导出时出现订阅限制，B 页面同样标注导出需升级。未购买，未取得 GLB，继续使用占位角色。

### 给反重力的交接提示词

请先读第八节和 artifacts/final-evidence.md，保持 132 BPM、38 音符谱面与三渲二风格，精修上轨材质、过闸可读性、手机触控和音画同步。保留双角色槽位与 VRM 接口。取得可用的授权导出文件后，先在运行目录外备份原模、减面、烘焙贴图、降低高光并检查蒙皮，拆分马尾和围巾动态部件。将优化版放到 public/characters/A.glb 和 B.glb，分别用 ?actor=A 与 ?actor=B 校准右手太刀和脚底接触。完成后跑生产构建和双端输入回归，录制连续实跑片段，按十项评分表更新交接记录，注明未实测项。


---

## 十二、`shinjuku-05`：凑企鹅（hey?）3D 主角 + 雪地预览页 + 《AIZO》真实音频分析与双难度 4K 音游系统

### 1. 凑企鹅（`minato-penguin.glb`）资产与雪地预览页
- **建模脚本**：`penguin/build_penguin.py`（Blender 5.3.0 headless + 内置 `numpy 2.3.4`）
  - 原图抠图：`penguin/ref/hey_penguin.jpg` → `penguin/textures/face_cutout.png`（406×413，去除雪景背景、收紧下巴羽化去除底部 `hey?` 静态文字与方块残影，保留发丝、眼神、嘴角与耳坠）。
  - 身体与绑定：前向无接缝 UV（黑背 + 浅奶黄渐层肚皮，零背面接缝），刚性 Vertex Group + Armature Modifier 绑定 `PenguinRig`，彻底消除 glTF `BONE` parent 偏移问题；含 `*_Outline` 反转法线轻微赛璐珞描边。
  - 导出参数：`public/characters/minato-penguin.glb`（`570,908` bytes，`10,140` tris），工程源 `penguin/minato_penguin.blend`（`472,854` bytes）。
  - 动作与挂点：无缝循环 `['idle', 'waddle']`；挂点 `['SOCKET_Katana', 'SOCKET_Chest', 'SOCKET_Glasses']`。
- **雪地预览页**：`vite.config.js` 多入口新增 `penguin-preview.html` + `penguin-preview.js`（拖动旋转、缩放、`idle`/`waddle` 切换、太刀/墨镜挂点开关、Raycaster 点击弹 `hey?` 气泡）。
  - 截图证据：`artifacts/penguin-preview/01-front.png`、`02-side.png`、`03-back.png`、`04-hey-bubble.png`（`PREVIEW_ERRORS: []`）。
  - *已知小瑕疵*：`04-hey-bubble.png` 预览页墨镜挂件因面部曲面外移略微贴入脸片边缘，不影响主体预览与游戏本体（游戏仅使用 `SOCKET_Katana`）。

### 2. 《AIZO》真实音频分析与双难度谱面体检报告
- **分析脚本**：`scripts/analyze_aizo.py`（`librosa` + `scipy` + `soundfile` + `numpy`，输入由 `ffmpeg` 解码的 `22050 Hz` 单声道 WAV）。
- **基础音频参数**：
  - 音频路径：`public/audio/aizo.mp3`（`10,146,236` bytes）
  - 谱面数据：`public/audio/aizo-charts.json`（`249,828` bytes）
  - 体检报告：`artifacts/aizo-chart-report.json`
  - 总时长：`227.23s`（约 3:47），短版默认截断：`95.0s`（1:35，末尾 1.8s 平滑淡出）
  - 实测 BPM：**`98.70`**（`rawLibrosaBpm=99.38`，`tempogramPeakBpm=198.77`）
  - 第一拍相位 `firstBeatSec`：**`0.2839s`**（`intro 00:00–00:05` 严格 **0 音符**）
- **谱面体检总表**：

| 难度 / 时长 | 总音符 | Tap | Hold | 双押 (Chord) | 均 NPS | 峰值 2s NPS |
|---|---:|---:|---:|---:|---:|---:|
| `simple / short` | 221 | 215 | 6 | 0 | 2.46 | 3.50 |
| `simple / full` | 496 | 479 | 17 | 0 | 2.23 | 3.50 |
| `hard / short` | 466 | 449 | 17 | 75 | 5.18 | 9.00 |
| `hard / full` | 964 | 924 | 40 | 134 | 4.34 | 9.00 |

- **段落密度明细（短版 / 完整版）**：

| 段落 | 时间范围 | `simple/short` | `simple/full` | `hard/short` | `hard/full` |
|---|---|---:|---:|---:|---:|
| `intro` (前奏 `hey?`) | 00:00–00:05 | 0 (0.00 NPS) | 0 (0.00 NPS) | 0 (0.00 NPS) | 0 (0.00 NPS) |
| `brass` (铜管爆发) | 00:05–00:24 | 42 (2.21 NPS) | 42 (2.21 NPS) | 85 (4.47 NPS) | 85 (4.47 NPS) |
| `chorus1` (副歌 1) | 00:24–00:44 | 59 (2.95 NPS) | 59 (2.95 NPS) | 138 (6.90 NPS) | 138 (6.90 NPS) |
| `verse` (主歌过渡) | 00:44–01:03 | 32 (1.68 NPS) | 32 (1.68 NPS) | 58 (3.05 NPS) | 58 (3.05 NPS) |
| `prechorus` (预副歌) | 01:03–01:15 | 38 (3.17 NPS) | 38 (3.17 NPS) | 47 (3.92 NPS) | 47 (3.92 NPS) |
| `chorus2` (副歌 2) | 01:15–01:35 | 50 (2.50 NPS) | 54 (2.70 NPS) | 138 (6.90 NPS) | 147 (7.35 NPS) |
| `full_ext` (完整版后段) | 01:35–03:47 | — | 271 (2.05 NPS) | — | 489 (3.70 NPS) |

### 3. 游戏改造与标准音游交互（`runner.js` / `run.css` / `track.js` / `score.js` / `audio.js`）
- **唯一主角替换**：移除旧 `#actor-bar`，加载 `/characters/minato-penguin.glb` 作为唯一主角（旧 `A.vrm`、`B.vrm`、`avatar.vrm`、`rain.glb`、`vrm.js`、`main.js`、`check-classic.mjs`、`verify-rig.mjs` 完整保留未删）。
- **无血条纯评分**：移除血条与失败中断；评级 `SSS / SS / S / A / B / C`，徽章 `ALL PERFECT` / `FULL COMBO`，`localStorage`（键 `neon_rain_best_v1`）按难度与版本持久化历史最高分。
- **标准音游交互**：
  - 按下 `D/F/J/K` 或触控即时触发对应轨道光柱（`beams[0..3]`）与可开关清脆打击音（`keyClick`）。
  - 居中上方显示 `PERFECT / GREAT / GOOD / MISS`（非 Perfect 附小号 `FAST / LATE`）与居中弹性连击数。
  - `Escape` 或右上角暂停按钮冻结音频（精准记录播放位置），继续带 `3-2-1` 倒数与提示音无缝恢复；`R` 键一键重开；顶部 4px 细进度条。
  - 首屏极简设置面板：`简单 / 高难`、`短版 1:35 (默认) / 完整 3:47`、`速度 1.0x–2.0x`、`校准 ±150ms`、`打击音 开/关`。
  - **真多点触控防误触**：`#lanes` 基于 `Map<pointerId, lane>` 逐指追踪 `pointerdown / pointermove / pointerup / pointercancel`，游玩态区域启用 `touch-action: none` 与 `user-select: none`。

### 4. 已实测通过项 vs 未实测项
- **已实测通过**：
  - `npm.cmd run build`：`275ms`，产出 `dist/index.html` 与 `dist/penguin-preview.html`，零错误。
  - `node check-classic.mjs`：`B (2/7)` & `S (7/7)` 零回归。
  - `node verify-rig.mjs`：`error=0.003605m`、`minDet=1.0`、`371` 帧、`errors=[]` 零回归。
  - `npm.cmd test`：`CHECK_OK`（首屏无 `#actor-bar`、难度/时长/打击音开关、暂停与 `3-2-1` 恢复、`R` 重开、手机多指 `pointerId` `D+K` 并发与独立松开、`localStorage` 最高分保存、零 console/pageerror）。
  - `node qa/inspect.mjs --manifest artifacts/evidence.json --url http://127.0.0.1:5188/?inspect=1`：**12/12 PASS**，全部 `budget=ok`（桌面/移动 `calls=121`、`triangles=123,638`、`geometries=60`、`textures=23`，较 `A.vrm` 时的 57 张纹理大幅回落至移动预算 40 以内）。
  - `npm.cmd run verify:visual`：`Evidence check passed: 30 artifact(s) confirmed.`
  - 截图目视：`artifacts/penguin-preview/01~04` 与 `artifacts/shinjuku-05/shots/01~08` 均已逐张检查。
- **未实测项**：
  - 真机实体手机/平板电容屏四指并发滑动手感与系统边缘返回手势冲突。
  - 蓝牙耳机等无线音频设备的实际端到端延迟校准听感（已提供 `±150ms` 校准控件）。
  - 完整版 3:47 全程人工通关听感与极端高密度段（9.0 NPS）手感微调。


---

## 十三、`shinjuku-06`：Three.js 音游性能优化（`threejs-debug-profiler`）+ 原创赛博武士 4K 高可读升级

### 1. 优化前后高难爆发段性能对比（生产预览 `127.0.0.1:5188/?inspect=1`，RTX 5060 Laptop GPU）
- 基线文件：`artifacts/shinjuku-06/profile-before.json`（优化前 `shinjuku-05` `dist/`，高难爆发段 4s 实跑压测）
- 优化后文件：`artifacts/shinjuku-06/profile-after.json`（全 `InstancedMesh` 批处理 + 动态折线光束缓冲 + 零 GC + DPR 上限 + 去 `shadowBlur`/CSS filter）

| 指标 | 桌面端 Before | 桌面端 After | 桌面变化 | 手机端 Before | 手机端 After | 手机变化 |
|---|---:|---:|---|---:|---:|---|
| Avg Draw Calls | 145 | **117** | **-19.3%** | 145 | **118** | **-18.6%** |
| Peak Draw Calls | 145 | **122** | **-15.9%** | 145 | **124** | **-14.5%** |
| Peak Triangles | 125,406 | 165,928 | +32%（含高密 764 音符折线流） | 125,406 | 165,932 | +32% |
| DPR 上限 | 1.0 | **1.0** | 持平（≤1.5 / 1.6M px） | 1.75 | **1.35** | **显著降热**（≤1.35 / 0.9M px） |
| Avg Frame Time | 6.59 ms | 6.71 ms | ≈149 fps 稳如直线 | 6.23 ms | 6.26 ms | ≈160 fps 稳如直线 |
| p95 Frame Time | 6.30 ms | **6.20 ms** | **-1.6%** | 6.20 ms | 6.20 ms | 持平 |
| **p99 Frame Time** | 6.60 ms | **6.40 ms** | **-3.0%** | 6.30 ms | 6.30 ms | 持平 |
| **最低帧率 (`1000/p99`)** | 151.5 fps | **156.3 fps** | **+4.8 fps** | 158.7 fps | **158.7 fps** | 持平 |
| JS Heap | 15.24 MB | **13.80 MB** | **-9.4%** | 16.92 MB | **15.26 MB** | **-9.8%** |

> *注*：单次最高帧耗时尖峰（`maxFrameMs`: desktop `254.5ms` / mobile `127.2ms`）发生在首次切入爆发段时的 shader 编译瞬态；编译完成后连续 550+ 帧 `p95=6.2ms`、`p99=6.3–6.4ms` 波动小于 0.2ms。

### 2. 核心性能优化明细
- **全批处理与零 GC 对象池（`track.js`）**：
  - Tap 单点冷青光刃胶囊（`InstancedMesh` × 2，容量 128）：**2 Draw Calls**
  - Flick 重斩琥珀/赤红斜向居合标记（`InstancedMesh` × 2，容量 64）：**2 Draw Calls**
  - Hold / Slide 电光紫→霓虹粉折线光束（预分配 `Float32Array` 动态 `BufferGeometry` 最多 260 段 + 节点帽 `InstancedMesh` + 雨丝电火花 `InstancedMesh`）：**3 Draw Calls**
  - Chord 水平亮白连接线（`InstancedMesh`，容量 64）：**1 Draw Call**
  - 漂浮 `D/F/J/K` 键帽：固定 4 个预分配 `Sprite`，**仅简单模式前 4 个教学音符显示**（正谱与高难全部隐藏）。
- **零每帧分配与 DOM 抖动消除（`world.js` / `runner.js`）**：
  - `world.js` `setFxState()` 改为模块级复用 `T.Color` scratch 对象。
  - `runner.js` 缓存 `#score-val`、`#mode-tag`、`#count`、`#combo-num`、`#hit`、`#hit-fl`、`#progress` 节点，仅在数值变化时更新 `.textContent`，彻底移除热路径 `innerHTML` 重建与临时数组分配。
  - 移除 `effects()` 中高开销 Canvas2D `ctx.shadowBlur` 与全屏 `renderer.domElement.style.filter`，改用双层叠加光弧曲线消除命中瞬间重绘尖峰。
- **音画绝对同步与低延迟输入**：
  - 音符位置、判定窗与音频播放继续严格绑定 `AudioContext.currentTime` + 限幅 `getOutputTimestamp()`；键盘（`D/F/J/K`、`Space` Flick）与多指 `pointerId` 触控（含跨轨折线 Slide 拖动与 `ΔY <= -24px` 上划 Flick）在事件回调内直接读取瞬时音频时钟判定，不等下一帧 `rAF`。

### 3. 新版 100% 原创《AIZO》双难度谱面体检报告（`scripts/analyze_aizo.py`）
- **音频参数**：时长 `227.23s`（3:47），BPM **`98.70`**，`firstBeatSec=0.2839s`，`intro (00:00–00:05)` 严格 **0 音符**。

| 难度 / 时长 | 总音符 | Tap | Hold | Slide (折线) | Flick (重斩) | 双押 (Chord) | 均 NPS | 峰值 2s NPS |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `simple / short` | 221 | 215 | 6 | 0 | 0 | 0 | 2.46 | 3.50 |
| `simple / full` | 496 | 479 | 17 | 0 | 0 | 0 | 2.23 | 3.50 |
| `hard / short` | **764** | 712 | 0 | **22** | **30** | **106** | **8.49** | **15.00** |
| `hard / full` | **1,680** | 1,589 | 0 | **42** | **49** | **195** | **7.56** | **15.00** |

- **段落密度明细（短版 / 完整版）**：

| 段落 | 时间范围 | `simple/short` | `hard/short` | `hard/full` |
|---|---|---:|---:|---:|
| `intro` | 00:00–00:05 | 0 (0.00 NPS) | 0 (0.00 NPS) | 0 (0.00 NPS) |
| `brass` (铜管爆发) | 00:05–00:24 | 42 (2.21 NPS) | **194 (10.21 NPS)** | **194 (10.21 NPS)** |
| `chorus1` (副歌 1) | 00:24–00:44 | 59 (2.95 NPS) | **207 (10.35 NPS)** | **207 (10.35 NPS)** |
| `verse` (主歌过渡) | 00:44–01:03 | 32 (1.68 NPS) | 97 (5.11 NPS) | 97 (5.11 NPS) |
| `prechorus` (预副歌) | 01:03–01:15 | 38 (3.17 NPS) | 87 (7.25 NPS) | 87 (7.25 NPS) |
| `chorus2` (副歌 2) | 01:15–01:35 | 50 (2.50 NPS) | **179 (8.95 NPS)** | **193 (9.65 NPS)** |
| `full_ext` (完整后段) | 01:35–03:47 | — | — | 902 (6.82 NPS) |

### 4. 原创高可读视觉与排版升级（`line-kit.js` / `run.css`）
- 深黑半透明透视梯形底板（压低噪点反光格纹，清晰青白分轨线与左右霓虹护边）。
- 三类原创雨夜赛博武士音符（冷青光刃胶囊、电光紫→霓虹粉折线光束带、琥珀/赤红斜向居合 Flick、水平亮白双押连线）。
- 判定文字贴合判定线中心正上方，大号弹性连击移至**赛道右侧外缘**（桌面）或右上安全区（竖屏），彻底清空中央音符流。
- 下落速度范围扩展为 **`1.0x–2.5x`**，默认 **`1.6x`**。

### 5. 验证结果（已实测 vs 未实测）
- **已实测通过**：
  - `npm.cmd run build`：`275ms`，产出 `dist/index.html` 与 `dist/penguin-preview.html`。
  - `node check-classic.mjs`：`B (2/7)` & `S (7/7)` 零回归。
  - `node verify-rig.mjs`：`error=0.003605m`、`minDet=1.0`、`373` 帧、`errors=[]` 零回归。
  - `npm.cmd test`：`CHECK_OK`（默认 `1.6x`、`1.0x–2.5x` 边界、打击音开关、`Esc` 暂停+`3-2-1` 倒数、`R` 重开、`Space` Flick、手机多指 `pointerId` 并发+跨轨拖动+上划 Flick、`localStorage` 最高分、零 console/pageerror）。
  - `node qa/inspect.mjs --manifest artifacts/evidence.json --url http://127.0.0.1:5188/?inspect=1`：**12/12 PASS**，全部 `budget=ok`。
  - `npm.cmd run verify:visual`：`Evidence check passed: 22 artifact(s) confirmed.`
  - 截图目视：`artifacts/shinjuku-06/shots/01-home-desktop.png`、`02-hard-burst-desktop.png`、`03-flick-impact-desktop.png`、`04-hard-burst-mobile.png`。
- **未实测项**：
  - 本轮未做 Blender 凑企鹅四视图返修（已按用户指示留给 Codex 处理）。
  - 真机实体手机/平板电容屏高密度四指并发与发热降频曲线实测。
  - 蓝牙耳机无线音频延迟听感与完整版 3:47 高难全程人工通关。


---

## 十四、`shinjuku-07`：BanG Dream! 式透视流速 + 《AIZO》真实 BPM (`197.40`) + 严格最多双押 + 零遮挡机位与强制核验

### 1. 五项精准修复内容
1. **重做《BanG Dream!》式细粒度流速（`1.0–12.0`）与透视缓动曲线（`score.js` / `track.js` / `line-kit.js`）**：
   - `noteSpeed` 改为 **`1.0–12.0`**（默认 **`9.0`**，UI 步进 `0.5`，存入 `localStorage` 并支持 `?speed=`）；纯视觉缩短 `approachTime`（`ms`），**绝不改变歌曲快慢、BPM、音符判定时间戳和判定窗**。
   - 替换线性 Z 轴位移为**屏幕投影均匀的反深度透视缓动曲线 `zFromRemSec(remSec, approachSec, camZ)`**（84% 严格屏幕投影等速 + 16% 自然景深立体感，远端音符不再挤在 `新宿線` 下方成一团，近处不突刺）；Hold/Slide 紫粉折线光束按 6 微段采样严格贴合同一曲线。
   - 适度压暗深黑半透明赛道底板（`vec3(0.008, 0.013, 0.030)`，透明度 `mix(0.93, 0.80, fog)`），不改动任何场景美术与看板字样。
2. **修正《AIZO》半拍误判（`98.70` → `197.40 BPM`）并清洗踩点（`scripts/analyze_aizo.py`）**：
   - `tempogram` 主峰核查：`198.77 BPM`（强度 `0.8522`）> 半拍 `99.38 BPM`（强度 `0.8144`），`beat_track(start=140/180/196)` 均收敛至 `198.77 BPM`。
   - 细搜锁定真实主节奏 **`197.40 BPM`**（`beatSec=0.303951s`、`firstBeatSec=0.2886s`）。
   - 提升重音/RMS 门限过滤人声气口与弱混响杂音，严格量化至真实 4/8/16 分节拍网格。
3. **硬限制最多双押（Strict Max 2-Key Chord）**：
   - 后处理清洗器 `sanitize_chart()` 在 `±30ms` 并发容差窗内计入活跃 Hold/Slide，强制写死 `maxSimultaneousNotes <= 2`、零同轨重叠、零负时长/非法节点。
4. **修掉企鹅遮挡 `F / J` 轨道视线（`runner.js`）**：
   - 抬高追尾机位至 `y = 4.55`（竖屏 `4.85`）、`z = 6.65`（竖屏 `8.6`），`lookAt(railX*0.06, 0.25, -6.2)`；凑企鹅前移至判定线下方前景 `z = +1.58` 并缩至 `0.58`，`D / F / J / K` 四个判定圈及上方整条赛道视野 100% 干净零遮挡。

### 2. Note Speed → `approachTime (ms)` 对照表

| Speed | 1.0 | 3.0 | 5.0 | 6.0 | 7.0 | 8.0 | **9.0 (默认)** | 10.0 | 10.5 | 11.0 | 12.0 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `approachTime` | 2050ms | 1750ms | 1450ms | **1300ms** | 1150ms | 1000ms | **850ms** | **700ms** | 625ms | 550ms | 400ms |

### 3. 谱面硬性断言报告（`node scripts/verify_chart.mjs`）
- 修正后真实 BPM：**`197.40 BPM`**（`intro 00:00–00:05` 严格 **0 音符**）
- 全部 4 份谱面：`CHART_ASSERT_OK`

| 难度 / 时长 | 总音符 | Tap | Hold | Slide | Flick | 双押 | 均 NPS | 峰值 2s NPS | `maxSimultaneous` | 同轨重叠 | 非法时长 | 清洗丢弃数 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| `simple / short` | 217 | 210 | 7 | 0 | 0 | 0 | 2.41 | 3.50 | **1** | **0** | **0** | 0 |
| `simple / full` | 472 | 455 | 17 | 0 | 0 | 0 | 2.12 | 3.50 | **1** | **0** | **0** | 0 |
| `hard / short` | 647 | 595 | 0 | 22 | 30 | 163 | **7.19** | **13.00** | **2** | **0** | **0** | 0 |
| `hard / full` | 1,463 | 1,362 | 0 | 38 | 63 | 302 | **6.58** | **14.00** | **2** | **0** | **0** | 0 |

### 4. 真实 `AudioContext` 自动精准打击同步自检（`node scripts/verify_sync.mjs`）
- `offsetMs = 0`，`usedTimestamp = true`，`outputLatencyMs = 40`，`baseLatencyMs = 10`
- 采样 28 音符：**`minMs = -1ms`**、**`maxMs = 6ms`**、**`medianMs = 3ms`**、**`meanMs = 2.32ms`**、**`p95AbsMs = 5ms`**、**`perfectRate = 100%`**（`SYNC_OK`）

### 5. 双流速对比与实机截图证据
- Speed `6.0`（`1300ms`）：`artifacts/shinjuku-07/shots/01-speed-6.0.png`
- Speed `10.0`（`700ms`）：`artifacts/shinjuku-07/shots/02-speed-10.0.png`
- 高难爆发段（Speed `9.0` / `850ms`，D/F/J/K 无遮挡）：`artifacts/shinjuku-07/shots/03-hard-burst-clean.png`
- 手机 `390×844` 高难爆发段：`artifacts/shinjuku-07/shots/04-hard-burst-mobile.png`

### 6. 验证状态（已实测 vs 未实测）
- **已实测通过**：`npm.cmd run build`（`396ms`）、`verify_chart.mjs`（`CHART_ASSERT_OK`）、`verify_sync.mjs`（`SYNC_OK`, `median=3ms`）、`check-classic.mjs`（`B 2/7`, `S 7/7` 零回归）、`verify-rig.mjs`（`error=0.003605m` 零回归）、`npm.cmd test`（`CHECK_OK`）、`qa/inspect.mjs`（12/12 PASS，桌面全 `budget=ok`）、`npm.cmd run verify:visual`（18 artifact(s) confirmed）。
- **已知观察 / 未实测项**：
  - 抬高机位后手机端 `inspect:canvas` 统计 `calls: 204 > 150`（因远景更多 `street` 街景块进入反射与视锥，桌面端仍 `budget=ok`）。
  - 真机实体触屏四指并发与蓝牙耳机端到端延迟听感未实测（已提供 `±150ms` 校准与 `1.0–12.0` 流速）。

## 2026-12-27 凑企鹅模型复核
- 仅更新企鹅资产。Blender 5.3 运行 penguin/build_penguin.py，读取 penguin/ref/turnaround.png，生成 penguin/minato_penguin.blend 与 public/characters/minato-penguin.glb。REF 集合含三面正交图。头部采用面部特写投影、分层短发和独立珍珠，按最后反馈略抬刘海、舒展五官，腹部改用 1024² 抗锯齿 UV 图。
- 最后微调前后 576 个躯干顶点、骨骼与挂点、两段动画数据一致。Root → Body → Head / Wing_L / Wing_R / Foot_L / Foot_R。idle 2 秒、waddle 0.8 秒，42 条通道首尾闭合。12,404 三角面，回导高 1.7798 m，两张内嵌图，validate 零警告零失败。
- penguin/review/final/ 下有 overlay_front、overlay_side、overlay_back 叠图和预览页截图。正交轮廓 IoU 依次 0.908、0.891、0.896。正面五官与整体比例已目检，侧背轮廓略低于 0.90，发尾、脚掌及翼尖局部仍有偏差。按用户确认保留体型。未改游戏、谱面或预览页。

## 2026-12-27 主游戏接手与验收（shinjuku-08）

### 基线与边界
- 工作区及 neon-rain 均无 Git 元数据，git status 和 git diff 无法提供历史或干净基线。依据原交接、现有脚本、旧谱、运行截图核对。接手时已有企鹅加载、197.40 BPM、双押清洗、纯分数结算与流速表。保留已通过的内容，未提交或部署。
- 定稿角色 public/characters/minato-penguin.glb 未重建，dist 副本 SHA256 与源一致，FCFFA851E721DC998CE23D7E8192D1B85CD7791A0598819B664BA4274F0B6EA2。前文 12,404 三角面对应较早模型，定稿版本 28,844。默认只挂企鹅和原太刀，跳过旧武士的动作节点、鬼面和飘带，握柄对准 SOCKET_Katana。/?classic=1 仍使用旧武士七波战斗，/?classic=1&vrm=1 为 VRM 自检。雪地只在 /penguin-preview.html。
- 保留雨夜新宿、湿地反射和霓虹招牌。调高横跨视线的电缆、补角色冷色天光和轮廓光。按横竖屏调整前景站位、跳跃和追尾机位。开场 2.70 秒完成切镜，在最慢流速首音前就位。战斗气泡移至上方，保留 D/F/J/K 四轨与纯算分结算。

### 谱面与手感
- tools/make_chart.py 使用 FFmpeg 解码项目内 public/audio/aizo.mp3，复用 scripts/analyze_aizo.py 的节奏分析和谱面生成。py -3.12 -B tools/make_chart.py 自动检测，实测 197.40 BPM，首拍 0.2886 秒。beatSec 按 60 / BPM 全精度计算。旧半速 98.7 未进入计时。旧合并谱保留为历史对照，默认生成的 4 份音符列表与之逐条一致。
- py -3.12 -B tools/make_chart.py --bpm 197.4 --offset 0.2886 可指定参数。offset 单位秒，表示绝对第零拍位置，与游戏内毫秒延迟校准独立。实测覆盖 --bpm 200 --offset 0.125 --out artifacts/shinjuku-08/override，不覆盖正式谱。依赖见 README.md。
- 正式入口 public/audio/charts/manifest.json 及 easy.json、hard.json。easy 映射原 simple，沿用成绩键。short/full 分别为 217/472 和 647/1463 个音符。前 5 秒无音符，同轨重叠、非法时长均为零。生成和加载都检查同时押键，含持续长条和滑条，easy 峰值 1，hard 峰值 2。加载错误会阻止开局，避免静默使用错误练习谱。
- approach.js 按当前视图矩阵的齐次深度做反投影，去掉旧 16% 缓动和额外 2% 提前显示。变速只改 approachTime，不改音频速率、BPM、判定窗或判定时刻。6.0 / 9.0 / 10.0 各为 1300 / 850 / 700 ms。node scripts/verify_chart.mjs 验证两种机位、四轨、五档流速、840 个投影样本及超双押拒绝逻辑通过。

### 实测与证据
- 本轮目录 artifacts/shinjuku-08/。npm.cmd run build 成功。生产预览 5188 运行 npm.cmd test 通过桌面和触屏模拟、暂停恢复、重开、存档与结果页。node scripts/verify_sync.mjs 改为直接读取按键后的判定快照，28 个真实 AudioContext 自动输入全部 Perfect，误差 0 至 6 ms，中位 2 ms，平均 2.29 ms，绝对误差 P95 为 5 ms。不是人手或外放声学延迟测量。
- node scripts/verify_visibility.mjs 实际开始游戏，验证 idle 到 waddle、两端各 7 张连续帧、四个指定状态各 14 次采样。角色和太刀网格最上缘与 F/J 判定环近缘最小间距，1280×760 为 21.53 CSS px，390×844 为 17.44 CSS px。记录见 motion/results.json。node scripts/capture_game.mjs 产出 shots/ 下的首页、6.0 和 10.0 对照与双端高难爆发截图。
- npm.cmd run inspect:canvas 初次因默认 URL 缺少 ?inspect=1 超时，旧失败日志归档到 initial-inspect/。已修正 package.json 的测试 URL，正式界面仍关闭测试钩子。重跑 canvas/ 中 12/12 PASS，页面和控制台错误均为 0。战斗场景桌面 101–106 次绘制，手机模拟 101–108 次，10 个有预算数据的场景均通过。npm.cmd run verify:visual 确认 24 项文件。5173 开发版 node check-classic.mjs 为 B 2/7、S 7/7，node verify-rig.mjs 握点误差 0.003606 m。
- 未测实体手机多指、蓝牙耳机链路和全曲真人通关。Vite 提示 GLTFLoader 共享块压缩前约 656 kB，尚未进一步拆包。没有更改定稿造型。

## 2026-12-27 新宿读谱、打击音效与副歌联动（shinjuku-09）

### 变更
- 定稿 minato-penguin.glb 及 dist 副本 SHA256 均为 FCFFA851E721DC998CE23D7E8192D1B85CD7791A0598819B664BA4274F0B6EA2。未改模型，保留雨夜新宿、四轨纯算分、无血条和经典入口。
- track.js 不再创建跨街门架及新宿線、夜間急行牌。world.js 将近远景电缆转向外墙，侧面灯箱及文字光晕一起外移抬高。开发版检查 AlleySolid/AlleyLight/HorizonSolid/HorizonLight，离地 0.25 m 以上无三角形进入中央 |x|<2 m 区域。此处理依赖当前 rain.glb 的楼体与线缆坐标，更换场景模型须重新检查。
- approach.js 保留齐次深度反投影，并统一过线后短延伸的速度。移除换轨、跳跃、命中对游戏镜头的偏移、滚转和 FOV 冲击。街景在观察空间独立做最大 0.9% 的光学缩放，轨道、企鹅和判定区保持固定投影。远处音符不再吃距离雾。197.40 BPM，游戏时钟、判定窗和流速表未改，6/9/10 仍为 1300/850/700 ms。
- hit-bank.js 用 Web Audio 在设备采样率下预合成短音，包含刀锋瞬态、低频击打、重音、上行风声、金属泛音、长条半拍脉冲、尾判收音和低沉失误声。按键命中不再叠加空按声。取消逐次命中的歌曲压低，音效独立软限幅，主输出留余量，保留打击音开关。
- tools/make_chart.py 将 sections 与 energy1Hz 写入 manifest。副歌以及完整谱后半高能片段驱动楼体灯牌、湿路反光、远近雨速和企鹅步频，连击节点强化挥刀。blade-trail.js 复用 16 组刀尖轨迹采样，最多一次绘制。命中闪光和碎片按轨独立计时，移除横扫读谱区的大弧光。系统减少动态偏好下关闭街景呼吸与拖尾。

### 验收（相对目录 artifacts/shinjuku-09/）
- npm.cmd run build、npm.cmd test、node check-classic.mjs 通过。经典 B 2/7、S 7/7。Vite 仍提示 GLTFLoader 共享块压缩前 656.03 kB。
- node scripts/verify_chart.mjs 检查 920 个双端屏幕投影样本，含过线段。双难度长短谱最大并发 2，同轨重叠、非法时长、前五秒音符均为 0。node scripts/verify_sync.mjs 的 28 次自动击键全部 Perfect，误差中位 2 ms，绝对误差 P95 4 ms。
- node scripts/verify_visibility.mjs 对照双端五个状态，企鹅及刀身距离中间判定环最小净距 19.41 / 17.44 CSS px。node scripts/verify_chorus.mjs 使用 Edge 1440×900 生产版，真实播放音频、按谱自动按键，连续采样 4,476 帧，出生与落点投影漂移 0 px，峰值 109 次绘制。第一段副歌实机图 shots/live-101.4.png，另见 live.json。照片采集运行含截图开销。
- node scripts/verify_hit_bank.mjs 通过 48 kHz 离线音色、尾端、重音强度与 16 声部压力检查，音效峰值 0.215。node scripts/verify_mix.mjs 对本地歌曲 24–44 秒、雨声和 191 次高难命中做立体声离线混音，峰值 0.503，0 削波样本。仅输出指标，未输出音频副本。仍需不同耳机与外放主观听感验证。
- node scripts/capture_game.mjs、npm.cmd run inspect:canvas、npm.cmd run verify:visual 通过，含双端副歌共 14/14 个场景，0 页面与控制台错误。副歌桌面 109、手机模拟 110 次绘制。node scripts/profile_burst.mjs --out artifacts/shinjuku-09/profile.json 在 RTX 5060 Laptop 上压力采样峰值 110 / 111 次，低于 150。固定爆发状态采样出现个别长帧，最长 163.8 / 121.1 ms，不能据此保证所有设备无掉帧。
- 启动时在开放开始按钮前预热判定环闪光、粒子与刀光并立即清屏。node scripts/verify_chorus.mjs --timing 在生产版 Edge 独立连续播放，不截图，结果见 timing.json 和 live-timing.json。301 次自动判定全 Perfect，投影漂移 0 px，峰值 111 次绘制。24–44 秒共 3,300 帧，帧间隔 P95 6.2 ms、最长 6.9 ms。5–24 秒共 3,116 帧，P95 6.2 ms，仍有一帧于 5.36 秒达到 121.2 ms。此前未预热时观察到 248 ms 单帧，单次对比不足以判定根因。
- 待办为定位首次双押附近偶发长帧，实体手机 GPU、蓝牙延迟和不同输出设备的听感复核。以上手机数据来自桌面浏览器模拟视口。

## 2026-12-27 鼓点、读谱设置与独立混音（shinjuku-10）

- 沿用定稿企鹅（SHA256 仍为 FCFFA851E721DC998CE23D7E8192D1B85CD7791A0598819B664BA4274F0B6EA2）、新宿雨巷、纯算分。没有 Git 基线。上一版谱面留在 artifacts/shinjuku-10/before。
- py -3.12 tools/make_chart.py 读取本地音源。scripts/analyze_aizo.py 与 accents.py 以约 4 ms 步长提取低频鼓点、军鼓主体和高频同时起音、中频旋律能量。中频是混音中的人声与铜管重音近似，未做人声分轨。按局部八分音符相位校准，gridAt 保留量化拍位，at 为实际判定拍位。显式 --offset 仍用秒指定固定网格原点。BPM 197.40 不变。
- Easy 只用主拍且需鼓点支持，短/全 219/567 个，含直长条，最高单押。Hard 只在有重音支持时加入双押、Flick 和长条，保留 Slide，短/全 496/1248 个，最高双押。不同起始时刻至少相隔 113 ms。scripts/verify_accents.py 用独立频谱通量检测整曲，双押算一次。到最近明显起音的中位距离 Easy 35.35 → 9.58 ms，Hard 35.59 → 7.87 ms。30 ms 内占比各为 73.4% 和 81.6%。这仅衡量起音接近程度，不能等同真人踩点感。
- 标题与暂停的游戏设置共用 tuning.js / tuning.css。score.js 保存分难度流速，默认简单 9.0（850 ms）、高难 10.0（700 ms），面板步长 0.1，标题快捷键步长 0.5。approach.js / track.js 按投影长度 55%–100% 定出生点，默认视觉匀速，另可选世界 Z 匀速。Offset ±150 ms，正值延后，暂停时可改当前局。audio.js 歌曲和打击音效分设增益，默认 65% 和 95%，40 ms 平滑过渡。保留总静音和打击音开关。设置使用原 localStorage 键。
- 验收目录 artifacts/shinjuku-10。npm.cmd run build、npm.cmd test、node scripts/verify_chart.mjs（2760 个线性投影样本及自然曲线中点）、node scripts/verify_tuning.mjs、node scripts/verify_mix.mjs 均通过。副歌 20 秒离线混音 141 次命中，峰值 0.359，0 削波。node scripts/verify_sync.mjs 首轮 27/28 Perfect，出现一次异常长延迟，见 first-sync.log。增加输入迟到记录后独立复测 28/28 Perfect，中位 2 ms，绝对误差 P95 5 ms，无超过 30 ms 的迟到输入。仍需留意偶发长帧。
- node scripts/capture_game.mjs、npm.cmd run inspect:canvas、npm.cmd run verify:visual 通过。14/14 场景，29 项证据。设置图 shots/desktop.png 和 shots/mobile.png。手机为模拟视口，实际外放、蓝牙延迟、真人难度与混音听感待复核。构建仍有 GLTFLoader 大块提示。
- Antigravity 只读复核 rain-panel-qa-1227 未发现明确功能阻断。未覆盖独立静音录音和 40 ms 渐变波形、切回高难后的数值回显断言、恢复默认后的再次刷新及真机。此前另一项音频简报调用失败，未重试。

## 2026-12-27 SHORT、FEVER 与命中开销（shinjuku-11）

- runner.js、run.css、score.js、check.mjs 移除时长选择，仅显示 SHORT · 1:35。历史 full 设置读取时归一为 short，只保留短谱在内存中。旧 JSON 完整段、历史成绩、FULL COMBO 徽章和全屏按钮保留。未改谱面文件、音频、判定、企鹅 GLB 或无血条纯算分规则。
- 命中时复用按键与连击动画，去除命中路径的 offsetWidth 同步布局。双押的 HUD 和连击更新合并到同一渲染帧，判定和声音仍按每次输入即时处理。track.js 把四个固定判定环合并为单次绘制，按顶点 RGBA 保留各轨独立反馈。
- FEVER 沿两侧护栏加入随拍前移、按左右手命中抬升的立体光棱，与击打碎片共用一个实例批次（上限 68/72）。world.js 湿路边缘加入流动反光，灯牌和雨速联动增强。中央不加遮罩，镜头与判定投影沿用原设定。系统减少动态偏好下关闭新增副歌联动。
- 本轮仅 npm.cmd run build 和 node scripts/smoke_fever.mjs。构建成功，仍有共享块体积提示。Edge 1120×700 生产包模拟旧 FULL 存档进入 SHORT，普通段和首副歌各 12 帧，绘制峰值 99 / 106，判定点投影一致，减少动态分支通过，0 页面或控制台错误。见 artifacts/shinjuku-11/{build.log,smoke.log,fever.png}。截图是定位到谱面状态的检查帧，非连续实玩。
- 留给反重力：冷启动实打首个双押，记录长帧与输入延迟，确认残余着色器、音频和 GPU 开销。连续跑两段副歌，测低端手机帧耗时、温升、不同视距下边缘光棱与音符的间隔，以及左右手触控。短采样不能证明首押卡顿已消失或全曲帧率稳定。本轮未跑长测和完整视觉套件。


## 2026-12-27 反重力验收与冷启动首双押优化（shinjuku-12）

### 1. 首次双押冷启动卡顿根因与修复前后对比
- **根因定位**（全新 Edge 独立进程 CDP Tracing + 二分实验实锤）：
  - 主因（首次 `191–209 ms`，后续第 3/4 击仍触发 `19.4 / 19.4 / 32.2 ms`）：`runner.js` 中 `hitFlashes` 使用 WAAPI 动态插值 `inset box-shadow`（48/50 px 模糊半径），Skia 在 GPU 线程 `RendererRasterWorker → RasterDecoderImpl::DoEndRasterCHROMIUM::Flush` 同步编译并反复重绘可变半径高斯模糊阴影。
  - 次因（`24–48 ms`）：`warmHitEffects()` 传入空音符数组、`fever=0` 且未开启 `tiles[1..2]`，导致 `tap/chord/flick/slide/ribbon/instanceColor/approachRings/FEVER` 批次延迟到 `4.8–5.7 s` 才首次上传。
- **修复内容**：
  - `run.css` / `runner.js`：移除 WAAPI 动态 `boxShadow` 与 `backgroundColor` 动画，改为纯 GPU 合成层 `.lfx.hit` / `.lfx.bad`（仅动画 `opacity`）与 `transform` 抖动。
  - `runner.js`：`warmHitEffects()` 补全双押 `tap`+`tutorial`、`flick`、`slide`（含 `holding` 与 `instanceColor`）、`scroll(25, 1, true, 1, 0)` 及 `fever=1` 预热；新增 `warmCombatDom()`（`opacity: 0.01` + 3 帧 `rAF`）预热战斗 DOM 层、文字阴影、Canvas2D 与三个 WAAPI 时间线。
- **冷启动实打 `hard/short` 前 12 秒对比**（全新 Edge 进程，28/28 ALL PERFECT，0 错误，证据 `artifacts/shinjuku-12/cold-start-after.json`）：
  - **桌面 `1280×760`**：修复前 `5.34–5.39 s` 稳定复现 **`163.5–199.9 ms`**（及 `4.85s: 24ms`、`5.15s: 36ms`、`5.56s: 42–48ms`）→ 修复后 **`4.5–12.0 s` 彻底零 `>20 ms` 尖峰**，全段 `p95=6.3 ms`、`p99=6.5 ms`、`maxDt=30.3 ms`（位于 `0.949 s` 前奏）。
  - **手机 `390×844`（多指触控）**：修复前 `4.81 s: 36.3–42.4 ms`、`5.17 s: 48.6 ms` → 修复后 **`4.5–9.7 s` 零 `>20 ms` 尖峰**，`p95=6.2 ms`、`p99=6.4 ms`（`9.746 s` 出现 1 次非首双押处 `84.8 ms` 偶发尖峰，待真机/复测继续观察）。

### 2. 连续两段副歌与低端 CPU 压测（实测通过）
- **手机 `390×844`（DPR=1.35，多指触控）完整 95 s `hard/short` 实玩**：496/496 ALL PERFECT，Max Combo 613，投影漂移 `0 px`，`errors: []`：
  - `chorus1`（24–44 s，3,300 帧）：`avg=6.06 ms` / `p95=6.3 ms` / `p99=6.5 ms` / `max=7.0 ms` / `>16.7ms=0` / `peakCalls=107` / `peakFever=0.974`。
  - `chorus2`（75–95 s，3,268 帧）：`avg=6.06 ms` / `p95=6.3 ms` / `p99=6.5 ms` / `max=6.8 ms` / `>16.7ms=0` / `peakCalls=105` / `peakFever=0.977`。
  - JS 堆 `14.96 → 21.63 → 15.58 → 18.31 MB`，无内存泄漏。
- **手机 `4× CPU` 节流副歌爆发压测**（659 帧）：`avg=6.38 ms` / `p50=6.1 ms` / `p95=6.3 ms` / `p99=12.2 ms` / `max=18.2 ms` / `>33.3ms=0` / `calls=104` / `fever=0.929`。

### 3. 手机端 FEVER 遮挡核验与顺手修复
- **3D/2D 投影净距与三视距实拍**：FEVER 立体光棱严格留在护栏外侧，`clippedEdge=0/32`，零遮挡音符与判定线。
  - 2D 屏幕全顶点最小净距：桌面 `1280×760` **`6.42 px`**、手机 `390×844` **`5.41 px`**、手机 `360×780` **`5.00 px`**。
  - 同 Z 轴（`distance=100% / 75% / 55%`）：手机 `390×844` 最小净距分别为 **`6.41 / 9.77 / 12.47 px`**；企鹅距中间判定环 **`20.2–22.6 px`**。
- **顺手修复**：
  - `run.css`：`#lanes button i` 补充 `box-shadow: none` 与 `z-index: 1`，消除 `style.css` 全局 `i` 红色重影泄漏到四键底条的视觉瑕疵。
  - `track.js`：FEVER 侧棱增加 `laneFeedback?.[bank*2]?.hit || 0` 空安全保护。
  - `scripts/smoke_fever.mjs`：在读取 `window.__THREE_GAME_DIAGNOSTICS__.lengthMode` 前等待首帧诊断对象就绪（避免 `warmCombatDom()` 多等 3 帧引起的脚本竞态）。
- **截图证据**：`artifacts/shinjuku-12/desktop-fever.png`、`mobile-fever-dist100.png`、`mobile-fever-dist75.png`、`mobile-fever-dist55.png`（已逐张目视确认无红影、无遮挡、无预热残影）。

### 4. 构建、边界核对与未实测项
- **边界确认**：`public/characters/minato-penguin.glb` 与 `dist/characters/minato-penguin.glb` SHA256 均为 `FCFFA851E721DC998CE23D7E8192D1B85CD7791A0598819B664BA4274F0B6EA2`（未改动模型）；雨夜新宿基调、谱面文件与无血条纯算分规则均未改。
- **已实测通过命令**：
  - `npm.cmd run build`（240 ms，零报错，仍有 GLTFLoader 共享块体积提示）
  - `node scripts/smoke_fever.mjs`：`SHORT_FEVER_OK`（`base=99`, `chorus=106`, `fever=0.911`, `errors=[]`）
  - `node check.mjs`：`CHECK_OK`（桌面/触控双端 `1,000,000 SSS`、零错误）
  - `node scripts/verify_sync.mjs`：`SYNC_OK`（28/28 Perfect、`median=2 ms`、`mean=2.29 ms`、`p95Abs=5 ms`、`lateInputs=[]`）
  - `node scripts/verify_visibility.mjs`：桌面五状态最小 `13.03 px`、手机五状态最小 `16.22 px`
- **未实测项**：实体手机/平板真机 GPU 表现与长时间温升降频曲线、电容屏多指边缘返回手势冲突、蓝牙耳机无线音频延迟听感。

## 2026-12-27 分轨短谱（shinjuku-13）
- 从项目 public/audio/aizo.mp3 开头取 100 秒（95 秒短版及 5 秒尾余量），本机 Demucs 4.0.1 的 htdemucs 模型做实际分离。tools/separate_stems.py 保存 drums、vocals、other（含 bass）及原音频 SHA256 到 artifacts/demucs-short，不进 public 或运行时。未动企鹅、场景、音频、游戏逻辑或上轮预热。仅替换短谱，full 数组与 artifacts/shinjuku-13/before 逐项相同。
- 重生成用 py -3.12 tools/make_chart.py，命中缓存无需 Torch。若原曲变化或缓存丢失，在 neon-rain 下先用 $env:TORCH_HOME=(Resolve-Path 'artifacts/shinjuku-13/torch').Path，再运行 & 'artifacts/shinjuku-13/env/Scripts/python.exe' tools/make_chart.py。该本地环境使用 Python 3.12、系统分析依赖、torch/torchaudio 2.7.1 CPU 与 Demucs，模型已缓存。仍支持 --bpm / --offset，显式偏移使用固定网格。
- scripts/analyze_aizo.py 保留 197.4 BPM 和原段落。scripts/stem_chart.py 从鼓轨校准局部拍位和双押，人声频谱通量与能量上升估算咬字，YIN 音高与整句路径优化分配升右降左楼梯，遇占手和边界优先可玩性。持续元音做 Hold，少数明显滑音用 Slide，句尾气口与强爆发做 Hard Flick。other 仅辅助伴奏重音。Easy 保留主拍单押与直长条。
- Easy 248（235 Tap、13 Hold），Hard 526（441 Tap、27 Hold、2 Slide、56 Flick，含 74 组双押）。scripts/verify_stems.py 复核双押距检测鼓峰均小于 35 ms，长条均有人声支撑。5.15 至 93.75 秒检测峰前后 30 ms 有落点的比例，Easy 鼓 49.8% → 82.1%、人声 20.7% → 32.0%，Hard 鼓 63.3% → 97.4%、人声 52.5% → 74.9%。这是同一分轨算法的自动指标，不能替代听感验收。
- npm.cmd run build、node scripts/verify_chart.mjs、py -3.12 scripts/verify_stems.py、node scripts/verify_sync.mjs 通过。Easy 前 28 次自动击键 Perfect 100%，中位 2 ms，绝对 P95 4 ms。记录在 artifacts/shinjuku-13。待真人实玩两段副歌，重点听和声串音、咬字与句尾 Flick、Hard 双押接跨轨的手感。未跑整套视觉检查。

## 2026-12-27 短谱鼓点与乐句交替（shinjuku-14）
- 复用本机 Demucs 三轨。scripts/stem_chart.py 增加约 4 ms 多频段鼓起音检测，结合低频、鼓身和高频区分底鼓与军鼓。检查咬字后的元音持续、音量和换气，以四拍滑窗决定鼓或人声领奏。鼓点密集时保留主拍，有明显咬字的反拍才接人声。接近同一鼓点的人声重音合并，鼓点微调上限 16 ms。按时间间隔和重音权重选整串落点，减少碎音挤压。主歌以人声为主，预副歌、两段副歌以鼓为主。底鼓偏外轨、军鼓偏内轨，人声沿用整句音高走位。
- py -3.12 tools/make_chart.py 更新 Easy/Hard 短谱和 manifest；旧 full 数组一致，197.4 BPM、原音频、Offset、判定窗、模型与场景未改。Easy 252（240 Tap、12 Hold），Hard 502（426 Tap、51 Flick、24 Hold、1 Slide，含 72 组鼓双押）。Hard 相邻不同起始时刻间隔低于 135 ms 从 46 处降至 20 处。
- scripts/verify_stems.py 对照 artifacts/shinjuku-14/before，5.15–93.75 秒分轨起音前后 30 ms 有落点的比例。Easy 鼓 82.1% → 84.7%，人声 32.0% → 36.2%。Hard 鼓 97.4% → 97.8%，人声 74.9% → 75.7%。仅统计归一化强度至少 1.0 的强人声，Hard 95.8% → 98.3%。测量基于脚本检测，未做真人听感确认。
- node scripts/verify_chart.mjs、py -3.12 scripts/verify_stems.py、npm.cmd run build、node scripts/verify_sync.mjs 通过。最大并发 2，无重叠和非法时长。Easy 前 28 次自动击键全 Perfect，误差中位 2 ms、绝对 P95 5 ms。构建仍有共享块体积提示。日志在 artifacts/shinjuku-14。真人复核建议集中于 44–63 秒主歌音高走位、75 秒后副歌反拍与双押衔接。

## 2026-12-27 输入响应、上箭头与跳劈（shinjuku-15）

- runner.js 对键盘、Space 和指针事件按 event.timeStamp 扣除 0–120 ms 内的主线程排队时间，不重复扣 AudioContext 输出延迟。按同轨最近的有效音符判定，音效调度前移。原有 Offset、判定窗、音源和谱面未改。
- 取消命中后 8–32 ms 起手冻结，首帧即挥刀，横向跟随改为按时间的指数响应。run.css 移除键区缩放与背景过渡，保留预合成闪光。Edge 960×680 的键区隔离实验中，关闭变换和过渡后未再出现首击 GPU 栅格化长帧。scripts/verify_response.mjs 单轮前后对照，首击到刀动作相位 0.2 为 153 → 23 ms，另外三次 78 → 23–25 ms。刻意延迟分发 41/43 ms 的键盘和触屏测试按原事件时间判定，误差均约 0 ms。数值不等同真机触屏到显示或耳机出声延迟。
- track.js 的 Flick 改为红色落点和朝上的亮黄箭头，Hard 标题加操作说明。触屏按下不提前判箭头，同轨上滑 16 CSS px 触发，松手补检，另一指不抢判定。跨轨边界加 5 px 防抖，取消指针捕获、暂停和重开清理按下态。桌面保留 Space 和对应轨按键。跳劈为现有角色与太刀的运行时位移旋转，约 263 ms，带落地回弹与金色刀光，未编辑 GLB、街景或纯算分规则。
- npm.cmd run build、node check.mjs、node scripts/verify_response.mjs、node scripts/verify_sync.mjs（28/28 Perfect，中位 2 ms，绝对 P95 4 ms）通过。补全 inspect 事件中的 duration 和 nodes 后，node scripts/verify_flick.mjs 验证 Hard 首双押到首箭头，双端前 6 次均 Perfect，箭头仅触发一次，跳劈期间判定环最小净距手机模拟 23.92 px、桌面 36.84 px。见 artifacts/shinjuku-15/ 的 response.log、flick-no-capture.log、mobile-arrow.png 和 mobile-jump.png。跳劈图为定点检查帧。待真机测试蓝牙出声、快速跨轨与短划阈值。


## 2026-12-27 判定收紧、防乱按与局部手写谱面收尾（shinjuku-16）

### 1. Codex 已完成改动核验与接手补齐
- **判定与计分收紧（Codex 完成）**：
  - `score.js`：不对称收紧 `WINDOWS_BY_DIFF`（Simple 早/晚 `PERFECT 42/52`、`GREAT 75/90`、`GOOD 108/128`、`earlyBad 170 ms`；Hard `30/38`、`55/67`、`82/100`、`142 ms`）；新增 `gradeInput()`；新规则排行榜独立存至 `neon_rain_best_v2`（保留旧 `v1`）。
  - `runner.js`：统一单权重计分（`PERFECT 100 / GREAT 70 / GOOD 30 / BAD 0 / MISS 0`），取消连击倍率、`Flick` 额外加成与长按 tick 固定分；`GOOD` 及以下断连；断长按改记一次 `MISS` 并扣回起手分；新增 `48 ms` 防抖 `bounced()` 防连点吞键、空按惩罚 `emptyPress()` 与 `startInputTest()` 测试钩子。
- **局部手写谱面入口（Codex 实现，反重力补齐文档与端到端自测）**：
  - 现有脚本：`tools/chart_segment.py`、`tools/aizo.overrides.json`、`tools/make_chart.py`（支持 `--bars` / `--seconds` 只读查看、`--edit` 写入配置、重跑生成器按区间替换并校验三押/同轨冲突/113ms 间距/重叠区间）。
  - 反重力补齐：[tools/CHART.md](tools/CHART.md)（字段速查、示例与回退流程）、[scripts/verify_overrides.py](scripts/verify_overrides.py)（临时目录隔离测试查看、小节/秒数覆盖、重复生成一致性及 3 类非法配置非零退出且原谱字节不变）。
- **通宵打磨与转谱手册 + 仓库整理（反重力完成）**：
  - 新增 [CODEX_OVERNIGHT_GUIDE.md](CODEX_OVERNIGHT_GUIDE.md)（面向 dots + Codex 的项目红线、上传任意歌曲自动转 4K 谱面 M1/M2 路线图、打磨清单与自测闭环门槛）。
  - 更新 [README.md](README.md) 与新建 [.gitignore](.gitignore)（排除 `artifacts/`、`node_modules/`、`dist/`、`public/characters/A.vrm`、`B.vrm` 及根目录临时截图）。

### 2. 全量生产包回归结果（针对最新 `dist/` @ `127.0.0.1:5188`）
- `npm.cmd run build`：`286 ms`，零报错（仍有 GLTFLoader 共享块体积提示）。
- `public/characters/minato-penguin.glb` 与 `dist/characters/minato-penguin.glb` SHA256 均为 `FCFFA851E721DC998CE23D7E8192D1B85CD7791A0598819B664BA4274F0B6EA2`（未改）。
- `node scripts/verify_chart.mjs`：`CHART_ASSERT_OK`（`simple 252/567`、`hard 502/1248`、`maxSimultaneousNotes=2`、零重叠）。
- `py -3.12 -B scripts/verify_overrides.py`：`OVERRIDES_OK`。
- `py -3.12 -B scripts/verify_stems.py`：0 错误。
- `node check.mjs`：`CHECK_OK`（双端 `1,000,000 SSS`、零错误）。
- `node scripts/verify_judgement.mjs`：`JUDGEMENT_OK`（18 组全过：`perfect/bounce` `1,000,000`、`normal` `985,714 / 965,339`、`good` `300,000` 且 `0` 连、`early/mash` `0`、`random` `65,612 / 106,434`、`allKeys` `238,095 / 232,558`）。
- `node scripts/verify_response.mjs`：通过（人为延迟 `39–43 ms` 的键盘与触控事件误差均 `0 ms`，`swingMs 21–25 ms`）。
- `node scripts/verify_flick.mjs`：通过（双端前 6 次 Perfect、上滑箭头仅触发 1 次、手机最小净距 `24.18 px` / 桌面 `36.03 px`）。
- `node scripts/verify_sync.mjs`：`SYNC_OK`（28/28 Perfect、`median=2 ms`、`mean=2.43 ms`、`p95Abs=5 ms`、`lateInputs=[]`）。
- `node scripts/verify_visibility.mjs`：通过（桌面五状态最小 `31.74 px` / 手机五状态最小 `21.09 px`）。
- `node scripts/smoke_fever.mjs`：`SHORT_FEVER_OK`（`base=98`、`chorus=103`、`fever=0.902`、`errors=[]`）。

### 3. GitHub 仓库与待办 / 未实测项
- **GitHub 公开仓库**：https://github.com/jiuhuweisi-maker/neon-rain（默认分支 `main`，已推送完整源码、测试、指南与资产；已排除 `artifacts/`、`node_modules/`、`dist/`、`public/characters/A.vrm`、`B.vrm` 与临时截图）。
- **主线下一阶段（见 `CODEX_OVERNIGHT_GUIDE.md`）**：实现「上传任意歌曲 → 自动转换为可玩 4K 谱面」（优先 M1 纯浏览器端 Web Worker + 独立排行键 + `scripts/verify_custom_song.mjs`）。
- **未实测项**：实体手机真机 GPU 与长时间温升降频、电容屏多指边缘手势、蓝牙耳机无线音频延迟听感。


## 2026-12-27 判定窗微调（shinjuku-17）
- 严格保留防乱按机制（`48 ms` 防抖 `bounced()`、空按/早判 `BAD`、`GOOD` 及以下断连）与统一单权重计分规则（`100 / 70 / 30 / 0 / 0`、断长按改记 `MISS`、`neon_rain_best_v2`）。
- 按用户指定将 `score.js` 的 `WINDOWS_BY_DIFF` 调整为对称判定窗：
  - `simple`：`PERFECT ±55 ms`、`GREAT ±105 ms`、`GOOD ±140 ms`、`earlyBad 190 ms`、`holdReleaseGraceMs 135 ms`
  - `hard`：`PERFECT ±45 ms`、`GREAT ±85 ms`、`GOOD ±115 ms`、`earlyBad 165 ms`、`holdReleaseGraceMs 110 ms`
- `scripts/verify_judgement.mjs` 改为按 `WINDOWS_BY_DIFF`（及 `flick` 1.15×）动态计算 `early`/`good` 采样点，保留全部原有断言。
- 实测通过（`dist/` @ `127.0.0.1:5188`）：
  - `npm.cmd run build`：`223 ms`，零报错。
  - `node scripts/verify_judgement.mjs`：`JUDGEMENT_OK`（`perfect/normal/bounce` 均为 `1,000,000`；`good` `300,000 / 298,807` 且 `0` 连；`early` `0`；`mash` `1,024 / 2,274`；`random` `81,760 / 141,533`；`allKeys` `238,095 / 112,965`）。
  - `node check.mjs`：`CHECK_OK`；`verify_response.mjs`：通过（误差 `0 ms`）；`verify_flick.mjs`：通过（双端 6/6 Perfect）；`verify_sync.mjs`：`SYNC_OK`（28/28 Perfect、`median=2 ms`、`mean=1.96 ms`）。


## 2026-12-27 全局写谱规范（Lv.28 量化基准）、谱面重调与上滑音效混音（shinjuku-18）

### 1. 固化全局写谱规范（单一事实来源）
- 新增 [tools/chart_rules.json](tools/chart_rules.json) 与 [tools/CHART_STYLE.md](tools/CHART_STYLE.md)，已写入 Bilibili 参考视频 `BV1U46nYjEBu`（Ave Mujica《KiLLKiSS》BanG Dream! EXPERT **Lv.28**，Bestdori ID `659`，BPM `200`，跨度 `90.90 s`）实测量化特征：
  - 总判 `903` / 4K 等效起音 `811`；平均密度 **`8.92 NPS`**（总判 `9.93 NPS`），峰值 2s **`14.00 NPS`** / 4s **`13.25 NPS`**；
  - 双押时刻占比 **`27.9%`**（音符占比 `43.6%`）；
  - 长条占起音 **`9.2%`**（均长 `1.13 拍`），另手陪打率 **`22.7%`**（`17/75` 条，`35` 个陪打单点）；
  - Flick 单点占起音 **`7.2%`**（含尾滑 `8.4%`）；
  - 进副歌前交互长度：8 分铺垫 **`3.5–4.5 拍`（`8–10` 步）**，16 分爆发 **`1.5–4.0 拍`（`7–17` 步）**，典型收尾 `Flick / 双押 / Hold`。
- `scripts/stem_chart.py`、`tools/chart_segment.py`、`tools/make_chart.py`、`scripts/verify_chart.mjs`、`scripts/verify_stems.py` 均已接入读取 `tools/chart_rules.json`；同步更新 [CODEX_OVERNIGHT_GUIDE.md](CODEX_OVERNIGHT_GUIDE.md) 与 [README.md](README.md)，要求今后所有新曲目自动转谱与 dots 自治优化强制复用同一规范。

### 2. 重调后 `AIZO` 谱面量化对照（`py -3.12 -B tools/make_chart.py`）
- **`simple/short`**：保持简单踩音（`252` 音符、`2.80 NPS`、`0` 双押、`12` 长条、`0` Flick、`maxSimultaneousNotes=1`）。
- **`hard/short`**：`548` 音符、`6.09 NPS`、`116` 组双押（时刻占比 **`26.9%`**）、`38` 长条（**`6.9%`**，其中 **`15/38`** 含另一只手陪打单点，共 **`16`** 个）、`71` Flick（**`13.0%`**，不限位置顺手即放）、`16` 步副歌前规整左右手交替过门（两段副歌前各 8 步 = 4 拍，末拍 `Flick` 收尾）、同轨释放间距 `0.65` 拍、`maxSimultaneousNotes=2`、零重叠零非法时长。

### 3. 清脆上滑 `Flick` 音效与默认混音占比
- `hit-bank.js`：软限幅天花板从 `.215` 提至 **`.46`**，同步放大打击层；重做 `flick` 为 0.5 ms 极速脆击 + 高亮上扬双和声金属铃音（`flickRms=0.0639 > perfectRms=0.0284`, `flickBright=0.1743`, 尾端归零），`Flick` 命中不再叠加闷重 `accent`。
- `score.js` / `audio.js`：默认混音调整为 **`BGM 50%` / `SFX 100%`**（原 `65% / 95%`），保留 0–100% 独立调节。

### 4. 全量构建与自测结果（`dist/` @ `127.0.0.1:5188`）
- 企鹅模型 SHA256 未改：`FCFFA851E721DC998CE23D7E8192D1B85CD7791A0598819B664BA4274F0B6EA2`（`public/` & `dist/`）。
- `npm.cmd run build`：`249 ms`，零报错。
- `node scripts/verify_chart.mjs`：`CHART_ASSERT_OK`；`verify_stems.py`：通过；`verify_overrides.py`：`OVERRIDES_OK`。
- `node scripts/verify_hit_bank.mjs`：`HIT_BANK_OK`（`stress peak=0.448 < 0.465`）。
- `node scripts/verify_mix.mjs`：`hits=154`, `peak=0.452`, `clipped=0`, `relativeDifferenceDb=-1.17 dB`（清晰穿透 BGM、零削波）。
- `node scripts/verify_judgement.mjs`：`JUDGEMENT_OK`（`perfect/normal/bounce=1,000,000`、`good=300,000 / 298,907` 且 `0` 连、`early=0`、`mash=977 / 2,560`、`random=81,760 / 150,186`、`allKeys=238,095 / 113,600`）。
- `node scripts/verify_response.mjs`：通过（误差 `0 ms`）；`verify_flick.mjs`：通过（双端 5/5 Perfect、箭头仅触发 1 次）；`verify_tuning.mjs`：desktop/mobile OK（默认 `[10, 100, 0, 50, 100]`）；`verify_sync.mjs`：`SYNC_OK`（28/28 Perfect、`median=3 ms`）；`check.mjs`：`CHECK_OK`；`smoke_fever.mjs`：`SHORT_FEVER_OK`（`base=99`, `chorus=103`）。

## 2026-12-27 完整全曲参考谱分段量化补全（BV1X8Fje4EYd）

- **结论确认**：完整全曲实玩视频 `BV1X8Fje4EYd`（`128 s`，含选曲与结算，UP 主拇指党初见 EXPERT）与 `BV1U46nYjEBu`（前 `45 s` 试玩片段）对应同一张《KiLLKiSS》EXPERT Lv.28 游戏内完整谱面（Bestdori ID `659`，`90.90 s` / `811` 起音 / `903` 总判，无独立 Full 版谱面）。
- **新增固化内容**（仅扩展规则基准与文档，未改动运行时代码、`minato-penguin.glb` 或现有 `public/audio/charts/*.json`）：
  - [tools/chart_rules.json](tools/chart_rules.json)：在 `referenceChart` 下保留原有全部字段并新增 `fullPlayVideoUrl`/`fullPlayBvid`/`fullPlayVideoDurationSec`/`playStyleNote`、`halfComparison`（前 45s vs 后 46s 对比）、`ergonomics`（左右手 48.5%/45.4% 均衡、177/177 双押 `span >= 2`、2.40× 密度落差与零长条三段式尾杀）、9 段 `sectionProfile`；在 `difficulties.hard` 下新增只读参考提示 `sectionPacingHints`。
  - [tools/CHART_STYLE.md](tools/CHART_STYLE.md)：补充 `BV1X8Fje4EYd` 全曲链接，新增 **1.1 前半段 vs 后半段对比**、**1.2 完整全曲 9 段情绪与密度弧线**、**1.3 拇指/双指人体工学与尾杀三段式要点**。

## 2026-12-27 按 9 段弧线重生成《AIZO》谱面并打包验证

- **规则与脚本升级**（不改 `minato-penguin.glb`、`simple` 踩音、判定窗、混音及 `full` 难度）：
  - [tools/chart_rules.json](tools/chart_rules.json)：在 `difficulties.hard` 下新增 `sectionPacing`（进副歌前 `4` 拍呼吸低谷、主歌重长条/克制 Flick、副歌撤长条/抬升双押与 Flick、终盘 `28` 拍零长条三段式尾杀）。
  - [scripts/stem_chart.py](scripts/stem_chart.py)：接入 `sectionPacing`，新增 `build_outro_stream`（终盘 `16` 步左右手交替连打）；增强 `add_hold_counter_taps`；修复 `voice_path` 硬编码 `0.56` 为 `release_beats`（`0.65`）消除 `hard/good` 串判。
  - [tools/make_chart.py](tools/make_chart.py)：`manifest.json` 新增 `fullPlayBenchmark`。
- **重生成后 `AIZO` 指标对照**：
  - `simple/short`：`252` 音符、`2.80 NPS`、`0` 双押、`12` 长条、`0` Flick、`maxSimultaneousNotes=1`。
  - `hard/short`：`546` 音符、`6.07 NPS`、`114/432` 双押（`26.4%`）、`34` 长条（`6.2%`，另手陪打 `18/34` 共 `19` 个单点）、`66` Flick（`12.1%`）、`32` 步 `fill`（两段副歌前各 `8` 步 + 尾杀 `16` 步）、`L/R = 50.0% / 50.0%`、`maxSimultaneousNotes=2`。
  - 分段反转对比：`verse` 长条 `11`（`11.1%`）/ Flick `9`（`9.1%`）；`chorus1` 长条 `3`（`1.9%`）/ Flick `20`（`13.0%`）/ 双押 `52.5%`；`chorus2` 长条 `4`（`2.8%`）/ Flick `18`（`12.8%`）/ 双押 `31.8%`；`tail86.5–95s` 零长条（`hl=0`）。
- **全量回归通过（`dist/` @ `127.0.0.1:5188`）**：
  - `npm.cmd run build`：`404 ms`；`minato-penguin.glb` SHA256 一致（`FCFFA851E721DC998CE23D7E8192D1B85CD7791A0598819B664BA4274F0B6EA2`）。
  - `verify_chart.mjs`：`CHART_ASSERT_OK`；`verify_stems.py`：通过；`verify_overrides.py`：`OVERRIDES_OK`。
  - `verify_judgement.mjs`：`JUDGEMENT_OK`（`hard/good` = `300,000`，`546/546 GOOD`，`0` 连）。
  - `verify_flick.mjs`：双端 `5/5 Perfect`；`verify_mix.mjs`：`peak=0.445, clipped=0, relativeDifferenceDb=-0.84 dB`；`verify_sync.mjs`：`SYNC_OK`（`28/28 Perfect, median=2ms`）；`check.mjs`：`CHECK_OK`。

## 2026-12-27 专业 4K 音游写谱语法模板库与严格 BPM 拍格量化（规则 v2）

- **模板与规则固化**（`tools/aizo.overrides.json` 保留仅作可选微调）：
  - [tools/chart_rules.json](tools/chart_rules.json) 升级至 **v2**：新增 `quantization`（`4/8/12/16` 分拍格，误差 `<= 0.001` 拍）、`patterns4k` 六大模板（`trill16` / `scatter` / `stairs` / `chords` / `holdAndCounter` / `flick`）、防毒瘤约束（`minNonChordGapMs: 65`, `minSameLaneReleaseGapMs: 110`, `minSameHandStepMs: 120`, `maxConsecutiveSameLane: 2`, `allowSameHandChordAuto: false`）。
  - [tools/CHART_STYLE.md](tools/CHART_STYLE.md) 与 [CODEX_OVERNIGHT_GUIDE.md](CODEX_OVERNIGHT_GUIDE.md)：补全 4K 写谱语法模板库、段落呼吸感与四重防毒瘤硬拦截说明。
- **生成器与判定**：
  - [scripts/stem_chart.py](scripts/stem_chart.py)：接入严格拍格吸附（`snap_beat`/`floor_beat`）、副歌前 `2` 拍 8 分散打 + `2` 拍严格 `0.25` 拍 16 分左右手交替 `Trill`、副歌中段 `4` 步短交互爆发、尾杀 8 分散打接 `2` 拍 16 分冲刺、平衡散打与对称异手双押轮换、楼梯顺指 `voice_path` 与最终守卫 `enforce_4k_ergonomics`。
  - [runner.js](runner.js)：`nearestInput` 单轨按键改为标准音游 FIFO 判定（2 行），保证高速 16 分 `F-J-F-J` 交互零吃键。
- **校验门禁升级**：
  - [scripts/verify_chart.mjs](scripts/verify_chart.mjs)、[scripts/verify_stems.py](scripts/verify_stems.py)、[tools/chart_segment.py](tools/chart_segment.py)、[scripts/verify_overrides.py](scripts/verify_overrides.py)：拦截非拍点漂移、同手高频纵连、超过双押、自动同手双押、同手长条冲突及连续 3 颗同轨卡手。
- **新版《AIZO》实测指标与全量验证（`dist/` @ `127.0.0.1:5188`）**：
  - `simple/short`：`263` 音符、`2.92 NPS`、`0` 双押、`0` Flick、严格 4 分拍格、`maxSimultaneousNotes=1`。
  - `hard/short`：`520` 音符、`5.78 NPS`、`91` 双押（`21.2%`）、`32` 长条（`6.2%`，另手陪打 `18/32` 共 `19` 单点）、`57` Flick（`11.0%`）、`fills=52`、`offGrid=0`、`sameHandJacks=0`、`sameHandChords=0`、`sameHandHoldConflicts=0`、`maxSameLaneStreak=2`、`trill16Steps=28`、`L/R=47.7%/52.3%`。
  - 全部通过：`npm.cmd run build`（`346 ms`）、`verify_chart.mjs`（`CHART_ASSERT_OK`）、`verify_stems.py`、`verify_overrides.py`（`OVERRIDES_OK`）、`verify_judgement.mjs`（18/18 `JUDGEMENT_OK`）、`verify_flick.mjs`（双端 `5/5 Perfect`）、`verify_hit_bank.mjs`（`flickRms=0.0639 > perfectRms=0.0284`）、`verify_mix.mjs`（`clipped=0, relativeDifferenceDb=-2.10 dB`）、`verify_tuning.mjs`（`bgm: 50, sfx: 100`）、`verify_sync.mjs`（`median=2ms`）、`check.mjs`（`CHECK_OK`）。
  - 企鹅模型 SHA256 未改：`FCFFA851E721DC998CE23D7E8192D1B85CD7791A0598819B664BA4274F0B6EA2`。

## 2026-12-27 云端接力 · 11 首配置和本地转谱

基于 origin/main 0ef1e4a，工作分支 dot/catalog-v1。原 dot/overnight-20261227 的三个提交保留于原分支并备份到仓库外 m1-safe，已择取至 882cb23、fc08492、94ef8cb。f3a1155、46971b7 引入曲库和独立成绩，c11b4ee、1eca667 加入拍格、人体工学与实际秒数密度统计。未改 public/、默认谱、主角、判定窗或混音。

| 曲目 | 二创作者 | 本轮实况 |
|---|---|---|
| AIZO | 未另填 | 仓库原版可玩，清单 227.23 s → SHORT 95 s，197.4 BPM，首拍 0.2886 s，263 / 520 键，HARD 5.47 NPS，低于新曲下界 180 键，保留原谱 |
| 520AM | xaio123hu | 未就绪 |
| 酒鬼女神的酒诡 | 死颅A | 未就绪 |
| That Girl | 星辰梦奈酱Neko | 未就绪 |
| 如果可以 | 葬原雪莲 | 未就绪 |
| 雨爱 | 梓月-ZiYue | 未就绪 |
| All My People | Common_Cause_Failure | 未就绪 |
| 东南苦行山 | Common_Cause_Failure | 未就绪 |
| 心似烟火 | Common_Cause_Failure | 未就绪 |
| 朋友的酒 | Common_Cause_Failure | 未就绪 |
| ライトダンス (Light Dance) 司凤版 | skeleton7382 | 未就绪，预留 light-dance.mp3 |

十首新增曲目未收到可读取的用户原件，均未剪辑、测响度、分轨或制谱，无替代音频。AIZO 未重测响度。下一轮先选一首已核实来源的文件，实测首拍与速度，核对满一分钟后首段副歌结束的自然收拍，淡出并测量约 -14 LUFS，记前后时长，再检查可用的本地分轨环境。Light Dance 重点保留律动及副歌爆发。

- 浏览器 Worker 采用 22050 Hz 单声道三频段能量变化、自相关和固定拍格。可信鼓强度与音高可经 arrange 的 features 输入，目前浏览器混音不提供分轨鼓强度或音高，楼梯与短纵连只在合成特征测试中验证。能量段不用于决定正式剪辑。
- HARD 以实际时长计，90–100 s 取 700–900 与 7–9 NPS 交集。慢速 ≤115、快速 ≥155 BPM 及每秒 1.5 次强鼓为本轮选定的可调启发式。95 s 合成稀疏 / 密集分别为 223 / 774 键，前者差 477 键不补齐。160 / 180 / 210 BPM 强鼓输入为 853 / 853 / 852 键。五种合成配置、90 次随机稀疏瞬态和四档点击节拍通过。测试未使用缺失歌曲。
- npm run build、verify_chart、test_catalog、test_chart_engine、test_density 通过。GLB 源和构建 SHA-256 均为 FCFFA851E721DC998CE23D7E8192D1B85CD7791A0598819B664BA4274F0B6EA2。构建仍提示 GLTFLoader 大块。曲库报告用 node scripts/catalog_report.mjs 重建。
- Linux Chromium 158 / SwiftShader，临时 Playwright 启动配置 deviceScaleFactor=0.25，生产预览 127.0.0.1:5188。最终构建 verify_custom_song、verify_song_routes 均退出 0。20 秒 120 BPM 点击 WAV，简单 30 键、高难 48 键，受控时钟调用原判定准打各 100 万、随机 34177 / 65680。错误文件、上传、暂停回首页、成绩隔离、切回 AIZO 验证通过。普通首页真实文件选择器、classic=1 和 classic=1&vrm=1 均进入 fight，未见 pageerror。密度修改前的同一分支另跑 verify_judgement，18 组通过。
- 尚未验证 Windows Edge、真机触控或实时帧率。上轮旧基线 check、verify_response、verify_flick、verify_sync 在软件渲染中有失败，未在本轮排除；visibility 和 fever 未完成。缺少 soundfile、librosa、torch、demucs 与 artifacts/demucs-short，未跑 verify_stems 和 verify_overrides。没有下载外部歌曲或模型。因素材和验证不完整且上轮 GitHub HTTPS 无写凭据，没有推送、合并或部署。

## 2026-12-27 第三轮 · 本地导入、对照回归与聚合研究

- dot/catalog-v1；5b10a54 增加 FFmpeg 本地扫描及响度处理，7a29633 增加批量导入及注册，cf7f782 补充参考资料和自身 4K 统计。操作见 tools/INGEST.md。未改 public/，正式 catalog-ready.json 为空，11 首中仍只有原版 AIZO 可用，十首新增原件未收到。未推送、合并或部署。
- 实际验收使用临时目录中的 120 BPM 非音乐噪声脉冲。72.00 s / −16.65 LUFS → 65.00 s / −14.27 LUFS / −3.89 dBTP，首拍 0，淡出 1.5 s。原件未变。HARD 262 键、4.03 NPS、左 132 / 右 130，低于目标 193 键，未补音。未确认、覆盖 AIZO、结束过早及缺失原件都被拒绝。另一种宽带脉冲成品 −14.79 LUFS 超出 ±0.6 容差被拒绝。以上数字与实际歌曲无关。
- MASTER_OK、INGEST_OK、CHART_ENGINE_OK、DENSITY_OK、CATALOG_OK、CHART_ASSERT_OK；npm run build 成功，GLTFLoader 大块提示仍在。企鹅 public 与 dist 哈希一致，fcffa851e721dc998ce23d7e8192d1b85cd7791a0598819b664ba4274f0b6ea2。
- 主线 0ef1e4a 与本轮开工时 840e312 各自构建，使用相同 Chromium 158 / SwiftShader、DPR 0.25、5188 预览、串行跑原 verify_sync 和 verify_flick。两端同步有效样本均为 0，999 是无样本占位。主线 27 个迟到输入为 61–2689 ms，工作分支 26 个为 56–1236 ms。手机 Flick 两端前五个均未达预期，后续桌面断言未执行。脚本实际派发前就已观察到迟到；无法归因于此次改动，也不能据此排除其他问题。未改判定、输入或音效。云端本地日志位于 artifacts/round3/。需要硬件加速 Edge 重新测量。
- 公开参考仅使用标题、难度及汇总表，详见 tools/CHART_STYLE.md 第六节。元数据 API 返回 403。没有获取第三方游戏时轨序列或音频，没有断言实际鼓点与人声对齐。未做 Demucs 分轨。下一步等首份可访问原件，先核对段落及固定拍速，再入库试听。
- INGEST_UI_OK：隔离生产预览中选曲、简单 120 / 高难 262 键、实际音频时钟启动及恢复 AIZO 均通过。


## 2026-12-29 激光灯修复、全屏按钮、右上角 hey?、横屏 UI、60/120Hz 帧率与真机实测

### 改动文件
- [rain-stage.js](rain-stage.js)：将 4 对激光柱收敛至无遮挡走廊（`|x| ∈ [2.22, 2.74]`，底座抬高 `y=0.16` 高于护边 `0.134` 与人行道 `0.14`，建筑/花坛起始 `|x| >= 2.82`），`renderOrder = 10/11`（低于音符 `16–24`），游玩中保持基础可见度 `effLevel >= 0.36` 且副歌高亮至 `1.0`。
- [world.js](world.js)：`eqBars` 外移并抬高至 `|x| = 2.24, y = 0.15, renderOrder = 9`；模型加载改用 `import.meta.env.BASE_URL` 相对路径。
- [vite.config.js](vite.config.js)、[index.html](index.html)、[score.js](score.js)、[cast.js](cast.js)、[audio.js](audio.js)、[song-catalog.js](song-catalog.js)、[penguin-preview.js](penguin-preview.js)：添加 `base: './'` 与 `assetUrl()`，兼容根路径与 `/games/neon-rain/` 子路径部署。
- [tuning.js](tuning.js)、[tuning.css](tuning.css)、[score.js](score.js)：设置页新增 **60Hz / 120Hz 帧率上限**切换（默认 `120Hz`，修复选中态深色文字对比度）及矮横屏紧凑排版。
- [style.css](style.css)、[lobby.css](lobby.css)、[run.css](run.css)、[runner.js](runner.js)：
  - 主页/游玩界面/暂停菜单常驻兼容版全屏切换按钮（`fullscreenchange` 同步图标与状态，进入/退出自动重算布局）；
  - 游玩过程中 `hey?` 气泡停靠右上角工具栏正下方（`#hey-bubble.in-fight`），不遮挡谱面；
  - 优化手机横屏（`max-height: 520px`）UI 布局：隐藏战斗态 `.place` 防与 `#hud` 冲突，重排 `#combo-side`、`.library`、`.roster`、`.pause-card` 与 `#prepare`；
  - 低延迟优化：`pointerdown`/`keydown` 优先执行 `pressLane()` 零等待触发音频 `strike()`，移除隐藏 `.lfx` DOM 节点的无效 WAAPI 动画；新增 `inputPerf` 延迟诊断。
- [lobby.js](lobby.js)、[README.md](README.md)、[public/models/credits.txt](public/models/credits.txt)：附上音乐作者（司冯版）署名与 B 站主页链接 `https://space.bilibili.com/295034799`。

### 实测验证结果
- `npm.cmd run build`：`274 ms`，零报错。
- 桌面（`1280×760`）与模拟横屏（`915×412`）：零报错、`collisions: []`、激光灯 `shafts: 8, motes: 96` 清晰无遮挡、右上角 `hey?` 无重叠、60/120Hz 切换正常。
- **安卓真机横屏 Chrome 实测**（设备 `AVAY025429000886`，`landscape-primary`，视口 `761×266`，DPR `3.5`）：
  - UI 碰撞矩阵：`collisions: []`（零遮挡零重叠）。
  - 四轨触控范围：D/F/J/K 每轨左/中/右共 **12/12 采样点全部精准命中**（`allOk: true`，单轨宽 `94 px`，`lanesRect: x=193..569, y=171..267`）。
  - 点击延迟与帧率：
    - `120Hz` 档：`measuredFps: 60`（受手机 Chrome 当前刷新率上限约束）、`avgStrikeMs: 0.48 ms`、`avgPaintMs: 15.27 ms`（max `18.7 ms`）、`avgEventToHandlerMs: 36 ms`（max `44 ms`）；
    - `60Hz` 档：`measuredFps: 60`、`avgStrikeMs: 0.11 ms`、`avgPaintMs: 15.46 ms`（max `20.3 ms`）、`avgEventToHandlerMs: 33.8 ms`（max `38 ms`）；
    - 音频硬件延迟：`baseLatency = 4 ms`、`outputLatency = 24 ms`。
