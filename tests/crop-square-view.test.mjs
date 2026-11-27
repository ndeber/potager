import test from 'node:test';
import assert from 'node:assert/strict';
import { isPlannedGroundMonth } from '../public/crop-square-view.mjs';

test('Planned outlines become solid in the planting month, including before its exact day', () => {
  const cycle = { plannedStart: '2027-05-25', actualStart: null };
  assert.equal(isPlannedGroundMonth(cycle, '2027-04'), false);
  assert.equal(isPlannedGroundMonth(cycle, '2027-05'), true);
  assert.equal(isPlannedGroundMonth(cycle, '2027-06'), true);
  assert.deepEqual(cycle, { plannedStart: '2027-05-25', actualStart: null });
});

test('Ground-month outlines compare years and do not fabricate dates or confirmation', () => {
  assert.equal(isPlannedGroundMonth({ plannedStart: '2026-12-15' }, '2027-01'), true);
  assert.equal(isPlannedGroundMonth({ plannedStart: '2027-01-15' }, '2026-12'), false);
  assert.equal(isPlannedGroundMonth({ plannedStart: '2027-13-15' }, '2027-12'), false);
  assert.equal(isPlannedGroundMonth({}, '2027-01'), false);
  assert.equal(isPlannedGroundMonth({ plannedStart: '2027-05' }, null), false);
  assert.equal(isPlannedGroundMonth({ plannedStart: '2027-05', actualStart: '2027-05-16' }, '2027-05'), false);
  assert.equal(isPlannedGroundMonth({ plannedStart: '2027-05', cancelled: true }, '2027-05'), false);
});
