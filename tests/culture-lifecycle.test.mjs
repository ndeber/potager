import test from 'node:test';
import assert from 'node:assert/strict';
import {createInitialState, applyAction, validateState, suggestCycleDefaults, getWarnings, projectMonth, deriveTasks, effectiveEvents, periodBounds, resolveCrop} from '../lib/domain.mjs';
import {createCalendarView} from '../public/calendar-view.mjs';

const TODAY='2027-08-20';
const crop={id:'tomato',name:'Tomate',family:'Solanacées',type:'fruit',cellsNeeded:1,sowingModes:['nursery','direct'],nurseryDays:30,harvestDelay:{min:50,max:70,unit:'day',reference:'planting'},occupancyReference:'planting',occupancyMonthsMin:4,occupancyMonthsMax:5,rotationYears:3,soilPreparationDelay:{min:1,max:1,unit:'month',reference:'planting'},cultureGuide:{soilPreparation:'Décompacter et apporter le compost indiqué.'}};
const cycle={id:'c1',cropId:'tomato',boardId:'b1',cells:[0],quantity:2,method:'nursery',plannedStart:'2027-05-01',startPrecision:'month',plannedEnd:'2027-10-01',endPrecision:'month',actualStart:null,actualEnd:null,cropSnapshot:null,cancelled:false,lotId:null};
const fixture=()=>({...createInitialState([crop],{boards:[{id:'b1',name:'Bac 1',bed:1,active:true},{id:'b2',name:'Bac 2',bed:2,active:true}]}),cycles:[structuredClone(cycle)]});
const act=(state,type,data,today=TODAY)=>applyAction(state,{type,data},today);
const event=(state,type,date,extra={})=>act(state,'recordEvent',{cycleId:'c1',type,date,...extra});
const revise=(state,eventId,changes,reason='Correction de saisie')=>act(state,'rectifyEvent',{eventId,changes,reason});
const history=()=>{
 let s=fixture();s=event(s,'sowing','2027-04-04',{seedReference:'Réf. BIO-42',trackingCounts:false});
 s=event(s,'soilPreparation','2027-04-20',{note:'Compost puis griffage.'});
 return event(s,'planting','2027-05-12',{quantity:2,layoutNote:'Deux plants en diagonale.'});
};
const {buildAnnualCalendar}=createCalendarView({periodBounds,suggestCycleDefaults,resolveCrop,effectiveEvents});
const calendar=state=>buildAnnualCalendar(state,{tasks:deriveTasks(state,TODAY)},2027,{today:TODAY});

test('Soil preparation is computed only from the fiche delay and preserves actual dates',()=>{
 const s=fixture(),before=structuredClone(s);
 assert.deepEqual(suggestCycleDefaults(s,'tomato',s.cycles[0]).soilPreparationRange,{start:'2027-04-01',end:'2027-04-30'});
 s.crops[0].soilPreparationDelay={min:10,max:20,unit:'day',reference:'planting'};
 assert.deepEqual(suggestCycleDefaults(s,'tomato',{...s.cycles[0],plannedStart:'2027-05-15',startPrecision:'day'}).soilPreparationRange,{start:'2027-04-25',end:'2027-05-05'});
 const actual=suggestCycleDefaults(s,'tomato',{...s.cycles[0],actualSoilPreparation:'2027-04-12'}).soilPreparationRange;
 assert.deepEqual(actual,{start:'2027-04-12',end:'2027-04-12',actual:true});
 delete s.crops[0].soilPreparationDelay;
 assert.equal(suggestCycleDefaults(s,'tomato',s.cycles[0]).soilPreparationRange,null);
 assert.equal(before.cycles[0].actualSoilPreparation,undefined);
});

test('A preparation delay restricted to autumn never becomes a spring date or an invented zero-day delay',()=>{
 const s=fixture();s.crops[0].soilPreparationDelay={min:7,max:7,unit:'day',reference:'planting',months:[8,9,10,11,12]};
 const spring=suggestCycleDefaults(s,'tomato',{...s.cycles[0],plannedStart:'2027-05-01'});
 assert.equal(spring.soilPreparationRange,null);assert.match(spring.soilPreparationNote,/autre saison/);assert.ok(spring.notes.includes(spring.soilPreparationNote));
 const autumn=suggestCycleDefaults(s,'tomato',{...s.cycles[0],method:'direct',plannedStart:'2027-08-20',startPrecision:'day'});
 assert.deepEqual(autumn.soilPreparationRange,{start:'2027-08-13',end:'2027-08-13'});assert.equal(autumn.soilPreparationDate,'2027-08-13');
 assert.deepEqual(suggestCycleDefaults(s,'tomato',{...s.cycles[0],actualSoilPreparation:'2027-04-15'}).soilPreparationRange,{start:'2027-04-15',end:'2027-04-15',actual:true});
 assert.equal(validateState(s),true);
 for(const months of [[],[0],[13],[8,8],['8']]){
  const malformed=structuredClone(s);malformed.crops[0].soilPreparationDelay.months=months;
  assert.throws(()=>validateState(malformed),/Mois d’application/);
 }
});

test('Preparing soil locks the crop and square, snapshots its location, and still permits rescheduling planting',()=>{
 let s=event(fixture(),'soilPreparation','2027-04-20',{note:'Compost puis griffage.'});
 assert.equal(s.cycles[0].actualSoilPreparation,'2027-04-20');
 assert.deepEqual(s.events[0].cells,[0]);assert.equal(s.events[0].boardId,'b1');
 for(const change of [{boardId:'b2'},{cells:[1]},{cropId:'other'},{cancelled:true}])assert.throws(()=>act(s,'saveCycle',{id:'c1',...change}),/préparation|emplacement/);
 s=act(s,'saveCycle',{id:'c1',plannedStart:'2027-09-01',startPrecision:'month',plannedEnd:'2028-02-01',endPrecision:'month'});
 assert.equal(s.cycles[0].actualSoilPreparation,'2027-04-20');assert.equal(s.cycles[0].plannedStart,'2027-09-01');
 assert.equal(projectMonth(s,'b1','2027-04','actual',TODAY).cells[0].cycles.length,1);
 assert.equal(s.cycles[0].actualStart,null,'preparing the square does not invent a plantation');
 assert.throws(()=>event(s,'soilPreparation','2027-04-21',{note:'Deuxième saisie'}),/déjà/);
 assert.throws(()=>event(fixture(),'soilPreparation','2027-04-20',{note:''}),/Description/);
});

test('A simple sowing stores its seed reference and planting does not require optional germination counts',()=>{
 let s=event(fixture(),'sowing','2027-04-04',{seedReference:'Réf. BIO-42',trackingCounts:false});
 const sow=s.events[0];assert.equal(sow.quantity,null);assert.equal(sow.seedReference,'Réf. BIO-42');
 assert.equal(s.lots[0].trackingCounts,false);assert.equal(s.lots[0].germinated,0);
 s=event(s,'planting','2027-05-12',{quantity:4,layoutNote:'Quatre plants aux angles.'});
 assert.equal(s.cycles[0].actualStart,'2027-05-12');assert.equal(s.cycles[0].quantity,4);assert.equal(s.cycles[0].layoutNote,'Quatre plants aux angles.');
 assert.equal(s.lots[0].transplanted,4);assert.equal(s.lots[0].germinated,0,'no made-up germination');
 assert.throws(()=>event(s,'planting','2027-05-13',{quantity:4}),/déjà/);
 const annotated=act(s,'saveCycle',{id:'c1',actualStart:'2027-05-20',actualSoilPreparation:'2027-05-01',layoutNote:'forgée',notes:'Observation'});
 assert.equal(annotated.cycles[0].actualStart,'2027-05-12');assert.equal(annotated.cycles[0].actualSoilPreparation,undefined);assert.equal(annotated.cycles[0].layoutNote,'Quatre plants aux angles.');
 assert.throws(()=>act(s,'saveCycle',{id:'c1',cells:[1]}),/historique/);
});

test('A recorded nursery sowing cannot silently become direct sowing or switch seed series',()=>{
 const s=event(fixture(),'sowing','2027-04-04',{seedReference:'Réf. BIO-42',trackingCounts:false});
 for (const changes of [{method:'direct'},{method:'purchased'},{lotId:null}]) assert.throws(()=>act(s,'saveCycle',{id:'c1',...changes}),/semis réalisé/);
 const moved=act(s,'saveCycle',{id:'c1',boardId:'b2',cells:[1],plannedStart:'2027-09-01',startPrecision:'month',plannedEnd:'2028-02-01',endPrecision:'month'});
 assert.equal(moved.cycles[0].boardId,'b2','nursery sowing still permits placement before soil preparation');
 assert.equal(moved.lots[0].actualSow,'2027-04-04');
});

test('Direct sowing records one fact that establishes the crop and its layout',()=>{
 const start=fixture();start.cycles[0].method='direct';
 const s=event(start,'sowing','2027-05-10',{seedReference:'Sachet 99',layoutNote:'Deux rangs.',trackingCounts:false});
 assert.equal(s.events.length,1);assert.equal(s.events[0].type,'sowing');assert.deepEqual(s.events[0].cells,[0]);
 assert.equal(s.cycles[0].actualStart,'2027-05-10');assert.equal(s.cycles[0].layoutNote,'Deux rangs.');
 assert.equal(calendar(s).entries.filter(e=>e.type==='planting').length,0);
 assert.throws(()=>event(s,'planting','2027-05-11',{quantity:2}),/déjà|direct/);
});

test('Direct sowing and bulbs become actual occupied cultures only after their respective confirmation',()=>{
 for(const [method,type]of [['direct','sowing'],['vegetative','planting']]){
  const start=fixture();start.cycles[0].method=method;
  assert.equal(projectMonth(start,'b1','2027-05','actual',TODAY).cells[0].cycles.length,0);
  assert.equal(deriveTasks(start,TODAY).find(task=>task.type===type).status,'overdue');
  const s=event(start,type,'2027-05-10',{quantity:4,trackingCounts:false,layoutNote:'Quatre emplacements.'});
  assert.equal(s.cycles[0].actualStart,'2027-05-10');
  assert.equal(s.cycles[0].cropSnapshot.name,'Tomate');
  assert.equal(s.cycles[0].layoutNote,'Quatre emplacements.');
  assert.equal(projectMonth(s,'b1','2027-05','actual',TODAY).cells[0].cycles[0].id,'c1');
  assert.equal(deriveTasks(s,TODAY).find(task=>task.type===type).status,'done');
  assert.equal(deriveTasks(s,TODAY).some(task=>task.type===(method==='direct'?'planting':'sowing')),false);
  assert.equal(s.events.length,1);assert.equal(s.events[0].type,type);
  const corrected=revise(s,s.events[0].id,{date:'2027-05-11'});
  assert.equal(corrected.cycles[0].actualStart,'2027-05-11');
  assert.equal(s.events[0].date,'2027-05-10','confirmation remains immutable');
 }
});

test('Deleting an accidental forecast removes only that culture and is also possible after its planned date',()=>{
 const s=fixture();s.cycles.push({...structuredClone(cycle),id:'c2',cells:[1]});
 const before=structuredClone(s);
 const deleted=applyAction(s,{type:'deleteCycle',id:'c1'},TODAY);
 assert.deepEqual(deleted.cycles,[before.cycles[1]]);
 for(const key of ['boards','crops','lots','events','photos'])assert.deepEqual(deleted[key],before[key]);
 assert.deepEqual(s,before);
});

test('Deleting a forecast cannot erase performed soil preparation, a linked sowing or a legacy performed culture',()=>{
 const cases=[];
 cases.push(event(fixture(),'soilPreparation','2027-04-20',{note:'Préparée.'}));
 cases.push(event(fixture(),'sowing','2027-04-04',{trackingCounts:false}));
 cases.push(history());
 const legacySoil=fixture();legacySoil.cycles[0].actualSoilPreparation='2027-04-20';cases.push(legacySoil);
 const linked=fixture();linked.lots.push({id:'lot',cropId:'tomato',actualSow:'2027-04-04',quantitySown:0,germinated:0,lost:0,transplanted:0,trackingCounts:false});linked.cycles[0].lotId='lot';cases.push(linked);
 for(const s of cases){
  const before=structuredClone(s);
  assert.throws(()=>applyAction(s,{type:'deleteCycle',id:'c1'},TODAY),/historique réalisé/);
  assert.deepEqual(s,before);
 }
});

test('Replacing an unstarted variety preserves its square, recalculates its calendar and does not rewrite a performed culture',()=>{
 const s=fixture();s.crops.push({...structuredClone(crop),id:'other',name:'Autre variété',nurseryDays:45,harvestDelay:{min:90,max:90,unit:'day',reference:'planting'}});
 const replacement=act(s,'saveCycle',{id:'c1',cropId:'other'},'2027-03-01');
 assert.equal(replacement.cycles[0].id,'c1');assert.equal(replacement.cycles[0].boardId,'b1');assert.deepEqual(replacement.cycles[0].cells,[0]);
 assert.equal(replacement.cycles[0].actualStart,null);assert.equal(replacement.events.length,0);
 assert.equal(suggestCycleDefaults(replacement,'other',replacement.cycles[0]).sowingDate,'2027-03-31');
 assert.equal(suggestCycleDefaults(replacement,'other',replacement.cycles[0]).harvestDate,'2027-08-13');
 for(const performed of [event(s,'sowing','2027-04-04',{trackingCounts:false}),event(s,'soilPreparation','2027-04-20',{note:'Préparée.'}),history()]){
  const before=structuredClone(performed);
  assert.throws(()=>act(performed,'saveCycle',{id:'c1',cropId:'other'},'2027-05-01'),/historique|préparation/);
  assert.deepEqual(performed,before);
 }
});

test('Partial harvests keep the crop; a total harvest closes it atomically, including zero with a comment',()=>{
 let s=history();s=event(s,'harvest','2027-07-12',{quantity:1.5,unit:'kg',harvestType:'partial'});
 assert.equal(s.cycles[0].actualEnd,null);
 const before=structuredClone(s);
 assert.throws(()=>event(s,'harvest','2027-08-10',{quantity:0,harvestType:'total'}),/Commentaire|commentaire/);assert.deepEqual(s,before);
 s=event(s,'harvest','2027-08-10',{quantity:0,unit:'kg',harvestType:'total',note:'Plants retirés après maladie.'});
 assert.equal(s.cycles[0].actualEnd,'2027-08-10');assert.equal(s.events.at(-1).harvestType,'total');
 assert.equal(s.events.filter(e=>e.type==='end').length,0);assert.equal(projectMonth(s,'b1','2027-09').cells[0].cycles.length,0);
 assert.throws(()=>event(s,'harvest','2027-08-12',{quantity:1,harvestType:'partial'}),/après la fin/);
});

test('A prepared crop abandoned before planting closes with zero and creates no invented planting or rotation',()=>{
 let s=event(fixture(),'soilPreparation','2027-04-20',{note:'Préparation faite.'});
 s=event(s,'harvest','2027-04-25',{quantity:0,harvestType:'total',note:'Projet abandonné après préparation.'});
 assert.equal(s.cycles[0].actualStart,null);assert.equal(s.cycles[0].actualEnd,'2027-04-25');
 assert.equal(calendar(s).entries.some(e=>e.type==='planting'),false);
 assert.equal(deriveTasks(s,TODAY).some(e=>e.type==='planting'),false);
 assert.equal(projectMonth(s,'b1','2027-05').cells[0].cycles.length,0);
 assert.throws(()=>act(s,'saveCycle',{id:'c1',plannedStart:'2027-09-01',startPrecision:'month'}),/terminée/);
 const next={...cycle,id:'next',plannedStart:'2028-05-01',plannedEnd:'2028-10-01'};
 assert.equal(getWarnings(s,next,TODAY).some(w=>/ROTATION/.test(w.code)),false);
});

test('Corrections append history, retain originals and reopen a total harvest corrected to partial',()=>{
 let s=event(history(),'harvest','2027-08-10',{quantity:2,unit:'kg',harvestType:'total'});
 const originals=structuredClone(s.events),last=s.events.at(-1);
 s=revise(s,last.id,{harvestType:'partial',date:'2027-08-09',quantity:1.5});
 assert.deepEqual(s.events.slice(0,-1),originals);assert.equal(s.events.at(-1).type,'rectification');assert.equal(s.events.at(-1).eventId,last.id);
 assert.equal(s.cycles[0].actualEnd,null);assert.equal(projectMonth(s,'b1','2027-09').cells[0].cycles.length,1);
 let facts=effectiveEvents(s),corrected=facts.find(e=>e.id===last.id);
 assert.equal(corrected.date,'2027-08-09');assert.equal(corrected.quantity,1.5);assert.equal(corrected.corrected,true);assert.equal(corrected.rectificationIds.length,1);
 assert.equal(calendar(s).entries.filter(e=>e.type==='harvest').length,1);assert.equal(calendar(s).entries.find(e=>e.type==='harvest').start,'2027-08-09');
 s=revise(s,last.id,{harvestType:'total',date:'2027-08-15'});
 assert.equal(s.cycles[0].actualEnd,'2027-08-15');assert.equal(effectiveEvents(s).find(e=>e.id===last.id).rectificationIds.length,2);
 assert.equal(s.events.find(e=>e.id===last.id).date,'2027-08-10');
});

test('Invalid corrections fail atomically: chronology, future dates, location and missing comments',()=>{
 let s=event(history(),'harvest','2027-07-12',{quantity:1,harvestType:'partial'});
 const before=structuredClone(s),find=type=>s.events.find(e=>e.type===type).id;
 for(const [type,changes,pattern]of [
  ['sowing',{date:'2027-05-13'},/semis.*précéder/i],
  ['soilPreparation',{date:'2027-05-13'},/préparation|plantation/i],
  ['planting',{date:'2027-07-13'},/précède|mise en place/i],
  ['harvest',{date:'2027-09-01'},/futur/],
  ['harvest',{harvestType:'total',quantity:0,note:''},/commentaire/],
  ['planting',{boardId:'b2'},/emplacement/],
 ]) {assert.throws(()=>revise(s,find(type),changes),pattern);assert.deepEqual(s,before);}
 assert.throws(()=>revise(s,find('sowing'),{seedReference:'B'},''),/Motif/);
 assert.throws(()=>act(s,'recordEvent',{type:'rectification',date:'2027-08-20'}),/inconnu/);
});

test('Rectifying exact sowing, preparation and planting dates updates effective facts while preserving the placement lock',()=>{
 let s=history(),sow=s.events.find(e=>e.type==='sowing'),soil=s.events.find(e=>e.type==='soilPreparation'),plant=s.events.find(e=>e.type==='planting');
 s=revise(s,sow.id,{date:'2027-04-02',seedReference:'Réf. corrigée'});
 s=revise(s,soil.id,{date:'2027-04-21',note:'Compost mûr.'});
 s=revise(s,plant.id,{date:'2027-05-14',quantity:3,layoutNote:'Trois plants en triangle.'});
 assert.equal(s.lots[0].actualSow,'2027-04-02');assert.equal(s.lots[0].seedReference,'Réf. corrigée');assert.equal(s.lots[0].transplanted,3);
 assert.equal(s.cycles[0].actualSoilPreparation,'2027-04-21');assert.equal(s.cycles[0].actualStart,'2027-05-14');assert.equal(s.cycles[0].layoutNote,'Trois plants en triangle.');
 assert.throws(()=>act(s,'saveCycle',{id:'c1',boardId:'b2'}),/préparation/);
 const cal=calendar(s);assert.equal(cal.entries.find(e=>e.type==='sowing').start,'2027-04-02');assert.equal(cal.entries.find(e=>e.type==='soilPreparation').start,'2027-04-21');
 assert.equal(cal.entries.find(e=>e.type==='planting').start,'2027-05-14');
 assert.equal(validateState(s),true);
});

test('Corrections preserve imported legacy counts that have no event history',()=>{
 let s=fixture();s.lots.push({id:'legacy-lot',cropId:'tomato',plannedSow:null,actualSow:'2027-04-01',quantitySown:20,germinated:12,lost:1,transplanted:3,repotted:5});s.cycles[0].lotId='legacy-lot';
 s=event(s,'planting','2027-05-12',{quantity:2,layoutNote:'Ligne.'});
 const plant=s.events.at(-1);assert.equal(s.lots[0].transplanted,5);
 s=revise(s,plant.id,{quantity:4});
 assert.equal(s.lots[0].transplanted,7);assert.equal(s.lots[0].germinated,12);assert.equal(s.lots[0].lost,1);assert.equal(s.lots[0].repotted,5);assert.equal(s.lots[0].quantitySown,20);
 assert.throws(()=>revise(s,plant.id,{quantity:12}),/dépassent/);
});

test('Explicit counting keeps dated stock checks, including a corrected germination moved after planting',()=>{
 let s=event(fixture(),'sowing','2027-04-01',{quantity:5,trackingCounts:true});
 assert.throws(()=>event(s,'planting','2027-05-01',{quantity:2}),/pas assez/);
 s=act(s,'recordEvent',{type:'germination',lotId:s.lots[0].id,date:'2027-04-10',quantity:4});
 const germination=s.events.at(-1);s=event(s,'planting','2027-05-12',{quantity:2});
 const before=structuredClone(s);
 assert.throws(()=>revise(s,germination.id,{date:'2027-05-13'}),/levées/);assert.deepEqual(s,before);
});

test('Soil preparation is the fourth calendar category and completed work is not a remaining forecast',()=>{
 let s=fixture(),cal=calendar(s);
 assert.equal(cal.months[3].counts.soilPreparation.planned,1);assert.equal(cal.entries.find(e=>e.type==='soilPreparation').start,'2027-04-15');
 s=event(s,'soilPreparation','2027-04-20',{note:'Compost.'});cal=calendar(s);
 assert.equal(cal.months[3].counts.soilPreparation.actual,1);assert.equal(cal.months[3].counts.soilPreparation.planned,0);assert.equal(cal.entries.find(e=>e.type==='soilPreparation').eventId,s.events[0].id);
 delete s.crops[0].soilPreparationDelay;const unknown=calendar(fixture());assert.equal(unknown.months.length,12);
 const noDate=fixture();delete noDate.crops[0].soilPreparationDelay;
 assert.equal(calendar(noDate).unknown.find(e=>e.type==='soilPreparation').kind,'planned');
 assert.equal(calendar(noDate).entries.some(e=>e.type==='soilPreparation'),false);
});

test('Early soil preparation reserves its square without changing the planting season or rotation year',()=>{
 const s=fixture();s.crops[0].plantingMonths=[5];s.cycles[0].actualSoilPreparation='2026-11-20';
 s.cycles.push({...structuredClone(cycle),id:'previous',plannedStart:'2023-05-01',plannedEnd:'2023-10-01',actualStart:'2023-05-15',actualEnd:'2023-10-01',cropSnapshot:structuredClone(s.crops[0])});
 const warnings=getWarnings(s,s.cycles[0],TODAY);
 assert.equal(warnings.some(w=>w.code==='SEASON'),false,'season uses May planting, not November preparation');
 assert.equal(warnings.some(w=>w.code==='ROTATION'),false,'return in 2027 is allowed after excluded years 2024–2026');
 assert.equal(projectMonth(s,'b1','2026-12','actual',TODAY).cells[0].cycles.length,1);
 s.cycles[0].plannedEnd='2027-06-01';
 assert.equal(projectMonth(s,'b1','2027-09','plan',TODAY).cells[0].cycles.length,1,'overdue estimated end does not silently release prepared land');
});
