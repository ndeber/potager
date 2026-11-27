import test from 'node:test';
import assert from 'node:assert/strict';
import {createInitialState,resolveCrop,validateState,getPlanningProfile,suggestCycleDefaults,deriveTasks,projectMonth,applyAction} from '../lib/domain.mjs';

const crop={id:'crop',name:'Culture témoin',family:'Famille témoin',type:'feuille',cellsNeeded:1,sowingModes:['nursery','direct'],nurseryDays:30,harvestDelay:{min:60,max:70,unit:'day',reference:'planting'},harvestPlan:{kind:'single',basis:'source'},cultureGuide:{soilPreparation:'Ameublir ; ajouter du compost seulement si la terre en a besoin.'}};
const cycle={id:'cycle',cropId:'crop',boardId:'b1',cells:[0],quantity:2,method:'nursery',plannedStart:'2027-05-01',startPrecision:'month',plannedEnd:'2027-07-24',endPrecision:'day',actualStart:null,actualEnd:null,cropSnapshot:null,cancelled:false,lotId:null};
const fixture=(extra={},changes={})=>({...createInitialState([{...crop,...extra}],{settings:{month:'2027-05'},boards:[{id:'b1',name:'Bac 1',bed:1,active:true}]}),cycles:[{...structuredClone(cycle),...changes}]});
const proposal=s=>suggestCycleDefaults(s,'crop',s.cycles[0]);
const soilTask=(s,today='2027-04-01')=>deriveTasks(s,today).find(t=>t.type==='soilPreparation');
const record=(s,type,date,extra={})=>applyAction(s,{type:'recordEvent',data:{type,date,cycleId:'cycle',...extra}},'2027-08-01');

test('An organizational reminder is optional and does not create a horticultural delay',()=>{
 const s=fixture(),before=structuredClone(s);
 assert.equal(proposal(s).soilPreparationDate,null);assert.equal(soilTask(s).status,'missing');
 s.crops[0].soilPreparationReminderDays=7;
 const expected=structuredClone(s),p=proposal(s),task=soilTask(s);
 assert.equal(p.plantingDate,'2027-05-15');assert.equal(p.soilPreparationDate,'2027-05-08');
 assert.equal(p.soilPreparationBasis,'workflow-reminder');assert.equal(p.soilPreparationIsReminder,true);
 assert.deepEqual(p.soilPreparationRange,{start:'2027-05-08',end:'2027-05-08'});
 assert.equal(task.label,'Préparer le carré — rappel : Culture témoin');assert.equal(task.timingBasis,'workflow-reminder');assert.equal(task.isReminder,true);
 assert.equal(task.note,crop.cultureGuide.soilPreparation);assert.equal(task.status,'todo');
 assert.equal(s.crops[0].soilPreparationDelay,undefined);
 assert.deepEqual(s,expected,'reading forecasts and tasks does not persist facts');
 assert.deepEqual(s.cycles,before.cycles);assert.deepEqual(s.events,before.events);
});

test('A source delay, including zero, and existing personal overrides take precedence over a reminder',()=>{
 for(const days of [0,15]){
  const s=fixture({soilPreparationReminderDays:7,soilPreparationDelay:{min:days,max:days,unit:'day',reference:'planting'}});
  const p=proposal(s);assert.equal(p.soilPreparationDate,days===0?'2027-05-15':'2027-04-30');
  assert.equal(p.soilPreparationBasis,'text');assert.equal(p.soilPreparationIsReminder,false);assert.equal(soilTask(s).isReminder,false);
  s.crops[0].planningDurations={soilPreparationDays:2};
  assert.equal(proposal(s).soilPreparationDate,'2027-05-13');assert.equal(proposal(s).soilPreparationBasis,'personal');
 }
});

test('A seasonal source stays seasonal and only falls back to the reminder outside its months',()=>{
 const s=fixture({soilPreparationReminderDays:7,soilPreparationDelay:{min:15,max:15,unit:'day',reference:'planting',months:[8,9,10,11,12]}}),source=structuredClone(s.crops[0].soilPreparationDelay);
 const spring=proposal(s);assert.equal(spring.soilPreparationDate,'2027-05-08');assert.equal(spring.soilPreparationIsReminder,true);assert.match(spring.soilPreparationNote,/autre saison.*rappel/);
 s.cycles[0].plannedStart='2027-08-01';
 const autumn=proposal(s);assert.equal(autumn.soilPreparationDate,'2027-07-31');assert.equal(autumn.soilPreparationBasis,'text');assert.equal(autumn.soilPreparationIsReminder,false);
 assert.deepEqual(s.crops[0].soilPreparationDelay,source);
 delete s.crops[0].soilPreparationReminderDays;s.cycles[0].plannedStart='2027-05-01';
 assert.equal(proposal(s).soilPreparationDate,null);assert.match(proposal(s).soilPreparationNote,/Aucune date/);
});

test('Direct sowing and purchased or vegetative plants use their entry into the square as the reminder anchor',()=>{
 for(const method of ['direct','purchased','vegetative']){
  const s=fixture({soilPreparationReminderDays:7},{method,plannedStart:'2027-05-03',startPrecision:'day'});
  const p=proposal(s),tasks=deriveTasks(s,'2027-04-01');
  assert.equal(p.soilPreparationDate,'2027-04-26');assert.equal(p.plantingDate,'2027-05-03');
  if(method==='direct'){assert.equal(p.sowingDate,p.plantingDate);assert.equal(tasks.some(t=>t.type==='planting'),false);}
  else{assert.equal(p.sowingDate,null);assert.equal(tasks.some(t=>t.type==='sowing'),false);}
  assert.equal(projectMonth(s,'b1','2027-04','plan','2027-04-01').cells[0].cycles.length,0,'a reminder does not reserve the square');
  const without=structuredClone(s);delete without.crops[0].soilPreparationReminderDays;
  for(const field of ['plantingDate','sowingDate','harvestDate','computedEndDate','plannedEnd','occupancyRange','harvestRange'])assert.deepEqual(p[field],proposal(without)[field],field+' unchanged');
 }
});

test('The wild-garlic protocol gets preparation reminders without inventing nursery or harvest durations',()=>{
 const s=fixture({cultivationProtocol:'wild-garlic',soilPreparationReminderDays:7,firstHarvestSpringAfterSowing:2,harvestMonths:[3,4,5],sowingModes:['direct'],planningDefaults:{method:'direct'}},{method:'direct',plannedStart:'2027-10-01',startPrecision:'month'});
 const profile=getPlanningProfile(s,'crop',s.cycles[0]),p=proposal(s);
 assert.equal(profile.ready,true);assert.equal(profile.targetDurations.harvestDays,undefined);
 assert.equal(p.soilPreparationDate,'2027-10-08');assert.equal(p.soilPreparationIsReminder,true);
 assert.equal(p.sowingDate,'2027-10-15');assert.equal(p.harvestConditional,true);assert.equal(p.computedEndDate,null);
});

test('Existing forecast snapshots see a new reminder without being rewritten; variety sources still win',()=>{
 const s=fixture(),snapshot=structuredClone(s.crops[0]);s.cycles[0].cropSnapshot=snapshot;
 s.crops[0].soilPreparationReminderDays=7;
 assert.equal(proposal(s).soilPreparationDate,'2027-05-08');assert.equal(soilTask(s).isReminder,true);
 assert.deepEqual(s.cycles[0].cropSnapshot,snapshot);assert.equal(snapshot.soilPreparationReminderDays,undefined);
 const inherited=fixture({soilPreparationReminderDays:7});
 inherited.crops.push({id:'variety',name:'Variante',parentId:'crop',soilPreparationDelay:{min:4,max:4,unit:'day',reference:'planting'}});
 inherited.cycles[0].cropId='variety';
 assert.equal(resolveCrop(inherited,'variety').soilPreparationReminderDays,7);
 const p=suggestCycleDefaults(inherited,'variety',inherited.cycles[0]);assert.equal(p.soilPreparationDate,'2027-05-11');assert.equal(p.soilPreparationIsReminder,false);
});

test('The standalone fiche editor can calculate a supplied snapshot without a garden state',()=>{
 const snapshot={...crop,soilPreparationReminderDays:7};
 const profile=getPlanningProfile(null,'crop',{cropSnapshot:snapshot,method:'nursery'});
 assert.equal(profile.ready,true);assert.equal(profile.targetBasis.soilPreparationDays,'workflow-reminder');assert.equal(profile.targetDays.soilPreparationDays,7);
 const sourced=getPlanningProfile(null,'crop',{cropSnapshot:{...snapshot,soilPreparationDelay:{min:15,max:15,unit:'day',reference:'planting'}},method:'nursery'});
 assert.equal(sourced.targetDays.soilPreparationDays,15);assert.equal(sourced.targetBasis.soilPreparationDays,'text');
});

test('Confirmed preparations keep their exact date and cease to be reminders',()=>{
 let s=fixture({soilPreparationReminderDays:7});
 s=record(s,'sowing','2027-04-12',{trackingCounts:false,seedReference:'Lot-A'});
 s=record(s,'soilPreparation','2027-05-03',{note:'Ameubli sans compost.'});
 s=record(s,'planting','2027-05-20',{quantity:2,layoutNote:'Deux rangées.'});
 const originalEvents=structuredClone(s.events),originalCycles=structuredClone(s.cycles);
 s.crops[0].soilPreparationReminderDays=20;s.crops[0].soilPreparationDelay={min:10,max:10,unit:'day',reference:'planting'};
 const p=proposal(s),task=soilTask(s,'2027-08-01');
 assert.equal(p.soilPreparationDate,'2027-05-03');assert.deepEqual(p.soilPreparationRange,{start:'2027-05-03',end:'2027-05-03',actual:true});
 assert.equal(p.soilPreparationBasis,'actual');assert.equal(p.soilPreparationIsReminder,false);
 assert.equal(task.status,'done');assert.equal(task.date,'2027-05-03');assert.equal(task.isReminder,false);
 assert.equal(p.sowingDate,'2027-04-12');assert.equal(p.plantingDate,'2027-05-20');
 assert.deepEqual(s.events,originalEvents);assert.deepEqual(s.cycles,originalCycles);assert.equal(validateState(s),true);
});

test('Unconfirmed past reminders remain forecasts while already planted cultures receive no fabricated preparation date',()=>{
 const overdue=fixture({soilPreparationReminderDays:7}),before=structuredClone(overdue);
 assert.equal(soilTask(overdue,'2027-06-01').status,'overdue');assert.equal(soilTask(overdue,'2027-06-01').isReminder,true);assert.deepEqual(overdue,before);
 let planted=fixture({soilPreparationReminderDays:7},{method:'purchased'});
 planted=record(planted,'planting','2027-05-20',{quantity:2,layoutNote:'Deux plants.'});
 const historic=structuredClone(planted),p=proposal(planted),task=soilTask(planted,'2027-08-01');
 assert.equal(p.soilPreparationDate,null);assert.equal(p.soilPreparationRange,null);assert.equal(p.soilPreparationBasis,null);assert.equal(p.soilPreparationIsReminder,false);
 assert.equal(task.status,'missing');assert.equal(task.date,null);assert.equal(task.isReminder,false);
 assert.deepEqual(planted,historic);assert.equal(planted.events.length,1);
});

test('Reminder validation accepts optional whole days and rejects malformed values atomically',()=>{
 for(const days of [undefined,null,0,7])assert.equal(validateState(fixture({soilPreparationReminderDays:days})),true);
 for(const days of [-1,1.5,'7',true,{},[],NaN,Infinity]){
  assert.throws(()=>validateState(fixture({soilPreparationReminderDays:days})),/Rappel de préparation de terre/);
  const s=fixture(),before=structuredClone(s);
  assert.throws(()=>applyAction(s,{type:'saveCrop',data:{id:'crop',soilPreparationReminderDays:days}},'2026-11-21'),/Rappel de préparation de terre/);
  assert.deepEqual(s,before);
 }
});
