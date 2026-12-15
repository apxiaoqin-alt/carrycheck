const $ = id => document.getElementById(id)
const payload = JSON.parse($('payload').textContent)
const glyphs = {
  folder:'M2 6a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2Z M2 10h20',
  file:'M14 2H5v20h14V7z M14 2v6h5 M9 13l-2 2 2 2 M14 13l2 2-2 2',
  help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M9 9a3 3 0 1 1 5 2c-1 1-2 1-2 3 M12 17h.01',
  feedback:'M7 18 3 22V6a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3H7Z M8 8h8 M8 13h5',
  review:'M4 3h16q2 0 2 2v14q0 2-2 2H4q-2 0-2-2V5q0-2 2-2 M2 8h20 M6 5.5h.1 M9 5.5h.1 M8 14l3 3 5-5',
  add:'M5 12h14 M12 5v14', remove:'M6 6l12 12 M6 18 18 6',
  external:'M6 18 18 6 M7 6h11v11',
  check:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M7 12l3 3 7-7',
  alert:'M12 9v4 M12 17h.01 M10.2 4 2 18a2 2 0 0 0 1.7 3h16.6a2 2 0 0 0 1.7-3L13.8 4a2.1 2.1 0 0 0-3.6 0Z',
  zip:'M3 7l9-5 9 5v10l-9 5-9-5z M3 7l9 5 9-5 M12 12v10 M7.5 4.5l9 5v4',
  arrow:'M9 6l6 6-6 6', down:'M12 3v12 M7 10l5 5 5-5 M4 16v4h16v-4',
  path:'M6 9a3 3 0 1 1 0-6 3 3 0 0 1 0 6 M18 21a3 3 0 1 1 0-6 3 3 0 0 1 0 6 M6 9v5q0 4 4 4h5',
  swap:'M3 8h17l-4-4 M21 16H4l4 4', globe:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M2 12h20 M12 2q-8 10 0 20 8-10 0-20',
  undo:'M4 5v6h6 M4 11a8 8 0 1 1 2 7'
}
const icon = k => '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="'+glyphs[k]+'"/></svg>'
const esc = value => String(value).replace(/[&<>"']/g,s=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[s])
const fmt = n => n < 1024 ? n + ' B' : n < 1048576 ? (n/1024).toFixed(1)+' KB' : (n/1048576).toFixed(1)+' MB'
let zh = !navigator.language || /^zh/i.test(navigator.language)
if (!payload.report && location.hash === '#zh') zh = true
if (location.hash === '#en') zh = false
const t = (cn,en) => zh ? cn : en

const descriptions = {
  MISSING:['找不到文件','Missing file','补齐文件，或把引用改成相对当前资源的正确路径。CSS 中的相对路径从样式表所在目录计算。','Restore the file or correct its path. Relative CSS paths start at the stylesheet’s directory.'],
  CASE:['文件名不一致','Name mismatch','实际文件名与引用的大小写或字符编码不一致。请按照下方路径统一拼写。','Match the exact case and Unicode spelling of the path below.'],
  REMOTE:['依赖外网','Network dependency','离线时无法加载。确认许可后将资源存入项目，并改用相对路径。','Save an authorized local copy and reference it with a relative path.'],
  FILE_API:['双击打开受限','File URL restriction','浏览器可能限制本地模块、请求或工作线程。可改为静态站点交付，在实际环境中验证。','Local browser policies may restrict modules, fetch or workers. Test a static deployment instead.'],
  ROOT_PATH:['根路径引用','Root-relative URL','以 / 开头的路径可能指向磁盘根目录。改用相对路径，或切换到静态站点模式。','Use a relative path for double-click delivery, or switch to site mode.'],
  BARE_IMPORT:['模块未映射','Bare import','检查 import map，或先使用构建工具打包依赖。','Check the import map or bundle the dependency first.'],
  OUTSIDE:['超出项目目录','Outside project','将所需资源移入所选目录，或改选包含依赖的上级目录。','Move the resource inside the project or select the correct parent directory.'],
  ABSOLUTE:['本机绝对路径','Absolute file path','用项目内的相对路径替换本机路径。','Replace the machine-specific path with a relative path.'],
  DYNAMIC:['动态资源需复核','Computed resource','路径在脚本运行时决定。请用断网浏览器逐一测试操作，并手动核对需要交付的资源。','The script decides which URL to load at runtime. Exercise the page offline and check the required files manually.'],
  ENCODING:['无法按 UTF-8 读取','Invalid UTF-8','请将此文本资源另存为 UTF-8。','Re-save this text asset as UTF-8.'],
  TEXT_LIMIT:['文本资源过大','Text limit','单个文本上限 128 MiB，累计 256 MiB。请拆分或外置大资源。','Limit text to 128 MiB per file and 256 MiB in total. Split or externalize large assets.'],
  INVALID_GLB:['GLB 文件头或分块无效','Invalid GLB header','检查文件是否完整，确认它是 GLB 2.0，且首个分块为 JSON。','Check for truncation and a GLB 2.0 header with a JSON first chunk.'],
  INVALID_GLTF:['模型描述无效','Invalid glTF','检查 glTF 的 JSON 和图片、缓冲区列表。','Check glTF JSON, image and buffer lists.'],
  COLLISION:['路径冲突','Path collision','避免仅以大小写或 Unicode 形式区分文件和目录。','Give files and folders distinct names across case and Unicode normalization.'],
  NONPORTABLE:['跨平台文件名受限','Non-portable name','改用兼容 Windows 的文件名，避免保留名和特殊字符。','Use portable filenames without reserved names or special characters.'],
  DIRECTORY:['引用了目录','Directory URL','直接指定目标文件名，例如 index.html。','Name the target file explicitly, for example index.html.'],
  BLOB:['临时浏览器地址','Temporary blob URL','确认此地址在每次打开页面时重新生成。','Verify that this URL is generated anew at runtime.'],
  BAD_PATH:['路径格式有误','Invalid path','用正斜线分隔文件夹，检查百分号编码。','Use forward slashes and valid percent escapes.'],
  SCHEME:['特殊协议','Unsupported protocol','检查此资源是否可离线使用。','Verify that this protocol works offline.']
}
const explanation = (issue,fix=false) => (descriptions[issue.code] || [issue.code,issue.code,'请核对引用。','Check the reference.'])[(zh?0:1)+(fix?2:0)]
let files = [], entries = [], entry = '', mode = 'file', project = '', result, source = '', tab = 'issues', selected = 0, serial = 0, limit = 120
function notice(message='') {
  $('notice').textContent = message
  $('notice').hidden = !message
}
function shell() {
  document.documentElement.lang = zh ? 'zh-CN':'en'
  document.title = 'CarryCheck · ' + t('离线交付检查','Offline delivery check')
  $('heading').textContent = t('换台电脑，网页还能打开吗？','Will your page work offline?')
  $('desc').textContent = t('检查 HTML、脚本和 3D 模型的依赖，定位缺失文件、路径错误和外网请求。','Trace HTML, scripts and 3D assets. Catch missing files, broken paths and network dependencies.')
  $('folder').innerHTML = icon('folder')+t('选择项目文件夹','Open folder')
  $('file').innerHTML = icon('file')+t('检查单个 HTML','Open HTML')
  $('drag').textContent = t('或拖放到这里','or drop here')
  $('local').textContent = t('仅在本机处理','Processed locally')
  $('guide').innerHTML = icon('help')+t('使用说明','Guide')
  $('feedback').innerHTML = icon('feedback')+t('反馈<span>与贡献</span>','Feedback')
  for (const button of document.querySelectorAll('dialog form button')) button.setAttribute('aria-label',t('关闭','Close'))
  $('lang').innerHTML = icon('globe')+t('EN','中文')
  $('foot').textContent = t('静态检查不会执行你的脚本。打包后请在目标设备上断网试用。','Scripts stay inert during analysis. Test the final bundle offline on the target device.')
  $('reset').innerHTML = icon('undo') + t('重置示例','Reset demo')
  $('instructions').innerHTML = '<h2 id="guideTitle">'+t('使用说明','Quick guide')+'</h2>'+[
    [t('1 · 选择交付目录','1 · Select the build folder'),t('选中 HTML 和所有资源所在的目录，再选择入口。单文件模式只适合资源已内嵌的页面。所有内容留在浏览器中，不会上传。','Include all assets and select your entry page. Single-file mode only sees one HTML file. Nothing is uploaded.')],
    [t('2 · 选择打开方式','2 · Select a delivery mode'),t('双击打开会检查本地文件的路径和加载限制。静态站点假设所选目录部署在站点根路径 /。','File mode checks double-click delivery. Site mode assumes deployment at the origin root /.')],
    [t('3 · 复核和打包','3 · Review and pack'),t('修复源文件后重新选择目录。没有错误和警告时可打包已追踪的资源，ZIP 上限 256 MiB。报告包含路径，分享前请检查。','Reselect the folder after editing. With no issues, export traced files up to 256 MiB as ZIP. Review paths before sharing reports.')],
    [t('检查范围','Limitations'),t('普通超链接、动态拼接、内嵌 data 内容和部分框架加载逻辑可能未被追踪。多页面网站请逐个检查入口。隐藏文件和 node_modules 会跳过。','Navigation links, computed URLs, data payloads and some framework loaders may be missed. Audit each entry separately. Hidden paths and node_modules are skipped.')]
  ].map(([a,b])=>'<b>'+a+'</b><p>'+b+'</p>').join('')
}
function openFeedback() {
  $('feedbackTitle').textContent=t('反馈与贡献','Feedback & contributions')
  $('feedbackPrivacy').textContent=t(
    '点击链接才会在新标签页打开 GitHub。提交公开反馈需要登录。不会自动上传文件或发送报告。',
    'Links open GitHub in a new tab. Sign in to post publicly. CarryCheck never sends your files or report.')
  // Keep feedback destinations fixed and report data out of links.
  const repo='https://github.com/apxiaoqin-alt/carrycheck/'
  const form='issues/new?template='
  const links=[
    [form+'incorrect-result.yml',t('检查结果有误','Report an incorrect result'),t('误报、漏报或引用路径有误','False positives, missed files or incorrect paths')],
    [form+'bug.yml',t('工具故障','Report a bug'),t('页面、命令行或 ZIP 打包异常','Problems with the app, CLI or ZIP export')],
    [form+'feature.yml',t('建议新功能','Suggest a feature'),t('说说你希望支持的交付场景','Describe what you want to deliver')],
    ['blob/main/'+t('CONTRIBUTING.zh-CN.md','CONTRIBUTING.md'),t('首次贡献指南','First contribution guide'),t('从补充测试、文档或示例开始','Start with a test, documentation or an example')]
  ]
  $('feedbackLinks').innerHTML=links.map(([path,title,summary])=>
    '<a href="'+repo+path+'" target="_blank" rel="noopener noreferrer"><span><strong>'+title+
    '</strong><small>'+summary+'</small></span>'+icon('external')+'</a>').join('')
  $('draftTitle').textContent=t('离线或没有 GitHub 账号？','Offline or without a GitHub account?')
  $('draftPrivacy').textContent=t(
    '下载后在本地填写，模板只预填版本和检查模式。',
    'Write locally. Only the version and delivery mode are filled in.')
  $('draftDownload').innerHTML=icon('down')+t('下载反馈模板 (.md)','Download template (.md)')
  $('feedbackDialog').showModal()
  $('feedbackDialog').scrollTop=0
}
function downloadDraft() {
  const draft=[
    '# CarryCheck '+t('反馈','feedback'),
    '> '+t('分享前请删除个人路径、密钥和非公开内容。','Remove personal paths, secrets and private content before sharing.'),
    '- '+t('版本','Version')+' · '+$('version').textContent+'\n- '+t('检查模式','Delivery mode')+' · '+(mode==='site'?'site':'file'),
    '## '+t('问题或功能建议','Issue or feature request'),
    '## '+t('操作系统与浏览器或 Node 版本','OS and browser or Node version'),
    '## '+t('最小示例与复现步骤','Minimal example and steps to reproduce'),
    '## '+t('实际结果和问题代码（如有）','Actual result and issue code, if applicable'),
    '## '+t('预期结果或希望支持的场景','Expected result or desired workflow'),
    ''
  ].join('\n\n')
  save(new Blob([draft],{type:'text/markdown;charset=utf-8'}),'carrycheck-feedback.md')
}
const isSample = () => source === 'broken' || source === 'fixed'

// This editor only writes a plan. Never load the user's page or copy scan data
// into the plan. Drafts live in memory until this tab is refreshed or closed.
const review = {steps:[], undo:null}
function openReview() {
  $('reviewTitle').textContent=t('浏览器验收计划','Browser checks')
  $('reviewIntro').textContent=t(
    '在本机编排验收步骤。这里只导出计划，不会运行网页或上传文件。',
    'Build a plan locally. This editor never runs your page or uploads files.')
  $('reviewSizes').textContent=t('屏幕尺寸','Viewport sizes')
  $('reviewDesktopLabel').textContent=t('电脑','Desktop')
  $('reviewPhoneLabel').textContent=t('手机','Phone')
  $('reviewCampus').textContent=t('使用校园示例','Campus example')
  $('reviewClear').textContent=t('清空步骤','Clear steps')
  $('reviewUndo').innerHTML=icon('undo')+t('撤销清空','Undo clear')
  $('reviewAdd').innerHTML=icon('add')+t('添加步骤','Add step')
  $('reviewEmptyText').textContent=t(
    '留空即可只检查页面加载。用校园示例试试切换白昼和黄昏。',
    'Leave this empty to check page load only. Try the campus example to switch between day and dusk.')
  $('reviewHint').textContent=t(
    '每个尺寸按顺序执行。用 CSS 选择器定位一个元素，例如 #menu。文字检查区分大小写。',
    'Steps run in order at each size. Match one element per CSS selector, e.g. #menu. Text checks are case-sensitive.')
  $('reviewRun').textContent=t('如何运行','Run the plan')
  $('reviewTrust').textContent=t(
    '仅测试可信网页。按指南配置 Python 和 Playwright。在离线包根目录保存计划，将 campus.zip 解压到 campus 文件夹，然后在根目录运行命令。',
    'Use trusted pages only. Set up Python and Playwright. In the offline kit’s root, save the plan, extract campus.zip to campus/ and run this command.')
  $('reviewPaths').textContent=t(
    '测试自己的页面时，替换 campus/index.html 和示例步骤。每次指定新的输出目录。分享前检查计划和截图中的隐私信息。',
    'For your own page, replace campus/index.html and the example steps. Use a new output folder each run. Check plans and screenshots for private details before sharing.')
  $('reviewDocs').innerHTML=t('安装与运行指南 · GitHub','Setup guide · GitHub')+icon('external')
  $('reviewDownload').innerHTML=icon('down')+t('导出验收计划','Export plan')
  renderReviewSteps()
  $('reviewDialog').showModal()
  $('reviewBody').scrollTop=0
}
function reviewViewports() {
  const sizes=[]
  if ($('reviewDesktop').checked) sizes.push({name:'Desktop',width:1366,height:768})
  if ($('reviewPhone').checked) sizes.push({name:'Phone',width:390,height:844})
  return sizes
}
function reviewStatus(message='', invalid=null) {
  const status=$('reviewMessage')
  for (const el of $('reviewDialog').querySelectorAll('[aria-invalid]')) el.removeAttribute('aria-invalid')
  status.textContent=message || t('计划文件','Plan file')+' · review-plan.json'
  status.classList.toggle('invalid',Boolean(invalid))
  if (invalid) {
    invalid.setAttribute('aria-invalid','true')
    invalid.focus()
  }
}
function renderReviewSteps() {
  const count=review.steps.length
  $('reviewStepsTitle').textContent=t('验收步骤','Steps')+' · '+count+'/8'
  $('reviewAdd').disabled=count>=8
  $('reviewClear').hidden=$('reviewHint').hidden=!count
  $('reviewEmpty').hidden=$('reviewCampus').hidden=!!count
  $('reviewUndo').hidden=!review.undo
  reviewStatus()
  const actions={click:t('点击','Click'),visible:t('确认可见','Is visible'),scroll:t('滚动至','Scroll to'),text:t('包含文字','Has text')}
  const options=Object.entries(actions).map(([key,label])=>'<option value="'+key+'">'+label+'</option>').join('')
  $('reviewSteps').replaceChildren()
  review.steps.forEach((step,i)=>{
    const row=document.createElement('div')
    row.className='review-step'
    row.dataset.index=i
    const number=t('第 '+(i+1)+' 步','Step '+(i+1))
    row.setAttribute('role','group')
    row.setAttribute('aria-label',number)
    const control=(edit,label,disabled=false)=>'<button data-edit="'+edit+'" aria-label="'+label+' · '+number+
      '" title="'+label+'"'+(disabled?' disabled':'')+'>'+icon(edit==='remove'?'remove':'arrow')+'</button>'
    row.innerHTML='<span class="review-index" aria-hidden="true">'+(i+1)+'</span>'+
      '<label><span>'+t('步骤名称','Step name')+'</span><input name="name" placeholder="'+t('展开菜单','Open menu')+'"></label>'+
      '<label><span>'+t('操作','Action')+'</span><select name="action">'+options+'</select></label>'+
      '<label class="review-selector"><span>'+t('CSS 选择器','CSS selector')+'</span><input class="mono" name="selector" placeholder="#menu" spellcheck="false"></label>'+
      '<div class="review-edits">'+control('up',t('上移','Move up'),!i)+control('down',t('下移','Move down'),i===count-1)+
      control('remove',t('移除','Remove'))+'</div>'+
      '<label class="review-text"><span>'+t('预期文字','Expected text')+'</span><input name="text" placeholder="'+t('元素中应出现的文字','Text to find in the element')+'"></label>'
    // Set user-entered strings as values, never as markup.
    for (const field of row.querySelectorAll('[name]')) {
      field.setAttribute('aria-describedby','reviewMessage')
      field.autocomplete='off'
      field.value=step[field.name] ?? ''
      if (field.name==='selector') field.title=field.value
    }
    row.querySelector('.review-text').hidden=step.action!=='text'
    $('reviewSteps').append(row)
  })
}
function focusReviewStep(i,edit) {
  const row=$('reviewSteps').children[i]
  if (!row) return $('reviewAdd').focus()
  const button=row.querySelector('[data-edit="'+edit+'"]')
  const target=button && !button.disabled ? button : row.querySelector('[name=name]')
  target.focus({preventScroll:true})
  row.scrollIntoView({block:'nearest'})
}
function updateReviewField(e) {
  const field=e.target, row=field.closest('.review-step')
  if (!row || !field.name) return
  review.steps[row.dataset.index][field.name]=field.value
  if (field.name==='selector') field.title=field.value
  if (field.name==='action') row.querySelector('.review-text').hidden=field.value!=='text'
  reviewStatus()
}
$('reviewSteps').oninput=$('reviewSteps').onchange=updateReviewField
$('reviewDesktop').onchange=$('reviewPhone').onchange=()=>reviewStatus()
$('reviewSteps').onclick=e=>{
  const button=e.target.closest('[data-edit]')
  if (!button || button.disabled) return
  const i=Number(button.closest('.review-step').dataset.index), edit=button.dataset.edit
  const [step]=review.steps.splice(i,1)
  const target=edit==='up'?i-1:edit==='down'?i+1:Math.min(i,review.steps.length-1)
  if (edit!=='remove') review.steps.splice(target,0,step)
  renderReviewSteps()
  focusReviewStep(target,edit)
}
$('reviewAdd').onclick=()=>{
  if (review.steps.length>=8) return
  review.undo=null
  review.steps.push({name:'',action:'click',selector:''})
  renderReviewSteps()
  focusReviewStep(review.steps.length-1)
}
$('reviewCampus').onclick=()=>{
  review.undo=null
  review.steps=[
    {name:t('切换至黄昏','Switch to dusk'),action:'click',selector:"[data-time='dusk']"},
    {name:t('确认黄昏模式','Verify dusk'),action:'visible',selector:"body.dusk [data-time='dusk'][aria-pressed='true']"},
    {name:t('切换至白昼','Return to daylight'),action:'click',selector:"[data-time='day']"},
    {name:t('确认白昼模式','Verify daylight'),action:'visible',selector:"body:not(.dusk) [data-time='day'][aria-pressed='true']"}
  ]
  renderReviewSteps()
  $('reviewClear').focus()
  $('reviewSteps').firstElementChild.scrollIntoView({block:'nearest'})
}
$('reviewClear').onclick=()=>{
  review.undo=review.steps
  review.steps=[]
  renderReviewSteps()
  $('reviewUndo').focus()
}
$('reviewUndo').onclick=()=>{
  review.steps=review.undo
  review.undo=null
  renderReviewSteps()
  $('reviewClear').focus()
}
function plainCSS(selector) {
  if (selector.includes('>>') || /^(?:css|xpath|text|id|role)\s*=|:(?:visible|has-text|text(?:-is|-matches)?|nth-match|light|left-of|right-of|above|below|near|playwright[-\w]*)\b/i.test(selector)) return false
  // Parse syntax on an empty, detached fragment. Never use the editor or a
  // local file as the target page.
  try { document.createDocumentFragment().querySelector(selector); return true }
  catch { return false }
}
function shortPrintable(value,limit) {
  // Match the runner's Unicode code point limits and printable characters.
  return value.length>0 && [...value].length<=limit && !/[\p{C}\p{Z}]/u.test(value.replaceAll(' ',''))
}
$('reviewDownload').onclick=()=>{
  const viewports=reviewViewports(), steps=[]
  if (!viewports.length) return reviewStatus(t('请至少选择一个尺寸。','Select at least one viewport.'),$('reviewDesktop'))
  for (const [i,raw] of review.steps.entries()) {
    const row=$('reviewSteps').children[i]
    const invalid=(key,cn,en)=>reviewStatus(t('第 '+(i+1)+' 步 · '+cn,'Step '+(i+1)+' · '+en),row.querySelector('[name='+key+']'))
    const step={name:raw.name.trim(),action:raw.action,selector:raw.selector.trim()}
    if (!shortPrintable(step.name,60)) return invalid('name','名称请填 1–60 个可打印字符。','Use 1–60 printable characters for the name.')
    if (!shortPrintable(step.selector,300) || !plainCSS(step.selector)) {
      return invalid('selector','请填有效的 CSS 选择器，最多 300 个字符。','Enter a valid CSS selector of up to 300 characters.')
    }
    if (step.action==='text') {
      step.text=(raw.text || '').trim()
      if (!shortPrintable(step.text,200)) return invalid('text','预期文字请填 1–200 个可打印字符。','Use 1–200 printable characters for expected text.')
    }
    steps.push(step)
  }
  const json=JSON.stringify({version:1,viewports,steps},null,2)+'\n'
  save(new Blob([json],{type:'application/json'}),'review-plan.json')
  reviewStatus(t('已导出 review-plan.json。下一步请在本地运行。','Exported review-plan.json. Run it locally when ready.'))
}

function demo(fixed) {
  const texts = {...payload.example}
  if (!fixed) {
    texts['index.html'] = texts['index.html'].replace('assets/mark.svg','assets/Mark.svg').replace('</head>','  <link rel="stylesheet" href="https://cdn.example.org/fonts.css">\n</head>')
    texts['styles/view.css'] = texts['styles/view.css'].replace('../assets/campus.svg','../assets/missing.svg')
  }
  const data = Object.entries(texts).map(([path,text])=>{
    const bytes = new TextEncoder().encode(text)
    return {path,size:bytes.length,read:async()=>bytes}
  })
  return load(data,'',fixed ? 'fixed' : 'broken')
}
async function load(data,label,type) {
  const pages = data.map(f=>f.path).filter(p=>/\.x?html?$/i.test(p)).sort((a,b)=>a.length-b.length || a.localeCompare(b))
  if (!pages.length) { notice(t('未找到 HTML 入口，请选择含网页文件的目录。','No HTML entry found. Choose a folder containing a web page.')); return }
  const home = pages.includes('index.html') ? 'index.html' : pages.find(p=>/(^|\/)index\.html?$/i.test(p)) || pages[0]
  await scan(data, home, mode, label, type, pages)
}
async function scan(input, home, delivery, label=project, type=source, pages=entries) {
  const id = ++serial
  notice(t('正在检查本机文件…','Checking local files…'))
  try {
    await new Promise(resolve=>setTimeout(resolve,10))
    const next = await audit(input,{entry:home,mode:delivery})
    if (serial !== id) return
    files=input; entries=pages; entry=home; mode=delivery; project=label; source=type; result=next
    notice()
    resetResults()
  } catch(error) {
    if (serial !== id) return
    notice(t('检查失败，仍显示上一次结果。','Scan failed. Showing previous result. ') + error.message)
    if (result) render()
  }
}
function resetResults() {
  selected=0; tab=result.issues.length ? 'issues':'files';limit=120
  render()
}
function render() {
  if (!result) return
  const errors=result.issues.filter(i=>i.level==='error').length
  const warnings=result.issues.length-errors
  const state=errors?'error':warnings?'warning':'success'
  const title=errors?t('发现 '+errors+' 处错误',errors+' error'+(errors===1?'':'s')+' found'):warnings?t('有 '+warnings+' 项需复核',warnings+' to review'):t('静态检查通过','Static checks passed')
  const sample=isSample(), report=source==='report'
  const name = sample?t('澄湖校园漫步','Chenghu campus walk'):project || entry
  const summary = errors || warnings ? t('修复后重新检查，再打包交付。','Resolve findings and recheck before packing.'):t('仅打包当前入口追踪到的文件。','Only traced dependencies will be included.')
  const metric=(label,value)=>'<div class="stat"><small>'+label+'</small><strong>'+value+'</strong></div>'
  const choose = entries.length>1 ? '<select aria-label="'+t('入口','Entry')+'" id="entry">'+entries.map(p=>'<option'+(entry===p?' selected':'')+' value="'+esc(p)+'">'+esc(p)+'</option>').join('')+'</select>' : ''
  const delivery = (m,label)=>'<button data-mode="'+m+'" aria-pressed="'+(mode===m)+'" class="'+(mode===m?'on':'')+'" '+(report?'disabled':'')+'>'+label+'</button>'
  $('workspace').innerHTML='<div class="bar"><h2>'+esc(name)+'</h2>'+
    (sample?'<span class="tag">'+t('内置示例','Demo')+'</span>':report?'<span class="tag">'+t('只读报告','Saved report')+'</span>':'')+choose+'<div class="grow"></div>'+
    (sample?'<button id="swap">'+icon('swap')+(source==='broken'?t('查看修复后','View fixed version'):t('查看修复前','View broken version'))+'</button>':'')+
    '<button id="review" aria-haspopup="dialog" aria-controls="reviewDialog">'+icon('review')+t('浏览器验收','Browser checks')+'</button>'+
    '<div class="switch">'+delivery('file',t('双击打开','File'))+delivery('site',t('静态站点','Site'))+'</div></div>'+
    '<section class="panel"><div class="summary"><div class="signal"><span class="emblem '+state+'">'+icon(result.issues.length?'alert':'check')+
    '</span><div><b>'+title+'</b><div class="sub">'+(report?t('报告不含项目文件。','Source files are not embedded.'):summary)+'</div></div></div>'+
    '<div class="metrics">'+metric(t('已追踪 / 总文件','Traced / total'),result.files.length+' / '+result.totalFiles)+metric(t('已追踪大小','Traced size'),fmt(result.bytes))+'</div>'+
    '<div class="exports"><button id="save">'+icon('down')+t('导出 JSON','Save JSON')+'</button>'+
    (report?'':'<button class="primary" id="pack" '+(result.issues.length?'disabled':'')+'>'+icon('zip')+t('打包 ZIP','Pack ZIP')+'</button>')+
    '</div></div><div class="split"><div class="records"><div class="tabs" id="tabs"></div><div class="rows" id="rows"></div></div><div id="detail" class="detail"></div></div></section>'
  if (sample) $('swap').onclick=()=>demo(source==='broken')
  $('review').onclick=openReview
  if ($('entry')) $('entry').onchange=e=>scan(files,e.target.value,mode)
  for (const b of document.querySelectorAll('[data-mode]')) b.onclick=()=>scan(files,entry,b.dataset.mode)
  $('save').onclick=()=>save(new Blob([JSON.stringify(result,null,2)],{type:'application/json'}),'carrycheck.json')
  if ($('pack')) $('pack').onclick=pack
  list()
}
function list() {
  $('tabs').innerHTML=[['issues',t('问题','Findings'),result.issues.length],['files',t('已追踪文件','Files'),result.files.length],['edges',t('引用关系','Links'),result.edges.length]].map(([k,label,count])=>
    '<button data-tab="'+k+'" class="'+(tab===k?'active':'')+'" aria-pressed="'+(tab===k)+'">'+label+'<em>'+count+'</em></button>').join('')
  for (const b of $('tabs').children) b.onclick=()=>{tab=b.dataset.tab;selected=0;limit=120;list();$('rows').scrollTop=0}
  const items=result[tab]
  $('rows').innerHTML=items.slice(0,limit).map((it,n)=>{
    const finding=tab==='issues', file=tab==='files'
    const label=finding?explanation(it):file?it.path:it.target
    const sub=file?fmt(it.size)+(it.path===entry?' · '+t('入口','Entry'):''):it.source+':'+it.line+'  ·  '+(finding?it.target:it.via)
    const badge=finding?'<span class="pill '+it.level+'">'+(it.level==='error'?t('错误','Error'):t('复核','Review'))+'</span>':icon(file?'file':'path')
    return '<button class="row '+(n===selected?'current':'')+'" data-n="'+n+'" aria-pressed="'+(n===selected)+'">'+badge+'<span class="label"><b>'+esc(label)+'</b><small class="mono">'+esc(sub)+'</small></span>'+icon('arrow')+'</button>'
  }).join('')+(items.length>limit?'<button id="more">'+t('加载更多','Load more')+'</button>':'')+
    (items.length?'':'<p class="empty">'+t('此处暂无记录。','No entries here.')+'</p>')
  if ($('more')) $('more').onclick=()=>{limit+=120;list()}
  for(const b of document.querySelectorAll('[data-n]')) b.onclick=()=>{
    selected=Number(b.dataset.n)
    for(const row of $('rows').children) {
      row.classList.toggle('current',row===b)
      row.setAttribute('aria-pressed',row===b?'true':'false')
    }
    detail()
  }
  detail()
}
function detail() {
  const it=result[tab][selected]
  if (!it) { $('detail').textContent=t('选择其他标签查看依赖详情。','Select another tab for details.');return }
  const target=tab==='files'?it.path:it.source
  const parents=new Map()
  for (const edge of result.edges) if (!parents.has(edge.target)) parents.set(edge.target,edge)
  const chain=[], seen=new Set()
  let p=target
  while(p&&!seen.has(p)) {
    seen.add(p);chain.push(p)
    if(p===entry) break
    p=parents.get(p)?.source
  }
  const points=chain.reverse().map((name,i)=>({name,info:i===0?t('入口','Entry'):parents.get(name)?.via || ''}))
  if (tab!=='files') points.push({name:it.target||it.code,info:it.via+' · L'+it.line})
  const finding=tab==='issues'
  const info=finding?explanation(it,true):t('这是从入口到该文件的一条引用路径。','One path from the entry to this file.')
  const pathHtml=points.map((q,i)=>'<div class="pathRow '+(i===points.length-1?'end '+(it.level||'success'):'')+'"><i></i><span class="mono">'+esc(q.name)+'</span><small>'+esc(q.info)+'</small></div>').join('')
  $('detail').innerHTML='<h3>'+icon('path')+t('引用路径','Reference path')+(finding?'<code>'+esc(it.code)+'</code>':'')+'</h3><div>'+pathHtml+'</div>'+
    '<div class="fix"><b>'+ (finding?t('修复建议','Suggested fix'):t('文件详情','Details'))+'</b>'+esc(info)+(it.hint?'<code>'+esc(it.hint)+'</code>':'')+
    (tab==='files'?'<code>'+fmt(it.size)+' · '+result.edges.filter(e=>e.target===it.path).length+t(' 处引用',' incoming links')+'</code>':'')+'</div>'+
    (finding?'<button id="dispute" class="textbtn" aria-haspopup="dialog" aria-controls="feedbackDialog">'+icon('feedback')+t('检查结果有误？','Incorrect result?')+'</button>':'')
  if (finding) $('dispute').onclick=openFeedback
}
function save(blob,name) {
  const a=document.createElement('a')
  a.href=URL.createObjectURL(blob);a.download=name;a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
async function pack() {
  if(result.issues.length || source==='report') return
  const btn=$('pack'), linked=new Set(result.files.map(f=>f.path))
  btn.disabled=true
  try {
    const out=await makeZip(files.filter(f=>linked.has(f.path)))
    save(new Blob([out],{type:'application/zip'}),'carrycheck-bundle.zip')
  } catch(e) { notice(t('导出失败。','Export failed. ')+e.message) }
  finally { btn.disabled=false }
}
function ingest(items) {
  if (!items.length) return
  const paths=items.map(f=>f.webkitRelativePath || f.name)
  const folder=paths[0].includes('/')?paths[0].split('/')[0]:''
  const prefix=folder && paths.every(p=>p.startsWith(folder+'/')) ? folder+'/' : ''
  const data=items.map((f,i)=>({path:paths[i].slice(prefix.length),size:f.size,read:async()=>new Uint8Array(await f.arrayBuffer()),
    readRange:async(start,end)=>new Uint8Array(await f.slice(start,end).arrayBuffer())}))
    .filter(f=>!f.path.split('/').some(part=>part.startsWith('.')||part==='node_modules'))
  return load(data,prefix?folder:'','local')
}
async function dropFolder(item,base,items) {
  if (item.name.startsWith('.') || item.name==='node_modules') return
  const path=base+item.name
  if (item.isFile) {
    const file=await new Promise((res,rej)=>item.file(res,rej))
    items.push({webkitRelativePath:path,size:file.size,arrayBuffer:()=>file.arrayBuffer(),slice:(a,b)=>file.slice(a,b)})
  } else if(item.isDirectory) {
    const reader=item.createReader()
    while(true) {
      const chunk=await new Promise((res,rej)=>reader.readEntries(res,rej))
      if (!chunk.length) break
      for(const child of chunk) await dropFolder(child,path+'/',items)
    }
  }
}
for (const [id,input] of [['folder','pickFolder'],['file','pickFile']]) {
  $(id).onclick=()=>$(input).click()
  $(input).onchange=e=>{ingest([...e.target.files]);e.target.value=''}
}
document.ondragover=e=>{e.preventDefault();$('drop').classList.add('over')}
document.ondragleave=()=>$('drop').classList.remove('over')
document.ondrop=async e=>{
  e.preventDefault();$('drop').classList.remove('over')
  const roots=[...e.dataTransfer.items].map(it=>it.webkitGetAsEntry?.()).filter(Boolean)
  if (!roots.length) { ingest([...e.dataTransfer.files]);return }
  const items=[]
  try { for (const root of roots) await dropFolder(root,'',items); await ingest(items) }
  catch { notice(t('无法读取，请使用文件夹选择按钮。','Drop failed. Use Open folder instead.')) }
}
$('lang').onclick=()=>{zh=!zh;shell();render()}
$('guide').onclick=()=>$('help').showModal()
$('feedback').onclick=openFeedback
$('draftDownload').onclick=downloadDraft
$('reset').onclick=()=>{mode='file';demo(false)}
shell()
if (payload.report) {
  source='report';result=payload.report;entry=result.entry;mode=result.mode;resetResults()
} else demo(false)
