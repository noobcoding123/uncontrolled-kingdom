大块头僵尸 · 2026-11-24

使用内置 image_gen 生成待机/奔跑与攻击源图，无需本地 ComfyUI、API 密钥或外部服务。
源图：本目录 idle-run-source.png、attack-source.png。
提示词集：../town-and-brute-prompts.json（标明原始提示词与整理后的规格）。
参考：art/v3/characters/zombie/run.png、attack.png，延续现有 LPC 角色风格。
LPC 原作者与 OGA-BY 3.0 署名见 game/LICENSES/lpc。本角色为本项目 AI 辅助扩展，非 LPC 原作者作品。
本扩展按 OGA-BY 3.0 分发，保留此修改说明与参考来源署名。

编译：npm run art:brute。
输出：art/v3/characters/brute/ 与 game/assets/resources/characters/brute/。
64×64 帧；方向行序上、左、下、右、左上、右上、左下、右下。
待机3帧，奔跑/攻击各8帧；左向镜像生成。walk 为格式兼容副本，游戏只使用奔跑。
切分、近邻缩放、统一调色板、脚底对齐及四边透明留白均可离线重建。
