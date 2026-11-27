import test from 'node:test';
import assert from 'node:assert/strict';
import {sharedEdge,placementConflictEdges} from '../public/placement-view.mjs';

test('Conflict edges follow the displayed south-left north-right bed without wrapping rows',()=>{
  assert.equal(sharedEdge(7,10),'right');assert.equal(sharedEdge(10,7),'left');
  assert.equal(sharedEdge(7,8),'top');assert.equal(sharedEdge(7,6),'bottom');
  assert.equal(sharedEdge(8,9),null);assert.equal(sharedEdge(7,11),null);assert.equal(sharedEdge(7,7),null);
});

test('Only the actual shared boundary with an incompatible neighbor gets an overlay',()=>{
  const warnings=[{code:'NEIGHBOR_FAMILY',relatedId:'other',message:'Même famille'},{code:'NEIGHBOR_ASSOCIATION',relatedId:'other',message:'Association déconseillée'},{code:'ROTATION',relatedId:'old',message:'Retour trop tôt'}];
  const edges=placementConflictEdges([6,7],warnings,[{id:'other',cells:[9,10]},{id:'old',cells:[6]}]);
  assert.deepEqual(edges,[{cell:6,edge:'right',messages:['Même famille','Association déconseillée']},{cell:7,edge:'right',messages:['Même famille','Association déconseillée']}]);
  assert.equal(placementConflictEdges([6],warnings,[{id:'other',cells:[10]}]).length,0);
});

test('Overlaps and rotations are cell warnings rather than invented neighbor boundaries',()=>{
  const warnings=[{code:'OCCUPATION',relatedId:'other',message:'Déjà occupé'},{code:'ROTATION',relatedId:'other',message:'Rotation'},{code:'BORDER',message:'Bordure demandée'}];
  assert.deepEqual(placementConflictEdges([7],warnings,[{id:'other',cells:[7,10]}]),[]);
  assert.deepEqual(placementConflictEdges([7,10],[{code:'NEIGHBOR_FAMILY',relatedId:'other',message:'Famille'}],[{id:'other',cells:[10]}]),[]);
});
