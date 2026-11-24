微风小镇 · 2026-11-24

props-source.png 使用内置 image_gen 生成，再由内置工具保留物件并清除背景，最终源图含真实透明通道。
提示词：../town-and-brute-prompts.json。未使用本地 ComfyUI 或 API 密钥。
六种道具：木构住宅、红瓦住宅、石教堂、旅店、集市摊位、喷泉。
编译：npm run art:town；输出 art/town/ 和 game/assets/resources/map/town/。
参考现有 LPC 风格农场建筑与地图，本批建筑为本项目 AI 辅助扩展，非 LPC 原作者作品。
道具扩展按 CC-BY 4.0 分发，保留本说明及现有农场来源署名。

草地、水面和树木沿用现有 LPC 资源，原作署名与 OGA-BY 3.0 许可见 game/LICENSES/lpc。
石路和城墙由 tools/build-town-map.cjs 绘制；组合后的地图美术按 CC-BY-SA 4.0 分发。
本说明不改变代码许可。游戏中的署名及 LICENSES 目录随网页包一并发布。
