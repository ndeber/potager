import test from 'node:test';
import assert from 'node:assert/strict';
import {createInitialState,resolveCrop,getHeightProfiles,applyHeightProfile,applyAction,getWarnings,assessPlacement,validateState} from '../lib/domain.mjs';

const profiles=[{id:'dwarf',label:'Nain',heightCm:45,heightMinCm:null,heightMaxCm:45,valueKind:'upper-bound'},{id:'climbing',label:'À rames',heightCm:200,heightMinCm:200,heightMaxCm:200,valueKind:'approximate'}];
const general={id:'beans',name:'Haricots',family:'Fabacées',type:'fruit',cellsNeeded:1,heightCm:null,heightProfilesScope:'general-only',heightProfiles:profiles,sowingModes:['direct','nursery'],nurseryDays:20,sowingMonths:[5],plantingMonths:[5],harvestDelay:{min:60,max:60,unit:'day',reference:'planting'},occupancyDaysMin:100,occupancyDaysMax:100,occupancyReference:'planting',cultureGuide:{soilPreparation:'Préparer le sol.'}};
const fixture=()=>createInitialState([structuredClone(general),{id:'dwarf-variety',name:'Variété naine',parentId:'beans',heightCm:50},{id:'tall-variety',name:'Variété grimpante',parentId:'beans',heightCm:300},{id:'unknown-variety',name:'Variété sans hauteur',parentId:'beans'},{id:'sun',name:'Piment',family:'Solanacées',type:'fruit',cellsNeeded:1,heightCm:50,sowingModes:['direct'],harvestDelay:{min:60,max:60,unit:'day',reference:'sowing'},placementConstraints:['Éviter toute ombre portée.']}],{settings:{month:'2027-05'},boards:[{id:'b1',name:'Bac 1',bed:1,active:true}]});
const draft=(id='c1',extra={})=>({id,cropId:'beans',boardId:'b1',cells:[7],quantity:1,method:'direct',plannedStart:'2027-05-15',startPrecision:'day',plannedEnd:'2027-08-23',endPrecision:'day',actualStart:null,actualEnd:null,cropSnapshot:null,cancelled:false,lotId:null,...extra});
const act=(state,type,data,today='2027-01-01')=>applyAction(state,{type,data},today);
const planned=(extra={})=>{const input=draft('c1',extra);delete input.id;const state=act(fixture(),'saveCycle',input);state.cycles[0].id='c1';return state;};
const shades=(state,candidate=draft('sun-candidate',{cropId:'sun',cells:[10]}))=>getWarnings(state,candidate,'2027-06-01').filter(w=>w.code==='NEIGHBOR_SHADE');

test('a selected dwarf or climbing port changes actual placement warnings without inventing a default height',()=>{
  const state=fixture();state.cycles=[draft('present',{heightProfileId:'dwarf'})];
  assert.equal(shades(state).length,0);
  state.cycles[0].heightProfileId='climbing';assert.equal(shades(state).length,1);
  delete state.cycles[0].heightProfileId;assert.equal(shades(state).length,0);
  assert.ok(getWarnings(state,state.cycles[0],'2027-06-01').some(w=>w.code==='HEIGHT_PROFILE_UNSPECIFIED'&&w.level==='info'));
  assert.ok(getWarnings(state,draft('sun-candidate',{cropId:'sun',cells:[10]}),'2027-06-01').some(w=>w.code==='HEIGHT_PROFILE_NEIGHBOR_UNKNOWN'));
  const before=structuredClone(state);applyHeightProfile(resolveCrop(state,'beans'),'climbing');assert.deepEqual(state,before);
});

test('placement previews use the chosen port and keep an unselected port as a global advisory',()=>{
  const state=fixture();state.cycles=[draft('sun-present',{cropId:'sun',cells:[10]})];
  const options={...draft(),today:'2027-01-01'};
  const dwarf=assessPlacement(state,'beans',{...options,heightProfileId:'dwarf'});
  const climbing=assessPlacement(state,'beans',{...options,heightProfileId:'climbing'});
  assert(!dwarf.candidates.find(c=>c.anchorCell===7).warnings.some(w=>w.code==='NEIGHBOR_SHADE'));
  assert(climbing.candidates.find(c=>c.anchorCell===7).warnings.some(w=>w.code==='NEIGHBOR_SHADE'));
  const unknown=assessPlacement(state,'beans',options);
  assert(unknown.warnings.some(w=>w.code==='HEIGHT_PROFILE_UNSPECIFIED'));
  assert(unknown.candidates.every(c=>!c.warnings.some(w=>w.code==='HEIGHT_PROFILE_UNSPECIFIED')));
});

test('varieties keep their own heights and never inherit the list of general alternatives',()=>{
  const state=fixture();
  for(const [id,height] of [['dwarf-variety',50],['tall-variety',300]]){
    const crop=resolveCrop(state,id);assert.equal(crop.heightCm,height);assert.deepEqual(getHeightProfiles(crop),[]);assert.equal(crop.heightProfiles,undefined);
    assert.equal(applyHeightProfile(crop,'climbing').heightCm,height);
  }
  const unknown=resolveCrop(state,'unknown-variety');assert.equal(unknown.heightCm,null);assert.deepEqual(getHeightProfiles(unknown),[]);
  assert.equal(applyHeightProfile(unknown,'climbing').heightCm,null);
  assert.deepEqual(getHeightProfiles({...general,heightCm:55}),[],'an explicit personal height takes priority');
});

test('saveCycle persists a valid port, resets it with a changed crop and never recalculates dates just for a port',()=>{
  let state=planned({heightProfileId:'dwarf'});
  const dates=Object.fromEntries(['plannedStart','plannedEnd','startPrecision','endPrecision'].map(k=>[k,state.cycles[0][k]]));
  state=act(state,'saveCycle',{id:'c1',heightProfileId:'climbing'});
  assert.equal(state.cycles[0].heightProfileId,'climbing');
  assert.deepEqual(Object.fromEntries(Object.keys(dates).map(k=>[k,state.cycles[0][k]])),dates);assert.equal(state.events.length,0);
  assert.throws(()=>act(state,'saveCycle',{id:'c1',heightProfileId:'missing'}),/port proposé/);
  state=act(state,'saveCycle',{id:'c1',cropId:'dwarf-variety'});assert.equal(state.cycles[0].heightProfileId,null);
  assert.throws(()=>act(state,'saveCycle',{id:'c1',heightProfileId:'climbing'}),/port proposé/);
});

test('old forecasts receive new profile choices for warnings without rewriting their snapshots or other values',()=>{
  const state=fixture(),snapshot={...general};delete snapshot.heightProfiles;delete snapshot.heightProfilesScope;
  state.cycles=[draft('old',{cropSnapshot:snapshot,heightProfileId:'climbing'})];
  const before=structuredClone(state);assert.equal(shades(state).length,1);assert.deepEqual(state,before);
  state.cycles[0].heightProfileId=null;assert.equal(shades(state).length,0);
  assert(getWarnings(state,state.cycles[0],'2027-06-01').some(w=>w.code==='HEIGHT_PROFILE_UNSPECIFIED'));
});

test('soil preparation locks the chosen port and its heights without freezing the timing fiche early',()=>{
  let state=planned({heightProfileId:'climbing'});
  state=act(state,'recordEvent',{cycleId:'c1',type:'soilPreparation',date:'2027-04-20',note:'Sol préparé.'},'2027-06-01');
  assert.equal(state.cycles[0].heightProfileSnapshot.heightCm,200);assert.equal(state.cycles[0].cropSnapshot,null);
  assert.throws(()=>act(state,'saveCycle',{id:'c1',heightProfileId:'dwarf'},'2027-06-01'),/port.*conservé/);
  assert.throws(()=>act(state,'saveCycle',{id:'c1',heightProfileId:null},'2027-06-01'),/port.*conservé/);
  state.crops[0].heightProfiles[1].heightCm=40;state.crops[0].heightProfiles[1].heightMaxCm=40;state.crops[0].heightProfiles[1].heightMinCm=40;
  assert.equal(shades(state).length,1,'the completed preparation preserves its selected height');
  const untouched=act(state,'saveCycle',{id:'c1',notes:'Observation',heightProfileSnapshot:{id:'dwarf',label:'Forcé',heightCm:5}},'2027-06-01');
  assert.equal(untouched.cycles[0].heightProfileSnapshot.heightCm,200);
});

test('direct sowing and transplanting capture the selected height and later changes cannot alter the realized port',()=>{
  for(const method of ['direct','purchased']){
    let state=planned({method,heightProfileId:'climbing'});
    const data=method==='direct'?{type:'sowing',seedReference:'Lot A',trackingCounts:false}:{type:'planting',quantity:1};
    state=act(state,'recordEvent',{cycleId:'c1',date:'2027-05-15',...data},'2027-06-01');
    assert.equal(state.cycles[0].cropSnapshot.heightCm,200);assert.equal(state.cycles[0].cropSnapshot.heightProfileId,'climbing');
    assert.throws(()=>act(state,'saveCycle',{id:'c1',heightProfileId:'dwarf'},'2027-06-01'),/port.*conservé/);
    state.crops[0].heightProfiles[1].heightCm=40;state.crops[0].heightProfiles[1].heightMinCm=40;state.crops[0].heightProfiles[1].heightMaxCm=40;
    assert.equal(shades(state).length,1);assert.equal(validateState(state),true);
  }
});

test('missing ports remain valid for legacy or new cycles, while malformed profiles and choices are rejected',()=>{
  let state=planned();assert.equal(state.cycles[0].heightProfileId,undefined);assert.equal(validateState(state),true);
  state=act(state,'recordEvent',{cycleId:'c1',type:'soilPreparation',date:'2027-04-20',note:'Sol préparé.'},'2027-06-01');
  assert.throws(()=>act(state,'saveCycle',{id:'c1',heightProfileId:'dwarf'},'2027-06-01'),/port.*conservé/);
  assert.doesNotThrow(()=>act(state,'saveCycle',{id:'c1',heightProfileId:null,notes:'Conserver le port inconnu'},'2027-06-01'));
  const invalid=fixture();invalid.crops[0].heightProfiles.push({...profiles[0]});assert.throws(()=>validateState(invalid),/identifiants distincts/);
  const reversed=fixture();reversed.crops[0].heightProfiles[0].heightMinCm=60;assert.throws(()=>validateState(reversed),/bornes.*inversées/);
  const badChoice=fixture();badChoice.cycles=[draft('bad',{heightProfileId:{id:'dwarf'}})];assert.throws(()=>validateState(badChoice),/Port de la culture invalide/);
});
