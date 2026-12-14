const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const game = fs.readFileSync(new URL('../js/game.js', 'file://' + __filename), 'utf8');
const html = fs.readFileSync(new URL('../index.html','file://' + __filename), 'utf8');

const snippet = (start, stop) => {
  const i = game.indexOf(start);
  assert(i >= 0);
  const j = game.indexOf(stop, i + start.length);
  assert(j > i);
  return game.slice(i, j);
};

test('portrait rotates as before; landscape keeps the same logical game dimensions without rotation', () => {
  const window = {innerWidth:393, innerHeight:851, devicePixelRatio:2};
  const canvas = {style:{}}, wrapper = {style:{}}, transforms = [];
  const ctx = {setTransform(...args){ transforms.push(args); }};
  const context = {window, canvas, wrapper, ctx};
  vm.runInNewContext(snippet('function setupRotation()', '// فتح صفحة التطبيق') + 'setupRotation();', context);
  assert.deepEqual([canvas.width,canvas.height,canvas.style.width,canvas.style.height],[1702,786,'851px','393px']);
  assert.deepEqual([wrapper.style.left,wrapper.style.top,wrapper.style.transform],['393px','0px','rotate(90deg)']);
  [window.innerWidth,window.innerHeight] = [851,393];
  context.setupRotation();
  assert.deepEqual([canvas.width,canvas.height,canvas.style.width,canvas.style.height],[1702,786,'851px','393px']);
  assert.deepEqual([wrapper.style.left,wrapper.style.top,wrapper.style.transform],['0px','0px','none']);
  assert.deepEqual(transforms,[[2,0,0,2,0,0],[2,0,0,2,0,0]]);
});

test('mobile direction buttons retain press/release/cancel actions and menu swipes alone are exempt', () => {
  for (const [id,dir] of [['btnL','left'],['btnR','right']]) {
    const element = html.match(new RegExp('id="'+id+'"[^>]+'))?.[0];
    assert(element);
    for (const [event, active] of [['ontouchstart',true],['ontouchend',false],['ontouchcancel',false]]) {
      assert(element.includes(event+'="kd(\''+dir+'\','+active+')"'));
    }
  }
  let listener;
  vm.runInNewContext(snippet("document.addEventListener('touchmove'", "document.addEventListener('contextmenu'"),
    {document:{addEventListener(type, fn, options){assert.equal(type,'touchmove');assert.equal(options.passive,false);listener=fn;}}});
  for (const [scrolling, cancelable, expected] of [[true,true,false],[false,true,true],[false,false,false]]) {
    let stopped = false;
    listener({target:{closest:selector=>{assert.match(selector,/levels-scroll-wrap/);return scrolling;}},cancelable,preventDefault(){stopped=true;}});
    assert.equal(stopped,expected);
  }
});
