import test from 'node:test';
import assert from 'node:assert/strict';
import {createInitialState, getPlanningProfile, suggestCycleDefaults, resolveCrop, validateState, applyAction, deriveTasks, planningDate} from '../lib/domain.mjs';

const base = {id:'crop',name:'Culture témoin',cellsNeeded:1,sowingModes:['nursery'],nurseryDays:30,planningDefaults:{method:'nursery'},harvestDelay:{min:90,max:110,unit:'day',reference:'sowing'}};
const fixture = (extra={}) => createInitialState([{...base,...extra}],{settings:{month:'2027-05'},boards:[{id:'b1',name:'Bac 1',bed:1,active:true}]});
const draft = {cropId:'crop',boardId:'b1',cells:[0],quantity:1,method:'nursery',plannedStart:'2027-05-01',startPrecision:'month'};
const save = (state,data=draft) => applyAction(state,{type:'saveCycle',data},'2026-11-16');

test('A sowing-to-harvest total subtracts nursery time rather than being counted twice',()=>{
  const state=fixture(),profile=getPlanningProfile(state,'crop');
  assert.equal(profile.ready,true);assert.equal(profile.labels.sowingToPlanting,'30 jours');
  assert.deepEqual(profile.plantingToHarvest,{min:60,max:80,unit:'day',derived:true});
  const dates=suggestCycleDefaults(state,'crop',draft);
  assert.deepEqual(dates.harvestRange,{start:'2027-06-30',end:'2027-08-19'});assert.equal(dates.harvestDate,'2027-07-14');
  const purchased=suggestCycleDefaults(state,'crop',{...draft,method:'purchased'});
  assert.deepEqual(purchased.harvestRange,dates.harvestRange);assert.equal(purchased.sowingRange,null);
});

test('A direct sowing and a vegetative planting have no invented nursery task',()=>{
  let state=fixture({sowingModes:['direct'],planningDefaults:{method:'direct'},nurseryDays:null});
  assert.equal(getPlanningProfile(state,'crop').ready,true);
  assert.equal(getPlanningProfile(state,'crop').labels.sowingToPlanting,'Semis directement en place');
  state=save(state,{...draft,method:'direct'});
  assert.equal(deriveTasks(state).filter(task=>task.type==='planting').length,0);
  state=fixture({sowingModes:[],planningDefaults:{method:'vegetative'},propagationKind:'bulb',nurseryDays:null,harvestDelay:{min:4,max:5,unit:'month',reference:'planting'}});
  assert.equal(getPlanningProfile(state,'crop').ready,true);
  state=save(state,{...draft,method:'vegetative'});
  assert.equal(deriveTasks(state).filter(task=>task.type==='sowing').length,0);
  assert.equal(deriveTasks(state).filter(task=>task.type==='planting').length,1);
});

test('New forecasts reject missing or inconsistent durations atomically',()=>{
  for(const extra of [{nurseryDays:null},{harvestDelay:null},{harvestDelay:{min:10,max:20,unit:'day',reference:'sowing'}}]){
    const state=fixture(extra),before=structuredClone(state);
    assert.equal(getPlanningProfile(state,'crop').ready,false);
    assert.throws(()=>save(state),/Pour planifier/);assert.deepEqual(state,before);
  }
  const state=fixture({nurseryDays:null,harvestDelay:{min:60,max:80,unit:'day',reference:'planting'}});
  assert.equal(save(state,{...draft,nurseryDaysOverride:35}).cycles.length,1);
});

test('A documented draft stays readable but cannot generate dates or a forecast from inherited values',()=>{
  const state=fixture({soilPreparationDelay:{min:7,max:7,unit:'day',reference:'planting'},planningDefaults:{method:'nursery',quantityPerSquare:5}});
  state.crops.push({id:'draft-profile',parentId:'crop',name:'Type à documenter',planningBlocked:true,planningBlockReasons:['Cycle propre à cette culture à confirmer.'],harvestDelay:null,nurseryDays:null,harvestPlan:null,soilPreparationDelay:null,planningDefaults:null});
  validateState(state);
  const c=resolveCrop(state,'draft-profile');assert.equal(c.harvestDelay,null);assert.equal(c.nurseryDays,null);assert.equal(c.soilPreparationDelay,null);assert.equal(c.planningDefaults,null);
  const options={...draft,cropId:c.id};
  const profile=getPlanningProfile(state,c.id,options);assert.equal(profile.ready,false);assert.deepEqual(profile.missing,['CROP_REVIEW']);
  assert.equal(suggestCycleDefaults(state,c.id,options).harvestDate,null);
  assert.throws(()=>save(state,options),/Cycle propre/);
  const recorded=applyAction(state,{type:'recordPastCulture',data:{cropId:c.id,boardId:'b1',cells:[1],quantity:1,method:'nursery',actualStart:'2026-10-02'}},'2026-11-16');
  assert.equal(recorded.cycles[0].actualStart,'2026-10-02');
  state.crops.push({id:'ready-profile',parentId:'draft-profile',name:'Type documenté',planningBlocked:false,nurseryDays:30,harvestDelay:{min:60,max:70,unit:'day',reference:'planting'}});
  assert.equal(getPlanningProfile(state,'ready-profile',draft).ready,true);
});

test('Incomplete old forecasts can be annotated or cancelled and actual history stays recordable',()=>{
  let state=fixture({harvestDelay:null});
  state.cycles=[{...draft,id:'old',notes:'',plannedEnd:null,endPrecision:'month',actualStart:null,actualEnd:null,cancelled:false,lotId:null,plantsLost:0}];
  assert.equal(save(state,{id:'old',notes:'Conserver ma prévision'}).cycles[0].notes,'Conserver ma prévision');
  assert.equal(save(state,{id:'old',cancelled:true}).cycles[0].cancelled,true);
  assert.throws(()=>save(state,{id:'old',plannedStart:'2027-06-01'}),/Pour planifier/);
  const actual=applyAction(state,{type:'recordPastCulture',data:{cropId:'crop',boardId:'b1',cells:[1],quantity:1,method:'nursery',actualStart:'2026-10-02'}},'2026-11-16');
  assert.equal(actual.cycles[1].actualStart,'2026-10-02');
});

test('A variety inherits guide sections individually, while a personal harvest correction overrides inherited maps',()=>{
  const state=fixture({cultureGuide:{summary:'Résumé général',sowing:'Semer en godet'},harvestDelayByMethod:{nursery:{min:70,max:80,unit:'day',reference:'planting'}},harvestDelayByPlantingMonth:{5:{min:80,max:90,unit:'day',reference:'planting'}}});
  state.crops.push({id:'variant',name:'Variété',parentId:'crop',cultureGuide:{summary:'Mon résumé',sowing:null},harvestDelay:{min:50,max:55,unit:'day',reference:'planting'},harvestDelayByMethod:null,harvestDelayByPlantingMonth:null});
  assert.deepEqual(resolveCrop(state,'variant').cultureGuide,{summary:'Mon résumé',sowing:'Semer en godet'});
  assert.equal(getPlanningProfile(state,'variant',{plannedStart:'2027-05-01'}).labels.plantingToHarvest,'50 jours');
  assert.equal(getPlanningProfile(state,'variant',{plannedStart:'2027-05-01'}).sourceLabels.plantingToHarvest,'50–55 jours');
  delete state.crops[1].harvestDelayByMethod;delete state.crops[1].harvestDelayByPlantingMonth;
  assert.equal(getPlanningProfile(state,'variant',{plannedStart:'2027-05-01'}).labels.plantingToHarvest,'50 jours');
});

test('Dated calculations and profile both honor the recorded fiche snapshot',()=>{
  const state=fixture({harvestDelay:{min:90,max:90,unit:'day',reference:'planting'}});
  const cropSnapshot={...base,harvestDelay:{min:30,max:30,unit:'day',reference:'planting'}};
  assert.equal(getPlanningProfile(state,'crop',{cropSnapshot}).labels.plantingToHarvest,'30 jours');
  assert.deepEqual(suggestCycleDefaults(state,'crop',{...draft,cropSnapshot}).harvestRange,{start:'2027-05-31',end:'2027-06-30'});
  assert.equal(suggestCycleDefaults(state,'crop',{...draft,cropSnapshot}).harvestDate,'2027-06-14');
});

test('Seasonal and method-specific durations are used for the selected planting month and method',()=>{
  const state=fixture({planningDefaults:{method:'vegetative'},harvestDelay:{min:4,max:9,unit:'month',reference:'planting'},harvestDelayByPlantingMonth:{3:{min:4,max:5,unit:'month',reference:'planting',methods:['vegetative']},10:{min:8,max:9,unit:'month',reference:'planting',methods:['vegetative']}},harvestDelayByMethod:{direct:{min:100,max:140,unit:'day',reference:'sowing'}}});
  assert.equal(getPlanningProfile(state,'crop').labels.plantingToHarvest,'4 mois');
  assert.equal(getPlanningProfile(state,'crop',{plannedStart:'2027-03-01'}).labels.plantingToHarvest,'4 mois');
  assert.equal(getPlanningProfile(state,'crop',{plannedStart:'2027-10-01'}).labels.plantingToHarvest,'8 mois');
  assert.equal(getPlanningProfile(state,'crop',{method:'direct',plannedStart:'2027-03-01'}).labels.plantingToHarvest,'100 jours');
  assert.deepEqual(suggestCycleDefaults(state,'crop',{...draft,method:'vegetative',plannedStart:'2027-10-01'}).harvestRange,{start:'2028-06-01',end:'2028-07-31'});
});

test('Source months remain months, and incompatible or malformed per-method data is rejected',()=>{
  const state=fixture({nurseryDays:60,nurseryDaysApproximate:true,nurseryMonths:2,nurseryDurationPreference:'months',harvestDelay:{min:5,max:6,unit:'month',reference:'sowing',methods:['nursery']}});
  assert.equal(getPlanningProfile(state,'crop').labels.sowingToPlanting,'2 mois');
  assert.equal(getPlanningProfile(state,'crop').labels.plantingToHarvest,'3 mois');assert.equal(getPlanningProfile(state,'crop').sourceLabels.plantingToHarvest,'3–4 mois');
  assert.equal(getPlanningProfile(state,'crop',{method:'vegetative'}).ready,false);
  state.crops[0].harvestDelayByMethod={nursery:{min:70,max:30,unit:'day',reference:'planting'}};
  assert.throws(()=>validateState(state),/Délai de récolte/);
});

test('Seasonal calendar beginnings never replace documented cultivation intervals',()=>{
  const state=fixture({sowingMonths:[4,3],plantingMonths:[6,5],harvestMonths:[9,8]}),before=structuredClone(state);
  const options={...draft,plannedStart:'2027-05-15',startPrecision:'day'},profile=getPlanningProfile(state,'crop',options),dates=suggestCycleDefaults(state,'crop',options);
  assert.equal(profile.labels.sowingToPlanting,'30 jours');assert.equal(profile.labels.plantingToHarvest,'60 jours');
  assert.equal(profile.sourceLabels.sowingToPlanting,'30 jours');assert.equal(profile.sourceLabels.plantingToHarvest,'60–80 jours');
  assert.equal(profile.targetBasis.nurseryDays,'text');assert.equal(profile.targetBasis.harvestDays,'text');
  assert.equal(dates.plantingDate,'2027-05-15');assert.equal(dates.sowingDate,'2027-04-15');assert.equal(dates.harvestDate,'2027-07-14');
  assert.equal(dates.targetDays.nurseryDays,30);assert.equal(dates.targetDays.harvestDays,60);
  assert.equal(dates.harvestRange.start,'2027-07-14');assert.equal(dates.harvestRange.end,'2027-08-03');
  assert.deepEqual(state,before);
});

test('Ambiguous calendar beginnings fall back to the first textual delay and never wrap into eleven months',()=>{
  for(const harvestMonths of [[5,6],[2,3],Array.from({length:12},(_,i)=>i+1),[12,1,2]]){
    const state=fixture({sowingMonths:[3,4],plantingMonths:[5,6],harvestMonths});
    const profile=getPlanningProfile(state,'crop',draft),dates=suggestCycleDefaults(state,'crop',draft);
    assert.equal(profile.labels.plantingToHarvest,'60 jours');assert.equal(profile.targetBasis.harvestDays,'text');
    assert.equal(dates.harvestDate,'2027-07-14');
  }
  const backwards=fixture({sowingMonths:[9,10],plantingMonths:[5,6],harvestMonths:[8,9]});
  assert.equal(getPlanningProfile(backwards,'crop',draft).labels.sowingToPlanting,'30 jours');
  const missing=fixture({sowingMonths:[9,10],plantingMonths:[5],harvestMonths:[5],nurseryDays:null,harvestDelay:null});
  assert.equal(getPlanningProfile(missing,'crop',draft).ready,false);assert.equal(suggestCycleDefaults(missing,'crop',draft).harvestDate,null);
});

test('Basil-like calendar nursery gaps do not get subtracted from an unrelated textual sowing-to-harvest cycle',()=>{
  const state=fixture({sowingMonths:[3,4,5],plantingMonths:[6,7],harvestMonths:Array.from({length:12},(_,i)=>i+1),nurseryDays:30,harvestDelay:{min:60,max:70,unit:'day',reference:'sowing'}});
  const options={...draft,plannedStart:'2027-06-15',startPrecision:'day'},profile=getPlanningProfile(state,'crop',options),dates=suggestCycleDefaults(state,'crop',options);
  assert.equal(profile.labels.sowingToPlanting,'30 jours');assert.equal(profile.labels.plantingToHarvest,'30 jours');assert.equal(profile.ready,true);
  assert.equal(dates.sowingDate,'2027-05-16');assert.equal(dates.harvestDate,'2027-07-15');assert.equal(dates.targetDays.harvestDays,30);
  assert.equal(profile.targetDurations.harvestDays.fromSowing.value,60);assert.equal(profile.targetDurations.harvestDays.nursery.value,30);
  const bought=suggestCycleDefaults(state,'crop',{...options,method:'purchased'});assert.equal(bought.sowingDate,null);assert.equal(bought.harvestDate,dates.harvestDate);
});

test('Direct sowing is the planting point and uses its documented sowing-to-harvest duration',()=>{
  const state=fixture({sowingModes:['direct'],sowingMonths:[3,4],plantingMonths:[7],harvestMonths:[5,6]}),options={...draft,method:'direct'};
  const profile=getPlanningProfile(state,'crop',options),dates=suggestCycleDefaults(state,'crop',options);
  assert.equal(profile.targetDays.nurseryDays,0);assert.equal(profile.targetBasis.nurseryDays,'direct');assert.equal(profile.labels.plantingToHarvest,'90 jours');
  assert.equal(dates.sowingDate,'2027-05-15');assert.equal(dates.sowingDate,dates.plantingDate);assert.equal(dates.harvestDate,'2027-08-13');
  state.crops[0].harvestMonths=[3];
  const fallback=suggestCycleDefaults(state,'crop',options);assert.equal(fallback.targetDays.harvestDays,90);assert.equal(fallback.harvestDate,'2027-08-13');
});

test('Personal target days override calendars and source text without rewriting either source',()=>{
  const state=fixture({sowingMonths:[3],plantingMonths:[5],harvestMonths:[8],soilPreparationDelay:{min:14,max:14,unit:'day',reference:'planting',months:[8]},planningDurations:{nurseryDays:42,harvestDays:75,soilPreparationDays:7}}),before=structuredClone(state.crops[0]);
  const dates=suggestCycleDefaults(state,'crop',{...draft,plannedStart:'2027-05-20',startPrecision:'day'});
  assert.equal(dates.sowingDate,'2027-04-08');assert.equal(dates.harvestDate,'2027-08-03');assert.equal(dates.soilPreparationDate,'2027-05-13');
  assert.deepEqual(dates.targetDays,{nurseryDays:42,harvestDays:75,soilPreparationDays:7});
  assert.deepEqual(dates.targetBasis,{nurseryDays:'personal',harvestDays:'personal',soilPreparationDays:'personal'});
  assert.match(dates.soilPreparationNote,/personnel/);assert.doesNotMatch(dates.soilPreparationNote,/Aucune date/);
  assert.deepEqual(state.crops[0],before);
  const saved=save(state,{...draft,plannedStart:'2027-05-20',startPrecision:'day'}),soil=deriveTasks(saved).find(task=>task.type==='soilPreparation');
  assert.equal(soil.date,'2027-05-13');assert.equal(soil.dateEnd,soil.date);
});

test('Target-day fields inherit individually, retain explicit zero and reject malformed values atomically',()=>{
  const state=fixture({planningDurations:{nurseryDays:35,harvestDays:80,soilPreparationDays:7}});
  state.crops.push({id:'variant',name:'Variante',parentId:'crop',planningDurations:{nurseryDays:null,harvestDays:60,soilPreparationDays:0}});
  assert.deepEqual(resolveCrop(state,'variant').planningDurations,{nurseryDays:35,harvestDays:60,soilPreparationDays:0});assert.equal(validateState(state),true);
  for(const planningDurations of [[],42,{nurseryDays:-1},{harvestDays:1.5},{soilPreparationDays:'7'},{unknown:2}]){
    const before=structuredClone(state);
    assert.throws(()=>applyAction(state,{type:'saveCrop',data:{id:'variant',planningDurations}},'2026-11-16'),/planification/);assert.deepEqual(state,before);
  }
});

test('Legacy months get a read-only fifteenth anchor, while exact planned dates cannot be saved in the past',()=>{
  const state=fixture(),original=structuredClone(state);
  assert.equal(planningDate('2028-02-01','month'),'2028-02-15');assert.equal(planningDate('2028-02-29','day'),'2028-02-29');
  assert.equal(planningDate('2028-02-01','half-start'),'2028-02-15');assert.equal(planningDate('2028-02-16','half-end'),'2028-02-15');
  for(const [plannedStart,startPrecision]of [['2027-05-01','half-start'],['2027-05-16','half-end']]){
    const legacy={...draft,plannedStart,startPrecision},before=structuredClone(legacy);
    assert.equal(suggestCycleDefaults(state,'crop',legacy).plantingDate,'2027-05-15');assert.deepEqual(legacy,before);
    assert.equal(suggestCycleDefaults(state,'crop',{...legacy,actualStart:'2027-05-03'}).plantingDate,'2027-05-03');
  }
  const options={...draft,plannedStart:'2027-05-01',startPrecision:'month'},dates=suggestCycleDefaults(state,'crop',options);
  assert.equal(dates.plantingDate,'2027-05-15');assert.deepEqual(state,original);assert.equal(options.plannedStart,'2027-05-01');
  assert.throws(()=>applyAction(state,{type:'saveCycle',data:{...draft,plannedStart:'2027-05-15',startPrecision:'day'}},'2027-05-20'),/passé/);
  const saved=applyAction(state,{type:'saveCycle',data:{...draft,plannedStart:'2027-05-20',startPrecision:'day'}},'2027-05-20');
  assert.equal(saved.cycles[0].plannedStart,'2027-05-20');assert.equal(saved.cycles[0].startPrecision,'day');assert.deepEqual(state,original);
});

test('Calendar-month targets use real month lengths and the recorded fiche survives catalogue edits',()=>{
  const snapshot={...base,sowingMonths:[3],plantingMonths:[5],harvestMonths:[8],nurseryDays:null,nurseryMonths:2,harvestDelay:{min:3,max:3,unit:'month',reference:'planting'}};
  const state=fixture({planningDurations:{nurseryDays:1,harvestDays:1}}),options={...draft,plannedStart:'2027-05-31',startPrecision:'day',cropSnapshot:snapshot};
  const dates=suggestCycleDefaults(state,'crop',options);
  assert.equal(dates.sowingDate,'2027-03-31');assert.equal(dates.harvestDate,'2027-08-31');assert.equal(dates.targetDays.nurseryDays,61);assert.equal(dates.targetDays.harvestDays,92);
  const actual=suggestCycleDefaults(state,'crop',{...options,actualStart:'2027-06-10'});
  assert.equal(actual.plantingDate,'2027-06-10');assert.equal(actual.sowingDate,null,'an unknown historical sowing is never fabricated');assert.equal(actual.harvestDate,'2027-09-10');
});

const reviewedAubergine={planningTimingBasis:'text',sowingMonths:[3,4],plantingMonths:[5,6],harvestMonths:[7,8,9,10],nurseryDays:null,nurseryMonths:2,nurseryDurationPreference:'months',harvestDelay:{min:2,max:2,unit:'month',reference:'planting'},soilPreparationDelay:{min:15,max:15,unit:'day',reference:'planting'},occupancyMonthsMin:4,occupancyMonthsMax:5,occupancyReference:'planting'};

test('Reviewed textual delays use calendar months, independently of seasonal windows, for nursery and purchased plants',()=>{
  const state=fixture(reviewedAubergine),before=structuredClone(state);
  for(const [planting,sowing,soil,harvest]of [
    ['2027-05-15','2027-03-15','2027-04-30','2027-07-15'],
    ['2027-06-20','2027-04-20','2027-06-05','2027-08-20'],
    ['2028-04-30','2028-02-29','2028-04-15','2028-06-30'],
  ]){
    const options={...draft,plannedStart:planting,startPrecision:'day'},dates=suggestCycleDefaults(state,'crop',options);
    assert.equal(dates.sowingDate,sowing);assert.equal(dates.soilPreparationDate,soil);assert.equal(dates.harvestDate,harvest);
    assert.deepEqual(dates.targetBasis,{nurseryDays:'text',harvestDays:'text',soilPreparationDays:'text'});
    assert.equal(dates.targetDurations.nurseryDays.unit,'month');assert.equal(dates.targetDurations.harvestDays.unit,'month');
    assert.match(dates.explanations.at(-1),/délais explicites/);assert.doesNotMatch(dates.explanations.at(-1),/premiers mois/);
    const bought=suggestCycleDefaults(state,'crop',{...options,method:'purchased'});
    assert.equal(bought.sowingDate,null);assert.equal(bought.harvestDate,harvest);assert.equal(bought.soilPreparationDate,soil);
  }
  assert.deepEqual(state,before);
  // Changing the seasonal envelope must not silently change a reviewed delay.
  state.crops[0].sowingMonths=[2,3];state.crops[0].harvestMonths=[6,7,8];
  const changed=suggestCycleDefaults(state,'crop',draft);
  assert.equal(changed.sowingDate,'2027-03-15');assert.equal(changed.harvestDate,'2027-07-15');
  const legacy=fixture({...reviewedAubergine,planningTimingBasis:null,sowingMonths:[2,3],harvestMonths:[6,7,8]});
  assert.equal(suggestCycleDefaults(legacy,'crop',draft).sowingDate,'2027-03-15');assert.equal(suggestCycleDefaults(legacy,'crop',draft).harvestDate,'2027-07-15');
});

test('Textual timing inherits, supersedes obsolete calendar flags, and preserves personal day overrides',()=>{
  const state=fixture({...reviewedAubergine,sowingMonths:[2,3],harvestMonths:[6,7,8]});
  state.crops.push({id:'variant',name:'Variante',parentId:'crop',planningTimingBasis:null});
  assert.equal(resolveCrop(state,'variant').planningTimingBasis,'text');
  assert.equal(suggestCycleDefaults(state,'variant',{...draft,cropId:'variant'}).sowingDate,'2027-03-15');
  state.crops[1].planningTimingBasis='calendar';
  assert.equal(suggestCycleDefaults(state,'variant',{...draft,cropId:'variant'}).sowingDate,'2027-03-15');
  assert.equal(suggestCycleDefaults(state,'variant',{...draft,cropId:'variant'}).harvestDate,'2027-07-15');
  state.crops[0].planningDurations={nurseryDays:42,harvestDays:75,soilPreparationDays:7};
  const personal=suggestCycleDefaults(state,'crop',{...draft,plannedStart:'2027-05-20',startPrecision:'day',nurseryDaysOverride:30});
  assert.equal(personal.sowingDate,'2027-04-20');assert.equal(personal.harvestDate,'2027-08-03');assert.equal(personal.soilPreparationDate,'2027-05-13');
  assert.deepEqual(personal.targetBasis,{nurseryDays:'personal',harvestDays:'personal',soilPreparationDays:'personal'});
  assert.equal(validateState(state),true);
  for(const planningTimingBasis of ['source',true,1,{},[]]){
    const before=structuredClone(state);
    assert.throws(()=>applyAction(state,{type:'saveCrop',data:{id:'variant',planningTimingBasis}},'2026-11-17'),/Base des délais de planification/);
    assert.deepEqual(state,before);
  }
});

test('A reviewed fiche never fills missing textual delays from calendar windows',()=>{
  for(const extra of [{nurseryMonths:null},{harvestDelay:null}]){
    const state=fixture({...reviewedAubergine,...extra});
    assert.equal(getPlanningProfile(state,'crop').ready,false);
    assert.throws(()=>save(state),/Pour planifier/);
  }
});

test('Recorded sowing, preparation, planting and fiche snapshot survive timing changes in the catalogue',()=>{
  let state=save(fixture(reviewedAubergine)),cycleId=state.cycles[0].id;
  const record=data=>{state=applyAction(state,{type:'recordEvent',data:{cycleId,...data}},'2027-08-20');};
  record({type:'sowing',date:'2027-03-12',trackingCounts:false,seedReference:'Semence témoin'});
  record({type:'soilPreparation',date:'2027-04-27',note:'Compost mûr'});
  record({type:'planting',date:'2027-05-18',quantity:1,layoutNote:'Au centre'});
  const history=structuredClone({cycles:state.cycles,lots:state.lots,events:state.events});
  state=applyAction(state,{type:'saveCrop',data:{id:'crop',planningTimingBasis:'calendar',sowingMonths:[1],plantingMonths:[5],harvestMonths:[10],nurseryMonths:4,harvestDelay:{min:5,max:5,unit:'month',reference:'planting'}}},'2027-08-20');
  assert.deepEqual({cycles:state.cycles,lots:state.lots,events:state.events},history);
  assert.equal(state.cycles[0].cropSnapshot.planningTimingBasis,'text');
  const dates=suggestCycleDefaults(state,'crop',state.cycles[0]);
  assert.equal(dates.sowingDate,'2027-03-12');assert.equal(dates.soilPreparationDate,'2027-04-27');assert.equal(dates.plantingDate,'2027-05-18');assert.equal(dates.harvestDate,'2027-07-18');
  const tasks=deriveTasks(state,'2027-08-20').filter(x=>x.cycleId===cycleId);
  for(const [type,date]of [['sowing','2027-03-12'],['soilPreparation','2027-04-27'],['planting','2027-05-18']]){
    const task=tasks.find(x=>x.type===type);assert.equal(task.date,date);assert.equal(task.status,'done');
  }
});
