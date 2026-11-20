失控王国：第一版免费商用美术小样

查看：previews/first-art-board.png
地图：maps/meadow-lake-terrain.png（纯场景）、maps/meadow-lake-with-characters.png（摆放角色的小样）
角色：characters/zombie、characters/farmer、characters/farmwoman
环境地块：environment
地图布局与阻挡格：maps/meadow-lake.json
素材来源、每个文件的哈希：asset-manifest.json
商用授权核验：licenses/source-permissions.txt
Kenney 原始包：source/*-official.zip（未收入轻量交付 ZIP，可在项目目录保留）

地图采用 16×16 地块、20×30 格，共 320×480 像素；预留上、下 UI 后可用于竖屏手游。
湖泊不可通行，树干所在格不可通行，树冠仅作为前景表现。

本次是美术选型与静态布局，不包含自动移动、感染或战斗程序。
三个角色均为已有像素素材。农夫/农妇原名为普通男女村民，尚无持农具动作。
当前使用侧向动作，通过游戏内朝向镜像可实现左右朝向；没有完整的上下左右四方向动作。
NPC：128×32 PNG，横排 4 帧，每帧 32×32；角色在透明留白中约 16 像素高。
僵尸：16×16 独立帧。zombie_anim_f10.png 的名称沿用镜像中的文件名，未擅自重命名为源动画编号。
tiny_zombie_* 为额外的小体型僵尸备选，没有用于当前地图摆放。

导入 Cocos 时使用 nearest/最近邻纹理过滤，避免双线性插值导致像素模糊。
碰撞范围与脚底锚点应独立于整个贴图透明画布配置。

重新生成布局和预览：NODE_PATH 指向安装有 sharp 的 node_modules 后，运行 node art/tools/build-art-pack.cjs。
脚本仅按现成素材拼接地图、排列预览并记录哈希，没有生成新的角色画风。
