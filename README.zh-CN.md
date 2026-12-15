# CarryCheck · 离线网页交付检查

[English](README.md) · [参与贡献](CONTRIBUTING.zh-CN.md) · [识别范围](docs/coverage.md) · [MIT 许可](LICENSE)

发送交互报告、课程页面或 Three.js 漫游前，检查交付目录里是否缺少资源。CarryCheck 会沿着引用找到出错的文件和行号，提醒你哪些路径换台电脑就可能失效。

**[免登录下载单文件版](https://github.com/apxiaoqin-alt/carrycheck/releases/latest/download/CarryCheck.html)** · **[完整离线体验包](https://github.com/apxiaoqin-alt/carrycheck/releases/latest/download/CarryCheck-offline.zip)** · [下载浏览器实测报告](https://github.com/apxiaoqin-alt/carrycheck/releases/latest/download/CarryCheck-review.html) · [SHA-256 校验值](https://github.com/apxiaoqin-alt/carrycheck/releases/latest/download/SHA256SUMS.txt) · [全部版本](https://github.com/apxiaoqin-alt/carrycheck/releases)

下载后双击 `CarryCheck.html` 即可使用，无需账号、安装软件或启动服务器。选择 ZIP 的用户请先解压。完整包还包含校园示例、检查报告和中英文入门说明。检查过程只在本机进行。

## 一分钟体验

1. 打开内置示例，点击“找不到文件”，从入口页追踪到样式表和缺失的背景图。
2. 点击“查看修复后”，再点“打包 ZIP”。这个按钮只切换示例，不会修改你的项目。
3. 解压并打开 `index.html`，试试切换白昼和黄昏。包内只有页面用到的 5 个文件，未被引用的笔记保留在原目录。

## 在两种屏幕宽度下检查交互

先下载上方的实测报告，双击打开，切换桌面和手机宽度。选择“Switch to dusk”这一步，查看切换到黄昏后的截图和检查结果。报告已嵌入图片，查看时无需安装软件。

要检查自己的网页，在单文件版点“浏览器验收”，添加点击、滚动、检查元素可见或核对文字的步骤，导出 `review-plan.json`。实际运行需要完整离线包、Python 3.10+、Playwright 和 Chromium。**只运行可信页面**，这一步会执行网页脚本。

试跑示例时，解压完整包，再将其中的 `campus.zip` 解压到 `campus` 目录。在完整包根目录执行以下命令，前两行只需在首次安装时联网运行。

```sh
python -m pip install "playwright>=1.48,<2"
python -m playwright install chromium
python tools/review.py campus/index.html --plan examples/campus-review.json --out review-output
```

打开 `review-output/report.html` 逐步查看截图。用自己的页面时，替换入口和计划路径，并指定全新的输出目录。手机宽度由桌面 Chromium 模拟。分享前请检查页面内容和截图。详见[运行说明](tools/README.md)。

## 反馈与贡献

[检查误报或漏报](https://github.com/apxiaoqin-alt/carrycheck/issues/new?template=incorrect-result.yml) · [工具故障](https://github.com/apxiaoqin-alt/carrycheck/issues/new?template=bug.yml) · [改进建议](https://github.com/apxiaoqin-alt/carrycheck/issues/new?template=feature.yml)

暂时没有 GitHub 账号，也可以在工具内点“反馈与贡献”，下载 Markdown 反馈模板，离线填写。模板只预填版本和检查模式。公开提交 Issue 或 Pull Request 时需要登录 GitHub，请先移除私人路径、网址和文件内容。

第一次参与可以从复现一个问题、补充示例或改进翻译开始。参阅[中文贡献指南](CONTRIBUTING.zh-CN.md)，也可[浏览已有反馈](https://github.com/apxiaoqin-alt/carrycheck/issues)。涉及安全问题请按[私下报告指引](SECURITY.md)处理。

## 用自己的项目

选“选择项目文件夹”，将 HTML 和资源目录一起纳入。若有多个页面，按入口逐个检查。只有资源全部内嵌的页面才适合“检查单个 HTML”。浏览器没有权限通过单个文件读取旁边的图片或脚本。

| 交付方式 | 检查要点 |
| --- | --- |
| 双击打开 | 文件路径、大小写、本地模块和请求限制。适用于离线课件、报告和演示。 |
| 静态站点 | 假设目录部署在站点的根路径 `/`。保留外网依赖检查。子路径部署要另外验证。 |

扫描时不会联网或执行被检查的脚本。按提示修改源文件后，请重新选取目录。JSON 报告保留资源路径，分享前请检查敏感信息。只有错误和需复核项均为零时才能导出 ZIP。压缩包采用无压缩存储，上限含文件头共 256 MiB。

## 源码构建、命令行和自动检查

源码构建需要 Node.js 20 或以上版本。运行 `node scripts/build.mjs` 生成 `dist/CarryCheck.html`。打包和发布流程见[发布指南](docs/releases.md)。

```sh
node bin/carrycheck.mjs examples/campus --strict
node bin/carrycheck.mjs examples/campus --report review.html --pack handoff.zip
node bin/carrycheck.mjs examples/campus --mode site --entry index.html --json
node --test
```

退出码 0 表示通过所选检查，1 表示存在阻断项，2 表示输入或执行失败。`--strict` 会把需复核项也视为阻断项，`--pack` 始终要求没有待处理项。请指定尚不存在的输出文件名。仓库附带 [GitHub Action](action.yml) 和 [CI 配置](.github/workflows/ci.yml)。

## 交付前仍需验证的内容

静态检查无法覆盖所有运行时行为。普通导航链接、动态拼接的路径、GLB 扩展自定义字段、框架路径重写及内嵌数据里的二次引用都可能遗漏。多页面站点要单独核对入口。请在另一目录解压并断网试用，尤其要检查点击、切换场景、滚动加载等操作。

验收计划只会走完你指定的步骤。触控操作、画面是否符合预期，以及未列入计划的场景，仍需在目标设备上确认。
