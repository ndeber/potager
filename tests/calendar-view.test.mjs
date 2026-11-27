import test from 'node:test';
import assert from 'node:assert/strict';
import { periodBounds, suggestCycleDefaults, resolveCrop, deriveTasks } from '../lib/domain.mjs';
import { createCalendarView } from '../public/calendar-view.mjs';

const { buildAnnualCalendar, buildCycleCalendar } = createCalendarView({ periodBounds, suggestCycleDefaults, resolveCrop });
const crop = (extra = {}) => ({
  id: 'tomato', name: 'Tomate', family: 'Solanacées', parentId: null, cellsNeeded: 1,
  sowingModes: ['nursery'], nurseryDays: 30, plantingMonths: [5, 6], harvestMonths: [7, 8, 9],
  occupancyReference: 'planting', occupancyDaysMin: 100, occupancyDaysMax: 120,
  harvestDelay: { min: 60, max: 75, unit: 'day', reference: 'planting' }, ...extra,
});
const cycle = (extra = {}) => ({
  id: 'c1', cropId: 'tomato', boardId: 'b1', cells: [0], quantity: 1, method: 'nursery',
  plannedStart: '2027-05-01', startPrecision: 'half-start', plannedEnd: '2027-09-16', endPrecision: 'half-end',
  actualStart: null, actualEnd: null, cropSnapshot: null, lotId: null, cancelled: false, ...extra,
});
const state = (extra = {}) => ({
  boards: [{ id: 'b1', name: 'Bac 1', active: true }, { id: 'b2', name: 'Bac 2', active: true }],
  crops: [crop()], cycles: [cycle()], lots: [], events: [], ...extra,
});
const calendar = (garden, year = 2027, extra = {}) => buildAnnualCalendar(garden, { tasks: deriveTasks(garden, '2026-11-16') }, year, { today: '2026-11-16', ...extra });

test('new organization reminders reach old forecasts without changing their snapshots or occupancy',()=>{
  const old=crop({cultureGuide:{soilPreparation:'Ameublir la terre.'}}),garden=state({crops:[{...old,soilPreparationReminderDays:7}],cycles:[cycle({plannedStart:'2027-05-15',startPrecision:'day',cropSnapshot:old})]});
  const before=structuredClone(garden),cal=calendar(garden),prep=cal.entries.find(e=>e.type==='soilPreparation');
  assert.equal(prep.start,'2027-05-08');assert.equal(prep.isReminder,true);assert.equal(prep.timingBasis,'workflow-reminder');assert.match(prep.label,/Préparer le carré — rappel/);
  assert.equal(cal.entries.find(e=>e.type==='planting').start,'2027-05-15');assert.deepEqual(garden,before);
  garden.cycles[0].actualSoilPreparation='2027-05-09';
  const actual=calendar(garden,2027,{today:'2027-05-10'}).entries.find(e=>e.type==='soilPreparation');assert.equal(actual.start,'2027-05-09');assert.equal(actual.isReminder,false);assert.equal(actual.kind,'actual');
});

test('A forcing lot stays in the calendar after the bed is freed and is shown outside bac filters',()=>{
  const endive=crop({cultivationProtocol:'endive-forcing',sowingModes:['direct'],rootLiftDelay:{min:5,max:6,unit:'month',reference:'sowing'},forcingHarvestDelay:{min:30,max:40,unit:'day',reference:'forcing'},harvestPlan:{kind:'single',basis:'source'}});
  const garden=state({crops:[endive],cycles:[cycle({method:'direct',plannedStart:'2026-05-15',startPrecision:'day',actualStart:'2026-05-15',actualEnd:'2026-10-01',forcing:{plannedStart:'2026-10-10',actualStart:'2026-10-10',location:'Cave',quantity:10}})],events:[
    {id:'lift',cycleId:'c1',type:'rootLift',date:'2026-10-01',quantity:12},
    {id:'forcing',cycleId:'c1',type:'forcingStart',date:'2026-10-10',quantity:10,location:'Cave'},
    {id:'harvest1',cycleId:'c1',type:'forcingHarvest',date:'2026-11-12',quantity:1,unit:'kg',harvestType:'partial'},
  ]});
  const all=calendar(garden,2026),bac=calendar(garden,2026,{boardId:'b1'});
  assert.ok(all.entries.some(item=>item.type==='rootLift'&&item.kind==='actual'&&item.start==='2026-10-01'));
  assert.ok(all.entries.some(item=>item.type==='forcingStart'&&item.kind==='actual'&&item.outsideBed&&item.locations.length===0));
  assert.ok(all.entries.some(item=>item.type==='forcingHarvest'&&item.kind==='actual'&&item.start==='2026-11-12'));
  assert.ok(all.entries.some(item=>item.type==='forcingHarvest'&&item.kind==='planned'&&item.start>'2026-11-12'));
  assert.equal([...bac.entries,...bac.unknown].filter(item=>item.type.startsWith('forcing')).length,0);
  assert.equal(all.entries.filter(item=>item.type==='harvest').length,0,'root lifting is not a chicon harvest');
});

test('Wild garlic keeps unobserved milestones visible beyond its sowing year and labels its harvest conditional',()=>{
  const garlic=crop({cultivationProtocol:'wild-garlic',sowingModes:['direct'],harvestDelay:null,perennial:true,firstHarvestSpringAfterSowing:2,harvestMonths:[3,4,5],harvestPlan:{kind:'perennial',basis:'source'}});
  const garden=state({crops:[garlic],cycles:[cycle({method:'direct',actualStart:'2026-10-15',plannedStart:'2026-10-15',startPrecision:'day',plannedEnd:null})]});
  const nextYear=calendar(garden,2027),secondSpring=calendar(garden,2028);
  assert.equal(nextYear.unknown.filter(item=>['emergence','establishment'].includes(item.type)).length,2);
  assert.ok(secondSpring.entries.some(item=>item.type==='harvest'&&item.conditional&&item.start==='2028-03-01'));
});

test('Annual overview includes every bac and square, with one sowing for a shared lot', () => {
  const garden = state({
    cycles: [cycle({ lotId: 'lot' }), cycle({ id: 'c2', boardId: 'b2', cells: [8, 9], lotId: 'lot' })],
    lots: [{ id: 'lot', cropId: 'tomato', plannedSow: '2027-04-01', plannedSowPrecision: 'half-start' }],
  });
  const original = structuredClone(garden), view = calendar(garden);
  assert.equal(view.scope.type, 'garden');
  assert.equal(view.months.length, 12);
  assert.equal(view.months[3].counts.sowing.total, 1);
  assert.equal(view.months[4].counts.planting.total, 2);
  const sow = view.entries.find(entry => entry.type === 'sowing');
  assert.deepEqual(sow.cycleIds, ['c1', 'c2']);
  assert.deepEqual(sow.locations.map(item => item.boardId), ['b1', 'b2']);
  assert.deepEqual(garden, original);
});

test('Missing durations and ambiguous calendars stay unknown instead of inventing a harvest from the end date', () => {
  const garden = state({ crops: [crop({ nurseryDays: null, harvestDelay: null,harvestMonths:Array.from({length:12},(_,i)=>i+1) })] });
  const view = calendar(garden);
  assert.equal(view.entries.filter(entry => entry.type === 'harvest').length, 0);
  assert.equal(view.entries.filter(entry => entry.type === 'sowing').length, 0);
  assert.deepEqual(view.unknown.map(entry => entry.type), ['sowing', 'harvest']);
  assert.match(view.unknown.find(entry => entry.type === 'harvest').reason, /délai|point de départ/);
  assert.equal(view.entries.find(entry => entry.type === 'planting').start, '2027-05-15');
});

test('Recorded dates replace forecasts, harvest events remain distinct, and the future contains no realized entries', () => {
  const garden = state({
    cycles: [cycle({ actualStart: '2027-05-12', lotId: 'lot', cropSnapshot: crop() })],
    lots: [{ id: 'lot', cropId: 'tomato', plannedSow: '2027-04-01', plannedSowPrecision: 'half-start', actualSow: '2027-03-29' }],
    events: [
      { id: 'h1', type: 'harvest', cycleId: 'c1', boardId: 'b1', date: '2027-07-12', quantity: 1, unit: 'kg' },
      { id: 'h2', type: 'harvest', cycleId: 'c1', boardId: 'b1', date: '2027-08-03', quantity: 2, unit: 'kg' },
    ],
  });
  const view = calendar(garden, 2027, { today: '2027-10-01' });
  assert.equal(view.entries.find(entry => entry.type === 'sowing').start, '2027-03-29');
  assert.equal(view.entries.find(entry => entry.type === 'planting').start, '2027-05-12');
  assert.equal(view.entries.filter(entry => entry.type === 'harvest').length, 2);
  assert.ok(view.entries.every(entry => entry.kind === 'actual' && entry.start === entry.end));
  const future = calendar(garden, 2028, { today: '2027-10-01' });
  assert.equal(future.entries.filter(entry => entry.kind === 'actual').length, 0);
});

test('Cycle harvest predictions use the realized date and the recorded fiche, not the modified catalogue', () => {
  const originalCrop = crop({ harvestMonths:[],harvestDelay: { min: 30, max: 30, unit: 'day', reference: 'planting' } });
  const garden = state({
    crops: [crop({ harvestMonths:[],harvestDelay: { min: 120, max: 120, unit: 'day', reference: 'planting' } })],
    cycles: [cycle({ actualStart: '2027-06-10', cropSnapshot: originalCrop })],
  });
  const view = buildCycleCalendar(garden, 'c1', 2027, { today: '2027-06-15' });
  const harvest = view.entries.find(entry => entry.type === 'harvest');
  assert.equal(harvest.start, '2027-07-10');
  assert.equal(harvest.end, '2027-07-10');
  assert.equal(harvest.kind, 'planned');
  const missingSow = view.unknown.find(entry => entry.type === 'sowing');
  assert.equal(missingSow.kind, 'missing-actual');
  assert.match(missingSow.reason, /réel/);
});

test('A precise task appears only on its target day while its original window can cross the year boundary', () => {
  const garden = state({
    crops: [crop({ nurseryDaysMin: 20, nurseryDaysMax: 40, harvestDelay: null })],
    cycles: [cycle({ plannedStart: '2027-01-16', startPrecision: 'half-end' })],
  });
  const view = calendar(garden, 2026);
  assert.equal(view.months[11].counts.sowing.total, 1);
  assert.equal(view.entries[0].start, '2026-12-26');assert.equal(view.entries[0].end,'2026-12-26');
  assert.equal(view.entries[0].sourceRange.start,'2026-12-07');assert.equal(view.entries[0].sourceRange.end,'2027-01-11');
  const next = calendar(garden, 2027);
  assert.equal(next.months[0].counts.sowing.total, 0);
  assert.equal(next.months[0].counts.planting.total, 1);
});

test('A shared lot with incompatible destinations is one explicit unknown, even when filtering one bac', () => {
  const garden = state({
    cycles: [cycle({ lotId: 'lot' }), cycle({ id: 'c2', boardId: 'b2', lotId: 'lot', plannedStart: '2027-07-01' })],
    lots: [{ id: 'lot', cropId: 'tomato', plannedSow: null }],
  });
  const view = calendar(garden);
  assert.equal(view.entries.filter(entry => entry.type === 'sowing').length, 0);
  const sowing = view.unknown.filter(entry => entry.type === 'sowing');
  assert.equal(sowing.length, 1);
  assert.match(sowing[0].reason, /destinations.*différentes/);
  const filtered = calendar(garden, 2027, { boardId: 'b1' });
  assert.equal(filtered.unknown.filter(entry => entry.type === 'sowing').length, 1);
  assert.equal(filtered.entries.filter(entry => entry.type === 'sowing').length, 0);
});

test('Direct sowing is not counted as a second planting; cancelled forecasts disappear and unplaced lots remain visible', () => {
  const garden = state({
    cycles: [cycle({ method: 'direct' }), cycle({ id: 'cancelled', cancelled: true })],
    lots: [{ id: 'unplaced', cropId: 'tomato', plannedSow: '2027-02-16', plannedSowPrecision: 'half-end' }],
  });
  const view = calendar(garden);
  assert.equal(view.entries.filter(entry => entry.type === 'planting').length, 0);
  assert.equal(view.entries.filter(entry => entry.type === 'sowing').length, 2);
  assert.ok(!view.entries.some(entry => entry.cycleId === 'cancelled'));
  assert.equal(view.months[1].byType.sowing[0].lotId, 'unplaced');
});

test('A finished culture or an incompatible end never manufactures a first harvest', () => {
  const garden = state({ cycles: [
    cycle({ actualStart: '2027-05-02', actualEnd: '2027-06-01', cropSnapshot: crop() }),
    cycle({ id: 'c2', plannedEnd: '2027-05-16', endPrecision: 'half-end' }),
  ] });
  const view = calendar(garden, 2027, { today: '2027-07-01' });
  assert.equal(view.entries.filter(entry => entry.type === 'harvest').length, 0);
  const reasons = view.unknown.filter(entry => entry.type === 'harvest').map(entry => entry.reason);
  assert.ok(reasons.some(reason => /terminée/.test(reason)));
  assert.ok(reasons.some(reason => /après la fin/.test(reason)));
});

test('A harvest delay shorter than the nursery stage is reported as inconsistent, not placed before planting', () => {
  const garden = state({ crops: [crop({ harvestMonths:[],nurseryDays: 120, harvestDelay: { min: 20, max: 30, unit: 'day', reference: 'sowing' } })] });
  const view = calendar(garden);
  assert.equal(view.entries.filter(entry => entry.type === 'harvest').length, 0);
  assert.match(view.unknown.find(entry => entry.type === 'harvest').reason, /précède la mise en place/);
});

test('A finite production window spans its months and disappears after its calculated end, despite stale stored dates', () => {
  const garden=state({crops:[crop({harvestPlan:{kind:'successive',duration:{value:2,unit:'month'},basis:'estimate'},harvestDelay:{min:30,max:30,unit:'day',reference:'planting'}})],cycles:[cycle({plannedStart:'2027-05-15',startPrecision:'day',plannedEnd:null})]});
  const view=calendar(garden),items=view.entries.filter(entry=>entry.type==='harvest');
  assert.equal(items.length,1);
  assert.equal(items[0].start,'2027-06-14');assert.equal(items[0].end,'2027-08-14');
  assert.equal(view.months[6].counts.harvest.planned,1);
  assert.equal(view.months[8].counts.harvest.planned,0);
  assert.equal(calendar(garden,2028).entries.filter(entry=>entry.type==='harvest').length,0);
});

test('Partial harvests retain the remaining finite forecast; total harvests stop it without changing recorded facts', () => {
  const garden=state({crops:[crop({harvestPlan:{kind:'successive',duration:{value:2,unit:'month'}},harvestDelay:{min:30,max:30,unit:'day',reference:'planting'}})],cycles:[cycle({actualStart:'2027-05-15'})],events:[{id:'h1',type:'harvest',cycleId:'c1',date:'2027-07-01',harvestType:'partial'}]});
  const before=structuredClone(garden),view=calendar(garden,2027,{today:'2027-07-02'});
  const planned=view.entries.find(entry=>entry.type==='harvest'&&entry.kind==='planned');
  assert.equal(planned.start,'2027-07-02');assert.equal(planned.end,'2027-08-14');
  assert.deepEqual(garden,before);
  garden.cycles[0].actualEnd='2027-07-01';garden.events[0].harvestType='total';
  assert.equal(calendar(garden,2027,{today:'2027-07-02'}).entries.filter(entry=>entry.type==='harvest'&&entry.kind==='planned').length,0);
});

test('A perennial produces seasonal windows in later years without repeating sowing or planting', () => {
  const garden=state({crops:[crop({perennial:true,harvestPlan:{kind:'perennial'},harvestDelay:{min:30,max:30,unit:'day',reference:'planting'},harvestMonths:[1,2,3,4,5,6,7,8,9,10,11,12],seasonalHarvestMonths:[3,4,5,6,7,8,9,10,11]})],cycles:[cycle({plannedEnd:null})]});
  const view=calendar(garden,2028);
  assert.equal(view.entries.filter(entry=>entry.type==='sowing'||entry.type==='planting').length,0);
  assert.equal(view.months[0].counts.harvest.total,0);assert.equal(view.months[11].counts.harvest.total,0);
  assert.equal(view.months[2].counts.harvest.planned,1);assert.equal(view.months[10].counts.harvest.planned,1);
});

test('An inter-varietal maturity range schedules one total harvest, never months of repeated single-crop harvests', () => {
  const garden=state({crops:[crop({harvestPlan:{kind:'single'},harvestDelay:{min:70,max:240,unit:'day',reference:'planting'}})],cycles:[cycle({plannedStart:'2027-05-15',startPrecision:'day',plannedEnd:null})]});
  const all=[...calendar(garden,2027).entries,...calendar(garden,2028).entries].filter(entry=>entry.type==='harvest');
  assert.equal(all.length,1);assert.equal(all[0].start,'2028-01-10');assert.equal(all[0].end,all[0].start);
  assert.equal(all[0].sourceRange.start,'2027-07-24');assert.equal(all[0].sourceRange.end,'2028-01-10');
});
