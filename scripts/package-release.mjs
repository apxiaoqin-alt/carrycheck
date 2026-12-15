import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { audit } from '../src/audit.mjs'
import { makeZip } from '../src/zip.mjs'
import { build, fixture } from './build.mjs'

const file = (path, bytes) => ({path, size:bytes.length, read:async () => bytes})
const utf8 = text => Buffer.from(text.replaceAll('\r\n','\n'), 'utf8')
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')
const start = version => `CarryCheck v${version}

打开 CarryCheck.html 即可使用。无需登录、安装或联网。
选择“查看修复后”，再点“打包 ZIP”。解压并打开 index.html 可切换白昼和黄昏。
example-report.html 是已修复示例的检查结果。campus.zip 是可供你检查的校园示例。
要测试自己的页面，请选择整个交付目录。扫描不会上传文件。
浏览器验收（可选）
在工具里点“浏览器验收”，可编辑步骤并导出计划。实际运行需要 Python 3.10+、Playwright 和 Chromium。
仅对可信页面执行测试。先按 tools/README.md 安装依赖，再将 campus.zip 解压为 campus 文件夹。
在本目录中运行下列命令，打开 review-output/report.html 查看桌面与手机宽度下的截图。
python tools/review.py campus/index.html --plan examples/campus-review.json --out review-output
截图会包含页面可见内容，请在分享前检查。

如需反馈，打开“反馈与贡献”。可以先保存 Markdown 草稿，稍后登录 GitHub 提交。

Open CarryCheck.html in a desktop browser. No account, installation or network required.
Select View fixed version, then Pack ZIP. Extract the archive and open index.html to try the day and dusk modes.
example-report.html contains the fixed sample results. Extract campus.zip to try a folder scan.
Select your own build folder to check a project. Scans do not upload files.
Optional browser checks
Use Browser checks in the app to design an interaction plan. Read tools/README.md for the Python, Playwright and Chromium setup.
Only run trusted pages. Extract campus.zip to campus/ next to this file. Run the command below and open review-output/report.html.
python tools/review.py campus/index.html --plan examples/campus-review.json --out review-output
Screenshots include visible page data. Check the report before sharing.

Use the feedback panel to save a local Markdown draft. Posting it on GitHub requires sign-in.

https://github.com/apxiaoqin-alt/carrycheck
`

// Assemble only explicit, in-memory inputs. Never archive the user's dist/ directory.
export async function releaseAssets() {
  const {version} = JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8'))
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('Expected a stable package version')
  const app = utf8(await build())
  if (!app.includes('id="version">v'+version+'<')) throw new Error('App and package versions differ')
  const demo = Object.entries(await fixture()).map(([path,text])=>file(path,utf8(text)))
  const report = await audit(demo)
  if (report.issues.length) throw new Error('Campus example has findings')
  const traced = new Set(report.files.map(item => item.path))
  const campus = await makeZip(demo.filter(item => traced.has(item.path)))
  // Include the runner but never include local screenshots or review output.
  const reviewFiles = ['tools/README.md', 'tools/review.py', 'tools/runner.py', 'tools/smoke.py',
    'tools/review-report.html', 'examples/campus-review.json']
  const review = await Promise.all(reviewFiles.map(async path =>
    file(path, utf8(await readFile(new URL('../' + path, import.meta.url), 'utf8')))))
  const kit = await makeZip([
    ...review,
    file('CarryCheck.html',app),
    file('START-HERE.txt',utf8(start(version))),
    file('example-report.html',utf8(await build(report))),
    file('campus.zip',campus),
    file('LICENSE',utf8(await readFile(new URL('../LICENSE',import.meta.url),'utf8')))
  ])
  const result = new Map([['CarryCheck.html',app], ['CarryCheck-offline.zip',kit]])
  const sums = [...result].map(([name,bytes])=>sha256(bytes)+'  '+name+'\n').join('')
  result.set('SHA256SUMS.txt',utf8(sums))
  return result
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const assets = await releaseAssets()
  const directory = join('dist','release')
  await mkdir(directory,{recursive:true})
  for (const [name, bytes] of assets) await writeFile(join(directory,name),bytes)
  console.log(assets.get('SHA256SUMS.txt').toString().trimEnd())
}
