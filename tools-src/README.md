# 鱼板面选定前端工具

运行产物：vendor/selected-tools.js，由 index.js 动态加载。
在本目录安装依赖后运行 npm run build。提交源码修改时同步产物。

来源：https://github.com/baibai-git/ST-BaiBai-Tools main（2026-12-04 下载快照）；选取预设分组、正则分组、世界书新布局/查找替换、生成结束定位、聊天文件滚动/清理、重载聊天保护。标识符隔离为 awmCompat；不启动后台生成、加速接口、美化或悬浮球。
聊天模型展示依据消息/当前 swipe 的 extra.model 独立实现，参考 https://github.com/Sanjs333/ST-QuickBar 。
聊天记录管理基于用户提供的“酒馆助手脚本-更好的聊天记录管理 (3).json”，保留原操作；增加楼层跳转。插入/删除/移动依赖已安装酒馆助手的 TavernHelper API；读取、复制、导出、跳转及隐藏/显示调用酒馆原生接口。多楼移动只接受连续选择，避免误移动间隔中未勾选的楼层。

设置入口：鱼板面窗口右上角“设置” → 聊天与分组工具。横屏且面板够宽时，原有设置在左，工具开关在右；竖屏或窄面板为单列。聊天记录入口：魔法棒 → 聊天记录管理。跳转后重新打开保持选择，切换聊天自动清除管理窗口。

纯前端限制：未启用依赖柏宝库的管理聊天文件请求加速；不提供浏览器关闭后的后台生成保存。重载保护只针对同一聊天重载后消息减少的上游问题，不构成通用备份。
若检测到白白工具已经运行，分组/世界书/聊天优化由白白提供，避免双重接管。

验证：构建与语法检查完成；实际酒馆联调尚未进行。

补充：预设总 Token 使用柏宝箱的有效条目统计，已接通初次加载与切换刷新；右上角总 Token 保留酒馆原生显示。搜索按钮嵌入标题行右侧操作组，避免两列布局中被挤到下一行。
验证：Token 有效条目筛选、模型变更后旧计数失效、世界书字面查找替换单元检查通过；360/600 像素模拟标题行检查通过。运行 npm test 可复核 Token/世界书逻辑。


11.4：聊天管理按钮统一竖排文字。鱼板面悬浮按钮默认关闭，可见性保存在酒馆 extensionSettings.awmLauncher.visible；浏览器记录仅用于启动缓存和旧设置迁移，酒馆已有设置优先。

11.5：内部设置新增世界书整理开关，开启后由内置 worldbook-organizer 提供角色与人设绑定名称、自动归类与隐藏、收藏分组、全局方案及跨书搜索；条目分组仍默认关闭，在其管理面板开启。原始源码和样式保留在 vendor/worldbook-organizer，更新时须同步整个目录。聊天删除采用原生确认、refresh:none 后单次显示刷新；删除与渲染错误分开处理，不自动重试删除。

11.6：新增 greeting-manager 与截图打码助手的工厂模块（vendor/greeting-manager.js、vendor/mask-helper.js），来自用户提供脚本，保留原管理／生成／世界书控制与打码样式功能。脚本经过作用域适配，可清理监听、定时器和弹窗；两种图片独立保存为 vendor/mask-idle.png、vendor/mask-active.png，避免反复解析大段 base64。首页分组由 tools-src/home-groups.js 接管，默认折叠且停用可恢复原节点。

名字映射只在 C/U 页的头像信息下方编辑，替换名与昵称按角色头像或人设 ID 存在 extensionSettings.awmMaskBindingsV1。打码页不重复显示名字管理；原手动名单保持兼容。悬浮标开关仍由酒馆设置控制，未打开时不自行显示；短按打开打码页，长按切换模式。原独立脚本应关闭，避免与内置版同时接管。

验证：新增作用域保存和 C/U 视图记忆测试；浏览器夹具覆盖昵称映射、打码恢复、启动无提示、无独立悬浮球、分组清理、开场白监听清理及长按／拖动区分。尚未完成实际用户酒馆与手机键盘验证。


## 11.8 验收与参考

首页开关归位、打码自动名单与响应布局、原书名及全归属显示、管理器嵌入、分支/开场白唯一入口、预设独立开关、每次打开/操作完成的实时聊天列表均在本版核对。删除核心保持不变，继续回归首次确认、取消、显示刷新及异常恢复。功能启动异常隔离，不再导致其他工具全部跳过。

参考来源（保留对应原始实现和现有接口适配）：
- [ST-BaiBai-Tools](https://github.com/baibai-git/ST-BaiBai-Tools)：预设/正则分组、有效 Token、世界书布局/替换与聊天优化，源码在 upstream。
- [ST-QuickBar](https://github.com/Sanjs333/ST-QuickBar)：聊天模型展示。
- [worldbook-organizer](https://github.com/Mio-Ame/worldbook-organizer)：完整管理器在 vendor/worldbook-organizer，鱼板面集成在 src/fish-integration.js；仅显示名附加归属，不改书名/ID。
- [yantai-echoes](https://github.com/ayan-atelier/yantai-echoes)、[st-regen-splice](https://github.com/hinaestu-lang/st-regen-splice)：参考分支查看、来源关联与保留原路线的交互；branch-manager.js 使用酒馆现有聊天接口独立适配，没有新增后端。
- [SillyTavern bookmarks.js](https://github.com/SillyTavern/SillyTavern/blob/release/public/scripts/bookmarks.js)、[PromptManager.js](https://github.com/SillyTavern/SillyTavern/blob/release/public/scripts/PromptManager.js)：聊天分支元数据和原生提示词开关行为。
- 用户提供的「酒馆助手脚本-greeting-manager (1).json」「酒馆助手脚本-首页聊天按角色分组 (默认折叠版).json」「酒馆助手脚本-神秘截图打码助手 V1.8.json」「酒馆助手脚本-更好的聊天记录管理 (3).json」：开场白、首页折叠、打码及聊天管理的原始参考；原文件保留在用户 Downloads，未修改。

基础回归：npm test。浏览器夹具在 browser-tests，使用 Playwright / Chrome / jQuery；可通过 AWM_PLAYWRIGHT、AWM_CHROME、AWM_JQUERY 指定本机依赖路径，再运行 node --test --test-concurrency=1 browser-tests/*.cjs。夹具使用测试数据，不连接真实聊天进行写操作。

实际酒馆只读核对：服务器目前仍提供 11.6；本地版本为 11.8。窗口自动控制连接超时，不能把夹具测试宣称为真实酒馆交互验收。安装本版必须包含整个 vendor 目录。


## 11.9 最新行为与来源

主打码开关移到酒馆扩展设置中正文编辑下方（settings.html 的 awmMaskEnabled）；无独立打码页、无额外通用设置。C/U 配对支持编辑/删除和排除词持久保存，3/2/1列响应布局。悬浮标的实际长按流程、打码正文、图标及光晕一并验证。名称配对存在 extensionSettings.awmMaskBindingsV1；原截图助手 V1.8 仍作为样式和文本遮罩参考。

重 R 管理使用 swipe-manager.js 和 swipe-history.js，入口是各楼右下版本页码，列表按版本逐条展示。参考 [yantai-echoes](https://github.com/ayan-atelier/yantai-echoes) 的逐楼版本回看，以及用户上传的 st-regen-splice-main.zip（重生成拼接 0.1.37）中 index.js 的 deleteSwipe、native-bin.js 和 native-entry.js 的删除备份/重新插入机制。参考文件解包在任务工作区 references/st-regen-splice-main；原压缩包 C:/Users/User/Downloads/st-regen-splice-main.zip 未修改。没有照搬其浏览器数据库或30天期限。

历史写入 chat_metadata.awmSwipeHistoryV1，retentionDays=3。先将待删正文和版本附带信息存入当前聊天，再回读确认后删除当前版本；删除/切换/恢复后核对保存与显示。楼层使用持久消息ID与当前聊天身份校验，避免楼层移动和重复ID造成错恢复。恢复追加到原楼版本列表并消费该条历史；已存在同样内容则不重复追加。原生删除事件另做快照捕获。过期记录在前端运行且打开聊天/列表时清理，关闭酒馆期间没有后台清理服务。

备份恢复 backup-restore.js 使用已有 /api/backups/chat/download 读取原备份、/api/characters/chats 查重、/api/chats/save 保存新聊天、/api/chats/get 回读核验，不新增后端。完整解析JSONL或聊天JSON，任何损坏行都拒绝部分恢复；新文件赋予新的 integrity，并保存来源说明；不自动切换当前聊天，不删除源备份。

开场白 vendor/greeting-manager.js 本次未修改；之前的预设、首页、聊天管理和世界书能力保留。构建完成须同步 vendor/selected-tools.js。测试使用测试数据，未删除/恢复真实用户聊天。

11.9 最终验证：14 组回归、9 组浏览器交互、构建/语法/差异检查通过；包含连续原生删除两条的历史保留、原生时间/Token/生成耗时标签刷新、长按实际遮罩与光晕、备份恢复为新文件。未操作真实聊天内容，未提交推送。只读核对实际酒馆目前仍为11.8，安装11.9后仍需真实界面验收。
