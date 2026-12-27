import {chromium} from 'playwright'
const browser=await chromium.launch({channel:'msedge'})
let page,errors=0
async function openPage(hasTouch){
page=await browser.newPage({hasTouch})
page.on('pageerror',e=>{console.error(e);errors++})
page.on('console',msg=>{if(['error','warning'].includes(msg.type()))console.log(msg.text().slice(0,800));if(msg.type()==='error')errors++})
await page.goto('http://127.0.0.1:5173/?classic=1')
await page.waitForSelector('#play:enabled',{timeout:10000})
}
await openPage(true)
for(const [width,height] of [[390,844]]){
 await page.setViewportSize({width,height});await page.waitForTimeout(700)
 await page.screenshot({path:width+'.jpg',quality:89})
}
let wait=async text=>{
 try{
  await page.waitForFunction(t=>document.querySelector('#cue')?.textContent===t,text,{timeout:5000})
 }catch{
  let actual
  try{actual=await page.locator('#cue').textContent()}catch{}
  throw Error(`Timed out waiting for cue ${JSON.stringify(text)}; got ${JSON.stringify(actual)}`)
 }
}
await page.click('#play')
await wait('斩！')
await page.screenshot({path:'touch.jpg'})
await page.tap('#slash')
await wait('反！')
await page.tap('#guard')
await page.waitForTimeout(255)
await page.tap('#slash')
await page.waitForSelector('dialog[open]',{timeout:18000})
console.log(await page.locator('dialog').innerText())
const touchRank=await page.locator('#rank').textContent()
if(touchRank!=='B')throw Error(`unexpected rank: ${touchRank}`)
await page.click('#retry')
await wait('斩！')
await page.close()
await openPage(false)
await page.setViewportSize({width:1280,height:760})
await page.waitForTimeout(500)
await page.screenshot({path:'classic.jpg',quality:90})
await page.click('#play')
await wait('J　冲刺瞬斩')
await page.keyboard.press('j')
for(let i=0;i<6;i++){
 if(!i){await wait('青光亮起时按 K 弹反');await page.screenshot({path:'classic-battle.jpg'})}
 await wait('K　弹反！');await page.keyboard.press('k')
 await page.waitForTimeout(400);await page.keyboard.press('j')
}
await page.waitForSelector('dialog[open]',{timeout:2500})
console.log(await page.locator('dialog').innerText())
const kills=(await page.locator('dialog p').textContent()).match(/击破\s+(\d+)/)?.[1]
if(kills!=='7')throw Error(`expected 7 kills, got ${kills}`)
const desktopRank=await page.locator('#rank').textContent()
if(desktopRank!=='S')throw Error(`unexpected rank: ${desktopRank}`)
await page.click('#home')
await page.waitForSelector('body[data-mode=home] #play',{timeout:2000})
await browser.close();if(errors)throw Error("runtime errors")






