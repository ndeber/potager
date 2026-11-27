import http from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import * as fs from 'node:fs/promises';
import {createInitialState,applyAction,validateState,buildSummary,projectMonth,validDate,migrateState,resolveCrop,effectiveEvents} from './lib/domain.mjs';

import {gardenDirectory, cropImages} from './lib/paths.mjs';
import {illustrationIndex} from './lib/illustrations.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PHOTO_TYPES = new Map([['image/jpeg','jpg'],['image/png','png'],['image/webp','webp']]);
const safeId = id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(id);
const today = () => new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
function fail(message,status=400) { const e=new Error(message);e.status=status;throw e; }
function json(res,data,status=200) { res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data)); }
async function body(req,limit=4*1024*1024) {
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type']||'')) fail('Une requête JSON est attendue.',415);
  if(Number(req.headers['content-length']||0)>limit) fail('Le fichier dépasse la taille autorisée.',413);
  let length=0;const chunks=[];
  for await(const chunk of req){length+=chunk.length;if(length>limit)fail('Le fichier dépasse la taille autorisée.',413);chunks.push(chunk);}
  try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{fail('Le contenu transmis n’est pas un JSON valide.');}
}
function checkPhoto(bytes,mime){
  if(!PHOTO_TYPES.has(mime)) fail('Photos acceptées : JPEG, PNG et WebP. Convertissez les images HEIC avant de les ajouter.');
  const isJpg=bytes.length>3&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
  const isPng=bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  const isWebp=bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP';
  if(!(mime==='image/jpeg'&&isJpg||mime==='image/png'&&isPng||mime==='image/webp'&&isWebp)) fail('Le contenu de cette photo ne correspond pas à son format.');
  if(bytes.length>12*1024*1024)fail('Chaque photo doit faire moins de 12 Mo.',413);
}
function csvCell(value){let s=String(value??'');if(/^[=+@\-\t\r]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';}
function decodeHtml(s){return s.replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(+n)).replace(/&#x([a-f0-9]+);/gi,(_,n)=>String.fromCodePoint(parseInt(n,16))).replace(/&nbsp;/g,' ').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&apos;|&#39;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>');}
function textOnly(s){return decodeHtml(s.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,' ').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi,' ').replace(/<[^>]+>/g,' ')).replace(/\s+/g,' ').trim();}
function importUrl(raw){let u;try{u=new URL(raw);}catch{fail('Indiquez l’adresse complète de la fiche La Semence Bio.');}if(u.protocol!=='https:'||!['www.lasemencebio.com','lasemencebio.com'].includes(u.hostname)||u.username||u.password||u.port)fail('Seules les fiches HTTPS de lasemencebio.com sont acceptées.');return u;}
async function getWebDraft(raw){
  let url=importUrl(raw);let response;
  for(let i=0;i<4;i++){
    response=await fetch(url,{redirect:'manual',signal:AbortSignal.timeout(12000),headers:{Accept:'text/html','User-Agent':'PotagerLocal/1.0 (personal gardening sheet import)'}});
    if(response.status>=300&&response.status<400){const next=response.headers.get('location');if(!next)fail('Redirection invalide du site.',502);url=importUrl(new URL(next,url).href);continue;}break;
  }
  if(!response?.ok) fail('Le site ne permet pas de récupérer cette fiche pour le moment. Vous pouvez la saisir manuellement en conservant son adresse.',502);
  if(!/text\/html/i.test(response.headers.get('content-type')||''))fail('Cette adresse ne correspond pas à une fiche HTML.',422);
  const chunks=[];let len=0;for await(const part of response.body){len+=part.length;if(len>2*1024*1024)fail('La page est trop volumineuse pour cet import.',422);chunks.push(part);}
  const html=Buffer.concat(chunks).toString('utf8');const text=textOnly(html);
  let name=textOnly(html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1]||html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]||'Nouvelle fiche');name=name.replace(/\s*[-|–]\s*(graines|semences|la semence).*$/i,'').slice(0,160);
  const family=text.match(/famille\s*(?:botanique)?\s*[:：]?\s*(cucurbitacées|solanacées|astéracées|apiacées|brassicacées|fabacées|lamiacées|alliacées|amaryllidacées|chénopodiacées|amaranthacées|poacées|polygonacées|valérianacées)/i)?.[1];
  const rotation=text.match(/rotation\s*(?:des cultures)?\s*[:：]?\s*(\d{1,2})(?:\s*[à–-]\s*\d{1,2})?\s*ans/i);
  return {draft:{name,parentId:null,family:family?(family[0].toUpperCase()+family.slice(1)):'',type:'',heightCm:null,exposure:'',density:'',layout:'',cellsNeeded:1,sowingModes:[],sowingMonths:[],plantingMonths:[],harvestMonths:[],nurseryDays:null,occupancyDaysMin:null,occupancyDaysMax:null,rotationYears:rotation?+rotation[1]:null,notes:'',source:{type:'url',url:url.href,title:name,verified:false},reviewNeeded:['Vérifier les informations importées et compléter les calendriers, parfois présentés en images.','Préciser la durée entre semis et plantation si elle est connue.']},notes:['Seules les valeurs explicitement repérées sont proposées. Vérifiez la fiche avant de l’enregistrer.']};
}

export async function startServer(options={}){
  const root=options.root||ROOT;const dataDir=gardenDirectory(options.dataDir);
  const photosDir=path.join(dataDir,'photos');const backupsDir=path.join(dataDir,'backups');
  await fs.mkdir(photosDir,{recursive:true,mode:0o700});await fs.mkdir(backupsDir,{recursive:true,mode:0o700});
  const db=new DatabaseSync(path.join(dataDir,'potager.sqlite'));
  db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS app_state (id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL, value TEXT NOT NULL);');
  const existing=db.prepare('SELECT value FROM app_state WHERE id=1').get();
  if(!existing){
    let seed;
    try{seed=JSON.parse(await fs.readFile(path.join(dataDir,'initialisation.json'),'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}
    const initial=createInitialState([],seed||{});
    validateState(initial);db.prepare('INSERT INTO app_state VALUES (1,?,?)').run(initial.revision||0,JSON.stringify(initial));
  }
  else {
    const previous=JSON.parse(existing.value),next=migrateState(previous);
    if(JSON.stringify(next)!==JSON.stringify(previous)){
      await writeBackup('avant-migration-bacs');
      storeState(next,previous.revision);
    }else validateState(previous);
  }
  function readState(){return JSON.parse(db.prepare('SELECT value FROM app_state WHERE id=1').get().value);}
  function storeState(next,expected){
    validateState(next);next.revision=expected+1;
    const result=db.prepare('UPDATE app_state SET revision=?, value=? WHERE id=1 AND revision=?').run(next.revision,JSON.stringify(next),expected);
    if(result.changes!==1)fail('Les données ont changé dans une autre fenêtre. Rechargez la page avant de réessayer.',409);return next;
  }
  let catalogueStamp=0;
  async function syncCatalogue(){
    const filename=path.join(dataDir,'catalogue-livre.json');let stat;try{stat=await fs.stat(filename);}catch{return;}
    if(stat.mtimeMs===catalogueStamp)return;
    let catalogue;try{catalogue=JSON.parse(await fs.readFile(filename,'utf8'));}catch{return;}
    if(!Array.isArray(catalogue))return;
    const state=readState();let changed=false;
    for(const crop of catalogue){
      if(!safeId(crop.id)||!crop.name)continue;
      const at=state.crops.findIndex(c=>c.id===crop.id);
      if(at<0){state.crops.push(crop);changed=true;}
      else if(!state.crops[at].userEdited){
        if(JSON.stringify(state.crops[at])!==JSON.stringify(crop)){state.crops[at]=crop;changed=true;}
      }else{
        // Source illustrations and comparisons can enrich a personal fiche;
        // cultivation values and the user's own choices remain authoritative.
        for(const key of ['diagram','diagramUnavailable','sourceComparisons','harvestPlan']){
          if(state.crops[at][key]===undefined&&crop[key]!==undefined){state.crops[at][key]=structuredClone(crop[key]);changed=true;}
        }
      }
    }
    if(changed)storeState(state,state.revision);catalogueStamp=stat.mtimeMs;
  }
  function payload(state=readState()){return {state,summary:buildSummary(state)};}
  function photoPath(photo){if(!safeId(photo.id)||!PHOTO_TYPES.has(photo.mime))fail('Référence de photo invalide.');return path.join(photosDir,photo.id+'.'+PHOTO_TYPES.get(photo.mime));}
  function diagramPath(file){if(typeof file!=='string'||!/^[-a-zA-Z0-9_]+\.(?:jpg|jpeg|png|webp)$/.test(file))fail('Référence de schéma invalide.');return path.join(dataDir,'diagrams',file);}
  function diagramMime(file){return /\.png$/i.test(file)?'image/png':/\.webp$/i.test(file)?'image/webp':'image/jpeg';}
  function diagramsIn(state){return [...state.crops,...state.cycles.map(c=>c.cropSnapshot).filter(Boolean)].map(c=>c.diagram).filter(d=>d?.file);}
  async function backupObject(){
    const state=readState();const files=[],diagrams=[];
    for(const photo of state.photos){let buf;try{buf=await fs.readFile(photoPath(photo));}catch{fail('La photo '+photo.originalName+' manque sur le disque ; la sauvegarde complète est interrompue.',500);}files.push({id:photo.id,mime:photo.mime,data:buf.toString('base64')});}
    for(const file of new Set(diagramsIn(state).map(d=>d.file))){let buf;try{buf=await fs.readFile(diagramPath(file));}catch{fail('Le schéma '+file+' manque sur le disque ; la sauvegarde complète est interrompue.',500);}diagrams.push({file,mime:diagramMime(file),data:buf.toString('base64')});}
    return {format:'potager-backup',version:2,exportedAt:new Date().toISOString(),state,files,diagrams};
  }
  async function writeBackup(tag='auto'){
    const name=tag==='auto'?`potager-${today()}.json`:`potager-${Date.now()}-${tag}.json`;const dest=path.join(backupsDir,name);
    if(tag==='auto'){try{await fs.access(dest);return dest;}catch{}}
    const output=JSON.stringify(await backupObject());const tmp=dest+'.tmp';await fs.writeFile(tmp,output,{mode:0o600});await fs.rename(tmp,dest);return dest;
  }
  await syncCatalogue();await writeBackup();let backupIssue=null;
  const interval=setInterval(()=>writeBackup().catch(e=>{backupIssue=e.message;}),60*60*1000);interval.unref();
  let mutationTail=Promise.resolve();
  const mutate=fn=>{const run=mutationTail.then(fn);mutationTail=run.catch(()=>{});return run;};
  let portNumber=options.port||4317;let origin=`http://127.0.0.1:${portNumber}`;let server;
  server=http.createServer(async(req,res)=>{
    try{
      res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Frame-Options','DENY');
      res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
      const host=req.headers.host;if(!host||![new URL(origin).host,`localhost:${portNumber}`].includes(host))fail('Adresse locale non autorisée.',403);
      if(req.headers.origin&&!['null',origin,`http://localhost:${portNumber}`].includes(req.headers.origin))fail('Cette action doit être effectuée depuis l’application locale.',403);
      if(req.headers.origin==='null'&&req.method!=='GET')fail('Origine non autorisée.',403);
      const rawPath=String(req.url||'').replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]+/i,'').split(/[?#]/,1)[0];
      if(/^\/crop-photos(?:\/|%2f|%5c|\\|$)/i.test(rawPath)){
        const match=/^\/crop-photos\/([a-z0-9][a-z0-9_-]{0,149}\.(jpg|jpeg|png|webp))$/i.exec(rawPath);
        if(req.method!=='GET'||!match)fail('Illustration introuvable.',404);
        const file=path.join(cropImages(dataDir),match[1]);let bytes;
        try{if(!(await fs.lstat(file)).isFile())fail('Illustration introuvable.',404);bytes=await fs.readFile(file);}catch{fail('Illustration introuvable.',404);}
        const mime={jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp'}[match[2].toLowerCase()];
        res.writeHead(200,{'Content-Type':mime,'Cache-Control':'no-cache'});res.end(bytes);return;
      }
      const url=new URL(req.url,origin);const route=url.pathname;
      if(req.method==='GET'&&route==='/api/illustrations'){json(res,await illustrationIndex(cropImages(dataDir)));return;}
      if(req.method==='GET'&&route==='/api/state'){await mutate(syncCatalogue);json(res,{...payload(),backupIssue});return;}
      if(req.method==='GET'&&route==='/api/plan'){json(res,projectMonth(readState(),url.searchParams.get('boardId'),url.searchParams.get('month'),url.searchParams.get('mode')||'plan'));return;}
      if(req.method==='POST'&&route==='/api/action'){
        const input=await body(req);const result=await mutate(async()=>{const state=readState();if(input.revision!==state.revision)fail('Les données ont changé. Rechargez la page avant de réessayer.',409);let next=applyAction(state,input.action);if(input.action?.type==='saveCrop'){const data=input.action.data;const crop=next.crops.find(c=>data.id?c.id===data.id:!state.crops.some(old=>old.id===c.id));if(crop)crop.userEdited=true;}next=storeState(next,state.revision);return payload(next);});json(res,result);return;
      }
      if(req.method==='POST'&&route==='/api/import-url'){const input=await body(req);try{json(res,await getWebDraft(input.url));}catch(e){if(e.status)throw e;fail('Le site est momentanément inaccessible. Utilisez la saisie manuelle et conservez l’adresse de la fiche.',502);}return;}
      if(req.method==='GET'&&route.startsWith('/api/diagrams/')){
        const id=route.slice('/api/diagrams/'.length);if(!safeId(id))fail('Schéma introuvable.',404);
        const crop=resolveCrop(readState(),id),file=crop?.diagram?.file;
        if(typeof file!=='string'||!/^[-a-zA-Z0-9_]+\.(?:jpg|jpeg|png|webp)$/.test(file))fail('Aucun schéma disponible pour cette fiche.',404);
        let bytes;try{bytes=await fs.readFile(diagramPath(file));}catch(e){if(e.code==='ENOENT')fail('Le schéma source manque sur cet ordinateur.',404);throw e;}
        const ext=path.extname(file).toLowerCase();res.writeHead(200,{'Content-Type':ext==='.png'?'image/png':ext==='.webp'?'image/webp':'image/jpeg','Cache-Control':'private, no-cache'});res.end(bytes);return;
      }
      if(req.method==='GET'&&route.startsWith('/api/photos/')){
        const id=route.slice('/api/photos/'.length);const photo=readState().photos.find(p=>p.id===id);if(!photo)fail('Photo introuvable.',404);const data=await fs.readFile(photoPath(photo));res.writeHead(200,{'Content-Type':photo.mime,'Cache-Control':'private, max-age=3600'});res.end(data);return;
      }
      if(req.method==='POST'&&route==='/api/photos'){
        const input=await body(req,18*1024*1024);const bytes=Buffer.from(String(input.data||''),'base64');checkPhoto(bytes,input.mime);
        const result=await mutate(async()=>{
          const state=readState();if(input.revision!==state.revision)fail('Les données ont changé. Rechargez avant de joindre cette photo.',409);
          if(!validDate(input.date)||input.date>today())fail('Indiquez une date réelle valide pour la photo.');
          if(input.boardId&&!state.boards.some(b=>b.id===input.boardId))fail('Bac inconnu.');if(input.cycleId&&!state.cycles.some(c=>c.id===input.cycleId))fail('Culture inconnue.');if(input.eventId&&!state.events.some(e=>e.id===input.eventId))fail('Événement inconnu.');
          const linkedEvent=state.events.find(e=>e.id===input.eventId);
          const cycleId=input.cycleId||linkedEvent?.cycleId||null;const linkedCycle=state.cycles.find(c=>c.id===cycleId);
          const boardId=input.boardId||linkedCycle?.boardId||linkedEvent?.boardId||null;
          if(linkedEvent?.cycleId&&cycleId!==linkedEvent.cycleId)fail('La culture choisie ne correspond pas à l’événement photographié.');
          if(linkedCycle&&boardId!==linkedCycle.boardId||linkedEvent?.boardId&&boardId!==linkedEvent.boardId)fail('Le bac choisi ne correspond pas à cette culture ou à cet événement.');
          const photo={id:randomUUID(),mime:input.mime,originalName:String(input.originalName||'Photo').slice(0,200),date:input.date,boardId,cycleId,eventId:input.eventId||null,caption:String(input.caption||'').slice(0,2000)};
          const dest=photoPath(photo);await fs.writeFile(dest,bytes,{mode:0o600});state.photos.push(photo);if(photo.eventId){const event=state.events.find(e=>e.id===photo.eventId);event.photoIds=[...(event.photoIds||[]),photo.id];}
          try{return payload(storeState(state,state.revision));}catch(e){await fs.unlink(dest).catch(()=>{});throw e;}
        });json(res,result);return;
      }
      if(req.method==='GET'&&route==='/api/backup'){
        const backup=await mutate(backupObject);res.writeHead(200,{'Content-Type':'application/json','Content-Disposition':`attachment; filename="potager-${today()}.json"`,'Cache-Control':'no-store'});res.end(JSON.stringify(backup,null,2));return;
      }
      if(req.method==='POST'&&route==='/api/restore'){
        const input=await body(req,256*1024*1024);const backup=input.backup;
        if(backup?.format!=='potager-backup'||![1,2].includes(backup.version)||!Array.isArray(backup.files)||backup.version===2&&!Array.isArray(backup.diagrams))fail('Ce fichier n’est pas une sauvegarde Potager compatible.');const restoredState=migrateState(backup.state);validateState(restoredState);
        const result=await mutate(async()=>{
          const current=readState();if(input.revision!==current.revision)fail('Les données ont changé ; rechargez avant la restauration.',409);
          const blobs=new Map();for(const item of backup.files){if(!safeId(item.id)||blobs.has(item.id))fail('Références de photos invalides dans la sauvegarde.');const bytes=Buffer.from(item.data||'','base64');checkPhoto(bytes,item.mime);blobs.set(item.id,{mime:item.mime,bytes});}
          const next=structuredClone(restoredState);for(const p of next.photos){photoPath(p);if(!blobs.has(p.id)||blobs.get(p.id).mime!==p.mime)fail('La sauvegarde ne contient pas toutes ses photos.');}
          const diagramBlobs=new Map();
          for(const item of backup.diagrams||[]){diagramPath(item.file);if(diagramBlobs.has(item.file)||item.mime!==diagramMime(item.file))fail('Références de schémas invalides dans la sauvegarde.');const bytes=Buffer.from(item.data||'','base64');checkPhoto(bytes,item.mime);diagramBlobs.set(item.file,bytes);}
          for(const file of new Set(diagramsIn(next).map(d=>d.file))){
            diagramPath(file);
            if(!diagramBlobs.has(file)){
              if(backup.version===2)fail('La sauvegarde ne contient pas tous ses schémas.');
              try{diagramBlobs.set(file,await fs.readFile(diagramPath(file)));}catch{fail('Cette ancienne sauvegarde ne contient pas le schéma '+file+'.');}
            }
          }
          await writeBackup('avant-restauration');
          // Every restored photo receives a new ID: a failed restore cannot overwrite current files.
          const mapping=new Map();const added=[];
          try{
            for(const photo of next.photos){const old=photo.id;photo.id=randomUUID();mapping.set(old,photo.id);const dest=photoPath(photo);await fs.writeFile(dest,blobs.get(old).bytes,{mode:0o600});added.push(dest);}
            for(const event of next.events)event.photoIds=(event.photoIds||[]).map(id=>mapping.get(id)||id);
            const diagramMapping=new Map();await fs.mkdir(path.join(dataDir,'diagrams'),{recursive:true,mode:0o700});
            for(const file of new Set(diagramsIn(next).map(d=>d.file))){const restoredFile=randomUUID()+path.extname(file);const dest=diagramPath(restoredFile);await fs.writeFile(dest,diagramBlobs.get(file),{mode:0o600});added.push(dest);diagramMapping.set(file,restoredFile);}
            for(const diagram of diagramsIn(next))diagram.file=diagramMapping.get(diagram.file)||diagram.file;
            return payload(storeState(next,current.revision));
          }catch(e){await Promise.all(added.map(p=>fs.unlink(p).catch(()=>{})));throw e;}
        });json(res,result);return;
      }
      if(req.method==='GET'&&route==='/api/journal.csv'){
        const state=readState();const rows=[['Date','Événement','Culture','Bac','Quantité','Unité','Note','Référence semence','Disposition','Récolte','Rectifié','Date originale','Rectifications']];for(const e of effectiveEvents(state).sort((a,b)=>a.date.localeCompare(b.date))){const cycle=state.cycles.find(c=>c.id===e.cycleId);const crop=state.crops.find(c=>c.id===(cycle?.cropId||state.lots.find(l=>l.id===e.lotId)?.cropId));rows.push([e.date,e.type,cycle?.cropSnapshot?.name||crop?.name||'',state.boards.find(b=>b.id===(e.boardId||cycle?.boardId))?.name||'',e.quantity,e.unit,e.note,e.seedReference,e.layoutNote,e.harvestType,e.corrected?'Oui':'Non',state.events.find(original=>original.id===e.id)?.date,state.events.filter(r=>r.type==='rectification'&&r.eventId===e.id).map(r=>r.date+' : '+r.reason).join(' | ')]);}res.writeHead(200,{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="journal-potager.csv"'});res.end('\uFEFF'+rows.map(row=>row.map(csvCell).join(';')).join('\r\n'));return;
      }
      if(req.method==='GET'&&route==='/api/health'){json(res,{ok:true,version:'1.8.1',localOnly:true,schemaVersion:readState().schemaVersion});return;}
      if(req.method==='GET'&&route==='/domain.mjs'){const bytes=await fs.readFile(path.join(root,'lib','domain.mjs'));res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-cache'});res.end(bytes);return;}
      const assets={'/crop-square-view.mjs':'crop-square-view.mjs','/crop-photos.mjs':'crop-photos.mjs','/culture-workflow-v20.css':'culture-workflow-v20.css','/':'index.html','/index.html':'index.html','/app.js':'app.js','/styles.css':'styles.css','/calendar-v13.css':'calendar-v13.css','/fiches-planning-v13.css':'fiches-planning-v13.css','/planning-v13.css':'planning-v13.css','/fiche-v14.css':'fiche-v14.css','/filtres-v15.css':'filtres-v15.css','/planification-v15.css':'planification-v15.css','/placement-view.mjs':'placement-view.mjs','/calendar-view.mjs':'calendar-view.mjs','/plant-layout.mjs':'plant-layout.mjs'};
      if(req.method==='GET'&&assets[route]){const file=assets[route];const bytes=await fs.readFile(path.join(root,'public',file));res.writeHead(200,{'Content-Type':/\.m?js$/.test(file)?'text/javascript; charset=utf-8':file.endsWith('.css')?'text/css; charset=utf-8':'text/html; charset=utf-8','Cache-Control':'no-cache'});res.end(bytes);return;}
      fail('Cette page n’existe pas.',404);
    }catch(e){if(!res.headersSent)json(res,{error:e.status||e.name==='ValidationError'?e.message:(e.message||'Une erreur est survenue.')},e.status||400);else res.destroy();}
  });
  if(options.listen!==false){
    try{await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(options.port??4317,'127.0.0.1',()=>{portNumber=server.address().port;origin=`http://127.0.0.1:${portNumber}`;resolve();});});}
    catch(e){clearInterval(interval);db.close();throw e;}
  }
  return {url:origin,dataDir,handle:server.listeners('request')[0],async close(){clearInterval(interval);await mutationTail;if(server.listening)await new Promise(resolve=>server.close(resolve));db.close();}};
}
