import {tmpdir} from 'node:os';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {applyPendingCatalogueUpdate} from '../lib/catalogue-updates.mjs';
import {createInitialState} from '../lib/domain.mjs';

async function fixture(){
  const dir=await fs.mkdtemp(path.join(tmpdir(), 'potager-approved-update-'));
  const crop={id:'radish',name:'Radis',family:'Brassicacées',cellsNeeded:1};
  const other={id:'other',name:'Fiche personnelle',userEdited:true};
  const addition={id:'parallel',name:'Fiche ajoutée en parallèle'};
  const catalogue=[crop,other,addition],state=createInitialState(catalogue);
  const db=new DatabaseSync(path.join(dir,'potager.sqlite'));db.exec('CREATE TABLE app_state(id INTEGER PRIMARY KEY,revision INTEGER,value TEXT)');
  db.prepare('INSERT INTO app_state VALUES(1,0,?)').run(JSON.stringify(state));db.close();
  await fs.writeFile(path.join(dir,'catalogue-livre.json'),JSON.stringify(catalogue));
  const pending={schema:'potager-approved-catalogue-update',version:1,batchId:'test-approved',updates:[{id:crop.id,choice:'oui',before:crop,after:{...crop,density:'9 plants par carré'}}]};
  await fs.writeFile(path.join(dir,'pending-catalogue-update.json'),JSON.stringify(pending));
  return {dir,catalogue,state,pending,close:()=>fs.rm(dir,{recursive:true,force:true})};
}
test('Approved startup update preserves unrelated fiches, backs up SQLite and never rewrites the state before server import',async()=>{
  const f=await fixture();try{
    const result=await applyPendingCatalogueUpdate({dataDir:f.dir,log(){}});
    const catalogue=JSON.parse(await fs.readFile(path.join(f.dir,'catalogue-livre.json'),'utf8'));
    assert.equal(catalogue[0].density,'9 plants par carré');assert.deepEqual(catalogue.slice(1),f.catalogue.slice(1));
    const db=new DatabaseSync(path.join(f.dir,'potager.sqlite'),{readOnly:true});assert.deepEqual(JSON.parse(db.prepare('SELECT value FROM app_state').get().value),f.state);db.close();
    const saved=new DatabaseSync(path.join(result.backupDir,'potager.sqlite'),{readOnly:true});assert.deepEqual(JSON.parse(saved.prepare('SELECT value FROM app_state').get().value),f.state);saved.close();
    assert.equal(await applyPendingCatalogueUpdate({dataDir:f.dir,log(){}}),null);
  }finally{await f.close();}
});
test('A fiche changed after approval stops the pending batch without overwriting it or other data',async()=>{
  const f=await fixture();try{
    f.catalogue[0].name='Correction récente';await fs.writeFile(path.join(f.dir,'catalogue-livre.json'),JSON.stringify(f.catalogue));
    await assert.rejects(applyPendingCatalogueUpdate({dataDir:f.dir,log(){}}),/modifiée depuis la validation/);
    assert.deepEqual(JSON.parse(await fs.readFile(path.join(f.dir,'catalogue-livre.json'),'utf8')),f.catalogue);
    await fs.access(path.join(f.dir,'pending-catalogue-update.json'));
  }finally{await f.close();}
});
test('Unapproved changes cannot enter the startup batch',async()=>{
  const f=await fixture();try{
    f.pending.updates[0].choice='non';await fs.writeFile(path.join(f.dir,'pending-catalogue-update.json'),JSON.stringify(f.pending));
    await assert.rejects(applyPendingCatalogueUpdate({dataDir:f.dir,log(){}}),/incohérents/);
    assert.deepEqual(JSON.parse(await fs.readFile(path.join(f.dir,'catalogue-livre.json'),'utf8')),f.catalogue);
  }finally{await f.close();}
});
