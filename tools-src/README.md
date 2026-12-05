# 鱼板面前端工具源码（12.3）

入口是 `selected.js`，发布文件为 `../vendor/selected-tools.js`。安装 `package.json` 依赖后运行 `npm run build`，运行 `npm test` 做逻辑回归。隔离浏览器测试为 `node --test --test-concurrency=1 browser-tests/*.cjs`。可通过 AWM_PLAYWRIGHT、AWM_CHROME、AWM_JQUERY、AWM_TEST_VUE 指定本机测试依赖。

- `branch-dialog.js`、`branch-message.js`、`branch-display.js` 提供独立标签、预览、复制、完整原文追加及仅影响显示的去重。
- `swipe-history.js`、`swipe-store.js`、`swipe-backups.js` 捕获原生回复变化，使用酒馆 `/api/files/upload` 保存到账号下的独立文件，并回读核对。备份通过现有只读接口读取。聊天身份、楼层 ID 和已删除记录标记分别用于隔离、匹配及避免复活。
- `worldbook-native.js` 只读呈现实际绑定；`upstream/worldinfo/searchReplace.js` 负责查找替换与回读。手机布局由 `mobile-worldbook.js` 按需接入柏宝箱的布局、选书器、分页和展开组件。
- `selection-actions.js`、`selection-toolbar.js` 发现实际选文工具，开关存于酒馆设置。已验证可以移动的工具保留原节点和事件，其余工具原地显示或隐藏。无可发现网页控件的浏览器原生菜单不在管理范围内。
- C/U 打码、聊天记录、首页折叠、预设工具及备份恢复仍使用各自入口。逐项结果见仓库根目录《鱼板面功能修复与复检》。
