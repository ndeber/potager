import {tmpdir} from 'node:os';
import assert from 'node:assert/strict';
import test from 'node:test';
import * as fs from 'node:fs/promises';
import {Readable} from 'node:stream';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {startServer} from '../server.mjs';

async function invoke(app,route,{method='GET',data,headers={}}={}){
  const req=Readable.from(data===undefined?[]:[Buffer.from(JSON.stringify(data))]);req.url=route;req.method=method;req.headers={host:new URL(app.url).host,'content-type':'application/json',...headers};
  const response={headers:{},status:200,headersSent:false,setHeader(k,v){this.headers[k.toLowerCase()]=v;},writeHead(status,headers){this.status=status;this.headersSent=true;for(const[k,v]of Object.entries(headers||{}))this.setHeader(k,v);},end(body){this.body=Buffer.isBuffer(body)?body:Buffer.from(body||'');},destroy(){throw new Error('Response prematurely closed');}};
  await app.handle(req,response);response.json=()=>JSON.parse(response.body.toString());return response;
}
async function fixture(options={}){
  const dir=options.dataDir || await fs.mkdtemp(path.join(tmpdir(), 'potager-http-'));
  await fs.writeFile(path.join(dir,'initialisation.json'),JSON.stringify({settings:{location:'Lieu témoin',month:'2026-11'},boards:[{id:'b1',name:'Bac témoin',bed:1,active:true,exposure:'soleil',notes:''}]}));
  const app=await startServer({...options,dataDir:dir,listen:false});
  return {dir,app,async cleanup(){await this.app.close();await fs.rm(dir,{recursive:true,force:true});}};
}
test('Every local module imported by the application is served as JavaScript',async()=>{
  const f=await fixture();try{
    const app=await invoke(f.app,'/app.js');
    assert.equal(app.status,200);
    const paths=[...app.body.toString().matchAll(/from ['"]([^'"]+)['"]/g)].map(match=>match[1]).filter(p=>p.startsWith('/'));
    assert.ok(paths.length>0);
    for(const route of paths){
      const response=await invoke(f.app,route);
      assert.equal(response.status,200,route);
      assert.match(response.headers['content-type'],/javascript/,route);
      assert.ok(response.body.length>0,route);
    }
  }finally{await f.cleanup();}
});
test('Illustration index follows the selected data folder and exposes only display metadata',async()=>{
  const f=await fixture();
  try {
    assert.deepEqual((await invoke(f.app,'/api/illustrations')).json(),{mapping:{},photos:{},planned:0});
    const dir=path.join(f.dir,'illustrations','crop-photos');
    await fs.mkdir(dir,{recursive:true});
    const manifest={cropToPhoto:{radis:'r'},photos:{r:{file:'radis.png',downloaded:true,localDimensions:{width:300,height:200},alt:'Radis',internalNote:'private'},missing:{downloaded:false}}};
    await fs.writeFile(path.join(dir,'manifest.json'),JSON.stringify(manifest));
    const index=(await invoke(f.app,'/api/illustrations')).json();
    assert.equal(index.planned,2);
    assert.deepEqual(index.mapping,{radis:'r'});
    assert.deepEqual(Object.keys(index.photos),['r']);
    assert.equal(index.photos.r.width,300);
    assert.equal(index.photos.r.url,'/crop-photos/radis.png');
    assert.equal(index.photos.r.internalNote,undefined);
  } finally { await f.cleanup(); }
});
test('Garden illustrations serve only allowed local files and reject traversal, metadata and links to private data',async()=>{
  const root=await fs.mkdtemp(path.join(tmpdir(), 'potager-assets-')),publicDir=path.join(root,'public'),dataDir=path.join(root,'data'),photosDir=path.join(dataDir,'illustrations','crop-photos');
  await fs.mkdir(publicDir,{recursive:true});
  await fs.mkdir(photosDir,{recursive:true});
  const moduleText='export const illustrations = { radis: "/crop-photos/radis.png" };\n';
  await fs.writeFile(path.join(publicDir,'crop-photos.mjs'),moduleText);
  await fs.writeFile(path.join(publicDir,'styles.css'),'body { color: green; }');
  await fs.writeFile(path.join(photosDir,'manifest.json'),'{"internal":"not served"}');
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1sAAAAASUVORK5CYII=','base64');
  for(const ext of ['jpg','jpeg','png','webp'])await fs.writeFile(path.join(photosDir,'radis.'+ext),png);
  const f=await fixture({root,dataDir});try{
    await fs.symlink(path.join(f.dir,'potager.sqlite'),path.join(photosDir,'private.png'));
    const before=(await invoke(f.app,'/api/state')).json().state;
    const module=await invoke(f.app,'/crop-photos.mjs');assert.equal(module.status,200);assert.match(module.headers['content-type'],/javascript/);assert.equal(module.body.toString(),moduleText);
    for(const [ext,mime]of [['jpg','image/jpeg'],['jpeg','image/jpeg'],['png','image/png'],['webp','image/webp']]){
      const image=await invoke(f.app,`/crop-photos/radis.${ext}?v=1`);assert.equal(image.status,200);assert.equal(image.headers['content-type'],mime);assert.deepEqual(image.body,png);assert.equal(image.headers['x-content-type-options'],'nosniff');
    }
    for(const route of ['/crop-photos/missing.png','/crop-photos/manifest.json','/crop-photos/private.png','/crop-photos/radis.svg','/crop-photos/radis.png.exe','/crop-photos/../styles.css','/crop-photos/%2e%2e/styles.css','/crop-photos/..%2Fstyles.css','/crop-photos/..%5Cstyles.css','/crop-photos%2Fradis.png','/crop-photos/sub/radis.png','/crop-photos/.hidden.png'])assert.equal((await invoke(f.app,route)).status,404,route);
    assert.equal((await invoke(f.app,'/crop-photos/radis.png',{method:'POST'})).status,404);
    assert.equal((await invoke(f.app,'/crop-photos/radis.png',{headers:{host:'outside.example'}})).status,403);
    assert.equal((await invoke(f.app,'/api/health')).json().version,'1.8.1');
    assert.deepEqual((await invoke(f.app,'/api/state')).json().state,before);
  }finally{await f.cleanup();await fs.rm(root,{recursive:true,force:true});}
});
test('HTTP actions: revision conflicts, persistence after restart and private host boundary',async()=>{
  const f=await fixture();try{
    let r=await invoke(f.app,'/api/state');assert.equal(r.status,200);let state=r.json().state;assert.equal(state.boards.length,1);
    r=await invoke(f.app,'/api/action',{method:'POST',data:{revision:state.revision,action:{type:'saveCrop',data:{name:'Culture témoin',family:'Famille témoin',type:'feuille',rotationYears:3}}}});assert.equal(r.status,200);state=r.json().state;assert.equal(state.crops.length,1);assert.equal(state.crops[0].userEdited,true);
    r=await invoke(f.app,'/api/action',{method:'POST',data:{revision:0,action:{type:'updateSettings',data:{location:'Écrasement'}}}});assert.equal(r.status,409);
    assert.equal((await invoke(f.app,'/api/state',{headers:{host:'outside.example'}})).status,403);
    assert.equal((await invoke(f.app,'/api/action',{method:'POST',headers:{origin:'https://outside.example'},data:{revision:state.revision,action:{type:'updateSettings',data:{location:'Écrasement'}}}})).status,403);
    assert.equal((await invoke(f.app,'/data/potager.sqlite')).status,404);
    for(const route of ['/calendar-view.mjs','/plant-layout.mjs','/placement-view.mjs']){
      const module=await invoke(f.app,route);assert.equal(module.status,200);assert.match(module.headers['content-type'],/javascript/);assert.match(module.body.toString(),/export function/);
    }
    for(const route of ['/calendar-v13.css','/fiches-planning-v13.css','/planning-v13.css','/fiche-v14.css','/filtres-v15.css','/planification-v15.css','/culture-workflow-v20.css']){
      const stylesheet=await invoke(f.app,route);assert.equal(stylesheet.status,200);assert.match(stylesheet.headers['content-type'],/text\/css/);assert.ok(stylesheet.body.length>0);
    }
    assert.equal((await invoke(f.app,'/tests/domain.test.mjs')).status,404);
    assert.equal((await invoke(f.app,'/api/import-url',{method:'POST',data:{url:'http://127.0.0.1:4317/api/state'}})).status,400);
    await f.app.close();f.app=await startServer({dataDir:f.dir,listen:false});
    const persisted=(await invoke(f.app,'/api/state')).json().state;assert.equal(persisted.crops[0].name,'Culture témoin');assert.equal(persisted.settings.location,'Lieu témoin');
  }finally{await f.cleanup();}
});

test('HTTP culture lifecycle preserves optional sowing, immutable facts, corrected closure and effective CSV history',async()=>{
  const f=await fixture();try{
    const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    const offset=days=>{const date=new Date(`${today}T12:00:00Z`);date.setUTCDate(date.getUTCDate()+days);return date.toISOString().slice(0,10);};
    const next=new Date(`${today.slice(0,7)}-01T12:00:00Z`);next.setUTCMonth(next.getUTCMonth()+1);const futureMonth=next.toISOString().slice(0,7);
    let state=(await invoke(f.app,'/api/state')).json().state;
    const submit=async(type,data)=>{
      const response=await invoke(f.app,'/api/action',{method:'POST',data:{revision:state.revision,action:{type,data}}});
      assert.equal(response.status,200,response.body.toString());state=response.json().state;return state;
    };
    await submit('saveCrop',{name:'Culture du parcours',family:'Famille témoin',type:'feuille',cellsNeeded:1,sowingModes:['nursery'],nurseryDays:30,harvestDelay:{min:30,max:40,unit:'day',reference:'planting'},soilPreparationDelay:{min:7,max:7,unit:'day',reference:'planting'},cultureGuide:{soilPreparation:'Décompacter la terre.'}});
    const cropId=state.crops[0].id;
    await submit('saveCycle',{cropId,boardId:'b1',cells:[0],quantity:2,method:'nursery',plannedStart:futureMonth+'-01',startPrecision:'month'});
    const cycleId=state.cycles[0].id;
    await submit('recordEvent',{type:'soilPreparation',cycleId,date:offset(-9),note:'Terre décompactée.'});
    assert.equal(state.cycles[0].actualSoilPreparation,offset(-9));assert.deepEqual(state.events[0].cells,[0]);assert.equal(state.cycles[0].actualStart,null);
    let rejected=await invoke(f.app,'/api/action',{method:'POST',data:{revision:state.revision,action:{type:'saveCycle',data:{id:cycleId,cells:[1]}}}});
    assert.equal(rejected.status,400);assert.match(rejected.json().error,/préparation|emplacement/i);
    await submit('recordEvent',{type:'sowing',cycleId,date:offset(-8),trackingCounts:false,seedReference:'BIO-42'});
    assert.equal(state.lots.length,1);assert.equal(state.lots[0].trackingCounts,false);assert.equal(state.events.find(e=>e.type==='sowing').quantity,null);
    await submit('recordEvent',{type:'planting',cycleId,date:offset(-6),quantity:2,layoutNote:'Deux plants en diagonale.'});
    assert.equal(state.cycles[0].actualStart,offset(-6));assert.equal(state.cycles[0].layoutNote,'Deux plants en diagonale.');assert.equal(state.lots[0].germinated,0);
    await submit('recordEvent',{type:'harvest',cycleId,date:offset(-4),quantity:0.5,unit:'kg',harvestType:'partial',note:'Première cueillette.'});
    assert.equal(state.cycles[0].actualEnd,null);
    const revisionBeforeRejection=state.revision;
    rejected=await invoke(f.app,'/api/action',{method:'POST',data:{revision:state.revision,action:{type:'recordEvent',data:{type:'harvest',cycleId,date:offset(-1),quantity:0,unit:'kg',harvestType:'total'}}}});
    assert.equal(rejected.status,400);assert.match(rejected.json().error,/commentaire/i);assert.equal((await invoke(f.app,'/api/state')).json().state.revision,revisionBeforeRejection);
    await submit('recordEvent',{type:'harvest',cycleId,date:offset(-1),quantity:0,unit:'kg',harvestType:'total',note:'Fin déclarée lors du nettoyage.'});
    assert.equal(state.cycles[0].actualEnd,offset(-1));assert.equal(state.events.filter(e=>e.type==='end').length,0);
    let plan=await invoke(f.app,`/api/plan?boardId=b1&month=${futureMonth}&mode=plan`);assert.equal(plan.status,200);assert.equal(plan.json().cells[0].cycles.length,0);
    const originalTotal=structuredClone(state.events.find(e=>e.type==='harvest'&&e.harvestType==='total'));
    await submit('rectifyEvent',{eventId:originalTotal.id,changes:{date:offset(-2),harvestType:'partial'},reason:'La culture reste en place.'});
    assert.equal(state.cycles[0].actualEnd,null);assert.deepEqual(state.events.find(e=>e.id===originalTotal.id),originalTotal);
    assert.equal(state.events.filter(e=>e.type==='rectification').length,1);
    plan=await invoke(f.app,`/api/plan?boardId=b1&month=${futureMonth}&mode=plan`);assert.equal(plan.json().cells[0].cycles[0].id,cycleId);
    const csv=await invoke(f.app,'/api/journal.csv');assert.equal(csv.status,200);assert.match(csv.headers['content-type'],/text\/csv/);
    const rows=csv.body.toString().replace(/^\uFEFF/,'').split('\r\n').map(line=>[...line.matchAll(/"((?:[^"]|"")*)"/g)].map(m=>m[1].replaceAll('""','"')));
    const headings=rows.shift(),records=rows.map(row=>Object.fromEntries(headings.map((heading,index)=>[heading,row[index]])));
    assert.equal(records.length,5,'corrections remain trace metadata without duplicating actions');
    const corrected=records.find(row=>row.Rectifié==='Oui');
    assert.equal(corrected.Date,offset(-2));assert.equal(corrected['Date originale'],offset(-1));assert.equal(corrected.Récolte,'partial');assert.equal(corrected.Quantité,'0');assert.match(corrected.Rectifications,/La culture reste en place\./);
    assert.equal(records.find(row=>row.Événement==='sowing')['Référence semence'],'BIO-42');assert.equal(records.find(row=>row.Événement==='planting').Disposition,'Deux plants en diagonale.');
    await f.app.close();f.app=await startServer({dataDir:f.dir,listen:false});
    const persisted=(await invoke(f.app,'/api/state')).json().state;assert.deepEqual(persisted.events,state.events);assert.equal(persisted.cycles[0].actualEnd,null);assert.equal(persisted.cycles[0].actualSoilPreparation,offset(-9));
  }finally{await f.cleanup();}
});
test('Full backup and restore preserves events, data and photos; rejects incomplete backup',async()=>{
  const f=await fixture();try{
    let state=(await invoke(f.app,'/api/state')).json().state;
    const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1sAAAAASUVORK5CYII=';
    let r=await invoke(f.app,'/api/action',{method:'POST',data:{revision:state.revision,action:{type:'recordEvent',data:{date:'2026-01-01',type:'observation',boardId:'b1',note:'Observation témoin'}}}});assert.equal(r.status,200);state=r.json().state;
    r=await invoke(f.app,'/api/photos',{method:'POST',data:{revision:state.revision,originalName:'témoin.png',mime:'image/png',data:png,date:'2026-01-01',boardId:'b1',eventId:state.events[0].id,caption:'Photo témoin'}});assert.equal(r.status,200);state=r.json().state;const oldPhotoId=state.photos[0].id;
    const backup=(await invoke(f.app,'/api/backup')).json();assert.equal(backup.files.length,1);assert.equal(backup.state.events[0].photoIds[0],oldPhotoId);
    r=await invoke(f.app,'/api/action',{method:'POST',data:{revision:state.revision,action:{type:'updateSettings',data:{location:'Après export'}}}});state=r.json().state;
    const incomplete=structuredClone(backup);incomplete.files=[];
    r=await invoke(f.app,'/api/restore',{method:'POST',data:{backup:incomplete,revision:state.revision}});assert.equal(r.status,400);
    r=await invoke(f.app,'/api/restore',{method:'POST',data:{backup,revision:state.revision}});assert.equal(r.status,200);const restored=r.json().state;
    assert.equal(restored.settings.location,'Lieu témoin');assert.notEqual(restored.photos[0].id,oldPhotoId);assert.equal(restored.events[0].photoIds[0],restored.photos[0].id);
    r=await invoke(f.app,'/api/photos/'+restored.photos[0].id);assert.equal(r.headers['content-type'],'image/png');assert.equal(r.body.toString('base64'),png);
    assert.equal((await fs.readdir(path.join(f.dir,'backups'))).some(n=>n.includes('avant-restauration')),true);
    const csv=await invoke(f.app,'/api/journal.csv');assert.match(csv.body.toString(),/Observation témoin/);
  }finally{await f.cleanup();}
});
test('Catalogue imports updates but preserves a user-edited fiche',async()=>{
  const f=await fixture();try{
    const seed={id:'book-test',name:'Fiche source',family:'Test',cellsNeeded:1};await fs.writeFile(path.join(f.dir,'catalogue-livre.json'),JSON.stringify([seed]));
    let state=(await invoke(f.app,'/api/state')).json().state;assert.equal(state.crops.length,1);
    const response=await invoke(f.app,'/api/action',{method:'POST',data:{revision:state.revision,action:{type:'saveCrop',data:{id:'book-test',name:'Correction personnelle'}}}});assert.equal(response.status,200);
    const diagram={file:'book-test.png',warning:'La densité dessinée doit être confirmée.'},sourceComparisons=[{field:'rotationYears',general:3,variety:4}],harvestPlan={kind:'successive',duration:{value:2,unit:'month'},basis:'estimate'};
    await fs.writeFile(path.join(f.dir,'catalogue-livre.json'),JSON.stringify([{...seed,name:'Nouvelle source',rotationYears:4,diagram,sourceComparisons,harvestPlan},{...seed,id:'book-second',name:'Deuxième fiche'}]));
    state=(await invoke(f.app,'/api/state')).json().state;assert.equal(state.crops.find(c=>c.id==='book-test').name,'Correction personnelle');assert.equal(state.crops.length,2);
    const personal=state.crops.find(c=>c.id==='book-test');assert.deepEqual(personal.diagram,diagram);assert.deepEqual(personal.sourceComparisons,sourceComparisons);assert.notEqual(personal.rotationYears,4);assert.deepEqual(personal.harvestPlan,harvestPlan);
    const chosen={kind:'successive',duration:{value:1,unit:'month'},basis:'personal'};
    const changed=await invoke(f.app,'/api/action',{method:'POST',data:{revision:state.revision,action:{type:'saveCrop',data:{id:'book-test',harvestPlan:chosen}}}});assert.equal(changed.status,200);
    await fs.writeFile(path.join(f.dir,'catalogue-livre.json'),JSON.stringify([{...seed,harvestPlan:{...harvestPlan,duration:{value:4,unit:'month'}}}]));
    state=(await invoke(f.app,'/api/state')).json().state;assert.deepEqual(state.crops.find(c=>c.id==='book-test').harvestPlan,chosen);
  }finally{await f.cleanup();}
});

test('HTTP calendar boundary: past plans and future facts are rejected; a forgotten real culture is recorded atomically',async()=>{
  const f=await fixture();try{
    const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    const offset=days=>{const date=new Date(`${today}T12:00:00Z`);date.setUTCDate(date.getUTCDate()+days);return date.toISOString().slice(0,10);};
    const base=new Date(`${today.slice(0,7)}-01T12:00:00Z`),previous=new Date(base),following=new Date(base);previous.setUTCMonth(previous.getUTCMonth()-1);following.setUTCMonth(following.getUTCMonth()+1);
    const pastPeriod={plannedStart:previous.toISOString().slice(0,7)+'-01',startPrecision:'month'};
    const futurePeriod={plannedStart:following.toISOString().slice(0,7)+'-01',startPrecision:'month'};
    let state=(await invoke(f.app,'/api/state')).json().state;
    const submit=async(type,data)=>invoke(f.app,'/api/action',{method:'POST',data:{revision:state.revision,action:{type,data}}});
    let r=await submit('saveCrop',{name:'Culture calendrier',family:'Famille témoin',type:'feuille',harvestDelay:{min:30,max:40,unit:'day',reference:'planting'}});assert.equal(r.status,200);state=r.json().state;
    const cropId=state.crops[0].id;
    const draft={cropId,boardId:'b1',cells:[0],quantity:1,method:'purchased',...pastPeriod};
    r=await submit('saveCycle',draft);assert.equal(r.status,400);assert.match(r.json().error,/passé|aujourd|prévision/i);
    let persisted=(await invoke(f.app,'/api/state')).json().state;assert.equal(persisted.revision,state.revision);assert.equal(persisted.cycles.length,0);
    r=await submit('saveCycle',{...draft,...futurePeriod});assert.equal(r.status,200);state=r.json().state;
    r=await submit('recordEvent',{type:'planting',cycleId:state.cycles[0].id,date:offset(1),quantity:1});assert.equal(r.status,400);assert.match(r.json().error,/futur/i);
    persisted=(await invoke(f.app,'/api/state')).json().state;assert.equal(persisted.revision,state.revision);assert.equal(persisted.events.length,0);
    r=await submit('recordPastCulture',{cropId,boardId:'b1',cells:[1],method:'purchased',quantity:1,actualStart:offset(-1),notes:'Oubli réellement effectué'});assert.equal(r.status,200);state=r.json().state;
    const actual=state.cycles.find(c=>c.cells.includes(1));assert.equal(actual.actualStart,offset(-1));assert.equal(actual.plannedStart,null);assert.equal(actual.cropSnapshot.name,'Culture calendrier');assert.equal(state.events.filter(e=>e.cycleId===actual.id&&e.type==='planting').length,1);
    const revision=state.revision;
    r=await submit('recordPastCulture',{cropId,boardId:'b1',cells:[2],method:'purchased',quantity:1,actualStart:today,actualEnd:offset(1)});assert.equal(r.status,400);
    persisted=(await invoke(f.app,'/api/state')).json().state;assert.equal(persisted.revision,revision);assert.equal(persisted.cycles.length,2);assert.equal(persisted.events.length,1);
  }finally{await f.cleanup();}
});

test('Legacy garden migration backs up originals, preserves real dates and photo links, and is idempotent',async()=>{
  const f=await fixture();try{
    await f.app.close();
    const crop={id:'legacy-crop',name:'Culture conservée',family:'Famille témoin',type:'racine',cellsNeeded:1,rotationYears:3};
    const common={cropId:crop.id,quantity:2,method:'purchased',startPrecision:'day',endPrecision:'day',actualStart:null,actualEnd:null,cancelled:false,lotId:null,notes:'À conserver',cropSnapshot:null,plantsLost:0};
    const old={schemaVersion:1,revision:7,settings:{location:'Lieu conservé',month:'2027-05',rotationScope:'crop',rotationAnchor:'lastYear'},boards:[
      {id:'b1-s',bed:1,side:'Sud',name:'Bac 1 · Sud',active:false,exposure:'soleil',notes:'Ancienne moitié sud'},
      {id:'b1-n',bed:1,side:'Nord',name:'Bac 1 · Nord',active:true,exposure:'mi-ombre',notes:'Ancienne moitié nord'}
    ],crops:[crop],cycles:[
      {...common,id:'old-n',boardId:'b1-n',cells:[0,8],plannedStart:'2026-10-07',plannedEnd:'2026-12-22',actualStart:'2026-10-09',cropSnapshot:{...crop,rootId:crop.id}},
      {...common,id:'old-s',boardId:'b1-s',cells:[8],plannedStart:'2027-05-15',plannedEnd:null}
    ],lots:[],events:[{id:'old-event',date:'2026-10-09',type:'planting',boardId:'b1-n',cycleId:'old-n',lotId:null,quantity:2,unit:'plants',note:'Fait réel',photoIds:['old-photo']}],photos:[{id:'old-photo',mime:'image/png',originalName:'Ancienne photo.png',date:'2026-10-09',boardId:'b1-n',cycleId:'old-n',eventId:'old-event',caption:'Repère conservé'}]};
    const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1sAAAAASUVORK5CYII=','base64');await fs.writeFile(path.join(f.dir,'photos','old-photo.png'),png);
    const db=new DatabaseSync(path.join(f.dir,'potager.sqlite'));db.prepare('UPDATE app_state SET revision=?,value=? WHERE id=1').run(old.revision,JSON.stringify(old));db.close();
    f.app=await startServer({dataDir:f.dir,listen:false});let state=(await invoke(f.app,'/api/state')).json().state;
    assert.equal(state.schemaVersion,2);assert.equal(state.boards.length,1);assert.equal(state.boards[0].id,'b1');assert.equal(state.boards[0].active,true);assert.equal(state.settings.location,'Lieu conservé');
    assert.deepEqual(state.cycles.find(c=>c.id==='old-n').cells,[9,17]);assert.deepEqual(state.cycles.find(c=>c.id==='old-s').cells,[8]);assert.equal(state.cycles[0].actualStart,'2026-10-09');assert.equal(state.events[0].date,'2026-10-09');assert.equal(state.events[0].boardId,'b1');assert.equal(state.photos[0].boardId,'b1');assert.equal(state.photos[0].cycleId,'old-n');
    assert.equal(state.cycles[1].plannedStart,'2027-05-01');assert.equal(state.cycles[1].startPrecision,'half-start');assert.equal(state.revision,8);
    const names=(await fs.readdir(path.join(f.dir,'backups'))).filter(x=>x.includes('avant-migration-bacs'));assert.equal(names.length,1);
    const before=JSON.parse(await fs.readFile(path.join(f.dir,'backups',names[0]),'utf8'));assert.deepEqual(before.state,old);assert.equal(before.files[0].data,png.toString('base64'));
    await f.app.close();f.app=await startServer({dataDir:f.dir,listen:false});state=(await invoke(f.app,'/api/state')).json().state;assert.equal(state.revision,8);assert.equal((await fs.readdir(path.join(f.dir,'backups'))).filter(x=>x.includes('avant-migration-bacs')).length,1);
    const legacyBackup={...before,version:1};delete legacyBackup.diagrams;
    const restored=await invoke(f.app,'/api/restore',{method:'POST',data:{backup:legacyBackup,revision:state.revision}});assert.equal(restored.status,200);const after=restored.json().state;assert.equal(after.schemaVersion,2);assert.equal(after.cycles[0].actualStart,'2026-10-09');assert.deepEqual(after.cycles[0].cells,[9,17]);assert.equal(after.photos[0].boardId,'b1');assert.equal(after.events[0].photoIds[0],after.photos[0].id);
  }finally{await f.cleanup();}
});

test('Private book diagrams are served by crop and included in a complete restorable backup',async()=>{
  const f=await fixture();try{
    const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1sAAAAASUVORK5CYII=','base64');
    await fs.mkdir(path.join(f.dir,'diagrams'));await fs.writeFile(path.join(f.dir,'diagrams','source.png'),png);
    let state=(await invoke(f.app,'/api/state')).json().state;
    let r=await invoke(f.app,'/api/action',{method:'POST',data:{revision:state.revision,action:{type:'saveCrop',data:{name:'Fiche avec disposition',family:'Témoin',diagram:{file:'source.png',crop:{x:0,y:0,width:1,height:1},imageWidth:1,imageHeight:1,alt:'Disposition témoin'}}}}});assert.equal(r.status,200);state=r.json().state;const cropId=state.crops[0].id;
    r=await invoke(f.app,'/api/diagrams/'+cropId);assert.equal(r.status,200);assert.equal(r.headers['content-type'],'image/png');assert.deepEqual(r.body,png);
    assert.equal((await invoke(f.app,'/data/diagrams/source.png')).status,404);assert.equal((await invoke(f.app,'/api/diagrams/'+cropId,{headers:{host:'outside.example'}})).status,403);assert.equal((await invoke(f.app,'/api/diagrams/..%2Fpotager.sqlite')).status,404);
    assert.equal((await invoke(f.app,'/domain.mjs')).status,200);
    const backup=(await invoke(f.app,'/api/backup')).json();assert.equal(backup.version,2);assert.equal(backup.diagrams.length,1);
    r=await invoke(f.app,'/api/restore',{method:'POST',data:{backup:{...backup,diagrams:[]},revision:state.revision}});assert.equal(r.status,400);assert.equal((await invoke(f.app,'/api/state')).json().state.revision,state.revision);
    r=await invoke(f.app,'/api/restore',{method:'POST',data:{backup,revision:state.revision}});assert.equal(r.status,200);state=r.json().state;assert.notEqual(state.crops[0].diagram.file,'source.png');
    r=await invoke(f.app,'/api/diagrams/'+cropId);assert.equal(r.status,200);assert.deepEqual(r.body,png);
  }finally{await f.cleanup();}
});
