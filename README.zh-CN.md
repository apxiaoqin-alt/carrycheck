# CarryCheck · 离线网页交付检查

[English](README.md) · [识别范围](docs/coverage.md) · [贡献指南](CONTRIBUTING.md) · [MIT 许可](LICENSE)

把交互报告、课程页面或 Three.js 漫游发给别人之前，先检查网页依赖的文件是否都在交付目录里。工具会显示引用路径、文件名、行号和修改建议。比如模型丢了一张贴图，可以从入口页追到脚本、glTF 模型和贴图地址。

## 先用示例走一遍

**直接下载成品**。登录 GitHub，打开 [CarryCheck 构建记录](https://github.com/apxiaoqin-alt/carrycheck/actions/workflows/ci.yml)。选择 `main` 分支最近一次通过的任务，在页面下方的 **Artifacts** 下载 `carrycheck-offline`。解压后打开 `CarryCheck.html`。压缩包还包含示例报告和校园演示包。

如果已下载 `CarryCheck.html`，用桌面版浏览器直接打开。从源码构建只需要 Node.js 20 及以上版本，在项目根目录执行以下命令。

```sh
node scripts/build.mjs
```

1. 打开 `dist/CarryCheck.html`。内置的虚构校园示例有三处错误，分别是外网样式、图标大小写不符、背景图缺失。
2. 点击第三条问题。右侧会显示哪个样式表引用了缺失的图片及其所在行。
3. 点击“查看修复后”，切换到已修正的示例。此按钮仅切换示例，原始项目不会被修改。
4. 点击“打包 ZIP”，解压后打开 `index.html`，可切换白昼和黄昏。包内含 5 个文件，未被引用的 `notes.txt` 会留在原目录。

## 用自己的项目

选“选择项目文件夹”，将 HTML 和资源目录一起纳入。若有多个页面，按入口逐个检查。只有资源全部内嵌的页面才适合“检查单个 HTML”。浏览器没有权限通过单个文件读取旁边的图片或脚本。

| 交付方式 | 检查要点 |
| --- | --- |
| 双击打开 | 文件路径、大小写、本地模块和请求限制。适用于离线课件、报告和演示。 |
| 静态站点 | 假设目录部署在站点的根路径 `/`。保留外网依赖检查。子路径部署要另外验证。 |

扫描时不会联网或执行被检查的脚本。按提示修改源文件后，请重新选取目录。JSON 报告保留资源路径，分享前请检查敏感信息。只有错误和需复核项均为零时才能导出 ZIP。压缩包采用无压缩存储，上限含文件头共 256 MiB。

## 命令行和自动检查

```sh
node bin/carrycheck.mjs examples/campus --strict
node bin/carrycheck.mjs examples/campus --report review.html --pack handoff.zip
node bin/carrycheck.mjs examples/campus --mode site --entry index.html --json
node --test
```

退出码 0 表示通过所选检查，1 表示存在阻断项，2 表示输入或执行失败。`--strict` 会把需复核项也视为阻断项，`--pack` 始终要求没有待处理项。请指定尚不存在的输出文件名。仓库附带 [GitHub Action](action.yml) 和 [CI 配置](.github/workflows/ci.yml)。

## 交付前仍需验证的内容

静态检查无法覆盖所有运行时行为。普通导航链接、动态拼接的路径、GLB 扩展自定义字段、框架路径重写及内嵌数据里的二次引用都可能遗漏。多页面站点要单独核对入口。请在另一目录解压并断网试用，尤其要检查点击、切换场景、滚动加载等操作。

对可信页面，可用[可选的浏览器检查](tools/README.md)验证首屏。该步骤会执行页面脚本。浏览器检查也无法自动走完全部交互。
