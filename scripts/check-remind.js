const fs=require('fs'),path=require('path'),assert=require('assert');
// Run: node scripts/check-remind.js  (offline; fake clock)
const root=path.join(__dirname,'..');const DB=path.join(root,'database','reminders.json');
const bak=fs.existsSync(DB)?fs.readFileSync(DB):null;
let now=1e12;Date.now=()=>now;
const r=require(path.join(root,'plugins','remind.js'));
(async()=>{try{
 fs.rmSync(DB,{force:true});
 assert.strictEqual(r.parseTime('1h30m'),5400000);assert.strictEqual(r.parseTime('abc'),0);assert.strictEqual(r.parseTime('10'),0);
 const sent=[],said=[];const sock={sendMessage:async(j,c)=>sent.push([j,c])};
 const m={chat:'g@g.us',sender:'5@lid'};const run=(command,args)=>r.execute(sock,m,{command,args,reply:async t=>said.push(t)});
 await run('remind',['30m','call','mom']);assert(/in 30m/.test(said.pop()));
 await run('remind',['2h','drink','water']);
 await run('remind',['5','x']);assert(/Usage/.test(said.pop()));
 await run('remind',['31d','x']);assert(/between/.test(said.pop()));
 await run('reminders',[]);const l=said.pop();assert(/1\. in 30m: call mom\n2\. in 2h: drink water/.test(l),l);
 await run('delremind',['2']);assert(/Cancelled: drink water/.test(said.pop()));
 now+=31*60000;await r.tick();
 assert.deepStrictEqual(sent,[['g@g.us',{text:'⏰ @5 reminder: call mom',mentions:['5@lid']}]]);
 assert.deepStrictEqual(JSON.parse(fs.readFileSync(DB,'utf8')),[]);
 console.log('remind ok');
}finally{if(bak)fs.writeFileSync(DB,bak);else fs.rmSync(DB,{force:true});process.exit(0)}})().catch(e=>{console.error(e);process.exit(1)});
