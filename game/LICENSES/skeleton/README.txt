骷髅兵 · 素材生成与编译记录

本项目使用内置 imagegen 生成骷髅兵站立/奔跑图集，再使用同一内置工具移除
第一次输出残留的半透明浅色背景。最终编辑结果保存在 idle-run-source.png。
完整生成提示词与背景编辑提示词见 prompts.txt。
参考图：art/v2/characters/zombie/run.png（LPC Revised），用于画风、比例与脚底位置。
LPC 原作者与许可保留于 game/LICENSES/lpc；本骷髅兵不是 LPC 原作者绘制的作品。

源图：9列×5行；第1列为站立，之后8列为奔跑循环。
源方向：上、下、右、右上、右下；左向与左斜向经镜像生成。
编译：node tools/build-skeleton-art.cjs。
编译过程：格子切分、近邻缩放到64×64、统一骨白/铁灰/皮革棕调色板、脚底对齐。
输出：art/v3/characters/skeleton/ 和 game/assets/resources/characters/skeleton/。
各方向站立为静态中立姿势；walk图集仅为资源格式兼容副本，当前亡灵移动始终使用run。
方向行序：上、左、下、右、左上、右上、左下、右下。
人物预览：art/v3/skeleton-directions-preview.png。

项目内分发的骷髅兵扩展按 OGA-BY 3.0 提供，保留本修改说明及角色参考来源署名。
https://opengameart.org/content/oga-by-30-faq
本目录保存了最终源图，重新编译无需调用AI服务、ComfyUI或设置API密钥。
