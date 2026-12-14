import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {test} from 'node:test';

const read = file => fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const game = read('js/game.js');
const cut = (a,b) => game.slice(game.indexOf(a), game.indexOf(b, game.indexOf(a)));

function setup() {
  const win = {};
  const box = vm.createContext({window:win});
  vm.runInContext(read('js/levels.js'), box);
  const constants = game.match(/^const TS\s*=.*?;/m)[0] + game.match(/^const T = \{[^\n]+;/m)[0];
  const helpers = cut('const LEVEL_STRETCH', 'function buildWorld(ld)');
  const shared = cut('// ── WORLD-SPECIFIC ENCOUNTERS ──', '// ── ENEMY UPDATE ──');
  vm.runInContext(constants+helpers+shared,box);
  return {box,levels:win.LEVELS};
}

test('only selected stock stages gain one deterministic optional encounter; stage data and existing enemies are unchanged', () => {
  const {box,levels} = setup();
  const counts = new Map();
  for(let n=1;n<=100;n++){
    const ld=levels[n]; assert(ld, n);
    box.setupOpenStars(ld);
    const before = JSON.stringify(ld);
    const foe = box.spawnWorldFoe(ld,n);
    assert.equal(JSON.stringify(ld),before);
    if(!foe) continue;
    assert([3,8,13,18,23].includes((n-1)%25+1));
    assert.equal(JSON.stringify(foe),JSON.stringify(box.spawnWorldFoe(ld,n)));
    for(let c=Math.floor(foe.minX/32);c<=Math.floor((foe.maxX+foe.w-1)/32);c++){
      assert.equal(ld.cells[ld.gndRow][c],1);
      assert([0,3].includes(ld.cells[ld.gndRow-1][c]));
    }
    counts.set(ld.theme,(counts.get(ld.theme)||0)+1);
  }
  assert.equal(counts.size,4);
  for (const n of counts.values()) assert(n>=3&&n<=5, n);
});

test('each world has its own readable sprite and patrol pattern; drawing uses live canvas hook', () => {
  const {box,levels} = setup(); const operations=[];
  const ctx={fillRect:(...p)=>operations.push([ctx.fillStyle,...p]),save(){},restore(){},translate(){},scale(){}};
  Object.assign(box,{ctx,camera:{x:0},canvas:{style:{width:'999999'},width:999999},enemies:[]});
  vm.runInContext(cut('function drawEnemies()','function getEnemyFrame(e)'),box);
  const lifts = {};
  for(const n of [3,28,53,78]){
    const ld=levels[n];box.setupOpenStars(ld);
    const foe=box.spawnWorldFoe(ld,n);
    assert(foe, n);box.enemies=[foe];operations.length=0;
    box.drawEnemies();
    assert(operations.length>=20);
    assert(new Set(operations.map(p=>p[0])).size>=4);
    const archive=[];
    for(let i=0;i<360;i++){
      const lastX=foe.x;
      box.stepWorldFoe(foe,1);
      assert(foe.x>=foe.minX && foe.x<=foe.maxX, JSON.stringify([n,i,foe]));
      assert(Math.abs(lastX-foe.x)<=2.11);
      archive.push([foe.x-lastX,foe.lift]);
    }
    lifts[foe.type]=archive;
  }
  assert(lifts['snow-hare'].some(([_,y])=>y>22));
  assert(lifts['grave-crow'].some(([_,y])=>y>43));
  assert(lifts['dune-scorpion'].filter(([dx])=>dx===0).length>65);
  assert(lifts.armadillo.some(([dx])=>Math.abs(dx)===2));
});

test('every added foe uses the live stock stomp path, not a special invulnerability', () => {
  const {box,levels}=setup();
  Object.assign(box,{ JSPD:-9,lvScore:0, GS:{curLevel:3},LEVELS:levels,SFX:{play(){},synth(){}},addPopup(){},playEnemyDeathSound(){},spawnBreakParticles(){},updHUD(){},hurtPlayer(){throw Error('stomp damaged player');} });
  vm.runInContext(cut('function overlaps(a, b, margin = 0)','// ── BREAK BLOCK ──'),box);
  for(const n of [3,28,53,78]){
    const ld=levels[n];box.setupOpenStars(ld);
    const e=box.spawnWorldFoe(ld,n);assert(e, n);
    box.enemies=[e];box.player={x:e.x,y:e.y-11,w:e.w,h:22,vy:3};
    vm.runInContext(cut('  // Enemy collision\n  if (!player.inv)', '\n}\n\nfunction hurtPlayer()'),box);
    assert.equal(e.dead,true);
    assert(box.player.vy<0);
  }
  assert.equal(box.lvScore,400);
});
