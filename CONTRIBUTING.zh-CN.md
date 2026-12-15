# 参与 CarryCheck

[English guide](CONTRIBUTING.md) · [项目介绍](README.zh-CN.md) · [搜索已有反馈](https://github.com/apxiaoqin-alt/carrycheck/issues?q=is%3Aissue)

你可以帮忙试用、改进说明、校对翻译或修复问题。中文和英文都可以。浏览公开反馈无需登录，发表评论、提交 Issue 或发起 Pull Request 需要登录 GitHub。

## 选择反馈入口

| 遇到的情况 | 提交入口 |
| --- | --- |
| 明明缺了贴图却检查通过，或已有文件被误判为缺失 | [报告误报或漏报](https://github.com/apxiaoqin-alt/carrycheck/issues/new?template=incorrect-result.yml) |
| 页面打不开、导出 ZIP 失败或命令行异常退出 | [报告工具故障](https://github.com/apxiaoqin-alt/carrycheck/issues/new?template=bug.yml) |
| 希望支持新的资源类型，或有界面、文档改进建议 | [提出改进建议](https://github.com/apxiaoqin-alt/carrycheck/issues/new?template=feature.yml) |

如果已有相同问题，可以在原帖补充新的复现条件。涉及安全漏洞时请按[私下报告指引](SECURITY.md)处理。

## 第一次试用，无需写代码

1. 按[中文说明](README.zh-CN.md)打开单文件工具。点击内置示例中缺失背景图的那条错误，检查引用路径是否经过 `styles/view.css`。
2. 点击“查看修复后”和“打包 ZIP”，解压到新目录。断网后打开 `index.html`，试试能否切换白昼与黄昏。
3. 如果某一步失败，告诉我们卡在哪一步、你看到的现象、CarryCheck 版本、浏览器和操作系统。建议修改文案时，贴出原文并给出你觉得更清楚的表达。

Issue 和 Pull Request 对所有人公开。请只分享有权公开的最小示例。将真实项目名、内网网址、密钥和个人路径替换为示例内容，检查截图和日志片段是否已脱敏。请勿直接上传私有工程或原始报告。

## 提交修改

先 Fork 仓库，在自己的分支上修改。校对文档或翻译可以直接使用 GitHub 网页编辑器，并在预览里检查排版与链接。修改代码时，请使用 Node.js 20 或以上版本，在项目根目录运行以下命令。核心功能无需安装 npm 依赖。

```sh
node --test
node scripts/build.mjs
node bin/carrycheck.mjs dist --entry CarryCheck.html --strict
```

- 用小样例复现问题。解析相关测试放在 `test/extract.test.mjs`，路径解析放在 `test/audit.test.mjs`。新增规则时加一个不应触发的对照案例，参见[识别范围](docs/coverage.md)。
- 静态检查应保持离线且不执行输入脚本。修改模块导出时同步检查单文件构建脚本和测试。改界面文案时核对中英文显示。
- 涉及浏览器行为时，先按[说明配置 Playwright](tools/README.md)，构建 HTML 后运行 `python -m unittest discover -s tools -v`。仅使用可信测试样例。

向 `main` 分支[发起 Pull Request](https://github.com/apxiaoqin-alt/carrycheck/compare)。来自个人 Fork 的修改可选择 **compare across forks**。说明用户能看到的变化、关联的 Issue、已经验证和未能测试的部分。贡献采用 [MIT 许可](LICENSE)。

## 维护者说明

用最小示例复现反馈，修复时补充回归测试，并记录行为变化。准备版本时参阅[发布指南](docs/releases.md)。
