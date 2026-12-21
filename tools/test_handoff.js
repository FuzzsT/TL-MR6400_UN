const assert=require('node:assert/strict');
const fs=require('node:fs');
const src=fs.readFileSync('overlay/luci/www/luci-static/resources/mrpanel.js','utf8');
let observe,redirect;
const timers=[],images=[];
const window={location:{href:'http://192.168.1.1:8080/cgi-bin/luci/admin/status/mrsetup?secret=hidden',hostname:'192.168.1.1',replace:v=>redirect=v},addEventListener(){},removeEventListener(){}};
const document={body:{append(){}},addEventListener(){},removeEventListener(){}};
const request={addInterceptor(fn){observe=fn;},removeInterceptor(){observe=null;}};
const L={url:(...args)=>'/cgi-bin/luci/'+args.join('/'),env:{apply_rollback:90}};
const node=()=>({append(){},addEventListener(){},setAttribute(){}});
class Image {constructor(){images.push(this);}}
const follow=new Function('window','document','request','L','Image','setTimeout','node',
  src.slice(src.indexOf('function panelAddress'),src.indexOf('function apnSettings'))+';return followAddress;'
)(window,document,request,L,Image,(fn,ms)=>{if(ms<3000)timers.push(fn);},node);
follow('8.8.8.8',false);
assert(!observe);
follow('192.168.1.220',true);
const url='http://192.168.1.1:8080/cgi-bin/luci/admin/uci/apply_rollback';
observe({status:403,url}); timers.shift()();
assert.equal(images.length,0);
observe({status:200,url}); timers.shift()(); timers.shift()();
assert(images[0].src.startsWith('http://192.168.1.220:8080/mr6400-online.svg?'));
images[0].onload();
assert(!redirect);
Object.assign(images[0],{naturalWidth:64,naturalHeight:7}).onload();
assert.equal(redirect,'http://192.168.1.220:8080/cgi-bin/luci/admin/status/easy');
assert(!observe);
console.log('Checked LAN address handoff OK');
