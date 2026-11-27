import test from 'node:test';
import assert from 'node:assert/strict';
import {createInitialState, getPlanningProfile, suggestCycleDefaults, calculatedCycleRange, createPlanningContext, assessPlacement, projectMonth, getWarnings, deriveTasks, applyAction, validateState} from '../lib/domain.mjs';

const crop = {id:'radish',name:'Radis',family:'Brassicacées',type:'Racine',cellsNeeded:1,sowingModes:['direct'],planningDefaults:{method:'direct'},harvestDelay:{min:21,max:35,unit:'day',reference:'sowing'},harvestPlan:{kind:'single'},sowingMonths:[1,2,3,4,5,6,7,8,9,10,11,12],harvestMonths:[1,2,3,4,5,6,7,8,9,10,11,12]};
const fixture = extra => createInitialState([{...crop,...extra}],{boards:[{id:'b1',name:'Bac 1',bed:1,active:true}]});
const cycle = extra => ({id:'c1',cropId:'radish',boardId:'b1',cells:[0],method:'direct',quantity:10,plannedStart:'2027-02-01',startPrecision:'month',plannedEnd:null,endPrecision:'month',actualStart:null,actualEnd:null,cropSnapshot:null,lotId:null,cancelled:false,...extra});
const defaults = (state,extra) => suggestCycleDefaults(state,'radish',cycle(extra));

test('A single crop has one dated maturity window even when its seasonal calendar covers the whole year',()=>{
  const state=fixture(),before=structuredClone(state),result=defaults(state);
  assert.equal(result.plantingDate,'2027-02-15');assert.equal(result.harvestDate,'2027-03-08');
  assert.deepEqual(result.harvestWindow,{start:'2027-03-08',end:'2027-03-22'});
  assert.deepEqual(result.harvestRange,result.harvestWindow);
  assert.equal(result.harvestEndDate,'2027-03-22');assert.equal(result.computedEndDate,'2027-03-22');
  assert.equal(result.plannedEnd,'2027-03-22');assert.equal(result.endPrecision,'day');
  assert.deepEqual(state,before);
});

test('Missing and stale saved ends are recalculated for every forecast projection without modifying history',()=>{
  for(const plannedEnd of [null,'2037-12-01','2027-02-16']){
    const state=fixture();state.cycles=[cycle({plannedEnd})];const before=structuredClone(state);
    assert.deepEqual(calculatedCycleRange(state,state.cycles[0],'2026-11-20'),{start:'2027-02-15',end:'2027-03-22'});
    assert.equal(projectMonth(state,'b1','2027-03').cells[0].cycles.length,1);
    assert.equal(projectMonth(state,'b1','2027-04').cells[0].cycles.length,0);
    const end=deriveTasks(state,'2026-11-20').find(task=>task.type==='end');
    assert.equal(end.date,'2027-03-22');assert.equal(end.dateEnd,end.date);
    assert.deepEqual(state,before);
  }
});

test('Non-overlapping successive plantings neither share a square nor create simultaneous neighbour warnings',()=>{
  const state=fixture(),early=cycle(),late=cycle({id:'later',plannedStart:'2027-05-15',startPrecision:'day',plannedEnd:null});
  for(const cells of [[0],[1]]){
    state.cycles=[{...late,cells}];
    const warnings=getWarnings(state,early,'2026-11-20');
    assert.equal(warnings.some(w=>['OCCUPATION','NEIGHBOR_FAMILY','TIMING_UNCERTAIN'].includes(w.code)),false);
  }
});

test('Repeated harvests have a finite production interval and never end before their latest maturity',()=>{
  const state=fixture({harvestDelay:{min:30,max:80,unit:'day',reference:'planting'},harvestPlan:{kind:'successive',duration:{value:42,unit:'day'}},occupancyMonthsMin:4,occupancyMonthsMax:12,occupancyReference:'planting'});
  let result=defaults(state,{plannedStart:'2027-05-15',startPrecision:'day'});
  assert.equal(result.harvestDate,'2027-06-14');assert.equal(result.computedEndDate,'2027-08-03');
  state.crops[0].harvestPlan.duration={value:60,unit:'day'};
  result=defaults(state,{plannedStart:'2027-05-15',startPrecision:'day'});
  assert.equal(result.computedEndDate,'2027-08-13');
  assert.deepEqual(result.harvestWindow,{start:'2027-06-14',end:'2027-08-13'});
});

test('Month-based maturity and production delays cross years and preserve calendar month lengths',()=>{
  const state=fixture({harvestDelay:{min:2,max:2,unit:'month',reference:'planting'},harvestPlan:{kind:'successive',duration:{value:1,unit:'month'}}});
  const result=defaults(state,{plannedStart:'2027-12-31',startPrecision:'day'});
  assert.equal(result.harvestDate,'2028-02-29');assert.equal(result.harvestEndDate,'2028-03-29');
});

test('Perennial occupation is explicit and is not confused with a multi-year continuous harvest',()=>{
  const state=fixture({harvestDelay:{min:3,max:3,unit:'month',reference:'planting'},harvestPlan:{kind:'perennial'},occupancyYears:4});
  let result=defaults(state);
  assert.equal(result.occupancyKind,'perennial');assert.equal(result.computedEndDate,'2031-02-15');
  assert.equal(result.harvestWindow,null);assert.equal(result.harvestEndDate,null);
  delete state.crops[0].occupancyYears;state.cycles=[cycle()];result=defaults(state);
  assert.equal(result.computedEndDate,null);
  const warnings=getWarnings(state,cycle({id:'next',plannedStart:'2028-05-15',startPrecision:'day'}),'2026-11-20');
  assert.ok(warnings.some(w=>w.code==='OCCUPATION'));
  assert.equal(warnings.some(w=>['END_MISSING','TIMING_UNCERTAIN'].includes(w.code)),false);
});

test('Saving a plan centrally replaces an obsolete client end with the computed release',()=>{
  const state=fixture(),before=structuredClone(state);
  const saved=applyAction(state,{type:'saveCycle',data:cycle({id:undefined,plannedEnd:'2035-12-01'})},'2026-11-20');
  assert.equal(saved.cycles[0].plannedEnd,'2027-03-22');assert.equal(saved.cycles[0].endPrecision,'day');
  assert.deepEqual(state,before);
});

test('Partial harvests and overdue forecasts never silently end a living crop; only the total harvest releases it',()=>{
  let state=applyAction(fixture(),{type:'saveCycle',data:cycle({id:undefined})},'2026-11-20');
  const id=state.cycles[0].id;
  const record=(data,today)=>{state=applyAction(state,{type:'recordEvent',data:{cycleId:id,...data}},today);};
  record({type:'sowing',date:'2027-02-16',quantity:10,trackingCounts:false,seedReference:'Sachet témoin'},'2027-03-30');
  record({type:'harvest',date:'2027-03-20',quantity:2,unit:'kg',harvestType:'partial'},'2027-03-30');
  const facts=structuredClone({events:state.events,lots:state.lots,cycle:state.cycles[0]});
  state.crops[0].harvestDelay={min:1,max:1,unit:'day',reference:'planting'};
  assert.equal(suggestCycleDefaults(state,'radish',state.cycles[0]).harvestDate,'2027-03-09');
  assert.equal(calculatedCycleRange(state,state.cycles[0],'2027-04-01').end,null);
  assert.equal(projectMonth(state,'b1','2027-12','plan','2027-04-01').cells[0].cycles.length,1);
  assert.ok(getWarnings(state,cycle({id:'next',plannedStart:'2027-05-15',startPrecision:'day'}),'2027-04-01').some(w=>w.code==='AWAITING_END'));
  assert.deepEqual({events:state.events,lots:state.lots,cycle:state.cycles[0]},facts);
  record({type:'harvest',date:'2027-04-01',quantity:3,unit:'kg',harvestType:'total'},'2027-04-02');
  assert.equal(calculatedCycleRange(state,state.cycles[0],'2027-04-02').end,'2027-04-01');
  assert.equal(projectMonth(state,'b1','2027-05','plan','2027-04-02').cells[0].cycles.length,0);
});

test('A known sowing anchors a documented sowing-to-harvest cycle while personal harvest targets stay authoritative',()=>{
  const state=fixture({sowingModes:['nursery'],planningDefaults:{method:'nursery'},nurseryDays:30,harvestDelay:{min:90,max:110,unit:'day',reference:'sowing'}});
  state.lots=[{id:'lot',cropId:'radish',actualSow:'2027-04-01'}];
  const options={method:'nursery',plannedStart:'2027-05-15',startPrecision:'day',lotId:'lot'};
  let result=defaults(state,options);
  assert.equal(result.sowingDate,'2027-04-01');assert.equal(result.harvestDate,'2027-06-30');assert.equal(result.computedEndDate,'2027-07-20');
  state.crops[0].planningDurations={harvestDays:40};result=defaults(state,options);
  assert.equal(result.harvestDate,'2027-06-24');assert.equal(result.computedEndDate,'2027-06-24');
});

test('An explicitly planned sowing uses the same origin for first maturity and the end of its maturity window',()=>{
  const state=fixture({sowingModes:['nursery'],planningDefaults:{method:'nursery'},nurseryDays:30,harvestDelay:{min:90,max:110,unit:'day',reference:'sowing'}});
  state.lots=[{id:'lot',cropId:'radish',plannedSow:'2027-04-01',plannedSowPrecision:'day'}];
  const before=structuredClone(state),options={method:'nursery',plannedStart:'2027-05-20',startPrecision:'day',lotId:'lot'};
  let result=defaults(state,options);
  assert.equal(result.sowingDate,'2027-04-01');assert.equal(result.harvestDate,'2027-06-30');
  assert.deepEqual(result.harvestRange,{start:'2027-06-30',end:'2027-07-20'});
  assert.deepEqual(result.harvestWindow,result.harvestRange);assert.equal(result.computedEndDate,'2027-07-20');
  assert.deepEqual(state,before);
  state.lots[0].plannedSowPrecision='month';result=defaults(state,options);
  assert.equal(result.sowingDate,'2027-04-15');assert.equal(result.harvestDate,'2027-07-14');
  assert.equal(result.harvestRange.start,result.harvestDate);assert.equal(result.computedEndDate,'2027-08-03');
});

test('Personal nursery durations consistently affect the remaining sowing-to-harvest duration',()=>{
  const state=fixture({sowingModes:['nursery'],planningDefaults:{method:'nursery'},nurseryDays:30,planningDurations:{nurseryDays:40},harvestDelay:{min:90,max:110,unit:'day',reference:'sowing'}});
  const options={...cycle(),method:'nursery',plannedStart:'2027-05-15',startPrecision:'day'};
  let result=defaults(state,options),profile=getPlanningProfile(state,'radish',options);
  assert.equal(result.sowingDate,'2027-04-05');assert.equal(result.harvestDate,'2027-07-04');
  assert.equal(profile.targetDays.harvestDays,50);assert.equal(profile.labels.plantingToHarvest,'50 jours');
  assert.equal(result.harvestRange.start,result.harvestDate);assert.equal(result.computedEndDate,'2027-07-24');
  options.nurseryDaysOverride=20;result=defaults(state,options);profile=getPlanningProfile(state,'radish',options);
  assert.equal(result.sowingDate,'2027-04-25');assert.equal(result.harvestDate,'2027-07-24');
  assert.equal(profile.targetDays.harvestDays,70);assert.equal(result.harvestRange.start,result.harvestDate);
  assert.equal(result.computedEndDate,'2027-08-13');
});

test('Harvest plans validate before saving, including inherited profiles',()=>{
  const state=fixture();state.crops.push({id:'variant',parentId:'radish',name:'Variante'});
  assert.equal(suggestCycleDefaults(state,'variant',cycle({cropId:'variant'})).computedEndDate,'2027-03-22');
  assert.equal(validateState(state),true);
  for(const harvestPlan of [[],{}, {kind:'forever'},{kind:'successive',duration:{value:-1,unit:'day'}},{kind:'single',duration:{value:3,unit:'year'}}]){
    const before=structuredClone(state);
    assert.throws(()=>applyAction(state,{type:'saveCrop',data:{id:'variant',harvestPlan}},'2026-11-20'));
    assert.deepEqual(state,before);
  }
});

test('Multiple available growing routes choose the same complete default in profile, forecast and placement',()=>{
  const state=fixture({sowingModes:['direct','nursery'],planningDefaults:{},nurseryDays:30,harvestDelay:{min:90,max:110,unit:'day',reference:'sowing'}});
  const options={...cycle(),method:undefined,today:'2026-11-20'},profile=getPlanningProfile(state,'radish',options),result=suggestCycleDefaults(state,'radish',options);
  assert.equal(profile.method,'nursery');assert.equal(result.method,profile.method);
  assert.equal(result.sowingDate,'2027-01-16');assert.equal(result.harvestDate,'2027-04-16');assert.equal(result.computedEndDate,'2027-05-06');
  const assessment=assessPlacement(state,'radish',options);
  assert.equal(assessment.candidates.length,18);assert.equal(assessment.warnings.some(w=>w.code==='END_MISSING'),false);
});

test('A calculation context preserves warning results and never becomes a global cache across garden changes',()=>{
  const state=fixture(),day='2026-11-20';state.cycles=[cycle()];
  const next=cycle({id:'later',plannedStart:'2027-04-15',startPrecision:'day'}),before=structuredClone(state),context=createPlanningContext(state,day);
  assert.deepEqual(getWarnings(state,next,day,context),getWarnings(state,next,day));
  const range=calculatedCycleRange(state,state.cycles[0],day,context);range.end='2099-12-31';
  assert.equal(calculatedCycleRange(state,state.cycles[0],day,context).end,'2027-03-22');
  assert.deepEqual(state,before);
  state.crops[0].harvestDelay={min:90,max:110,unit:'day',reference:'sowing'};
  assert.equal(calculatedCycleRange(state,state.cycles[0],day).end,'2027-06-05');
  assert.ok(getWarnings(state,next,day).some(w=>w.code==='OCCUPATION'));
  assert.deepEqual(getWarnings(state,next,day,createPlanningContext(state,day)),getWarnings(state,next,day));
});
