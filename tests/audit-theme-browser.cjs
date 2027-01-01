// Real Chromium with extension and synthetic site pages. No user profile or account.
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=path.resolve(__dirname,'..');
(async()=>{
 const c=await chromium.launchPersistentContext('',{executablePath:process.env.CHROMIUM_PATH,channel:process.env.CHROMIUM_PATH?undefined:'chromium',headless:true,args:['--disable-extensions-except='+path.join(root,'src'),'--load-extension='+path.join(root,'src')]});
 let checks=0;const shots=[];
 try{
 const worker=c.serviceWorkers()[0]||await c.waitForEvent('serviceworker');
 const base=worker.url().replace('/background.js','');
 await worker.evaluate(()=>bootstrap());
 await c.route('https://**/*',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><html data-site-theme="classic" data-bs-theme="light"><body>Theme fixture</body></html>'}));
 const reference=await c.newPage();
 const builtins=['classic','oldschool','colorblind','catppuccin'];
 const families=[...builtins.map(f=>'new-'+f),...builtins];
 const modern=fs.readFileSync(path.join(root,'themes-facelift.css'),'utf8').replaceAll('data-site-theme=','data-site-theme=new-');
 await reference.setContent('<!doctype html><html><head><style>'+fs.readFileSync(path.join(root,'themes.css'),'utf8')+modern+'</style></head><body></body></html>');
 async function palette(page,family,scheme,contrast){
  return page.evaluate(({family,scheme,contrast})=>{
   if(family){Object.assign(document.documentElement.dataset,{siteTheme:family,bsTheme:scheme,contrast:contrast==='more'?'high':'normal'});}
   const style=getComputedStyle(document.documentElement);
   return Object.fromEntries(['bg-page','bg-surface','bg-strong','text','text-muted','border-strong','success-bg','success-text','danger-text','link'].map(k=>[k,style.getPropertyValue('--'+k).trim()]));
  },{family,scheme,contrast});
 }
 const source=await c.newPage(),popup=await c.newPage();
 const errors=[];popup.on('pageerror',e=>errors.push(e.message));await popup.setViewportSize({width:320,height:650});
 await source.goto('https://rating.chgk.info/teams/42');
 await popup.goto(base+'/popup.html');await source.bringToFront();await popup.evaluate(()=>refreshPopup());
 async function state(group,family,scheme,contrast='normal'){
  await popup.waitForFunction(w=>{const d=document.documentElement.dataset;return d.themeGroup===w[0]&&d.siteTheme===w[1]&&d.bsTheme===w[2]&&d.contrast===w[3];},[group,family,scheme,contrast]);checks++;
 }
 async function save(settings){
  await worker.evaluate(s=>Settings.save(s),settings);
  await popup.waitForFunction(patch=>!refreshInFlight&&Object.keys(patch).every(k=>settings[k]===patch[k]),settings);
 }
 async function screenshot(label){shots.push({label,data:(await popup.screenshot({fullPage:true})).toString('base64')});}
 await state('ts','classic','light');
 assert.equal(await popup.evaluate(async()=>{const faces=await document.fonts.load('400 12px "Noto Sans"','Турнирный TS');return faces.length===1&&faces[0].status==='loaded'&&['body','.switch-btn','.toolbar-select'].every(s=>getComputedStyle(document.querySelector(s)).fontFamily.includes('Noto Sans'));}),true);checks++;
 await popup.evaluate(()=>window.originalButton=document.querySelector('.switch-btn'));
 for(const family of families)for(const scheme of ['light','dark'])for(const contrast of ['more','normal']){
  await source.evaluate(({family,scheme,contrast})=>{
   document.documentElement.classList.toggle('facelift',family.startsWith('new-'));
   Object.assign(document.documentElement.dataset,{siteTheme:family.replace('new-',''),bsTheme:scheme,contrast:contrast==='more'?'high':'normal'});
  },{family,scheme,contrast});
  await state('ts',family,scheme,contrast);
  assert.deepEqual(await palette(popup),await palette(reference,family,scheme,contrast));checks++;
  assert.equal(await popup.evaluate(()=>window.originalButton===document.querySelector('.switch-btn')),true);checks++;
  // Verify actual normal text/background pairs, not just data attributes.
  const pairs=await popup.evaluate(()=>['.header','#current-site','.toolbar-label','h3','.switch-btn','.copy-btn-ts','.copy-btn-rating','.toolbar-select','#switch-comparison button','#copy-comparison button'].map(sel=>{
   const el=document.querySelector(sel),style=getComputedStyle(el);let parent=el,bg=style.backgroundColor;
   while(bg==='rgba(0, 0, 0, 0)'&&parent.parentElement){parent=parent.parentElement;bg=getComputedStyle(parent).backgroundColor;}
   return {sel,fg:style.color,bg};
  }));
  for(const pair of pairs.filter(p=>p.sel.includes('comparison'))){
   assert.equal(pair.bg==='rgb(255, 255, 255)',scheme==='light',family+' '+pair.sel);checks++;
  }
  const lum=color=>{const rgb=color.match(/[\d.]+/g).slice(0,3).map(Number).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;});return rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722;};
  for(const pair of pairs){const a=lum(pair.fg),b=lum(pair.bg),ratio=(Math.max(a,b)+.05)/(Math.min(a,b)+.05);assert.ok(ratio>=4.5,`${family}/${scheme} ${pair.sel}: ${ratio}`);checks++;}
  assert.equal(await popup.evaluate(()=>document.querySelector('.container').offsetHeight<=600&&[...document.querySelectorAll('.controls button,.copy-row button')].every(b=>b.scrollWidth<=b.clientWidth&&b.scrollHeight<=b.clientHeight)),true);checks++;
  await screenshot(family+' '+scheme+' '+contrast);
 }
 const custom={page:'#233345',paper:'#172839',ink:'#fefefe',muted:'#bdbdbd',link:'#84ccff',good:'#00ff00',bad:'#ff6666',warn:'#ffcc44'};
 const own={dark:custom,light:{...custom,page:'#fafafa',paper:'#ffffff',ink:'#112233',link:'#004488',muted:'#555555'}};
 await source.evaluate(own=>{document.documentElement.classList.add('facelift');document.documentElement.dataset.ownTheme=JSON.stringify(own);},own);
 const ownBg=(p,rgb)=>p.waitForFunction(rgb=>getComputedStyle(document.body).backgroundColor===rgb,rgb);
 await ownBg(popup,'rgb(35, 51, 69)');
 assert.equal(await popup.locator('#switch-comparison button').first().evaluate(b=>getComputedStyle(b).backgroundColor),'rgb(23, 40, 57)');checks++;
 await source.evaluate(()=>{
  const style=document.createElement('style');style.id='fl-theme';
  style.textContent=':root:root:root:root[data-bs-theme="dark"]{--bg-page:#233345;--bg-strong:#445566;--text:url(https://example.org)}'+
   ':root:root:root:root[data-contrast="high"][data-bs-theme="dark"]{--bg-page:#101010;--bg-strong:#112233}'+
   ':root:root:root:root,:root:root:root:root[data-bs-theme="light"]{--bg-page:#fafafa;--bg-strong:#dddddd}';
  document.head.append(style);
 });
 const header=rgb=>popup.waitForFunction(rgb=>getComputedStyle(document.querySelector('.header')).backgroundColor===rgb,rgb);
 await header('rgb(68, 85, 102)');
 assert.equal(await popup.evaluate(()=>getComputedStyle(document.body).color),'rgb(254, 254, 254)');checks++;
 await save({tsContrast:'more'});await header('rgb(17, 34, 51)');await ownBg(popup,'rgb(16, 16, 16)');
 await save({tsColorScheme:'light',tsContrast:'auto'});await ownBg(popup,'rgb(250, 250, 250)');await header('rgb(221, 221, 221)');
 await source.evaluate(()=>document.documentElement.dataset.ownTheme='invalid');
 await popup.waitForFunction(()=>!document.documentElement.dataset.ownTheme);
 assert.equal(await popup.evaluate(()=>document.documentElement.style.getPropertyValue('--text')),'');checks++;
 // A fresh popup on a rating site uses the saved TS colors only for copy buttons.
 await popup.waitForFunction(()=>settings.ownCopy?.own.dark.normal['bg-strong']==='#445566');
 const comparison=await c.newPage();await comparison.goto('https://chgk-ratings.vercel.app/?team=42');
 await comparison.bringToFront();await popup.reload();
 await state('rating','rating','light');
 await popup.waitForFunction(()=>!refreshInFlight&&document.querySelector('.copy-btn-ts'));
 const copyBg=()=>popup.locator('.copy-btn-ts').first().evaluate(b=>getComputedStyle(b).backgroundColor);
 assert.equal(await copyBg(),'rgb(221, 221, 221)');checks++;
 await save({tsColorScheme:'auto'});
 assert.equal(await copyBg(),'rgb(68, 85, 102)');checks++;
 assert.deepEqual(await popup.evaluate(()=>['body','#switch-ts-buttons button','.copy-btn-rating'].map(s=>getComputedStyle(document.querySelector(s)).backgroundColor)),['rgb(255, 255, 255)','rgb(229, 231, 235)','rgb(219, 234, 254)']);checks++;
 await save({tsContrast:'more'});assert.equal(await copyBg(),'rgb(17, 34, 51)');checks++;
 await save({tsTheme:'classic',tsColorScheme:'light',tsContrast:'auto'});
 assert.equal(await copyBg(),'rgb(193, 178, 131)');checks++;
 await save({tsTheme:'auto'});assert.equal(await copyBg(),'rgb(221, 221, 221)');checks++;
 await source.bringToFront();await comparison.close();
 await source.evaluate(own=>document.documentElement.dataset.ownTheme=JSON.stringify(own),own);
 await ownBg(popup,'rgb(250, 250, 250)');
 await save({tsTheme:'oldschool',tsColorScheme:'light',tsContrast:'more'});await state('ts','oldschool','light','more');assert.equal(await popup.evaluate(()=>getComputedStyle(document.body).backgroundColor),'rgb(246, 248, 250)');checks++;await screenshot('Контраст — светлый');
 await save({tsColorScheme:'dark'});await state('ts','oldschool','dark','more');assert.equal(await popup.evaluate(()=>getComputedStyle(document.body).backgroundColor),'rgb(13, 15, 18)');checks++;await screenshot('Контраст — тёмный');
 await source.evaluate(()=>{document.documentElement.classList.remove('facelift');delete document.documentElement.dataset.ownTheme;});
 await save({tsTheme:'auto',tsColorScheme:'auto',tsContrast:'auto'});
 await popup.emulateMedia({contrast:'more'});await state('ts','catppuccin','dark','normal');
 await popup.waitForFunction(()=>!settings.ownCopy);
 assert.equal(await worker.evaluate(async()=>Settings.OWN_COPY_KEY in await chrome.storage.local.get(Settings.OWN_COPY_KEY)),false);checks++;
 // gg must follow the source tab even if popup media is different.
 await source.emulateMedia({colorScheme:'dark'});await popup.emulateMedia({colorScheme:'light'});
 await source.goto('https://rating.chgk.gg/b/team/42/');await popup.evaluate(()=>refreshPopup());await state('rating','rating','dark');
 const tsCopyColors={classic:{light:'rgb(193, 178, 131)',dark:'rgb(65, 58, 43)'},oldschool:{light:'rgb(172, 179, 189)',dark:'rgb(53, 59, 68)'},catppuccin:{light:'rgb(173, 179, 192)',dark:'rgb(55, 56, 77)'}};
 const tsCopyBorders={classic:{light:'rgb(160, 147, 107)',dark:'rgb(99, 90, 68)'},oldschool:{light:'rgb(140, 148, 159)',dark:'rgb(84, 91, 101)'},catppuccin:{light:'rgb(142, 147, 165)',dark:'rgb(85, 89, 115)'}};
 tsCopyColors.colorblind=tsCopyColors.classic;tsCopyBorders.colorblind=tsCopyBorders.classic;
 for(const family of Object.keys(tsCopyColors))for(const scheme of ['light','dark']){
  await save({tsTheme:family,tsColorScheme:scheme});
  const actual=await popup.evaluate(()=>({copy:getComputedStyle(document.querySelector('.copy-btn-ts')).backgroundColor,body:getComputedStyle(document.body).backgroundColor,border:getComputedStyle(document.querySelector('.copy-btn-ts')).borderTopColor}));
  assert.deepEqual(actual,{copy:tsCopyColors[family][scheme],body:'rgb(17, 24, 39)',border:tsCopyBorders[family][scheme]});checks++;
 }
 for(const family of [...builtins.map(f=>'new-'+f),...Object.keys(tsCopyColors)])for(const scheme of ['light','dark'])for(const contrast of ['normal','more']){
  await save({tsTheme:family,tsColorScheme:scheme,tsContrast:contrast});
  const expected=await palette(reference,family,scheme,contrast);
  const actual=await popup.evaluate(()=>{const s=getComputedStyle(document.documentElement);return ['bg','border'].map(k=>s.getPropertyValue('--copy-ts-'+k).trim());});
  assert.deepEqual(actual,[expected['bg-strong'],expected['border-strong']]);checks++;
 }
 await save({tsContrast:'more'});
 assert.equal(await popup.evaluate(()=>getComputedStyle(document.querySelector('.copy-btn-ts')).backgroundColor),'rgb(65, 58, 43)');checks++;
 assert.equal(await popup.evaluate(()=>getComputedStyle(document.querySelector('.copy-btn-ts')).borderTopColor),'rgb(193, 178, 131)');checks++;
 await save({tsTheme:'auto',tsColorScheme:'auto',tsContrast:'auto'});
 assert.equal(await popup.evaluate(()=>getComputedStyle(document.querySelector('.copy-btn-ts')).backgroundColor),tsCopyColors.classic.light);checks++;
 await screenshot('Рейтинг — тёмный');
 await source.emulateMedia({colorScheme:'light'});await state('rating','rating','light');await screenshot('Рейтинг — светлый');
 for(const host of ['rating.chgk.fun','chgk.quest','elo-chgk.uk','a2.pecheny.me']){
  await source.goto('https://'+host+'/');await popup.emulateMedia({colorScheme:'dark'});await popup.evaluate(()=>refreshPopup());await state('rating','rating','dark');
 }
 await save({ratingColorScheme:'light'});await state('rating','rating','light');
 const second=await c.newPage();await second.goto('https://rating.chgk.info/teams/42');
 await second.evaluate(()=>{document.documentElement.dataset.siteTheme='oldschool';document.documentElement.dataset.bsTheme='dark';});
 await second.bringToFront();await popup.evaluate(()=>refreshPopup());await state('ts','oldschool','dark');
 // Missing content script is a valid fallback (removed receiver via new blank tab).
 await second.goto('about:blank');await popup.evaluate(()=>refreshPopup());await popup.waitForFunction(()=>document.documentElement.dataset.themeGroup==='other');checks++;
 // Actual options controls persist all four fields through the background.
 const options=await c.newPage();await options.goto(base+'/options.html');
 const picker=options.locator('#opt-ts-theme'),selection=options.locator('.theme-selection');
 const names=['Классическая','Олдовая','Catppuccin','Для дальтоников'];
 assert.deepEqual(await picker.locator('optgroup option').allTextContents(),[...names,...names]);checks++;
 await picker.focus();await picker.press('ArrowDown');
 await options.waitForFunction(()=>Settings.load().then(s=>s.tsTheme==='new-classic'));
 assert.equal(await selection.innerText(),'Классическая (новый дизайн)');checks++;
 await options.reload();
 await selection.waitFor();
 assert.equal(await selection.innerText(),'Классическая (новый дизайн)');checks++;
 assert.equal(await options.evaluate(async()=>{const faces=await document.fonts.load('700 14px "Noto Sans"','Настройки TS');return faces.length===1&&faces[0].status==='loaded'&&['body','select'].every(s=>getComputedStyle(document.querySelector(s)).fontFamily.includes('Noto Sans'));}),true);checks++;
 for(const [id,key,value] of [['opt-ts-scheme','tsColorScheme','light'],['opt-ts-theme','tsTheme','catppuccin'],['opt-ts-contrast','tsContrast','more'],['opt-rating-scheme','ratingColorScheme','dark']]){
  await options.selectOption('#'+id,value);await options.waitForFunction(({key,value})=>Settings.load().then(s=>s[key]===value),{key,value});checks++;
 }
 assert.equal(await options.locator('option[value=colorblind]').evaluate(el=>el.disabled),false);checks++;
 assert.equal(await selection.innerText(),'Catppuccin (прежний дизайн)');checks++;
 async function optionsState(group,family,scheme,contrast='normal'){
  await options.waitForFunction(w=>{const d=document.documentElement.dataset;return d.themeGroup===w[0]&&d.siteTheme===w[1]&&d.bsTheme===w[2]&&d.contrast===w[3];},[group,family,scheme,contrast]);checks++;
 }
 await optionsState('rating','rating','dark');
 assert.equal(await options.evaluate(()=>getComputedStyle(document.body).backgroundColor),'rgb(17, 24, 39)');checks++;
 await second.goto('https://rating.chgk.info/teams/42');await second.bringToFront();
 await optionsState('ts','catppuccin','light','more');
 assert.equal(await options.evaluate(()=>getComputedStyle(document.querySelector('.card')).backgroundColor),'rgb(255, 255, 255)');checks++;
 await options.bringToFront();
 await options.selectOption('#opt-ts-contrast','normal');
 for(const family of families)for(const scheme of ['light','dark'])for(const contrast of ['more','normal']){
  await options.selectOption('#opt-ts-contrast',contrast);
  await options.selectOption('#opt-ts-theme',family);await options.selectOption('#opt-ts-scheme',scheme);
  await optionsState('ts',family,scheme,contrast);
  assert.deepEqual(await palette(options),await palette(reference,family,scheme,contrast));checks++;
  assert.equal(await options.evaluate(()=>getComputedStyle(document.documentElement).colorScheme),scheme);checks++;
 }
 await options.selectOption('#opt-ts-contrast','more');await optionsState('ts','catppuccin','dark','more');
 assert.equal(await options.evaluate(()=>getComputedStyle(document.body).backgroundColor),'rgb(14, 14, 21)');checks++;
 // External changes and automatic page updates also recolor the settings page.
 await worker.evaluate(()=>Settings.save({tsTheme:'auto',tsColorScheme:'auto',tsContrast:'auto'}));
 await second.evaluate(()=>{document.documentElement.dataset.siteTheme='oldschool';document.documentElement.dataset.bsTheme='dark';});
 await optionsState('ts','oldschool','dark');
 assert.equal(await selection.isVisible(),false);checks++;
 await second.evaluate(()=>{document.documentElement.dataset.siteTheme='catppuccin';document.documentElement.dataset.bsTheme='light';});
 await optionsState('ts','catppuccin','light');
 await second.evaluate(()=>document.documentElement.dataset.contrast='high');
 await optionsState('ts','catppuccin','light','more');
 await options.selectOption('#opt-ts-contrast','normal');await optionsState('ts','catppuccin','light');
 await options.selectOption('#opt-ts-contrast','auto');await optionsState('ts','catppuccin','light','more');
 await second.evaluate(()=>delete document.documentElement.dataset.contrast);await optionsState('ts','catppuccin','light');
 await second.evaluate(own=>{document.documentElement.classList.add('facelift');document.documentElement.dataset.ownTheme=JSON.stringify(own);},own);
 await ownBg(options,'rgb(250, 250, 250)');
 assert.equal(await options.evaluate(()=>getComputedStyle(document.querySelector('.card')).backgroundColor),'rgb(255, 255, 255)');checks++;
 await source.close();await second.close();await options.emulateMedia({colorScheme:'dark'});
 await optionsState('ts','classic','dark');
 await options.selectOption('#opt-ts-theme','catppuccin');await optionsState('ts','catppuccin','dark');
 await options.screenshot({path:path.join(__dirname,'audit-themes-options.out.png'),fullPage:true});
 // Render a contact sheet of the actual popup screenshots for visual review.
 const sheet=await c.newPage();await sheet.setViewportSize({width:1400,height:1500});
 await sheet.setContent('<html><body style="margin:20px;background:#ddd;font:16px sans-serif;display:grid;grid-template-columns:repeat(4,320px);gap:20px">'+shots.map(s=>'<section><p>'+s.label+'</p><img width="320" src="data:image/png;base64,'+s.data+'"></section>').join('')+'</body></html>');
 await sheet.screenshot({path:path.join(__dirname,'audit-themes.out.png'),fullPage:true});
 assert.deepEqual(errors,[]);checks++;
 console.log(JSON.stringify({browser:c.browser().version(),checks,status:'passed'}));
 }finally{await c.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
