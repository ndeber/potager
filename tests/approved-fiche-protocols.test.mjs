import test from 'node:test';
import assert from 'node:assert/strict';
import {createInitialState,resolveCrop,getPlanningProfile,suggestCycleDefaults,suggestPlacementCells,assessPlacement,getWarnings,applyAction,effectiveEvents,deriveTasks,projectMonth,validateState} from '../lib/domain.mjs';

const base=(id,extra={})=>({id,name:id,family:'Astéracées',type:'feuille',cellsNeeded:1,sowingModes:['direct'],planningDefaults:{method:'direct',quantityPerSquare:1},harvestDelay:{min:30,max:40,unit:'day',reference:'sowing'},harvestPlan:{kind:'single'},...extra});
const fixture=crops=>createInitialState(crops,{boards:[{id:'b1',name:'Bac 1',bed:1,active:true}],settings:{month:'2027-05',rotationScope:'crop',rotationAnchor:'plantingYear'}});
const draft=(cropId,extra={})=>({id:'c1',cropId,boardId:'b1',cells:[0],method:'direct',quantity:2,plannedStart:'2027-05-15',startPrecision:'day',plannedEnd:null,endPrecision:'day',actualStart:null,actualEnd:null,lotId:null,cropSnapshot:null,cancelled:false,...extra});
const act=(s,type,data,today='2029-12-31')=>applyAction(s,{type,data},today);
const record=(s,type,date,extra={})=>act(s,'recordEvent',{cycleId:'c1',type,date,...extra});
const endive=()=>base('endive',{cultivationProtocol:'endive-forcing',harvestDelay:null,rootLiftDelay:{min:5,max:6,unit:'month',reference:'sowing'},forcingHarvestDelay:{min:30,max:40,unit:'day',reference:'forcing'}});
const endiveState=()=>{const s=fixture([endive()]);s.cycles=[draft('endive')];return s;};
const wild=()=>base('wild',{cultivationProtocol:'wild-garlic',harvestDelay:null,harvestPlan:{kind:'perennial'},firstHarvestSpringAfterSowing:2,harvestMonths:[3,4,5]});
const wildState=()=>{const s=fixture([wild()]);s.cycles=[draft('wild',{plannedStart:'2026-11-15'})];return s;};

test('A reference fiche cannot be planned and never transfers its role or blocking to a precise child',()=>{
  const state=fixture([base('index',{planningRole:'reference',planningBlocked:true,planningBlockReasons:['Choisir un type.'],referenceCropIds:['child']}),{id:'child',parentId:'index',name:'Child'}]);
  assert.equal(getPlanningProfile(state,'index').ready,false);
  assert.equal(getPlanningProfile(state,'child').ready,true);
  assert.equal(resolveCrop(state,'child').planningRole,undefined);
  assert.equal(resolveCrop(state,'child').referenceCropIds,undefined);
  assert.throws(()=>act(state,'saveCycle',{...draft('index'),id:undefined},'2026-11-21'),/référence/);
});

test('Pointu quantity is one plant for four squares, without inherited quantity or thinning defaults',()=>{
  const state=fixture([base('parent',{planningDefaults:{method:'nursery',quantityPerSquare:4,quantityAfterThinning:4}}),base('pointu',{parentId:'parent',cellsNeeded:4,requiredShape:'square-2x2',planningDefaults:{method:'direct',quantityPerFootprint:1,quantityPerSquare:null,quantityAfterThinning:null}})]);
  const resolved=resolveCrop(state,'pointu');assert.equal(resolved.planningDefaults.quantityPerSquare,undefined);assert.equal(resolved.planningDefaults.quantityAfterThinning,null);
  assert.equal(suggestCycleDefaults(state,'pointu',{cells:[0,1,3,4]}).quantity,1);
});

test('Large rectangles fit every offered anchor and malformed rectangles are warned about',()=>{
  for(const [rows,cols] of [[3,3],[2,3],[5,2],[4,3]]){
    const state=fixture([base('large',{cellsNeeded:rows*cols,requiredShape:'rectangle',footprintRows:rows,footprintColumns:cols,planningDefaults:{method:'direct',quantityPerFootprint:1}})]);
    validateState(state);
    const options={boardId:'b1',plannedStart:'2027-05-15',startPrecision:'day',today:'2026-11-21'};
    const report=assessPlacement(state,'large',options);assert.equal(report.candidates.length,18);
    for(const candidate of report.candidates){assert.equal(candidate.cells.length,rows*cols);assert(candidate.cells.includes(candidate.anchorCell));assert.equal(new Set(candidate.cells.map(c=>Math.floor(c/3))).size,rows);assert.equal(new Set(candidate.cells.map(c=>c%3)).size,cols);assert(!candidate.warnings.some(w=>w.code==='SHAPE'));}
    assert.equal(suggestPlacementCells(state,'large',{...options,anchorCell:17}).cells.length,rows*cols);
    assert(getWarnings(state,draft('large',{cells:[0,1]}),'2026-11-21').some(w=>w.code==='SHAPE'));
  }
  assert.throws(()=>validateState(fixture([base('bad',{cellsNeeded:12,requiredShape:'rectangle',footprintRows:3,footprintColumns:4})])),/Dimensions/);
});

test('A mixed-family surface checks every family for neighbours and later rotations',()=>{
  const mixed=base('mix',{botanicalFamilies:['Astéracées','Brassicacées','Valérianacées'],quantityKind:'area',rotationYears:3});
  const state=fixture([mixed,base('radish',{family:'Brassicacées',rotationYears:3}),base('mint',{family:'Lamiacées'})]);
  state.cycles=[draft('radish',{id:'neighbor',cells:[1]})];
  assert(getWarnings(state,draft('mix'),'2026-11-21').some(w=>w.code==='NEIGHBOR_FAMILY'&&/Brassicacées/.test(w.message)));
  state.cycles=[draft('mix',{id:'previous',plannedStart:'2026-05-15',actualStart:'2026-05-15',actualEnd:'2026-07-01',cropSnapshot:mixed})];
  assert(getWarnings(state,draft('radish'),'2027-01-01').some(w=>w.code==='ROTATION'));
  assert(!getWarnings(state,draft('mint'),'2027-01-01').some(w=>w.code==='ROTATION'));
  state.cycles=[draft('mix')];const sown=record(state,'sowing','2027-05-15',{quantity:1,unit:'surfaces'});
  assert.equal(sown.lots[0].trackingCounts,false);assert.equal(sown.lots[0].quantitySown,0);assert.equal(sown.events[0].quantity,1);assert.equal(sown.events[0].unit,'surfaces');
});

test('Endive forecasts root lifting separately, never starts forcing automatically and reserves only the bed phase',()=>{
  let state=endiveState();assert.equal(getPlanningProfile(state,'endive').ready,true);
  let p=suggestCycleDefaults(state,'endive',state.cycles[0]);assert.equal(p.rootLiftDate,'2027-10-15');assert.equal(p.computedEndDate,'2027-11-15');assert.equal(p.forcingDate,null);assert.equal(p.harvestDate,null);
  assert(!p.notes.some(note=>/Aucun délai exploitable/.test(note)));assert(p.notes.some(note=>/date de début du forçage/.test(note)));
  state=act(state,'planForcing',{cycleId:'c1',plannedStart:'2027-12-01',location:'Cave'},'2026-11-21');
  p=suggestCycleDefaults(state,'endive',state.cycles[0]);assert.equal(p.harvestDate,'2027-12-31');assert.equal(p.forcingHarvestEndDate,'2028-01-10');assert.equal(p.computedEndDate,'2027-11-15');
  assert.equal(deriveTasks(state,'2026-11-21').find(t=>t.type==='forcingHarvest').outsideBed,true);
  assert.equal(projectMonth(state,'b1','2027-12','plan','2026-11-21').cells[0].cycles.length,0);
  assert.throws(()=>act(state,'planForcing',{cycleId:'c1',plannedStart:'2027-09-01'},'2026-11-21'),/arrachage/);
});

const lifted=()=>record(record(endiveState(),'sowing','2027-05-10',{trackingCounts:false}),'rootLift','2027-11-20',{quantity:2});
test('Endive lifting frees its square while a linked forcing lot continues and finishes outside the bed',()=>{
  let state=lifted();assert.equal(state.cycles[0].actualEnd,'2027-11-20');assert.equal(projectMonth(state,'b1','2027-12','actual','2028-03-01').cells[0].cycles.length,0);
  state=record(state,'forcingStart','2027-12-10',{quantity:2,location:'Cave'});
  state=record(state,'forcingHarvest','2028-01-15',{quantity:0.3,unit:'kg',harvestType:'partial'});
  assert.equal(state.cycles[0].forcing.actualEnd,undefined);
  state=record(state,'forcingHarvest','2028-01-20',{quantity:0.2,unit:'kg',harvestType:'total'});
  assert.equal(state.cycles[0].actualEnd,'2027-11-20');assert.equal(state.cycles[0].forcing.actualEnd,'2028-01-20');
  for(const event of state.events.filter(e=>e.type.startsWith('forcing'))){assert.equal(event.boardId,null);assert.deepEqual(event.cells,[]);assert.equal(event.cycleId,'c1');}
  assert.equal(deriveTasks(state,'2028-02-01').find(t=>t.type==='forcingHarvest').status,'done');
});

test('Forcing validates chronology, available roots and immutability without changing the input on errors',()=>{
  const original=lifted(),before=structuredClone(original);
  assert.throws(()=>record(original,'forcingStart','2027-11-19',{quantity:2}),/arrachage/);
  assert.throws(()=>record(original,'forcingStart','2027-12-01',{quantity:3}),/racines arrachées/);
  assert.throws(()=>record(original,'rootLift','2027-11-21',{quantity:2}),/déjà|arrachage/);
  assert.deepEqual(original,before);
  const started=record(original,'forcingStart','2027-12-01',{quantity:2,location:'Cave'});
  assert.throws(()=>act(started,'planForcing',{cycleId:'c1',plannedStart:'2030-01-01',location:'Garage'}),/déjà réalisé/);
  const save=act(started,'saveCycle',{id:'c1',forcing:{actualStart:'2028-01-01',location:'Forgé'}});assert.equal(save.cycles[0].forcing.actualStart,'2027-12-01');
});

test('Late lifting warns about an earlier forcing forecast without silently moving it or forecasting impossible chicons',()=>{
  let state=act(endiveState(),'planForcing',{cycleId:'c1',plannedStart:'2027-11-01',location:'Cave'},'2026-11-21');
  state=record(state,'sowing','2027-05-10',{trackingCounts:false});state=record(state,'rootLift','2027-11-20',{quantity:2});
  const p=suggestCycleDefaults(state,'endive',state.cycles[0]);assert.equal(p.forcingDate,'2027-11-01');assert.equal(state.cycles[0].forcing.plannedStart,'2027-11-01');assert.match(p.forcingConflict,/précède.*réalisé/);assert.equal(p.harvestDate,null);assert.equal(p.harvestWindow,null);
  assert.match(deriveTasks(state,'2027-11-21').find(t=>t.type==='forcingStart').note,/précède/);
  state=act(state,'planForcing',{cycleId:'c1',plannedStart:'2027-11-25',location:'Cave'},'2027-11-21');assert.equal(suggestCycleDefaults(state,'endive',state.cycles[0]).forcingConflict,null);
});

test('Forcing corrections keep original events, update only their phase, and reject impossible chronology',()=>{
  let state=record(lifted(),'forcingStart','2027-12-01',{quantity:2,location:'Cave'});
  state=record(state,'forcingHarvest','2028-01-10',{quantity:0.4,unit:'kg',harvestType:'total'});
  const start=state.events.find(e=>e.type==='forcingStart'),harvest=state.events.find(e=>e.type==='forcingHarvest'),lift=state.events.find(e=>e.type==='rootLift');
  state=act(state,'rectifyEvent',{eventId:start.id,changes:{date:'2027-12-05',location:'Garage'},reason:'Date et lieu corrigés'});
  assert.equal(state.events.find(e=>e.id===start.id).date,'2027-12-01');assert.equal(state.cycles[0].forcing.actualStart,'2027-12-05');assert.equal(state.cycles[0].forcing.location,'Garage');
  assert.throws(()=>act(state,'rectifyEvent',{eventId:lift.id,changes:{date:'2027-12-06'},reason:'Erreur'}),/arrachage|sortie/);
  assert.throws(()=>act(state,'rectifyEvent',{eventId:start.id,changes:{date:'2028-01-11'},reason:'Erreur'}),/récolte/);
  state=act(state,'rectifyEvent',{eventId:harvest.id,changes:{harvestType:'partial'},reason:'Il reste des chicons'});
  assert.equal(state.cycles[0].forcing.actualEnd,null);assert.equal(state.cycles[0].actualEnd,'2027-11-20');assert.equal(effectiveEvents(state).find(e=>e.id===harvest.id).harvestType,'partial');
});

test('Wild garlic waits for the second spring and observed establishment, and late establishment moves to the next season',()=>{
  let state=wildState();assert.equal(getPlanningProfile(state,'wild').ready,true);
  let p=suggestCycleDefaults(state,'wild',state.cycles[0]);assert.equal(p.harvestDate,'2028-03-01');assert.equal(p.harvestConditional,true);assert.equal(p.computedEndDate,null);
  state=record(state,'sowing','2026-11-15',{trackingCounts:false});
  assert.throws(()=>record(state,'harvest','2028-03-20',{quantity:0.01,unit:'kg',harvestType:'partial'}),/établissement/);
  assert.throws(()=>record(state,'establishment','2027-05-01'),/levée/);
  state=record(state,'emergence','2027-03-15');state=record(state,'establishment','2028-08-01',{note:'Touffe enfin vigoureuse'});
  p=suggestCycleDefaults(state,'wild',state.cycles[0]);assert.equal(p.harvestDate,'2029-03-01');assert.equal(p.harvestReady,true);assert.equal(p.harvestConditional,false);
  state=record(state,'harvest','2029-04-10',{quantity:0.01,unit:'kg',harvestType:'partial'});assert.equal(state.cycles[0].actualEnd,null);
  assert.equal(deriveTasks(state,'2029-04-11').find(t=>t.type==='harvest').status,'done');
  assert.throws(()=>record(state,'establishment','2028-08-02'),/déjà/);
  const emergence=state.events.find(e=>e.type==='emergence');assert.throws(()=>act(state,'rectifyEvent',{eventId:emergence.id,changes:{date:'2028-09-01'},reason:'Erreur'}),/levée/);
});

test('A planned wild-garlic perennial saves without a fabricated end, and a zero harvest can close a failed establishment',()=>{
  const initial=fixture([wild()]);
  const planned=act(initial,'saveCycle',{...draft('wild',{plannedStart:'2026-11-25'}),id:undefined},'2026-11-21');
  assert.equal(planned.cycles[0].plannedEnd,null);assert.equal(planned.cycles[0].endPrecision,'day');
  let state=wildState();state=record(state,'sowing','2026-11-15',{trackingCounts:false});
  state=record(state,'harvest','2027-05-01',{quantity:0,harvestType:'total',note:'Semis perdu'});
  assert.equal(state.cycles[0].actualEnd,'2027-05-01');
  const winter=suggestCycleDefaults(fixture([wild()]),'wild',draft('wild',{plannedStart:'2027-01-15'}));assert.equal(winter.harvestDate,'2028-03-01');
});

test('A failed forcing ends with zero and a comment, while malformed or future facts are rejected',()=>{
  const state=record(lifted(),'forcingStart','2027-12-01',{quantity:2});
  assert.throws(()=>record(state,'forcingHarvest','2028-01-01',{quantity:0,harvestType:'total'}),/commentaire|Commentaire/);
  const ended=record(state,'forcingHarvest','2028-01-01',{quantity:0,harvestType:'total',note:'Racines perdues'});
  assert.equal(ended.cycles[0].forcing.actualEnd,'2028-01-01');assert.equal(ended.cycles[0].actualEnd,'2027-11-20');
  assert.throws(()=>act(state,'recordEvent',{cycleId:'c1',type:'forcingHarvest',date:'2030-01-01',quantity:1}),/futur/);
  const forged=structuredClone(state);forged.cycles[0].forcing.actualStart='2027-12-02';assert.throws(()=>validateState(forged),/événements/);
});

test('Rhubarb first harvest rolls forward to its first allowed spring without changing the 24-month source',()=>{
  const rhubarb=base('rhubarb',{sowingModes:['nursery'],planningDefaults:{method:'nursery',quantityPerSquare:1},nurseryMonths:3,nurseryDurationPreference:'months',harvestDelay:{min:24,max:24,unit:'month',reference:'sowing'},harvestPlan:{kind:'perennial'},harvestSeasonStart:true,harvestMonths:[4,5,6]});
  const state=fixture([rhubarb]),before=structuredClone(state);
  const p=suggestCycleDefaults(state,'rhubarb',draft('rhubarb',{method:'nursery'}));assert.equal(p.sowingDate,'2027-02-15');assert.equal(p.harvestDate,'2029-04-01');assert.equal(p.computedEndDate,null);assert.deepEqual(state,before);
});
