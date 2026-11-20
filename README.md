# 失控王国 · 引导关卡

Cocos Creator 3.8.6 竖屏手游引导关卡原型（v0.2.1）。20×30 格地图，放置僵尸感染 20 名村民即通关。

- 设计尺寸 720×1440，格子 32 px
- 规则、验收清单、素材许可说明见 [`game/开始试玩.txt`](game/开始试玩.txt)
- 引擎打开方式：用 Cocos Creator 3.8.6 导入 `game/` 文件夹（**不要**导入外层含 `art`、`tools` 的目录），双击 `game/assets/scenes/Tutorial.scene` 后点预览

## 目录结构

| 路径 | 说明 |
| --- | --- |
| `game/` | Cocos Creator 工程本体（assets / settings / package.json） |
| `game/assets/scripts/` | 玩法脚本；`core/Simulation.ts` 的 `DEFAULT_RULES` 是数值入口 |
| `art/` | 素材源文件、生成脚本、素材清单与许可 |
| `tools/` | 资源打包（`prepare-game.cjs`）与渲染脚本 |
| `tests/` | 玩法逻辑测试（`npm test`） |
| `*.zip` | 各版本 Cocos 工程导出的快照，留档用 |

## 开发检查（在仓库根目录）

```powershell
npm ci
node tools/prepare-v2-art.cjs
npm run prepare:game   # 从 art/ 重建资源与入口场景，会覆盖手工改动
npm run check          # Cocos 3.8.6 类型检查
npm test               # 玩法逻辑测试
```

日常只在 Cocos 里打开 `game/` 时不需要执行以上命令。

## 素材许可

LPC Revised 素材按 OGA-BY 3.0 使用，其余素材来源与许可见 `game/LICENSES` 与 `art/licenses`。游戏内暂停菜单提供"素材署名"页面。

## 协作

私有仓库，两位协作者直接向 `main` 推送。改完先跑 `npm run check` 与 `npm test` 再提交。
