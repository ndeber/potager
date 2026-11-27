import {test as nodeTest} from 'node:test';
import path from 'node:path';
import {gardenDirectory} from '../lib/paths.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  createInitialState, resolveCrop, getPlanningProfile, suggestCycleDefaults,
  projectMonth, addCalendarMonths, validDate,
} from '../lib/domain.mjs';

const filename = process.env.POTAGER_TEST_CATALOGUE || path.join(gardenDirectory(), 'catalogue-livre.json');
const catalogue = !process.env.POTAGER_TEST_CATALOGUE && !fs.existsSync(filename)
  ? null : JSON.parse(fs.readFileSync(filename, 'utf8'));
const test = (name, check) => nodeTest(name, {skip: !catalogue && 'Catalogue privé facultatif absent'}, check);
const fixture=()=>createInitialState(catalogue,{settings:{month:'2027-05'},boards:[{id:'b1',name:'Bac 1',bed:1,active:true}]});
const options=(cropId,method,month=5)=>({cropId,method,plannedStart:`2027-${String(month).padStart(2,'0')}-15`,startPrecision:'day',boardId:'b1',cells:[0],quantity:1});
const cropCycle=(cropId,method,extra={})=>({...options(cropId,method),id:'c1',plannedEnd:null,endPrecision:null,actualStart:null,actualEnd:null,cancelled:false,lotId:null,...extra});

test('Prepared fiches cannot generate forecasts; every ready fiche has a documented lifecycle and calculable seasonal routes',()=>{
  const state=fixture(),before=structuredClone(state);
  assert.equal(state.crops.length,catalogue.length);
  assert.equal(new Set(state.crops.map(c=>c.id)).size,catalogue.length);
  let checkedRoutes=0;
  for(const raw of state.crops){
    const crop=resolveCrop(state,raw.id);
    if(crop.planningRole==='reference'){
      assert.ok(crop.referenceCropIds?.length,raw.id+': reference links to precise fiches');
      const profile=getPlanningProfile(state,crop.id),dates=suggestCycleDefaults(state,crop.id,options(crop.id,'direct'));
      assert.equal(profile.ready,false);assert.deepEqual(profile.missing,['CROP_REFERENCE']);
      assert.equal(dates.harvestDate,null);assert.equal(dates.computedEndDate,null);
      for(const id of crop.referenceCropIds)assert.notEqual(resolveCrop(state,id).planningRole,'reference',id+': child remains a crop');
      continue;
    }
    if(crop.planningBlocked){
      assert.ok(crop.planningBlockReasons?.length,raw.id+': explain the remaining review');
      assert.ok(raw.reviewProposalId,raw.id+': created through an approved proposal');
      for(const method of ['direct','nursery','purchased','vegetative']){
        const context=options(crop.id,method),profile=getPlanningProfile(state,crop.id,context),dates=suggestCycleDefaults(state,crop.id,context);
        assert.equal(profile.ready,false);assert.deepEqual(profile.missing,['CROP_REVIEW']);
        assert.equal(dates.harvestDate,null);assert.equal(dates.computedEndDate,null);
      }
      continue;
    }
    if(crop.cultivationProtocol!=='endive-forcing')assert.ok(['single','successive','perennial'].includes(crop.harvestPlan?.kind),raw.id);
    assert.equal(crop.planningTimingBasis,'text',raw.id);
    const methods=getPlanningProfile(state,crop.id).methods;
    if(methods.includes('nursery')||methods.includes('vegetative'))methods.push('purchased');
    for(const method of new Set(methods)){
      const seasons=method==='direct'?(crop.sowingCalendar?.direct||crop.sowingMonths):crop.plantingMonths;
      for(const month of seasons?.length?seasons:[5]){
        const context=options(crop.id,method,month),profile=getPlanningProfile(state,crop.id,context),dates=suggestCycleDefaults(state,crop.id,context);
        const label=`${crop.id} / ${method} / ${month}`;
        assert.equal(profile.ready,true,label);
        if(crop.cultivationProtocol==='endive-forcing'){
          assert.ok(validDate(dates.rootLiftDate),`${label}: dated lifting of roots`);
          assert.ok(dates.rootLiftDate>=dates.plantingDate,`${label}: roots follow sowing`);
          assert.ok(validDate(dates.computedEndDate),`${label}: finite bed reservation`);
          assert.ok(dates.computedEndDate>=dates.rootLiftRange.end,`${label}: includes latest root maturity`);
          assert.equal(dates.forcingDate,null,`${label}: forcing needs its own planned or actual start`);
          assert.equal(dates.harvestDate,null,`${label}: do not invent a chicon harvest without forcing`);
          checkedRoutes++;continue;
        }
        assert.ok(validDate(dates.harvestDate),`${label}: first harvest`);
        assert.ok(dates.harvestDate>=dates.plantingDate,`${label}: maturity follows planting`);
        assert.notEqual(dates.targetBasis.harvestDays,'calendar',label);
        if(method==='nursery'){
          assert.ok(validDate(dates.sowingDate),`${label}: sowing`);
          assert.ok(dates.sowingDate<dates.plantingDate,`${label}: nursery precedes planting`);
        }
        if(crop.harvestPlan.kind!=='perennial'){
          assert.ok(validDate(dates.computedEndDate),`${label}: finite end`);
          assert.equal(dates.plannedEnd,dates.computedEndDate,label);
          assert.equal(dates.endPrecision,'day',label);
          assert.ok(dates.computedEndDate>=dates.harvestDate,`${label}: end follows first harvest`);
          assert.ok(dates.computedEndDate>=dates.harvestRange.end,`${label}: end includes latest maturity`);
          assert.equal(dates.harvestWindow.end,dates.computedEndDate,label);
        }
        checkedRoutes++;
      }
    }
  }
  assert.ok(checkedRoutes>200);
  assert.deepEqual(state,before,'Date previews leave all fiches and history unchanged');
});

test('Prinz planted in May matures four calendar months later and releases its forecast square in September',()=>{
  const state=fixture(),context=options('lsb-celeri-rave-prinz','nursery');
  const dates=suggestCycleDefaults(state,context.cropId,context);
  assert.equal(dates.sowingDate,'2027-03-16');
  assert.equal(dates.harvestDate,'2027-09-15');
  assert.deepEqual(dates.harvestRange,{start:'2027-09-15',end:'2027-09-15'});
  assert.equal(dates.computedEndDate,'2027-09-15');
  state.cycles=[cropCycle(context.cropId,'nursery')];
  assert.equal(projectMonth(state,'b1','2027-02','plan','2026-11-20').cells[0].cycles.length,0);
  assert.equal(projectMonth(state,'b1','2027-09','plan','2026-11-20').cells[0].cycles.length,1);
  assert.equal(projectMonth(state,'b1','2027-10','plan','2026-11-20').cells[0].cycles.length,0);
  assert.equal(state.cycles[0].plannedEnd,null,'Derived display does not rewrite an old forecast');
});

test('Short annual crops and repeated-cut crops stop occupying future projected months',()=>{
  const state=fixture();
  for(const [cropId,method] of [['book-roquette','direct'],['book-poiree','nursery'],['book-radis','direct'],['book-laitues','nursery']]){
    const dates=suggestCycleDefaults(state,cropId,options(cropId,method));
    state.cycles=[cropCycle(cropId,method)];
    const later=addCalendarMonths(dates.computedEndDate,1).slice(0,7);
    assert.equal(projectMonth(state,'b1',later,'plan','2026-11-20').cells[0].cycles.length,0,`${cropId} is not permanent`);
  }
});

test('White-stemmed chard keeps its sowing-based maturity and its parent rotation identity',()=>{
  const state=fixture(),id='lsb-blette-verte-carde-blanche',parent=structuredClone(resolveCrop(state,'book-poiree'));
  const crop=resolveCrop(state,id);
  assert.equal(crop.rootId,'book-poiree');
  assert.equal(crop.rotationYears,4);
  assert.deepEqual(crop.planningTags,['corner','shade']);
  const nursery=suggestCycleDefaults(state,id,options(id,'nursery'));
  assert.equal(nursery.quantity,1);
  assert.equal(nursery.sowingDate,'2027-04-10');
  assert.equal(nursery.harvestDate,'2027-06-10');
  assert.deepEqual(nursery.harvestRange,{start:'2027-06-10',end:'2027-07-10'});
  assert.equal(nursery.computedEndDate,'2027-10-10');
  const direct=suggestCycleDefaults(state,id,options(id,'direct'));
  assert.equal(direct.harvestDate,'2027-07-15');
  assert.equal(direct.computedEndDate,'2027-11-15');
  assert.deepEqual(resolveCrop(state,'book-poiree'),parent);
});

test('A real living annual crop remains occupied after its forecast harvest date',()=>{
  const state=fixture();
  state.cycles=[cropCycle('lsb-celeri-rave-prinz','nursery',{plannedStart:'2026-05-15',actualStart:'2026-05-15'})];
  assert.equal(projectMonth(state,'b1','2026-11','plan','2026-11-20').cells[0].cycles.length,1);
  state.cycles[0].actualEnd='2026-09-12';
  assert.equal(projectMonth(state,'b1','2026-11','plan','2026-11-20').cells[0].cycles.length,0);
});

test('Garlic adapts to its planting season and peas include a finite picking period',()=>{
  const state=fixture();
  const spring=suggestCycleDefaults(state,'book-ail',options('book-ail','vegetative',2));
  const autumn=suggestCycleDefaults(state,'book-ail',options('book-ail','vegetative',10));
  assert.equal(spring.harvestDate,'2027-06-15');
  assert.equal(spring.computedEndDate,'2027-07-15');
  assert.equal(autumn.harvestDate,'2028-06-15');
  assert.equal(autumn.computedEndDate,'2028-07-15');
  const pea=suggestCycleDefaults(state,'book-pois-nains',options('book-pois-nains','direct',3));
  assert.equal(pea.harvestDate,'2027-05-14');
  assert.equal(pea.computedEndDate,'2027-06-11');
});

test('Approved aubergine timings are preserved while the harvest campaign becomes finite',()=>{
  const state=fixture(),dates=suggestCycleDefaults(state,'book-aubergine',options('book-aubergine','nursery'));
  assert.equal(dates.sowingDate,'2027-03-15');
  assert.equal(dates.soilPreparationDate,'2027-04-30');
  assert.equal(dates.harvestDate,'2027-07-15');
  assert.equal(dates.computedEndDate,'2027-10-15');
});
