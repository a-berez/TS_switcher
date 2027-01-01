// Node VM audit: mocked DOM, tabs, clipboard and storage; not browser integration.
'use strict';
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const assert = require('node:assert/strict');
class Element {
  constructor(tag='div') {
    this.tag=tag; this.children=[]; this.events={}; this.dataset={}; this.value=''; this.checked=false;
    const c=new Set(); this.classList={add:x=>c.add(x),remove:x=>c.delete(x),toggle:(x,f)=>f?c.add(x):c.delete(x)};
    this.style={setProperty(){}}; this.selectedOptions=[];
  }
  set innerHTML(v) {this.children=[];}
  setAttribute(name,value) {this[name]=value;}
  appendChild(c) {this.children.push(c);return c;}
  addEventListener(n,f) {this.events[n]=f;}
}
const clone=v=>v==null?v:JSON.parse(JSON.stringify(v));
function storageBus() {
  const data={}, changed=[], messages=[];
  const bus={data,changed,messages,failNextSet:false};
  bus.storage={
    async get(k){return clone(Object.fromEntries([].concat(k).map(key=>[key,data[key]])));},
    async remove(k){delete data[k];},
    async set(v){
      if(bus.failNextSet){bus.failNextSet=false;throw new Error('Storage unavailable');}
      const changes={};
      for(const [key,value] of Object.entries(v)) changes[key]={oldValue:clone(data[key]),newValue:clone(value)};
      Object.assign(data,clone(v));
      for(const listener of changed) listener(changes,'local');
    }
  };
  bus.runtime={onMessage:{addListener:f=>messages.push(f)},async sendMessage(message){
    return new Promise((resolve,reject)=>{
      for(const listener of messages) {
        const retained=listener(clone(message),{id:'test-extension'},value=>resolve(clone(value)));
        if(retained===true)return;
      }
      reject(new Error('No background writer'));
    });
  }};
  return bus;
}
function environment(files=[],shared) {
  const bus=shared||storageBus(), data=bus.data, elements=new Map(), domEvents={}, written=[], navigations=[];
  const getElement=id=>{if(!elements.has(id))elements.set(id,Object.assign(new Element(),{id}));return elements.get(id);};
  const descendants=e=>e.children.flatMap(c=>[c,...descendants(c)]);
  const state={tabUrl:'https://rating.pecheny.me/teams/42?year=2026#results'};
  const context=vm.createContext({URL,URLSearchParams,console,Date,setTimeout:()=>1,clearTimeout(){},alert(){},
    document:{addEventListener:(n,f)=>{domEvents[n]=f;},getElementById:getElement,createElement:t=>new Element(t),
      querySelector:getElement,querySelectorAll:()=>descendants(getElement('hosts-tbody')).filter(e=>e.tag==='input'),body:new Element(),documentElement:new Element()},
    window:{matchMedia:()=>({matches:false,addEventListener(){}}),addEventListener(){}},
    navigator:{clipboard:{async writeText(t){written.push(t);}}},
    chrome:{storage:{local:bus.storage,session:bus.storage,onChanged:{addListener:f=>bus.changed.push(f)}},runtime:bus.runtime,tabs:{
      async query(){return [{id:1,url:state.tabUrl}];},
      async update(id,info){navigations.push({id,...info});}}}});
  for(const f of ['sites.js','settings.js','theme.js',...(files.includes('popup.js')||files.includes('options.js')?['popup-theme.js']:[]),...(files.includes('options.js')?['options-theme.js']:[]),...files])vm.runInContext(fs.readFileSync(path.join(__dirname,'../src',f),'utf8'),context,{filename:f});
  const result={bus,data,state,getElement,domEvents,written,navigations,context,run:s=>vm.runInContext(s,context)};
  if(!shared)result.run('Settings.initializeBackground()');
  return result;
}
(async()=>{
  let positiveChecks=0;
  const check=(actual,expected)=>{assert.deepEqual(actual,expected);positiveChecks++;};
  const e=environment(), sites=e.run('Sites'), hosts=[...sites.TS_HOSTS,...sites.RATING_HOSTS];
  const ratings=sites.COMPARISON_HOST, vs=sites.BATTLE;
  check(sites.isSupportedHost(ratings),true);
  check(sites.isRatingHost(ratings),true);
  check(sites.isSupportedHost(vs),false);
  const paths=[
    ['/players/42','/players/42','/players/42','/players/42','/b/player/42/','/player/42','/player/42','/players/42','/players/42/','/players/42/','/players/42/'],
    ['/teams/42','/teams/42','/teams/42','/teams/42','/b/team/42/','/teams/42','/team/42','/teams/42','/teams/42/','/teams/42/','/teams/42/'],
    ['/tournament/42','/tournament/42','/tournament/42','/tournament/42','/b/tournament/42/','/tournament/42','/tournament/42','/tournaments/42','/tournaments/42/','/tournaments/42/','/tournaments/42/'],
    ['/','/','/','/','/b/','/','/','/','/','/','/']];
  for(const p of paths)for(let a=0;a<hosts.length;a++)for(let b=0;b<hosts.length;b++){
    check(sites.hasExactPath(p[a],hosts[a],hosts[b]),true);
    check(sites.convertPath(p[a],hosts[a],hosts[b]),p[b]+((a===4 || a>=8) && b<4 && p[a]!=='/b/' && p[a]!=='/' ? '/' : ''));
  }
  for(const [i,kind] of ['player','team'].entries()) for(const [j,host] of hosts.entries()) {
    for (const [action,route] of [[ratings,'/'],[vs,'/vs']]) {
      const input=paths[i][j]+'/stats?year=2026#rank',target=route+'?'+kind+'=42';
      check(sites.hasExactPath(input,host,action),true);
      check(sites.buildUrl(action,sites.convertPath(input,host,action)),'https://'+ratings+target);
      check(sites.hasExactPath(target,ratings,host),true);
      check(sites.convertPath(target+'&x=1#rank',ratings,host),paths[i][j]);
      check(sites.convertPath(target,ratings,action),target);
      check(sites.hasExactPath(paths[2][j],host,action),false);
    }
  }
  for (const path of ['/?team=','/?player=13x','/?player=42&team=12','/?team=42&team=42','/?player=12345678','/?foo=1','/other?team=42','/vs?team=1,2','/vs?player=1%2C2']) {
    for(const host of hosts) check(sites.hasExactPath(path,ratings,host),false);
  }
  check(sites.hasExactPath('/teams/12345678',hosts[0],ratings),false);
  check(sites.hasExactPath('/',hosts[0],ratings),true);
  check(sites.hasExactPath('/',hosts[0],vs),false);
  check(sites.convertPath('/',ratings,hosts[4]),'/b/');
  check(sites.convertPath('/vs?player=42',ratings,ratings),'/?player=42');
  check(sites.convertPath('/?team=42',ratings,vs),'/vs?team=42');
  // Modern TS tournament route, including trailing slash and subpages.
  const tournamentTargets=['/b/tournament/13362/','/tournament/13362','/tournament/13362','/tournaments/13362','/tournaments/13362/','/tournaments/13362/','/tournaments/13362/'];
  for(const host of sites.TS_HOSTS)for(const input of ['/tournaments/13362','/tournaments/13362/','/tournaments/13362/results?round=2#team','/tournament/13362?round=2#team']){
    sites.RATING_HOSTS.forEach((target,index)=>{
      check(sites.hasExactPath(input,host,target),true);
      check(sites.convertPath(input,host,target),tournamentTargets[index]);
    });
    sites.TS_HOSTS.forEach(target=>check(sites.convertPath(input,host,target),input));
  }
  for(const host of sites.TS_HOSTS)for(const input of ['/tournaments','/tournaments/13362extra','/tournaments/search']){
    check(sites.hasExactPath(input,host,'rating.chgk.gg'),false);
  }
  check(sites.convertPath('/players/42/results?x=1#rank',hosts[0],hosts[1]),'/players/42/results?x=1#rank');
  check(sites.convertPath('/players/42/results?x=1#rank',hosts[0],hosts[4]),'/b/player/42/');
  check(sites.hasExactPath('/news',hosts[0],hosts[4]),false);
  check(sites.hasExactPath('/news',hosts[0],hosts[1]),true);
  check(sites.convertPath('/players/42?sort=rating&dir=desc&year=2026#rank',hosts[7],hosts[0]),'/players/42?year=2026#rank');
  // A2 uses TS IDs and plural routes, with a canonical trailing slash.
  const a2='a2.pecheny.me';
  for(const [segment,id,ts] of [['players','28751','players'],['teams','49804','teams'],['tournaments','12826','tournament']]) {
    for(const slash of ['', '/', '/results/']) {
      const input=`/${segment}/${id}${slash}?x=1#rank`;
      check(sites.hasExactPath(input,a2,hosts[0]),true);
      check(sites.convertPath(input,a2,hosts[0]),`/${ts}/${id}${slash}?x=1#rank`);
      check(sites.convertPath(input,a2,a2),input);
    }
    check(sites.convertPath(`/${ts}/${id}/results?round=2#team`,hosts[0],a2),`/${segment}/${id}/`);
  }
  for(const input of ['/players/','/tournaments/','/page/2/','/releases/561/','/releases/561/players/','/method/','/search/?q=test','/teams/42extra/','/player/42/']) {
    for(const target of hosts.filter(h=>!sites.isA2Host(h)))check(sites.hasExactPath(input,a2,target),false);
    check(sites.hasExactPath(input,a2,a2),true);
  }
  for(const from of sites.A2_HOSTS)for(const to of sites.A2_HOSTS) {
    for(const path of ['/releases/561/?x=1#team','/method/','/players/42/results?round=2#rank']) {
      check(sites.hasExactPath(path,from,to),true);
      check(sites.convertPath(path,from,to),path);
    }
  }
  for(const file of ['manifest.json','manifest-firefox.json']) {
    const manifest=JSON.parse(fs.readFileSync(path.join(__dirname,'../src',file),'utf8'));
    const permissions=manifest.host_permissions||manifest.permissions;
    check(permissions.includes('https://'+ratings+'/*'),false);
    for(const host of hosts) {
      check(permissions.includes(`https://${host}/*`),true);
      check(manifest.content_scripts.some(script=>script.matches.includes(`https://${host}/*`)),true);
    }
  }
  e.data.tsSwitcherSettings={preferredTsHost:'rating.pecheny.ru',visibleSwitchHosts:{'rating.chgk.gg':false},visibleCopyHosts:{'rating.pecheny.me':false}};
  const migrated=await e.run('Settings.load()');
  check(migrated.visibleSwitchHosts[a2],true);
  check(migrated.visibleCopyHosts[a2],true);
  check(migrated.visibleSwitchHosts['rating.chgk.gg'],false);
  check(migrated.visibleCopyHosts['rating.pecheny.me'],false);
  check(migrated.preferredTsHost,'rating.pecheny.ru');
  check(migrated.preferredA2Host,'off');
  for(const host of sites.A2_HOSTS) {
    check(migrated.visibleCopyHosts[host],true);
    check(migrated.visibleSwitchHosts[host],true);
  }
  for(const host of ['rating.pecheny.ru','example.org','a2.pecheny.kz']) {
    await e.run(`Settings.save({preferredA2Host:${JSON.stringify(host)}})`);
    check((await e.run('Settings.load()')).preferredA2Host,host==='a2.pecheny.kz'?host:'off');
  }
  await e.run('Settings.save({visibleSwitchHosts:{"a2.pecheny.kz":false}})');
  check((await e.run('Settings.load()')).preferredA2Host,'off');
  await e.run('Settings.setFallbackForTab(1,{failedHost:"rating.chgk.info",path:"/teams/42"})');
  check((await e.run('Settings.getFallbackForTab(1)')).path,'/teams/42');
  e.data.loadFallbacks['1'].ts=Date.now()-301000;
  check(await e.run('Settings.getFallbackForTab(1)'),null);
  check(e.data.loadFallbacks['1'],undefined);
  const popup=environment(['popup.js']);
  const switches=()=>popup.getElement('switch-comparison').children;
  const copies=()=>popup.getElement('copy-comparison').children;
  await popup.run('refreshPopup()');
  check(switches().map(b=>b.title),['https://'+ratings+'/?team=42','https://'+ratings+'/vs?team=42']);
  check(copies().map(b=>b.title),switches().map(b=>b.title));
  await popup.run('copyUrlForHost(Sites.BATTLE)');
  check(popup.written.pop(),'https://'+ratings+'/vs?team=42');
  await popup.run('navigateToHost(Sites.COMPARISON_HOST)');
  check(popup.navigations.pop().url,'https://'+ratings+'/?team=42');
  await popup.run('Settings.save({visibleSwitchHosts:{[Sites.BATTLE]:false},visibleCopyHosts:{[Sites.COMPARISON_HOST]:false}})');
  await popup.run('refreshPopup()');
  check(switches().map(b=>b.title),['https://'+ratings+'/?team=42']);
  check(copies().map(b=>b.title),['https://'+ratings+'/vs?team=42']);
  await popup.run('Settings.save({visibleSwitchHosts:{[Sites.BATTLE]:true},visibleCopyHosts:{[Sites.COMPARISON_HOST]:true}})');
  popup.state.tabUrl='https://'+ratings+'/?player=42';
  await popup.run('refreshPopup()');
  check(switches().map(b=>b.title),['https://'+ratings+'/vs?player=42']);
  check(popup.getElement('copy-ts-row').children[0].title,'https://rating.chgk.info/players/42');
  popup.state.tabUrl='https://'+ratings+'/vs?team=42,43';
  await popup.run('refreshPopup()');
  check(switches().length,0);
  check(copies().map(b=>b.title),[popup.state.tabUrl]);
  check(copies()[0].textContent,'Битва');
  check(popup.getElement('switch-ts-buttons').children.length,0);
  check(popup.getElement('copy-rating-row').children.length,0);
  popup.state.tabUrl='https://rating.chgk.info/tournaments/13362';
  await popup.run('refreshPopup()');
  check(switches().length+copies().length,0);
  check(popup.getElement('switch-rating-buttons').children.length,7);
  check(popup.getElement('copy-rating-row').children.length,7);
  await popup.run('copyUrlForHost("a2.pecheny.me")');
  check(popup.written.pop(),'https://a2.pecheny.me/tournaments/13362/');
  popup.state.tabUrl='https://a2.pecheny.me/teams/49804/';
  await popup.run('refreshPopup()');
  check(popup.getElement('switch-rating-buttons').children.length,6);
  check(popup.getElement('switch-ts-buttons').children.length,4);
  await popup.run('copyUrlForHost("rating.chgk.info")');
  check(popup.written.pop(),'https://rating.chgk.info/teams/49804/');
  await popup.run('Settings.save({visibleCopyHosts:{"a2.pecheny.me":false},visibleSwitchHosts:{"a2.pecheny.me":false}})');
  popup.state.tabUrl='https://rating.chgk.info/teams/49804';
  await popup.run('refreshPopup()');
  check(popup.getElement('copy-rating-row').children.length,6);
  check(popup.getElement('switch-rating-buttons').children.length,6);
  popup.state.tabUrl='https://rating.pecheny.me/teams/42?year=2026#results';
  await popup.run('refreshPopup()');
  await popup.run('copyUrlForHost("rating.pecheny.kz")');
  check(popup.written[0],'https://rating.pecheny.kz/teams/42?year=2026#results');
  await popup.run('navigateToHost("rating.pecheny.kz")');
  check(new URL(popup.navigations[0].url).hash,'#results');
  await popup.run('Settings.setFallbackForTab(1,{failedHost:"rating.chgk.info",path:"/teams/42"})');
  await popup.run('refreshPopup()');
  const fallbackHosts=()=>popup.getElement('fallback-banner').children[1].children.map(x=>x.title);
  check(fallbackHosts().includes('rating.pecheny.kz'),true);
  await popup.run('Settings.save({visibleSwitchHosts:{"rating.pecheny.kz":false}})');
  await popup.run('refreshPopup()');
  check(fallbackHosts().includes('rating.pecheny.kz'),false);
  popup.state.tabUrl='https://a2.pecheny.me/releases/561/?x=1#team';
  await popup.run('refreshPopup()');
  await popup.run('navigateToHost("a2.pecheny.ru")');
  check(popup.navigations.at(-1).url,'https://a2.pecheny.ru/releases/561/?x=1&ts_switcher_direct=1#team');
  await popup.run('copyUrlForHost("a2.pecheny.kz")');
  check(popup.written.at(-1),'https://a2.pecheny.kz/releases/561/?x=1#team');
  // Separate VM globals share only WebExtension storage + runtime messages.
  const shared=storageBus(), background=environment([],shared);
  background.run('Settings.initializeBackground()');
  const options=environment(['options.js'],shared), popupWriter=environment([],shared);
  const uiSettings=popupWriter.run('Settings');
  let paletteWrites=0;
  shared.changed.push(changes=>{if(changes[uiSettings.OWN_COPY_KEY])paletteWrites++;});
  const colors=Object.fromEntries(Object.values(uiSettings.COPY_ROLES).map(k=>[k,'#123abc']));
  const custom={scheme:'light',contrast:'normal',own:{light:{normal:{...colors,extra:'ignored'},more:colors}},url:'ignored'};
  await Promise.all([uiSettings.rememberOwnCopy(custom),options.run('Settings').rememberOwnCopy(custom)]);
  check(paletteWrites,1);
  check(clone(shared.data[uiSettings.OWN_COPY_KEY]),{scheme:'light',contrast:'normal',own:{light:{normal:colors,more:colors}}});
  check('tsSwitcherSettings' in shared.data,false);
  const malformed=clone(custom);malformed.own.light.normal.link='url(https://example.org)';
  await uiSettings.rememberOwnCopy(malformed);check(paletteWrites,1);
  shared.data[uiSettings.OWN_COPY_KEY]=malformed;
  check((await uiSettings.load({withOwnCopy:true})).ownCopy,null);
  await uiSettings.rememberOwnCopy(custom);
  await uiSettings.rememberOwnCopy({own:null});
  check(uiSettings.OWN_COPY_KEY in shared.data,false);
  await options.domEvents.DOMContentLoaded();
  await popupWriter.run('Settings.setPreferredTsHost("rating.pecheny.ru")');
  await options.run('refreshOptions()');
  check(options.getElement('opt-preferred').value,'rating.pecheny.ru');
  check(options.getElement('opt-preferred-a2').children.map(e=>e.value),['off',...Array.from(sites.A2_HOSTS)]);
  const a2Select=options.getElement('opt-preferred-a2');
  a2Select.value='a2.pecheny.ru';
  await a2Select.events.change({target:a2Select});
  check(shared.data.tsSwitcherSettings.preferredA2Host,'a2.pecheny.ru');
  check(shared.data.tsSwitcherSettings.preferredTsHost,'rating.pecheny.ru');
  await popupWriter.run('Settings.save({preferredA2Host:"a2.pecheny.kz"})');
  await options.run('refreshOptions()');
  check(a2Select.value,'a2.pecheny.kz');
  // Deliberately retain stale unrelated values to prove only the edited field is saved.
  options.getElement('opt-preferred').value='off';
  options.getElement('opt-fallback').checked=false;
  await options.getElement('opt-fallback').events.change({target:options.getElement('opt-fallback')});
  check(shared.data.tsSwitcherSettings.preferredTsHost,'rating.pecheny.ru');
  check(shared.data.tsSwitcherSettings.fallbackOnError,false);
  await popupWriter.run('Settings.save({fallbackOnError:true,preferredTsHost:"off"})');
  await Promise.all([
    options.run('Settings.save({fallbackOnError:false})'),
    popupWriter.run('Settings.setPreferredTsHost("rating.pecheny.ru")')
  ]);
  check(shared.data.tsSwitcherSettings.fallbackOnError,false);
  check(shared.data.tsSwitcherSettings.preferredTsHost,'rating.pecheny.ru');
  await Promise.all([
    options.run('Settings.save({visibleSwitchHosts:{"rating.pecheny.kz":false}})'),
    popupWriter.run('Settings.save({visibleSwitchHosts:{"rating.pecheny.me":false}})')
  ]);
  check(shared.data.tsSwitcherSettings.visibleSwitchHosts['rating.pecheny.kz'],false);
  check(shared.data.tsSwitcherSettings.visibleSwitchHosts['rating.pecheny.me'],false);
  check(shared.data.tsSwitcherSettings.preferredTsHost,'rating.pecheny.ru');
  await options.run('Settings.save({visibleSwitchHosts:{"rating.pecheny.ru":false}})');
  check(shared.data.tsSwitcherSettings.preferredTsHost,'off');
  await popupWriter.run('Settings.setPreferredTsHost("rating.pecheny.ru")');
  check(shared.data.tsSwitcherSettings.preferredTsHost,'off');
  await Promise.all([
    background.run('Settings.setFallbackForTab(1,{path:"/teams/1"})'),
    popupWriter.run('Settings.setFallbackForTab(2,{path:"/teams/2"})')
  ]);
  check(Object.keys(shared.data.loadFallbacks).sort(),['1','2']);
  await Promise.all([
    options.run('Settings.clearFallbackForTab(1)'),
    background.run('Settings.setFallbackForTab(3,{path:"/teams/3"})')
  ]);
  check(Object.keys(shared.data.loadFallbacks).sort(),['2','3']);
  // Expiring an old read must not delete a replacement queued by another context.
  shared.data.loadFallbacks['2'].ts=Date.now()-301000;
  await Promise.all([
    options.run('Settings.getFallbackForTab(2)'),
    background.run('Settings.setFallbackForTab(2,{path:"/teams/new"})')
  ]);
  check(shared.data.loadFallbacks['2'].path,'/teams/new');
  // A read already in flight must not undo unsaved controls, even when a
  // second click or another page's storage event arrives before acknowledgement.
  const raceBus=storageBus(), raceBackground=environment([],raceBus);
  raceBackground.run('Settings.initializeBackground()');
  const raceOptions=environment(['options.js'],raceBus);
  await raceOptions.domEvents.DOMContentLoaded();
  const originalLoad=raceOptions.run('Settings.load');
  let releaseRead;
  raceOptions.run('Settings').load=async()=>{
    const snapshot=await originalLoad();
    return new Promise(resolve=>{releaseRead=()=>resolve(snapshot);});
  };
  const staleRefresh=raceOptions.run('refreshOptions()');
  await new Promise(resolve=>setImmediate(resolve));
  const originalSend=raceBus.runtime.sendMessage;
  const pendingMessages=[];
  raceBus.runtime.sendMessage=message=>new Promise((resolve,reject)=>pendingMessages.push({message,resolve,reject}));
  const raceCheckbox=raceOptions.getElement('opt-fallback');
  raceCheckbox.checked=false;
  const firstSave=raceCheckbox.events.change({target:raceCheckbox});
  releaseRead();
  await staleRefresh;
  check(raceCheckbox.checked,false);
  // This external write triggers options.onChanged while the edit is pending.
  await raceBackground.run('Settings.setPreferredTsHost("rating.pecheny.ru")');
  check(raceCheckbox.checked,false);
  raceCheckbox.checked=!raceCheckbox.checked;
  const secondSave=raceCheckbox.events.change({target:raceCheckbox});
  check(pendingMessages.map(item=>item.message.payload.fallbackOnError),[false,true]);
  raceOptions.run('Settings').load=originalLoad;
  for(const item of pendingMessages){
    try{item.resolve(await originalSend(item.message));}catch(error){item.reject(error);}
  }
  await Promise.all([firstSave,secondSave]);
  check(raceBus.data.tsSwitcherSettings.fallbackOnError,true);
  check(raceCheckbox.checked,true);
  check(raceOptions.getElement('opt-preferred').value,'rating.pecheny.ru');
  // Failure must release the pending-edit guard and restore stored values.
  raceBus.runtime.sendMessage=originalSend;
  raceBus.failNextSet=true;
  raceCheckbox.checked=false;
  await raceCheckbox.events.change({target:raceCheckbox});
  check(raceCheckbox.checked,true);
  check(raceOptions.getElement('save-status').textContent.includes('Не удалось сохранить'),true);
  await raceBackground.run('Settings.setPreferredTsHost("rating.pecheny.me")');
  await raceOptions.run('refreshOptions()');
  check(raceOptions.getElement('opt-preferred').value,'rating.pecheny.me');
  shared.failNextSet=true;
  await assert.rejects(popupWriter.run('Settings.save({fallbackOnError:true})'),/Storage unavailable/);
  await popupWriter.run('Settings.save({fallbackOnError:true})');
  check(shared.data.tsSwitcherSettings.fallbackOnError,true);
  check(await shared.runtime.sendMessage({type:'TS_SWITCHER_SETTINGS_WRITE',operation:'unknown'}),{ok:false,error:'Unknown settings operation'});
  await popupWriter.run('Settings.save({fallbackOnError:false})');
  check(shared.data.tsSwitcherSettings.fallbackOnError,false);
  // Hash-only changes must invalidate the rendered button cache as well.
  popup.state.tabUrl='https://rating.pecheny.me/teams/42?year=2026#new-results';
  await popup.run('refreshPopup()');
  check(popup.getElement('copy-ts-row').children[0].title,'https://rating.chgk.info/teams/42?year=2026#new-results');
  // New fields use the same single-writer queue and independent partial edits.
  const themeCases = [['opt-ts-scheme','tsColorScheme','dark'], ['opt-ts-theme','tsTheme','catppuccin'],
    ['opt-ts-contrast','tsContrast','more'], ['opt-rating-scheme','ratingColorScheme','light']];
  for (const [id,key,value] of themeCases) {
    const field=options.getElement(id);field.value=value;
    await options.run('saveFromForm')({target:field});
    check(shared.data.tsSwitcherSettings[key],value);
  }
  await Promise.all([popupWriter.run('Settings.save({tsColorScheme:"light"})'),options.run('Settings.save({ratingColorScheme:"dark"})')]);
  check(shared.data.tsSwitcherSettings.tsColorScheme,'light');
  check(shared.data.tsSwitcherSettings.ratingColorScheme,'dark');
  check(shared.data.tsSwitcherSettings.tsTheme,'catppuccin');
  check(shared.data.tsSwitcherSettings.tsContrast,'more');
  const field=options.getElement('opt-ts-theme');field.value='oldschool';shared.failNextSet=true;
  await options.run('saveFromForm')({target:field});
  check(field.value,'catppuccin');
  check(options.getElement('save-status').textContent.includes('Не удалось сохранить'),true);
  for (const key of ['tsColorScheme','tsTheme','tsContrast','ratingColorScheme']) {
    await e.run(`Settings.save({${key}:"invalid"})`);
    check((await e.run('Settings.load()'))[key],'auto');
  }
  const content=environment();
  content.context.window={location:{href:'https://rating.pecheny.me/teams/42?ts_switcher_direct=1#rank'},
    history:{state:{siteRoute:'teams'},replaceState(state,title,url){this.state=state;this.url=url;}}};
  content.run(fs.readFileSync(path.join(__dirname,'../src/content.js'),'utf8'));
  check(content.context.window.history.url,'https://rating.pecheny.me/teams/42#rank');
  check(clone(content.context.window.history.state),{siteRoute:'teams'});
  console.log(JSON.stringify({environment:'Node VM; mocked DOM and extension APIs; no browser or website verification',positiveChecks,result:'All regression expectations passed'},null,2));
})().catch(error=>{console.error(error);process.exitCode=1;});
