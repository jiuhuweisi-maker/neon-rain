# NEON RAIN · 五角色私有预览

仅限收件人本地非商业试玩。不要公开上传或部署。原模型署名见 public/models/credits.txt。音乐和角色 IP 再分发权未经确认。

解压后在本目录运行以下命令（Windows 可将 python 换为 py）。打开 http://127.0.0.1:5188/ 。不要直接双击 HTML。

    python -m http.server 5188 --bind 127.0.0.1 --directory dist

选歌面板第二行选择角色，加载后再点 START。初始为企鹅。共 11 首可玩。AIZO 保持原版，其余十首均为副歌边界待核的本地测试，未启用副歌演出。《如果可以》和《心似烟火》保留前奏，约第 17 和第 9 秒开始出键。键盘 D F J K，Space 处理 Flick，R 重开。经典入口 /?classic=1 。

开发环境使用 Node 24，执行 npm ci 和 npm run build。测试可通过环境变量 CHROMIUM_PATH 指定 Chromium 后运行 node scripts/verify_cast.mjs 和 node scripts/verify_cast_flow.mjs。截图和日志在 evidence。当前曲库和限制详见 HANDOFF_OVERNIGHT.md。
