import fs from 'node:fs/promises';
import path from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {gardenDirectory} from './paths.mjs';
import {DatabaseSync,backup} from 'node:sqlite';
import {createInitialState,validateState} from './domain.mjs';

// A locally approved batch is installed before the server starts, never while
// an older running engine could automatically import its new crop protocols.
export async function applyPendingCatalogueUpdate({dataDir,log=console.log}={}){
  const directory=gardenDirectory(dataDir);
  const pendingPath=path.join(directory,'pending-catalogue-update.json');
  let pending;
  try{pending=JSON.parse(await fs.readFile(pendingPath,'utf8'));}catch(error){if(error.code==='ENOENT')return null;throw error;}
  if(pending.schema!=='potager-approved-catalogue-update'||pending.version!==1||!/^[-a-z0-9]+$/.test(pending.batchId||'')||!Array.isArray(pending.updates)||!pending.updates.length)throw Error('Le lot de fiches en attente n’est pas reconnu.');
  const updates=new Map();
  for(const update of pending.updates){
    if(update.choice!=='oui'||!update.id||update.before?.id!==update.id||update.after?.id!==update.id||updates.has(update.id))throw Error('Les choix de fiches en attente sont incohérents.');
    updates.set(update.id,update);
  }
  const cataloguePath=path.join(directory,'catalogue-livre.json');
  const original=await fs.readFile(cataloguePath,'utf8'),catalogue=JSON.parse(original);
  for(const update of updates.values()){
    const current=catalogue.find(crop=>crop.id===update.id);
    if(!isDeepStrictEqual(current,update.before)&&!isDeepStrictEqual(current,update.after))throw Error('La fiche « '+(current?.name||update.id)+' » a été modifiée depuis la validation. Elle est conservée ; le lot attend une vérification.');
  }
  const next=catalogue.map(crop=>updates.get(crop.id)?.after||crop);
  const dbPath=path.join(directory,'potager.sqlite');
  let db,state;
  try{
    try{await fs.access(dbPath);db=new DatabaseSync(dbPath,{readOnly:true});state=JSON.parse(db.prepare('SELECT value FROM app_state WHERE id=1').get().value);}catch(error){if(error.code!=='ENOENT')throw error;state=createInitialState(catalogue);}
    for(const crop of state.crops)if(updates.has(crop.id)&&crop.userEdited)throw Error('La fiche personnelle « '+crop.name+' » a changé. Elle est conservée ; vérifier le lot avant installation.');
    const projected={...structuredClone(state),crops:state.crops.map(crop=>updates.get(crop.id)?.after||crop)};
    for(const crop of next)if(!projected.crops.some(item=>item.id===crop.id))projected.crops.push(crop);
    validateState(projected);
    const stamp=new Date().toISOString().replace(/[:.]/g,'-');
    const backupDir=path.join(directory,'backups',pending.batchId+'-'+stamp);
    await fs.mkdir(backupDir,{recursive:true});
    await fs.writeFile(path.join(backupDir,'catalogue-livre.json'),original,{mode:0o600});
    if(db)await backup(db,path.join(backupDir,'potager.sqlite'));
    const temporary=cataloguePath+'.pending.tmp';
    await fs.writeFile(temporary,JSON.stringify(next,null,2)+'\n',{mode:0o600});
    await fs.rename(temporary,cataloguePath);
    const result={batchId:pending.batchId,installedAt:new Date().toISOString(),updated:updates.size,catalogueCount:next.length,backupDir,databaseImport:'at-server-start'};
    await fs.writeFile(path.join(directory,pending.batchId+'-installed.json'),JSON.stringify(result,null,2)+'\n',{mode:0o600});
    await fs.rename(pendingPath,path.join(backupDir,'approved-update.json'));
    log(`${updates.size} fiches validées installées. Les données précédentes sont sauvegardées.`);
    return result;
  }finally{db?.close();}
}
