# AIZO 短谱局部手写覆盖指南（`tools/CHART.md`）

通过 `tools/chart_segment.py` 与 `tools/aizo.overrides.json`，可以在**不破坏自动生成流程**的前提下，按小节或按秒数手动精修 `AIZO` 短谱（SHORT 1:35）的任意段落。重跑 `tools/make_chart.py` 时，手写段落会自动替换对应区间并接受硬性合法性校验。

---

## 1. 查看 / 导出当前谱面段落

### 按小节（推荐，1-based 半开区间 `[FIRST, UNTIL)`）
1 小节 = 4 拍；`at` 和 `duration` 以**拍**为单位，相对于 `FIRST` 小节的起点。

```powershell
# 仅查看（不修改任何文件）
py -3.12 -B tools/chart_segment.py hard --bars 10 12

# 导出并追加到 tools/aizo.overrides.json（会先做冲突校验）
py -3.12 -B tools/chart_segment.py hard --bars 10 12 --edit
```

### 按秒数（半开区间 `[FROM, UNTIL)`）
`at` 为音频绝对秒数，`duration` 为秒数。

```powershell
# 仅查看
py -3.12 -B tools/chart_segment.py easy --seconds 24 28

# 导出并追加到 tools/aizo.overrides.json
py -3.12 -B tools/chart_segment.py easy --seconds 24 28 --edit
```

---

## 2. `tools/aizo.overrides.json` 结构与字段速查

```json
{
  "segments": [
    {
      "difficulty": "hard",
      "bars": [10, 12],
      "notes": [
        { "at": 0.5, "lane": "D", "type": "tap" },
        { "at": 0.5, "lane": "K", "type": "tap" },
        { "at": 1.5, "lane": "F", "type": "hold", "duration": 1.0 },
        { "at": 3.0, "lane": "J", "type": "flick" },
        {
          "at": 4.0,
          "lane": "D",
          "type": "slide",
          "duration": 2.0,
          "nodes": [
            { "at": 4.0, "lane": "D" },
            { "at": 5.0, "lane": "F" },
            { "at": 6.0, "lane": "J" }
          ]
        }
      ]
    }
  ]
}
```

| 字段 | 说明 |
|---|---|
| `difficulty` | `easy`（界面 `simple`）或 `hard` |
| `bars` / `seconds` | 二选一：区间范围，均为左闭右开 `[start, end)` |
| `notes[].at` | 音符起始时刻（`bars` 模式为相对首小节起点的拍数；`seconds` 模式为音频绝对秒数） |
| `notes[].lane` | 轨道按键：`D` / `F` / `J` / `K` |
| `notes[].type` | `tap` / `hold` / `flick` / `slide` |
| `notes[].duration` | 仅 `hold` 与 `slide` 必填且需 `> 0`（时长不少于 `150 ms`） |
| `notes[].nodes` | 仅 `slide` 必填，至少 2 个节点；首节点必须匹配 `(at, lane)`，末节点时间必须等于 `at + duration`，且时间严格递增 |

---

## 3. 硬性校验规则（冲突即报错，保留原谱不覆盖）

重跑 `tools/make_chart.py` 或 `--edit` 时自动检查以下规则，任一失败均返回非零退出码并保留原有谱面文件：

- 音符起始时间必须 `>= 5.0 s`，且结束时间 `<= shortEndSec - 0.3 s`（`94.7 s`）。
- 任意时刻同时按住/击打的音符数 **`maxSimultaneousNotes <= 2`**（严禁三押，含跨边界活跃长条）。
- 非同拍相邻音符起始间隔 **`>= 113 ms`**（若要双押请使用完全相同的 `at`）。
- 同轨相邻音符释放间隔 **`>= 55 ms`**，严禁同轨重叠。
- 同一难度下的 `segments` 区间不可重叠。
- `notes` 仅支持 `tap` / `hold` / `flick` / `slide` 四种类型；若某手写区间会导致整份谱面为空也会报错。

> 注意：按小节/秒数边界替换时，脚本会把区间外的自动音符保留下来，并一起参与 `113 ms` 间距与同轨冲突检查。若边界报错，把边界处的音符略微向内收或扩大区间范围一并手写即可。

---

## 4. 生效、自测与回退

```powershell
# 1. 重生成正式谱面（自动应用 tools/aizo.overrides.json）
py -3.12 -B tools/make_chart.py

# 2. 重新构建前端并核验谱面
npm.cmd run build
node scripts/verify_chart.mjs

# 3. 隔离验证覆盖逻辑本身（不污染正式谱面）
py -3.12 -B scripts/verify_overrides.py
```

**回退某段手写覆盖**：直接从 `tools/aizo.overrides.json` 的 `segments` 数组中删除对应对象，再重跑 `py -3.12 -B tools/make_chart.py` 与 `npm.cmd run build` 即可恢复自动生成结果。
