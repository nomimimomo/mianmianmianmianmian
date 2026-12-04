# 鱼板面前端工具源码（12.1）

入口 `selected.js`，发布产物 `../vendor/selected-tools.js`。安装 package.json 中的依赖后运行 `npm run build`；运行 `npm test` 做逻辑回归。浏览器夹具：`node --test --test-concurrency=1 browser-tests/*.cjs`，可用 AWM_PLAYWRIGHT、AWM_CHROME、AWM_JQUERY 指定已安装的本机工具路径。

## 本版结构与来源

| 文件 | 职责与参考 |
|---|---|
| worldbook-native.js、worldbook-binding-index.js | 只给原生书名附加全部绑定的角色/User。借鉴 Mio-Ame/worldbook-organizer 的角色主书、charLore附书、人设lorebook索引；已移除完整管理器及独立页面，不修改书名、ID、绑定和用户书籍。原生 openWorldInfoEditor 按书名直接编辑。 |
| upstream/worldinfo/searchReplace.js | 从 ST-BaiBai-Tools 选取字面查找替换，独立挂在原生编辑器，不依赖世界书分组/新布局。 |
| swipe-history.js、swipe-manager.js | 逐楼重R与服务端聊天元数据历史。参考 yantai-echoes 的逐楼回看、用户提供 st-regen-splice 0.1.37 的快照/恢复、all-but-this-swipe 的只保留动作；按用户要求独立适配72h与插件明确删除联动，不照搬浏览器数据库/30天。 |
| branch-manager.js | 按楼回复版本服务兼容导出；已移除创建/列出/切换整份聊天文件的旧服务。 |
| mask-bindings.js、../vendor/mask-helper.js | 用户截图打码助手V1.8的显示遮罩与逐词样式参考；C/U映射存酒馆extensionSettings。渲染器仅处理显示文本，没有独立打码页、通用设置或第二悬浮球。 |
| imported-tools.js、../vendor/greeting-manager.js | 适配用户原开场白脚本，保留预览/插入/编辑/世界书控制，移除整聊天“分支”页和重复入口，不创建QR。 |
| history-manager.js、chat-delete.js、home-groups.js | 用户“更好的聊天记录管理”“首页聊天按角色分组”参考，保留最新楼层刷新、原生首次删除与默认折叠。 |
| upstream/preset、upstream/features、upstream/chat | ST-BaiBai-Tools 选定前端功能，标识隔离为awmCompat。检测独立白白工具时避免重复分组和接管；不引入后端加速。 |
| backup-restore.js | 使用酒馆已有备份读取、聊天保存和回读接口恢复为不重名的新聊天；原聊天/备份不变。 |

世界书绑定对浅角色卡按资料变化缓存，不在每次渲染全量拉卡。重R历史只保留捕获后的完整版本，聊天身份、稳定消息ID与唯一性校验防止错楼恢复；显式删除/只保留更新观察快照，避免被自动捕获复活。保存失败向用户报错，不报告成功。

参考原文件保留在用户Downloads及任务工作区references，未改动。对应仓库完整链接及逐项来源见仓库根目录《修改需求.md》。旧upstream文件可作为来源快照保留，未从selected.js引入的世界书列表/分组代码不会进入发布运行逻辑。详细验证与待验收项见根目录《更新报告.md》。

## 12.1 选区整合

selection-toolbar.js统一挂载原#awmInlineSelection、#pk-repo-selection、#be-float-bar及#pk-snip-action-menu，保留原根节点/按钮/事件委托/私有选区闭包，不通过克隆或代理click重写动作。startSelectionToolbar在APP_READY后独立启动，异常不阻断其他工具。原根移位时保留注释锚点，清理回原位，不复活原插件已删除的节点。pointer按下期间冻结组占位，直到click/touchend结束，保护原处理器的单次执行和弹窗输入焦点。

selection-paint.js只临时添加当前消息::selection样式，精确还原class，保护截图打码。它是安卓选区绘制兼容措施，不是已证实的设备根因。真实只读来源为用户酒馆已安装repo美化st-punch-poster 1.0.90与书摘book-excerpt 1.6.1；没有把其整套源码复制进鱼板面或更改其设置。

新增browser-tests/selection-toolbar.cjs及selection-paint.cjs。前者包含原委托时序、鼠标/触控、禁用/隐藏/自定义按钮、焦点、窄屏、根重建、换聊天/版本失效、原位恢复及正文不变；后者检查选区样式范围/还原与黑色/马赛克打码保护。
