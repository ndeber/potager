import assert from 'node:assert/strict';
import * as defaultDomain from '../lib/domain.mjs';

// Also callable from a persistent Node REPL when the shell has no Node executable.
export function runTests(domain = defaultDomain) {
  const { createInitialState, migrateState, periodBounds, suggestCycleDefaults, suggestPlacementCells, resolveCrop, monthBounds, addDays, addCalendarMonths, estimateEndRange, projectMonth, getWarnings, deriveTasks, applyAction, validateState } = domain;
  const passed = [];
  const test = (name, fn) => { fn(); passed.push(name); };
  const TODAY = '2035-06-15';
  const crop = (id = 'crop-a', extra = {}) => ({ id, name: 'Culture A', parentId: null, family: 'Famille A', type: 'fruit', heightCm: 60, exposure: 'soleil', density: '1', layout: '', cellsNeeded: 1, sowingModes: ['nursery', 'direct'], sowingMonths: [3, 4, 5], plantingMonths: [5, 6], harvestMonths: [7, 8], nurseryDays: 28, harvestDelay: {min:60,max:80,unit:'day',reference:'planting'}, occupancyReference: 'planting', occupancyDaysMin: 90, occupancyDaysMax: 120, rotationYears: 3, notes: '', source: { type: 'manual', verified: true }, reviewNeeded: [], ...extra });
  const board = (id = 'b1', extra = {}) => ({ id, name: 'Bac de test', bed: 1, active: true, exposure: 'soleil', notes: '', ...extra });
  const fixture = (crops = [crop()]) => createInitialState(crops, { settings: { month: '2027-05' }, boards: [board(), board('b2', { bed: 2 })] });
  const cycle = (id = 'cycle-a', extra = {}) => ({ id, cropId: 'crop-a', boardId: 'b1', cells: [0], quantity: 1, method: 'nursery', plannedStart: '2027-05-15', startPrecision: 'day', plannedEnd: '2027-09-15', endPrecision: 'day', nurseryDaysOverride: null, actualStart: null, actualEnd: null, cancelled: false, lotId: null, notes: '', cropSnapshot: null, ...extra });
  const forecast = (id = 'cycle-a', extra = {}) => cycle(id, { plannedStart: '2027-05-01', startPrecision: 'month', plannedEnd: '2027-09-01', endPrecision: 'month', ...extra });
  const action = (state, type, data, today = TODAY) => applyAction(state, { type, data }, today);
  const withCycles = (...cycles) => ({ ...fixture(), cycles });
  const planted = (id = 'prior', extra = {}) => cycle(id, { actualStart: '2027-05-15', actualEnd: '2027-09-15', cropSnapshot: { ...crop(), rootId: 'crop-a' }, ...extra });
  const warnings = (state, candidate, code) => getWarnings(state, candidate, TODAY).filter(w => w.code === code);

  test('Initial state contains no private garden configuration', () => {
    const state = createInitialState(); assert.equal(state.settings.location, ''); assert.deepEqual(state.boards, []); assert.equal(validateState(state), true);
  });
  test('Varieties inherit nulls, keep explicit empty calendars and retain parent family', () => {
    const state = fixture([crop(), crop('variety-a', { name: 'Variante', parentId: 'crop-a', family: 'Other', nurseryDays: null, plantingMonths: [] })]);
    const value = resolveCrop(state, 'variety-a'); assert.equal(value.nurseryDays, 28); assert.equal(value.family, 'Famille A'); assert.equal(value.rootId, 'crop-a'); assert.deepEqual(value.plantingMonths, []);
  });
  test('A variety inherits planning-default fields individually without narrowing an inherited duration conflict', () => {
    const state = fixture([crop('crop-a', { planningDefaults: { quantityPerSquare: 3, method: 'nursery' }, planningConflicts: ['occupancy'] }), crop('variant', { parentId: 'crop-a', planningDefaults: { quantityPerSquare: null, method: 'direct' } })]);
    const resolved = resolveCrop(state, 'variant'); assert.deepEqual(resolved.planningDefaults, { quantityPerSquare: 3, method: 'direct' }); assert.deepEqual(resolved.planningConflicts, ['occupancy']);
    const defaults = suggestCycleDefaults(state, 'variant', { boardId: 'b1', cells: [0, 1], plannedStart: '2027-05-01', startPrecision: 'half-start' }); assert.equal(defaults.quantity, 6); assert.equal(defaults.method, 'direct'); assert.equal(defaults.plannedEnd, null); assert.equal(state.crops[0].planningDefaults.method, 'nursery');
    state.crops[1].planningDefaults.quantityPerFootprint = 1; assert.equal(suggestCycleDefaults(state, 'variant', { boardId: 'b1', cells: [0, 1] }).quantity, 2, 'explicit quantity per footprint supersedes inherited quantity per square');
  });
  test('Circular inheritance is rejected', () => {
    const state = fixture([crop('a', { parentId: 'b' }), crop('b', { parentId: 'a' })]); assert.throws(() => validateState(state), /hériter/);
  });
  test('Calendar boundaries handle leap years and month-length clamping', () => {
    assert.equal(monthBounds('2028-02').end, '2028-02-29'); assert.equal(addDays('2028-03-01', -1), '2028-02-29');
    assert.equal(addCalendarMonths('2027-01-31', 1), '2027-02-28'); assert.equal(addCalendarMonths('2028-01-31', 1), '2028-02-29'); assert.throws(() => monthBounds('2027-13'));
  });
  test('A planned culture occupies only its planned interval', () => {
    const state = withCycles(cycle()); assert.equal(projectMonth(state, 'b1', '2027-04').cells[0].cycles.length, 0); assert.equal(projectMonth(state, 'b1', '2027-05').cells[0].cycles.length, 1); assert.equal(projectMonth(state, 'b1', '2027-10').cells[0].cycles.length, 0);
  });
  test('An old month forecast uses a mid-month planning point without changing stored dates', () => {
    const state = withCycles(cycle('a', { plannedStart: '2027-05-15', startPrecision: 'month', plannedEnd: '2027-05-15', endPrecision: 'month' }));
    const sow = deriveTasks(state, '2027-01-01').find(t => t.type === 'sowing'); assert.equal(sow.date, '2027-04-17'); assert.equal(sow.dateEnd, '2027-04-17'); assert.equal(state.cycles[0].plannedStart, '2027-05-15');assert.equal(state.cycles[0].startPrecision,'month');
  });
  test('Winter cultures survive the year boundary', () => {
    const state = withCycles(cycle('winter', { plannedStart: '2026-11-20', plannedEnd: '2027-03-15' })); assert.equal(projectMonth(state, 'b1', '2027-01').cells[0].cycles.length, 1);
  });
  test('Actual view excludes drafts and does not fabricate future history', () => {
    const state = withCycles(cycle(), planted('alive', { cells: [1], actualEnd: null })); assert.equal(projectMonth(state, 'b1', '2027-05', 'actual', '2027-06-01').cells[0].cycles.length, 0); assert.equal(projectMonth(state, 'b1', '2027-12', 'actual', '2027-06-01').cells[1].cycles.length, 0);
  });
  test('Overdue estimated end does not release an actual culture', () => {
    const state = withCycles(planted('alive', { actualEnd: null })); assert.equal(projectMonth(state, 'b1', '2028-02', 'plan', '2028-02-15').cells[0].cycles.length, 1);
  });
  test('Occupancy estimates keep source month units', () => {
    const state = fixture([crop('crop-a', { occupancyDaysMin: null, occupancyDaysMax: null, occupancyMonthsMin: 3, occupancyMonthsMax: 8 })]);
    assert.deepEqual(estimateEndRange(state, cycle('estimate', { plannedStart: '2027-05-31' })), { start: '2027-08-31', end: '2028-01-31', unit: 'month', estimated: true });
  });
  test('Sowing-referenced occupancy starts with the seed lot, without changing explicit end dates', () => {
    const state = fixture([crop('crop-a', { occupancyDaysMin: null, occupancyDaysMax: null, occupancyMonthsMin: 4, occupancyMonthsMax: 5, occupancyReference: 'sowing' })]);
    state.lots.push({ id: 'seed-lot', cropId: 'crop-a', actualSow: '2027-04-01', plannedSow: '2027-03-15', quantitySown: 4, germinated: 4, lost: 0, transplanted: 0 });
    const planting = cycle('estimate', { lotId: 'seed-lot' }); assert.deepEqual(estimateEndRange(state, planting), { start: '2027-08-01', end: '2027-09-01', unit: 'month', estimated: true }); assert.equal(planting.plannedEnd, '2027-09-15');
  });
  test('Rotation excludes the next three years, with return in the fourth', () => {
    const state = withCycles(planted());
    for (const year of [2028, 2029, 2030]) assert.equal(warnings(state, cycle(`next-${year}`, { plannedStart: `${year}-05-15`, plannedEnd: `${year}-09-15` }), 'ROTATION').length, 1);
    assert.equal(warnings(state, cycle('next-2031', { plannedStart: '2031-05-15', plannedEnd: '2031-09-15' }), 'ROTATION').length, 0);
    assert.equal(warnings(state, cycle('elsewhere', { cells: [1], plannedStart: '2028-05-15' }), 'ROTATION').length, 0);
  });
  test('Rotation shares the generic crop across varieties, not the whole family', () => {
    const state = fixture([crop(), crop('variety-a', { parentId: 'crop-a' }), crop('variety-b', { parentId: 'crop-a' }), crop('different', { family: 'Famille A' })]);
    state.cycles = [planted('prior', { cropId: 'variety-a', cropSnapshot: resolveCrop(state, 'variety-a') })];
    assert.equal(warnings(state, cycle('next', { cropId: 'variety-b', plannedStart: '2028-05-15' }), 'ROTATION').length, 1);
    assert.equal(warnings(state, cycle('different-next', { cropId: 'different', plannedStart: '2028-05-15' }), 'ROTATION').length, 0);
  });
  test('A winter culture anchors rotation on its last year of presence', () => {
    const state = withCycles(planted('winter', { actualStart: '2027-11-01', actualEnd: '2028-03-01' }));
    assert.equal(warnings(state, cycle('n', { plannedStart: '2031-05-15' }), 'ROTATION').length, 1); assert.equal(warnings(state, cycle('n', { plannedStart: '2032-05-15' }), 'ROTATION').length, 0);
  });
  test('Cancelled drafts create neither occupation nor rotation history', () => {
    const state = withCycles(cycle('cancelled', { cancelled: true })); assert.equal(projectMonth(state, 'b1', '2027-06').cells[0].cycles.length, 0); assert.equal(warnings(state, cycle('next', { plannedStart: '2028-05-15' }), 'ROTATION_PLANNED').length, 0);
  });
  test('Projected rotations remain explicitly distinguished from actual history', () => {
    const state = withCycles(cycle('draft')); const next = cycle('next', { plannedStart: '2028-05-15' }); assert.equal(warnings(state, next, 'ROTATION').length, 0); assert.equal(warnings(state, next, 'ROTATION_PLANNED').length, 1);
  });
  test('Shared cells warn without forbidding a deliberate association', () => {
    const state = withCycles(cycle('a')); const value = action(state, 'saveCycle', { ...forecast('b'), id: undefined }, '2027-01-01'); assert.equal(value.cycles.length, 2); assert.equal(warnings(value, value.cycles[1], 'OCCUPATION').length, 1);
  });
  test('Neighbor warnings cross the middle of the same eighteen-square bed', () => {
    const state = withCycles(cycle('south', { cells: [7] })); const next = cycle('north', { boardId: 'b1', cells: [10] }); assert.equal(warnings(state, next, 'NEIGHBOR_FAMILY').length, 1);
    assert.equal(warnings(state, { ...next, boardId: 'b2' }, 'NEIGHBOR_FAMILY').length, 0);
  });
  test('Explicit square emprise warns for four scattered cells but accepts a two-by-two block', () => {
    const state = fixture([crop('crop-a', { cellsNeeded: 4, requiredShape: 'square-2x2' })]); assert.equal(warnings(state, cycle('x', { cells: [0, 2, 6, 8] }), 'SHAPE').length, 1); assert.equal(warnings(state, cycle('x', { cells: [0, 1, 3, 4] }), 'SHAPE').length, 0);
  });
  test('A multi-square footprint only needs to touch an outside border; single-square crops need individual borders', () => {
    const state = fixture([crop('crop-a', { cellsNeeded: 4, requiredShape: 'square-2x2', needsBorder: true })]); assert.equal(warnings(state, cycle('x', { cells: [0, 1, 3, 4] }), 'BORDER').length, 0);
    state.crops[0].cellsNeeded = 1; assert.equal(warnings(state, cycle('x', { cells: [0, 4] }), 'BORDER').length, 1);
  });
  test('Explicit adjacency and north placement flags respect actual bed geometry', () => {
    const state = fixture([crop('crop-a', { cellsNeeded: 2, requiredShape: 'adjacent', prefersNorth: true })]); assert.equal(warnings(state, cycle('x', { cells: [2, 3] }), 'SHAPE').length, 1); assert.equal(warnings(state, cycle('x', { cells: [3, 4] }), 'SHAPE').length, 0);
    assert.equal(warnings(state, cycle('x', { cells: [6, 7] }), 'NORTH_POSITION').length, 1); assert.equal(warnings(state, cycle('x', { boardId: 'b1', cells: [15, 16] }), 'NORTH_POSITION').length, 0);
  });
  test('Immediate succession checks family and harvested type separately', () => {
    const state = fixture([crop(), crop('other', { type: 'feuille' })]); state.cycles = [planted()]; const next = cycle('n', { cropId: 'other', plannedStart: '2028-05-15' }); assert.equal(warnings(state, next, 'SUCCESSION_FAMILY').length, 1); assert.equal(warnings(state, next, 'SUCCESSION_TYPE').length, 0);
  });
  test('Sowing backward planning uses known nursery duration, not germination', () => {
    const state = withCycles(cycle());state.crops[0].sowingMonths=[]; const sow = deriveTasks(state, '2027-04-01').find(t => t.type === 'sowing'); assert.equal(sow.date, '2027-04-17'); assert.equal(sow.status, 'todo');
    state.crops[0].nurseryDays = null; assert.equal(deriveTasks(state)[0].status === 'missing' || deriveTasks(state).some(t => t.type === 'sowing' && t.status === 'missing'), true);
  });
  test('Direct sowing is planned on the square-entry date', () => {
    const state = withCycles(cycle('direct', { method: 'direct' })); const tasks = deriveTasks(state); assert.equal(tasks.find(t => t.type === 'sowing').date, '2027-05-15'); assert.equal(tasks.some(t => t.type === 'planting'), false);
  });
  test('A textual nursery range supplies its first-duration target while preserving the source window', () => {
    const state = fixture([crop('crop-a', { sowingMonths:[],nurseryDays: 45, nurseryDaysMin: 30, nurseryDaysMax: 45 })]); state.cycles = [cycle()]; const task = deriveTasks(state, '2027-01-01').find(t => t.type === 'sowing'); assert.equal(task.date, '2027-04-15'); assert.equal(task.dateEnd, '2027-04-15');
    const source=suggestCycleDefaults(state,'crop-a',state.cycles[0]).sowingRange;assert.equal(source.start,'2027-03-31');assert.equal(source.end,'2027-04-15');
  });
  test('Approximate conversions to days defer to original month ranges unless explicitly overridden', () => {
    const state = fixture([crop('crop-a', { sowingMonths:[],nurseryDays: 45, nurseryDaysMin: 30, nurseryDaysMax: 45, nurseryDaysApproximate: true, nurseryMonthsMin: 1, nurseryMonthsMax: 1.5 })]); state.cycles = [cycle()];
    let task = deriveTasks(state, '2027-01-01').find(t => t.type === 'sowing'); assert.equal(task.date, '2027-04-15'); assert.equal(task.dateEnd, '2027-04-15'); assert.match(task.note, /indicative/);
    state.cycles[0].nurseryDaysOverride = 45; task = deriveTasks(state, '2027-01-01').find(t => t.type === 'sowing'); assert.equal(task.date, '2027-03-31'); assert.equal(task.dateEnd, '2027-03-31');
    state.cycles[0].nurseryDaysOverride = null; state.crops[0] = crop('crop-a', { sowingMonths:[],nurseryDays: 75, nurseryDaysApproximate: true, nurseryMonths: 2.5 }); task = deriveTasks(state, '2027-01-01').find(t => t.type === 'sowing'); assert.equal(task.date, '2027-03-01'); assert.equal(task.dateEnd, '2027-03-01');
  });
  test('Completed sowing dates survive subsequent planning changes', () => {
    let state = withCycles(cycle()); state = action(state, 'recordEvent', { type: 'sowing', cycleId: 'cycle-a', date: '2027-04-15', quantity: 8 });
    state = action(state, 'saveCycle', { id: 'cycle-a', plannedStart: '2027-06-01', startPrecision: 'month' }, '2027-05-20'); const task = deriveTasks(state).find(t => t.type === 'sowing'); assert.equal(task.date, '2027-04-15'); assert.equal(task.status, 'done');
  });
  test('A shared seedling lot is sown once and not counted twice', () => {
    let state = fixture(); state = action(state, 'saveLot', { cropId: 'crop-a', name: 'Lot commun', plannedSow: '2027-04-01', plannedSowPrecision: 'month', quantityPlanned: 10 }, '2027-01-01'); const lotId = state.lots[0].id;
    state = action(state, 'saveCycle', { ...forecast('a'), id: undefined, lotId, quantity: 6 }, '2027-01-01'); const first = state.cycles[0].id;
    state = action(state, 'saveCycle', { ...forecast('b'), id: undefined, lotId, cells: [1], quantity: 4 }, '2027-01-01'); const second = state.cycles[1].id;
    assert.equal(deriveTasks(state).filter(t => t.type === 'sowing').length, 1);
    state = action(state, 'recordEvent', { type: 'sowing', lotId, date: '2027-04-17', quantity: 10 });
    state = action(state, 'recordEvent', { type: 'germination', lotId, date: '2027-04-25', quantity: 10 });
    state = action(state, 'recordEvent', { type: 'repot', lotId, date: '2027-05-01', quantity: 10 }); assert.equal(state.lots[0].transplanted, 0);
    state = action(state, 'recordEvent', { type: 'planting', cycleId: first, date: '2027-05-15', quantity: 6 }); assert.equal(state.lots[0].transplanted, 6);
    assert.throws(() => action(state, 'recordEvent', { type: 'planting', cycleId: second, date: '2027-05-16', quantity: 5 }), /assez/);
    state = action(state, 'recordEvent', { type: 'planting', cycleId: second, date: '2027-05-16', quantity: 4 }); assert.equal(state.lots[0].transplanted, 10);
  });
  test('Impossible lot counts reject atomically without mutating the original', () => {
    let state = withCycles(cycle()); state = action(state, 'recordEvent', { type: 'sowing', cycleId: 'cycle-a', date: '2027-04-15', quantity: 4 }); const before = JSON.stringify(state);
    assert.throws(() => action(state, 'recordEvent', { type: 'germination', cycleId: 'cycle-a', date: '2027-04-20', quantity: 5 }), /dépasse/); assert.equal(JSON.stringify(state), before);
  });
  test('A backdated plantation cannot consume plants that had not yet germinated', () => {
    let state = withCycles(cycle()); state = action(state, 'recordEvent', { type: 'sowing', cycleId: 'cycle-a', date: '2027-04-15', quantity: 4 }); state = action(state, 'recordEvent', { type: 'germination', cycleId: 'cycle-a', date: '2027-05-01', quantity: 4 });
    assert.throws(() => action(state, 'recordEvent', { type: 'planting', cycleId: 'cycle-a', date: '2027-04-25', quantity: 2 }), /À cette date/);
    state = action(state, 'recordEvent', { type: 'planting', cycleId: 'cycle-a', date: '2027-05-02', quantity: 2 }); assert.equal(state.cycles[0].actualStart, '2027-05-02');
  });
  test('Direct sowing marks real square occupation and snapshots the crop', () => {
    let state = withCycles(cycle('direct', { method: 'direct' })); state = action(state, 'recordEvent', { type: 'sowing', cycleId: 'direct', date: '2027-05-15', quantity: 12 }); assert.equal(state.cycles[0].actualStart, '2027-05-15'); assert.equal(state.cycles[0].cropSnapshot.name, 'Culture A'); assert.equal(projectMonth(state, 'b1', '2027-05', 'actual', TODAY).cells[0].cycles.length, 1);
  });
  test('Harvest does not release a square, confirmed end does', () => {
    let state = withCycles(cycle('p', { method: 'purchased' })); state = action(state, 'recordEvent', { type: 'planting', cycleId: 'p', date: '2027-05-15', quantity: 1 });
    state = action(state, 'recordEvent', { type: 'harvest', cycleId: 'p', date: '2027-07-01', quantity: 0.4, unit: 'kg' }); assert.equal(state.cycles[0].actualEnd, null);
    state = action(state, 'recordEvent', { type: 'end', cycleId: 'p', date: '2027-09-15' }); assert.equal(projectMonth(state, 'b1', '2027-10', 'actual', TODAY).cells[0].cycles.length, 0); assert.throws(() => action(state, 'recordEvent', { type: 'end', cycleId: 'p', date: '2027-09-16' }), /déjà/);
  });
  test('Garden losses preserve planted quantity and do not subtract nursery stock twice', () => {
    let state = withCycles(cycle('p', { method: 'purchased', quantity: 4 })); state = action(state, 'recordEvent', { type: 'planting', cycleId: 'p', date: '2027-05-15', quantity: 4 });
    state = action(state, 'recordEvent', { type: 'loss', cycleId: 'p', date: '2027-05-20', quantity: 1 }); assert.equal(state.cycles[0].quantity, 4); assert.equal(state.cycles[0].plantsLost, 1);
    assert.throws(() => action(state, 'recordEvent', { type: 'loss', cycleId: 'p', date: '2027-05-21', quantity: 4 }), /dépassent/);
    state = action(state, 'recordEvent', { type: 'end', cycleId: 'p', date: '2027-09-01' }); assert.throws(() => action(state, 'recordEvent', { type: 'harvest', cycleId: 'p', date: '2027-09-02', quantity: 1 }), /après la fin/);
  });
  test('Missing historical sowing is not presented as a new task to perform', () => {
    let state = withCycles(cycle()); state = action(state, 'recordEvent', { type: 'planting', cycleId: 'cycle-a', date: '2027-05-15', quantity: 1 }); const sow = deriveTasks(state, '2027-05-20').find(t => t.type === 'sowing'); assert.equal(sow.status, 'missing'); assert.equal(sow.date, null); assert.match(sow.label, /Renseigner/);
  });
  test('Editing a fiche preserves the original realized crop snapshot', () => {
    let state = withCycles(cycle('p', { method: 'purchased' })); state = action(state, 'recordEvent', { type: 'planting', cycleId: 'p', date: '2027-05-15', quantity: 1 });
    state = action(state, 'saveCrop', { id: 'crop-a', name: 'Nouveau nom', rotationYears: 9 }); assert.equal(state.cycles[0].cropSnapshot.name, 'Culture A'); assert.equal(state.cycles[0].cropSnapshot.rotationYears, 3);
    assert.throws(() => action(state, 'saveCycle', { id: 'p', cells: [2] }), /historique/); assert.throws(() => applyAction(state, { type: 'deleteCycle', id: 'p' }), /historique/);
  });
  test('The draft editor cannot forge real planting dates or snapshots', () => {
    const state = action(fixture(), 'saveCycle', { ...forecast(), id: undefined, actualStart: '2027-05-15', cropSnapshot: crop() }, '2027-01-01'); assert.equal(state.cycles[0].actualStart, null); assert.equal(state.cycles[0].cropSnapshot, null);
  });
  test('Future realized events, invalid dates and broken references are rejected', () => {
    const state = withCycles(cycle()); assert.throws(() => applyAction(state, { type: 'recordEvent', data: { type: 'sowing', cycleId: 'cycle-a', date: '2027-04-15', quantity: 2 } }, '2027-04-01'), /futur/);
    assert.throws(() => action(state, 'recordEvent', { type: 'care', date: '2027-02-30' }), /invalide/); const bad = structuredClone(state); bad.cycles[0].cropId = 'missing'; assert.throws(() => validateState(bad), /introuvable/);
  });
  test('State edits leave revision ownership to the persistence layer', () => {
    const state = fixture(); state.revision = 42; const next = action(state, 'updateSettings', { month: '2028-01' }); assert.equal(next.revision, 42); assert.equal(state.settings.month, '2027-05');
  });
  test('New forecasts accept the whole current month, reject past months, and do not constrain restored history', () => {
    const state = fixture(); const draft = { ...forecast(), id: undefined };
    assert.throws(() => action(state, 'saveCycle', draft, '2027-06-01'), /passé/);
    assert.equal(action(state, 'saveCycle', draft, '2027-05-31').cycles.length, 1);
    const restored = withCycles(cycle()); assert.equal(validateState(restored), true); assert.equal(projectMonth(restored, 'b1', '2027-05').cells[0].cycles.length, 1);
  });
  test('Old precision remains intact while new forecasts accept exact days or canonical months', () => {
    for (const [plannedStart, startPrecision] of [['2027-05-01','month'],['2027-05-01','half-start'],['2027-05-16','half-end'],['2027-05-17','day']]) {
      const state=withCycles(cycle('old',{plannedStart,startPrecision}));
      const next=action(state,'saveCycle',{id:'old',notes:'Date conservée'},'2027-05-20');
      assert.equal(next.cycles[0].plannedStart,plannedStart);assert.equal(next.cycles[0].startPrecision,startPrecision);
    }
    assert.equal(action(fixture(),'saveCycle',{...forecast(),id:undefined},'2027-04-01').cycles[0].startPrecision,'month');
    for(const startPrecision of ['half-start','half-end']) assert.throws(()=>action(fixture(),'saveCycle',{...forecast(),id:undefined,startPrecision},'2027-04-01'),/mois entier/);
    assert.equal(action(fixture(),'saveCycle',{...forecast(),id:undefined,plannedStart:'2027-05-15',startPrecision:'day'},'2027-04-01').cycles[0].plannedStart,'2027-05-15');
    assert.throws(()=>action(fixture(),'saveCycle',{...forecast(),id:undefined,plannedStart:'2027-05-15',startPrecision:'day'},'2027-05-16'),/passé/);
    assert.throws(()=>action(fixture(),'saveCycle',{...forecast(),id:undefined,plannedStart:'2027-05-16'},'2027-04-01'),/1er du mois/);
  });
  test('Notes on old forecasts preserve their dates, while rescheduling must target the future', () => {
    const state = withCycles(cycle()); const noted = action(state, 'saveCycle', { id: 'cycle-a', notes: 'À reprogrammer', plannedStart: '2027-05-15', startPrecision: 'day' }, '2027-06-20');
    assert.equal(noted.cycles[0].plannedStart, '2027-05-15'); assert.equal(state.cycles[0].notes, '');
    assert.throws(() => action(state, 'saveCycle', { id: 'cycle-a', plannedStart: '2027-06-01' }, '2027-06-20'), /passé/);
    assert.throws(() => action(state, 'saveCycle', { id: 'cycle-a', plannedStart: null }, '2027-06-20'), /ancienne prévision/);
    assert.equal(action(state, 'saveCycle', { id: 'cycle-a', plannedStart: '2027-07-01', startPrecision: 'month' }, '2027-06-20').cycles[0].plannedStart, '2027-07-01');
  });
  test('A past draft cannot become a different past forecast by keeping its old date', () => {
    const state = withCycles(cycle()); const changes = [{ cells: [1] }, { boardId: 'b2' }, { quantity: 2 }, { method: 'purchased' }, { nurseryDaysOverride: 10 }, { plannedEnd: '2027-10-01', endPrecision: 'month' }];
    for (const change of changes) assert.throws(() => action(state, 'saveCycle', { id: 'cycle-a', ...change }, '2027-06-20'), /prévision appartient au passé/);
    const moved = action(state, 'saveCycle', { id: 'cycle-a', plannedStart: '2027-07-01', startPrecision: 'month', cells: [1], quantity: 2 }, '2027-06-20'); assert.deepEqual(moved.cycles[0].cells, [1]); assert.equal(moved.cycles[0].quantity, 2);
    const cancelled = action(state, 'saveCycle', { id: 'cycle-a', cancelled: true }, '2027-06-20'); assert.equal(cancelled.cycles[0].cancelled, true); assert.throws(() => action(cancelled, 'saveCycle', { id: 'cycle-a', cancelled: false }, '2027-06-20'), /réactiver cette prévision passée/);
  });
  test('An ongoing culture can change its future end but cannot rewrite its past start', () => {
    const state = withCycles(planted('growing', { actualEnd: null }));
    const next = action(state, 'saveCycle', { id: 'growing', plannedEnd: '2027-10-01', endPrecision: 'month' }, '2027-07-01'); assert.equal(next.cycles[0].actualStart, '2027-05-15'); assert.equal(next.cycles[0].plannedEnd, '2027-10-01');
    assert.throws(() => action(state, 'saveCycle', { id: 'growing', plannedEnd: '2027-06-30' }, '2027-07-01'), /passé/);
    assert.throws(() => action(state, 'saveCycle', { id: 'growing', plannedStart: '2027-08-01' }, '2027-07-01'), /déjà été réalisée/);
    assert.throws(() => action(withCycles(planted('done')), 'saveCycle', { id: 'done', plannedEnd: '2036-01-01' }), /terminée/);
  });
  test('Seed-lot planned months follow the same rule without changing real sowing dates', () => {
    assert.throws(() => action(fixture(), 'saveLot', { cropId: 'crop-a', plannedSow: '2027-03-01', plannedSowPrecision: 'month' }, '2027-04-01'), /passé/);
    let state = action(fixture(), 'saveLot', { cropId: 'crop-a', plannedSow: '2027-04-01', plannedSowPrecision: 'month' }, '2027-04-17'); const lotId = state.lots[0].id;
    assert.throws(() => action(state, 'saveLot', { id: lotId, quantityPlanned: 5 }, '2027-05-01'), /semis prévu appartient au passé/);
    state = action(state, 'recordEvent', { type: 'sowing', lotId, date: '2027-04-17', quantity: 4 }, '2027-04-18');
    const noted = action(state, 'saveLot', { id: lotId, notes: 'Levée à surveiller', plannedSow: '2027-04-01' }, '2027-04-20'); assert.equal(noted.lots[0].actualSow, '2027-04-17');
    assert.throws(() => action(state, 'saveLot', { id: lotId, plannedSow: '2027-04-19' }, '2027-04-20'), /déjà été semé/);
    assert.throws(() => action(state, 'saveLot', { id: lotId, plannedSow: '2027-05-01' }, '2027-04-20'), /déjà été semé/);
  });
  test('A forgotten real culture is recorded atomically without an invented past forecast', () => {
    const state = fixture(); const input = { cropId: 'crop-a', boardId: 'b1', cells: [0], method: 'purchased', quantity: 2, actualStart: '2027-05-15', actualEnd: '2027-06-10', notes: 'Culture oubliée dans le carnet' };
    const next = action(state, 'recordPastCulture', input, '2027-06-20'); assert.equal(next.cycles[0].plannedStart, null); assert.equal(next.cycles[0].plannedEnd, null); assert.equal(next.cycles[0].actualStart, '2027-05-15'); assert.equal(next.cycles[0].actualEnd, '2027-06-10'); assert.equal(next.cycles[0].cropSnapshot.name, 'Culture A'); assert.deepEqual(next.events.map(event => event.type), ['planting', 'end']); assert.equal(state.cycles.length, 0);
    assert.throws(() => action(state, 'recordPastCulture', { ...input, actualEnd: '2027-06-21' }, '2027-06-20'), /futur/); assert.equal(state.events.length, 0);
    const direct = action(state, 'recordPastCulture', { ...input, method: 'direct', actualEnd: null }, '2027-06-20'); assert.equal(direct.events[0].type, 'sowing'); assert.equal(direct.lots[0].actualSow, input.actualStart);
  });
  test('Every realized-event type refuses a future date', () => {
    for (const type of ['sowing', 'germination', 'loss', 'repot', 'planting', 'harvest', 'observation', 'disease', 'care', 'end']) assert.throws(() => action(withCycles(cycle()), 'recordEvent', { type, cycleId: 'cycle-a', date: '2027-05-21', quantity: 1 }, '2027-05-20'), /futur/);
  });
  test('North-south contact is a shared bed interior in both directions, without widening rotation', () => {
    const state = fixture([crop('crop-a', { needsBorder: true })]); const south = cycle('south', { cells: [7] }), north = cycle('north', { boardId: 'b1', cells: [10] });
    state.cycles = [south]; assert.equal(warnings(state, north, 'NEIGHBOR_FAMILY').length, 1); assert.equal(warnings(state, north, 'BORDER').length, 1);
    state.cycles = [north]; assert.equal(warnings(state, south, 'NEIGHBOR_FAMILY').length, 1); assert.equal(warnings(state, south, 'BORDER').length, 1);
    state.cycles = [planted('south-prior', { cells: [7] })]; assert.equal(warnings(state, { ...north, plannedStart: '2028-05-15' }, 'ROTATION').length, 0);
  });
  test('A past calculated sowing window warns without inventing a real sowing or moving its date', () => {
    const state = action(fixture([crop('crop-a',{nurseryDays:60})]), 'saveCycle', { ...forecast(), id: undefined }, '2027-05-20'); const planned = state.cycles[0];
    assert.equal(getWarnings(state, planned, '2027-05-20').filter(w => w.code === 'SOWING_WINDOW_PAST').length, 1); assert.equal(planned.plannedStart, '2027-05-01'); assert.equal(planned.actualStart, null); assert.equal(state.lots.length, 0); assert.equal(state.events.length, 0);
    assert.equal(deriveTasks(state, '2027-05-20').find(t => t.type === 'sowing').date, '2027-03-16');
    assert.equal(getWarnings(state,planned,'2027-03-17').filter(w=>w.code==='SOWING_WINDOW_PAST').length,1,'the documented sixty-day delay determines the sowing date');
    state.lots.push({id:'already-sown',cropId:'crop-a',actualSow:'2027-03-15'});planned.lotId='already-sown';
    assert.equal(getWarnings(state,planned,'2027-03-16').filter(w=>w.code==='SOWING_WINDOW_PAST').length,0);
  });
  test('Legacy halves migrate once to the same physical squares with every historical reference intact', () => {
    const old = fixture(); old.schemaVersion = 1;
    old.boards = [{ ...board('old-s'), side: 'Sud', active: false, notes: 'Sud observé' }, { ...board('old-n'), side: 'Nord', active: true, notes: 'Nord observé' }];
    old.cycles = [planted('north-history', { boardId: 'old-n', cells: [0, 8] }), cycle('south-draft', { boardId: 'old-s', cells: [0], startPrecision: 'month' })];
    old.events = [{ id: 'event-a', type: 'planting', date: '2027-05-15', boardId: 'old-n', cycleId: 'north-history', lotId: null, quantity: 1, unit: 'plants', note: '', photoIds: ['photo-a'] }];
    old.photos = [{ id: 'photo-a', date: '2027-05-15', boardId: 'old-n', cycleId: 'north-history', eventId: 'event-a', caption: 'Photo historique' }];
    old.lots = [{ id: 'lot-old', cropId: 'crop-a', plannedSow: '2027-04-17', actualSow: '2027-04-19', quantitySown: 2, germinated: 2, lost: 0, transplanted: 0 }];
    const before = structuredClone(old), migrated = migrateState(old);
    assert.deepEqual(old, before); assert.equal(migrated.schemaVersion, 2); assert.equal(migrated.boards.length, 1); assert.equal(migrated.boards[0].id, 'b1'); assert.equal(migrated.boards[0].active, true); assert.equal(migrated.boards[0].side, undefined);
    assert.deepEqual(migrated.cycles[0].cells, [9, 17]); assert.deepEqual(migrated.cycles[1].cells, [0]);
    assert.equal(migrated.cycles[0].actualStart, before.cycles[0].actualStart); assert.equal(migrated.cycles[0].actualEnd, before.cycles[0].actualEnd); assert.deepEqual(migrated.cycles[0].cropSnapshot, before.cycles[0].cropSnapshot);
    assert.equal(migrated.cycles[0].plannedStart, '2027-05-01'); assert.equal(migrated.cycles[0].startPrecision, 'half-start'); assert.equal(migrated.cycles[0].legacyPlanning.plannedStart, '2027-05-15'); assert.equal(migrated.cycles[1].startPrecision, 'month'); assert.equal(migrated.cycles[1].plannedStart, '2027-05-15');
    assert.equal(migrated.events[0].boardId, 'b1'); assert.equal(migrated.events[0].date, before.events[0].date); assert.equal(migrated.photos[0].legacyBoardId, 'old-n'); assert.equal(migrated.photos[0].eventId, 'event-a');
    assert.equal(migrated.lots[0].plannedSow, '2027-04-16'); assert.equal(migrated.lots[0].plannedSowPrecision, 'half-end'); assert.equal(migrated.lots[0].actualSow, '2027-04-19'); assert.equal(migrated.lots[0].legacyPlanning.plannedSow, '2027-04-17');
    assert.deepEqual(migrateState(migrated), migrated); assert.equal(projectMonth(migrated, 'b1', '2027-05', 'actual', TODAY).cells.length, 18);
    const next = forecast('next', { cells: [9], plannedStart: '2028-05-01', plannedEnd: '2028-09-01' }); assert.equal(warnings(migrated, next, 'ROTATION').length, 1); assert.equal(warnings(migrated, { ...next, cells: [0] }, 'ROTATION').length, 0);
  });
  test('Initial configuration accepts either legacy halves or eighteen-square beds without private defaults', () => {
    const initial = createInitialState([crop()], { boards: [{ ...board('s'), side: 'Sud' }, { ...board('n'), side: 'Nord' }] }); assert.equal(initial.schemaVersion, 2); assert.equal(initial.boards.length, 1); assert.equal(initial.boards[0].id, 'b1');
    assert.equal(createInitialState([], { boards: [board()] }).boards[0].id, 'b1');
    const state = withCycles(cycle('span', { cells: [6, 7, 9, 10, 17] })); assert.equal(validateState(state), true); state.cycles[0].cells.push(18); assert.throws(() => validateState(state), /dix-huit/);
  });
  test('Month boundaries accept the current month, reject a past month, and retain exact facts', () => {
    assert.deepEqual(periodBounds('2028-02-01', 'month'), { start: '2028-02-01', end: '2028-02-29' });
    assert.deepEqual(periodBounds('2028-02-16', 'half-end'), { start: '2028-02-16', end: '2028-02-29' });
    assert.equal(action(fixture(), 'saveCycle', { ...forecast(), id: undefined }, '2027-05-31').cycles.length, 1);
    assert.throws(() => action(fixture(), 'saveCycle', { ...forecast(), id: undefined }, '2027-06-01'), /passé/);
    const state = action(fixture(), 'saveCycle', { ...forecast(), id: undefined }, '2027-05-29'); assert.equal(state.cycles[0].plannedStart, '2027-05-01');
    assert.throws(() => action(fixture(), 'saveCycle', { ...forecast(), id: undefined, plannedStart: '2027-05-17' }, '2027-05-20'), /1er/);
    const recorded = action(state, 'recordEvent', { type: 'planting', cycleId: state.cycles[0].id, date: '2027-05-29', quantity: 1 }, '2027-05-29'); assert.equal(recorded.cycles[0].actualStart, '2027-05-29'); assert.equal(recorded.events[0].date, '2027-05-29');
    let lotState = action(fixture(), 'saveLot', { cropId: 'crop-a', plannedSow: '2027-05-01', plannedSowPrecision: 'month' }, '2027-05-29'); assert.equal(deriveTasks(lotState, '2027-05-29')[0].status, 'overdue'); assert.equal(deriveTasks(lotState, '2027-06-01')[0].status, 'overdue');assert.equal(lotState.lots[0].plannedSow,'2027-05-01');
    lotState = action(lotState, 'recordEvent', { type: 'sowing', lotId: lotState.lots[0].id, date: '2027-05-29', quantity: 2 }, '2027-05-29'); assert.equal(deriveTasks(lotState, '2027-06-01')[0].dateEnd, '2027-05-29'); assert.throws(() => action(lotState, 'saveLot', { id: lotState.lots[0].id, plannedSowPrecision: 'half-start' }, '2027-06-01'), /déjà été semé/);
    const defaults = suggestCycleDefaults(lotState, 'crop-a', { boardId: 'b1', cells: [0], plannedStart: '2027-06-01', startPrecision: 'month', method: 'nursery', lotId: lotState.lots[0].id }); assert.deepEqual(defaults.sowingRange, { start: '2027-05-29', end: '2027-05-29', actual: true });
  });
  test('New forecasts default to month precision and forecasting never rewrites old stored dates', () => {
    const input={...forecast(),id:undefined};delete input.startPrecision;delete input.endPrecision;
    const saved=action(fixture(),'saveCycle',input,'2027-05-31');assert.equal(saved.cycles[0].startPrecision,'month');assert.equal(saved.cycles[0].endPrecision,'month');
    const lots=action(fixture(),'saveLot',{cropId:'crop-a',plannedSow:'2027-05-01'},'2027-05-31');assert.equal(lots.lots[0].plannedSowPrecision,'month');
    const state=withCycles(cycle('legacy',{plannedStart:'2027-05-16',startPrecision:'half-end',plannedEnd:'2027-09-16',endPrecision:'half-end'})),before=structuredClone(state);
    const tasks=deriveTasks(state,'2027-05-20');assert.deepEqual(state,before);assert.equal(tasks.find(t=>t.type==='planting').date,'2027-05-15');assert.equal(tasks.find(t=>t.type==='planting').dateEnd,'2027-05-15');
    const migrated=migrateState(state);assert.deepEqual(migrated,state);
  });
  test('Defaults use explicit density and durations while keeping first harvest separate from end of occupation', () => {
    const state = fixture([crop('crop-a', { planningDefaults: { quantityPerSquare: 3, method: 'nursery' }, harvestDelay: { min: 60, max: 75, unit: 'day', reference: 'planting' } })]);
    const defaults = suggestCycleDefaults(state, 'crop-a', { boardId: 'b1', cells: [0, 1], plannedStart: '2027-05-01', startPrecision: 'month' });
    assert.equal(defaults.quantity, 6); assert.equal(defaults.method, 'nursery'); assert.equal(defaults.sowingRange.start, '2027-04-03'); assert.equal(defaults.sowingRange.end, '2027-05-03'); assert.equal(defaults.plannedEnd, '2027-09-01'); assert.equal(defaults.endPrecision, 'month'); assert.deepEqual(defaults.harvestRange, { start: '2027-06-30', end: '2027-08-14' }); assert.notEqual(defaults.harvestRange.end, defaults.occupancyRange.end); assert.equal(state.cycles.length, 0);
    const sow = deriveTasks({ ...state, cycles: [forecast()] }, '2027-03-01').find(task => task.type === 'sowing'); assert.equal(sow.date, defaults.sowingDate); assert.equal(sow.dateEnd, defaults.sowingDate);
  });
  test('Unknown or contradictory source durations never manufacture calendar defaults', () => {
    const state = fixture([crop('crop-a', { nurseryDays: null, harvestDelay: null, occupancyReference: null, planningDefaults: null, germinationDays: 7, harvestMonths: [7, 8], plantingMonths: [5] })]);
    const input = { boardId: 'b1', cells: [0], plannedStart: '2027-05-01', startPrecision: 'half-start', method: 'nursery' };
    const missing = suggestCycleDefaults(state, 'crop-a', input); assert.equal(missing.quantity, null); assert.equal(missing.sowingRange, null); assert.equal(missing.harvestRange, null); assert.equal(missing.plannedEnd, null);
    state.crops[0] = crop('crop-a', { planningConflicts: ['nursery', 'occupancy'], harvestDelay: { min: 6, max: 7, unit: 'month', reference: 'sowing' } });
    const conflict = suggestCycleDefaults(state, 'crop-a', input); assert.equal(conflict.plannedEnd, null); assert.equal(conflict.sowingRange, null); assert.equal(conflict.harvestRange, null);
    const override = suggestCycleDefaults(state, 'crop-a', { ...input, nurseryDaysOverride: 28 }); assert.equal(override.sowingRange.start, '2027-04-03'); assert.equal(override.plannedEnd, null);
  });
  test('Explicit personal duration preferences override inherited units without clearing unrelated conflicts', () => {
    let state = fixture([crop('crop-a', { nurseryDays: 45, nurseryDaysMin: 30, nurseryDaysMax: 45, nurseryMonths: 1.5, nurseryMonthsMin: 1, nurseryMonthsMax: 1.5, nurseryDaysApproximate: true, occupancyMonthsMin: 4, occupancyMonthsMax: 5, planningConflicts: ['occupancy'] }), crop('variant', { parentId: 'crop-a', nurseryDays: null, occupancyReference: null })]);
    const input = { boardId: 'b1', cells: [0], plannedStart: '2027-05-01', startPrecision: 'month', method: 'nursery' };
    state = action(state, 'saveCrop', { id: 'variant', nurseryDays: 60, nurseryDurationPreference: 'days', nurseryDaysApproximate: false });
    let defaults = suggestCycleDefaults(state, 'variant', input); assert.equal(defaults.sowingRange.start, '2027-03-02'); assert.equal(defaults.sowingRange.end, '2027-04-01'); assert.equal(defaults.plannedEnd, null); assert.deepEqual(resolveCrop(state, 'variant').planningConflicts, ['occupancy']);
    state = action(state, 'saveCrop', { id: 'variant', nurseryMonths: 2, nurseryDurationPreference: 'months', occupancyDaysMin: 60, occupancyDaysMax: 70, occupancyDurationPreference: 'day', planningConflicts: [] });
    defaults = suggestCycleDefaults(state, 'variant', input); assert.equal(defaults.sowingRange.start, '2027-03-01'); assert.equal(defaults.sowingRange.end, '2027-03-31'); assert.equal(defaults.plannedEnd, '2027-08-01'); assert.equal(defaults.endPrecision, 'month'); assert.equal(resolveCrop(state, 'variant').occupancyMonthsMax, 5);
    state = action(state, 'saveCrop', { id: 'variant', nurseryDaysMin: 10, nurseryDaysMax: 15, nurseryDurationPreference: 'day-range', occupancyYears: 2, occupancyDurationPreference: 'year' });
    defaults = suggestCycleDefaults(state, 'variant', input); assert.equal(defaults.sowingRange.start, '2027-04-16'); assert.equal(defaults.sowingRange.end, '2027-05-21'); assert.equal(defaults.plannedEnd, '2029-05-01');
    assert.throws(() => action(state, 'saveCrop', { id: 'variant', nurseryDurationPreference: 'guess' }), /inconnue/);
  });
  test('Sowing-referenced durations count from sowing and preserve broad source windows', () => {
    const state = fixture([crop('crop-a', { occupancyReference: 'sowing', occupancyMonthsMin: 4, occupancyMonthsMax: 4, planningDefaults: { quantityPerFootprint: 1, method: 'nursery' }, harvestDelay: { min: 6, max: 7, unit: 'month', reference: 'sowing' } })]);
    const defaults = suggestCycleDefaults(state, 'crop-a', { boardId: 'b1', cells: [0], plannedStart: '2027-05-01', startPrecision: 'month' }); assert.equal(defaults.plannedEnd, '2027-09-01'); assert.equal(defaults.harvestRange.start, '2027-10-03'); assert.equal(defaults.harvestRange.end, '2027-12-03');
    state.crops[0].occupancyReference = null; assert.equal(estimateEndRange(state, forecast()), null);
  });
  test('Placement proposals can cross the former seam and remain inside the bed at every corner', () => {
    const state = fixture([crop('crop-a', { cellsNeeded: 4, requiredShape: 'square-2x2', planningDefaults: { quantityPerFootprint: 1 } })]); state.cycles = [forecast('occupied', { cells: [3, 4, 5] })];
    const input = { boardId: 'b1', anchorCell: 7, plannedStart: '2027-05-01', startPrecision: 'half-start' };
    const proposal = suggestPlacementCells(state, 'crop-a', input); assert.deepEqual(proposal.cells, [6, 7, 9, 10]); assert.equal(warnings(state, forecast('new', { cells: proposal.cells }), 'SHAPE').length, 0);
    for (const anchorCell of [0, 2, 15, 17]) { const cells = suggestPlacementCells(state, 'crop-a', { ...input, anchorCell }).cells; assert.equal(cells.length, 4); assert.equal(cells.includes(anchorCell), true); assert.equal(cells.every(cell => cell >= 0 && cell < 18), true); }
    assert.deepEqual(suggestPlacementCells(state, 'crop-a', { ...input, anchorCell: 18 }).cells, []);
    assert.equal(suggestCycleDefaults(state, 'crop-a', { ...input, cells: proposal.cells }).quantity, 1);
  });
  return { passed: passed.length, tests: passed };
}

if (typeof process !== 'undefined' && import.meta.url === `file://${process.argv[1]}`) console.log(JSON.stringify(runTests(), null, 2));
