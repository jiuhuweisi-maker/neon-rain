import {readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync, renameSync, readdirSync, mkdtempSync} from 'node:fs'
import {resolve,join,dirname,basename} from 'node:path'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import {parseArgs} from 'node:util'
import {catalog} from '../song-catalog.js'
import {encode,decode} from './osu-codec.mjs'

const root=resolve(import.meta.dirname,'..')
const read=f=>readFileSync(f,'utf8')
const write=(f,s)=>writeFileSync(f,s,{flag:'wx'})
const hash=file=>createHash('sha256').update(readFileSync(file)).digest('hex')
const both=(id,diff)=>{
  const entry=catalog.find(e=>e.id===id)
  if(!entry?.directory || !['easy','hard'].includes(diff)) throw Error('请选择已就绪曲目与 easy/simple 或 hard')
  const dir=join(root,'public',entry.directory)
  const manifest=read(join(dir,'manifest.json'))
  const meta=JSON.parse(manifest)
  const file=meta.charts[diff].file
  const audio=join(root,'public',meta.audioUrl)
  return {dir,entry,file,audio,manifest,chart:read(join(dir,file))}
}
export function source(id,diff) {
  const {manifest,chart,audio}=both(id,diff)
  return {version:1,id,diff,manifest,chart,audioHash:hash(audio)}
}
function fresh(out) {
  const dir=resolve(out)
  mkdirSync(dirname(dir),{recursive:true})
  if(existsSync(dir)) throw Error('目录已存在。请用新的 --out 路径，避免覆盖：'+dir)
  mkdirSync(dir)
  return dir
}
function launcher(dir) {
  if(process.platform!=='win32') return
  const cmd=['@echo off','setlocal DisableDelayedExpansion','chcp 65001 >nul',
    '"'+process.execPath+'" "'+fileURLToPath(import.meta.url)+'" preview "%~1" --project "%~dp0."',
    'if errorlevel 1 pause',''].join('\r\n')
  write(join(dir,'preview.cmd'),cmd)
}
function exportMap(id,diff,options) {
  const base=source(id,diff)
  const {audio,file}=both(id,diff)
  if(options.from) {
    const prev=JSON.parse(read(join(options.from,'original.nr.json')))
    if(prev.id!==id || prev.diff!==diff || prev.audioHash!==base.audioHash)
      throw Error('上次导入的曲目、难度或音频版本不一致')
    base.chart=read(join(options.from,file))
    base.manifest=read(join(options.from,'manifest.json'))
  }
  let text=encode(base)
  // Preserve editor-only data (hitsounds, formatting, bookmarks) on reverse round trips.
  if(options.from && existsSync(join(options.from,'source.osu'))) {
    const saved=read(join(options.from,'source.osu'))
    if(!decode(base,saved).changes.length) text=saved
    else throw Error('导入目录中的 source.osu 和游戏谱已分叉，请重新导入')
  }
  const result=decode(base,text)
  if(result.chart!==base.chart || result.manifest!==base.manifest) throw Error('原样往返自检失败')
  const dir=fresh(options.out ?? join(root,'..','NeonRain-osu',id+'-'+diff+'-'+Date.now()))
  const name=id+'-'+diff+'.osu'
  write(join(dir,'original.nr.json'),JSON.stringify(base))
  write(join(dir,name),text)
  launcher(dir)
  if(!options['no-audio']) {
    copyFileSync(audio,join(dir,basename(audio)))
    if(process.platform==='win32') {
      const zip=id+'-'+diff+'.zip'
      execFileSync(join(process.env.SystemRoot,'System32','tar.exe'),['-a','-cf',zip,name,basename(audio)],{cwd:dir,windowsHide:true})
      renameSync(join(dir,zip),join(dir,id+'-'+diff+'.osz'))
    }
  }
  console.log('已导出 '+JSON.parse(base.chart).short.length+' 键，原样往返通过。\n'+dir)
}

async function preview(base,src,dir,options) {
  const {createServer}=await import('vite')
  const prefix=src.entry.directory
  const routes=new Map([[prefix+src.file,read(join(dir,src.file))],[prefix+'manifest.json',read(join(dir,'manifest.json'))]])
  const difficulty=base.diff==='easy'?'simple':'hard'
  const server=await createServer({
    root,configFile:false,cacheDir:join(root,'node_modules/.vite-osu'),
    server:{host:'127.0.0.1',port:5198,open:!options['no-open'],watch:null,hmr:false},
    plugins:[{
      name:'neon-osu-preview',
      configureServer(server) {
        server.middlewares.use((req,res,next)=>{
          const data=routes.get(req.url.split('?')[0])
          if(!data) return next()
          res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'})
          res.end(data)
        })
      },
      transform(code,id) {
        if(!id.endsWith('/runner.js')) return
        const marker='defaultMeta = chartsMeta = chartData.meta'
        if(!code.includes(marker)) throw Error('游戏启动入口已变更，请检查试听适配')
        return code.replace(marker,marker+'\n'+
          '  settings={...settings,difficulty:"'+difficulty+'",scrollSpeed:settings.speeds.'+difficulty+'}\n'+
          (base.id==='aizo'?'':'  selectSong(await openSong(catalog.find(e=>e.id==='+JSON.stringify(base.id)+')))\n')+
          '  document.title="osu! 试玩 · "+chartsMeta.title\n'+
          '  songStatus.textContent="osu! 修改版 · 本地试玩"')
      }
    }]
  })
  await server.listen()
  server.printUrls()
  console.log('独立试玩，按 Ctrl+C 退出。原游戏文件未修改。')
}

async function run() {
  const {positionals:[action,input,difficulty],values:opt}=parseArgs({
    allowPositionals:true,options:{out:{type:'string'},project:{type:'string'},from:{type:'string'},
      'no-audio':{type:'boolean'},'no-open':{type:'boolean'}}
  })
  if(action==='export') return exportMap(input??'aizo',difficulty==='simple'?'easy':difficulty??'hard',opt)
  if(!['import','preview'].includes(action)) {
    console.log('node tools/osu.mjs export [曲目ID] [hard|simple] [--out 新目录] [--from 上次导入目录] [--no-audio]\n'+
      'node tools/osu.mjs import|preview <编辑后的.osu> [--project 原始导出目录] [--out 新目录]\n'+
      '曲目：'+catalog.filter(e=>e.directory).map(e=>e.id).join(', '))
    return
  }
  if(difficulty!==undefined) throw Error('请一次只拖入一个 .osu 文件')
  const project=resolve(opt.project??dirname(input||'.'))
  let file=input
  if(!file) {
    const files=readdirSync(project).filter(f=>/\.osu$/i.test(f))
    if(files.length!==1) throw Error('请将编辑好的一个 .osu 拖到 preview.cmd 上')
    file=join(project,files[0])
  }
  if(!/\.osu$/i.test(file)) throw Error('请选用 .osu 文件')
  const base=JSON.parse(read(join(project,'original.nr.json')))
  if(base.version!==1) throw Error('还原文件版本错误')
  const src=both(base.id,base.diff)
  if(hash(src.audio)!==base.audioHash) throw Error('当前音频与导出版本不符')
  const text=read(file)
  const result=decode(base,text)
  const dir=opt.out?fresh(opt.out):mkdtempSync(join(project,'take-'))
  write(join(dir,src.file),result.chart)
  write(join(dir,'manifest.json'),result.manifest)
  write(join(dir,'source.osu'),text)
  write(join(dir,'original.nr.json'),JSON.stringify(base))
  write(join(dir,'changes.json'),JSON.stringify(result.changes,null,2))
  console.log('导入 '+JSON.parse(result.chart).short.length+' 键，修改 '+result.changes.length+' 键，未增删。\n'+dir)
  if(!result.changes.length) console.log('位置和时值与原稿相同。如果已在 osu! 内修改，请拖入编辑器实际保存的 .osu 文件。')
  if(action==='preview') await preview(base,src,dir,opt)
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url))
  run().catch(e=>{console.error('转换失败：'+e.message);process.exitCode=1})

