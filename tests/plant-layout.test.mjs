import test from 'node:test';
import assert from 'node:assert/strict';
import {describePlantLayout,renderPlantLayout} from '../public/plant-layout.mjs';

test('Large approved footprints retain their exact rectangular dimensions and one real plant',()=>{
  for(const [rows,columns] of [[3,3],[4,3],[5,2]]){
    const layout=describePlantLayout({cellsNeeded:rows*columns,requiredShape:'rectangle',footprintRows:rows,footprintColumns:columns,planningDefaults:{quantityPerFootprint:1}});
    assert.deepEqual(layout.shape,{count:rows*columns,columns,rows});
    assert.equal(layout.panels[0].points.length,1);
  }
});

test('Mesclun illustrates a surface of seedlings without inventing one plant per series',()=>{
  const crop={name:'Mesclun Crétois',quantityKind:'area',cellsNeeded:1,planningDefaults:{quantityPerSquare:1}};
  const layout=describePlantLayout(crop),html=renderPlantLayout(crop);
  assert.equal(layout.panels[0].broadcast,true);assert.equal(layout.panels[0].points.length,0);
  assert.match(layout.quantityText,/carré/);assert.match(html,/Surface semée/);
  assert.doesNotMatch(html,/1 plant/);
});

test('An exact density remains tied to its full footprint',()=>{
  const courgette=describePlantLayout({name:'Courgette',cellsNeeded:4,requiredShape:'square-2x2',planningDefaults:{quantityPerFootprint:1}});
  assert.deepEqual(courgette.shape,{count:4,columns:2,rows:2});
  assert.deepEqual(courgette.panels[0].points,[{x:1,y:1}]);
  const haricot=describePlantLayout({cellsNeeded:2,layout:'2 rangs espacés de 20 cm',planningDefaults:{quantityPerSquare:14}});
  assert.equal(haricot.panels[0].points.length,28);
  assert.equal(haricot.panels[0].points.filter(p=>p.x<1).length,14);
});

test('Explicit spacing controls the geometric placement when it fits a square',()=>{
  const bean=describePlantLayout({cellsNeeded:2,layout:'2 rangs espacés de 20 cm et graines tous les 5 cm',planningDefaults:{quantityPerSquare:14}});
  const points=bean.panels[0].points;
  assert.equal((points[1].x-points[0].x)*40,5);
  assert.equal((points[7].y-points[0].y)*40,20);
  const celeri=describePlantLayout({layout:'En triangle, à 30 cm.',planningDefaults:{quantityPerSquare:3}});
  const [a,b,c]=celeri.panels[0].points;
  assert.ok(Math.abs(Math.hypot(a.x-b.x,a.y-b.y)*40-30)<1e-8);
  assert.ok(Math.abs(Math.hypot(b.x-c.x,b.y-c.y)*40-30)<1e-8);
});

test('Triangle and gradual thinning retain the documented plant counts',()=>{
  const celeri=describePlantLayout({layout:'En triangle, à 30 cm',planningDefaults:{quantityPerSquare:3}});
  assert.equal(celeri.panels[0].points.length,3);assert.equal(celeri.status,'documented');
  const beet=describePlantLayout({layout:'Grille 3 × 3',planningDefaults:{quantityPerSquare:9,quantityAfterThinning:5}});
  assert.deepEqual(beet.panels.map(p=>p.points.length),[9,5]);
  const lettuce=describePlantLayout({layout:'En quinconce ; récolter le plant central',planningDefaults:{quantityPerSquare:5,quantityAfterThinning:4}});
  assert.deepEqual(lettuce.panels.map(p=>p.points.length),[5,4]);
});

test('Missing or contradictory densities do not create invented plants',()=>{
  assert.equal(describePlantLayout({name:'Pois grimpants',needsTrellis:true}).panels[0].points.length,0);
  const conflicting=describePlantLayout({cellsNeeded:2,planningDefaults:{quantityPerSquare:5,quantityPerFootprint:4}});
  assert.equal(conflicting.status,'missing');assert.equal(conflicting.panels[0].points.length,0);
  const rows=describePlantLayout({layout:'3 rangs, espacés de 15 cm'});
  assert.equal(rows.panels[0].guideRows,3);assert.equal(rows.panels[0].points.length,0);
  const option=describePlantLayout({layout:'En triangle ou aux quatre angles',planningDefaults:{quantityPerSquareOptions:[3,4]}});
  assert.deepEqual(option.panels.map(p=>p.points.length),[3,4]);
});

test('Ranges are explicitly proposed examples and personal counts replace old geometry',()=>{
  const range=describePlantLayout({layout:'3 rangs',planningDefaults:{quantityPerSquareRange:{min:15,max:20}}});
  assert.equal(range.status,'proposal');assert.equal(range.panels[0].points.length,15);assert.match(range.panels[0].label,/Exemple/);
  const corrected=describePlantLayout({layout:'Grille 3 × 4',planningDefaults:{quantityPerSquare:6}});
  assert.equal(corrected.panels[0].points.length,6);assert.equal(corrected.status,'proposal');
});

test('Rendered illustrations escape fiche text and do not include source references or remote images',()=>{
  const html=renderPlantLayout({name:'<img src=x onerror=alert(1)>',layout:'En triangle',planningDefaults:{quantityPerSquare:3},source:{url:'https://private.example'},diagram:{file:'old.jpg'}});
  assert.match(html,/&lt;img/);assert.doesNotMatch(html,/<img|onerror="|private\.example|old\.jpg|<script/);assert.match(html,/<svg/);
  assert.equal(html,renderPlantLayout({name:'<img src=x onerror=alert(1)>',layout:'En triangle',planningDefaults:{quantityPerSquare:3}}));
});
