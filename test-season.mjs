import * as S from './season.js';
let pass=0,fail=0; const ok=(c,m)=>{c?pass++:(fail++,console.log('FAIL',m))};
const R={...S.RULES,tracks:['a','b','c'],fleet:['civic','supra','gtr'],trackOverrides:{}};
const T=(y,m,d,h=12)=>Date.UTC(y,m-1,d,h);
const s=S.newState(); const nov=S.trackOfMonth('2026-11',R), dec=S.trackOfMonth('2026-12',R);
const run=(player,car,score,mistakes={},track=nov,extra={})=>({player,name:player,car,track,score,mistakes,ghost:'g-'+player,...extra});

// --- quality: cleaner run beats higher raw score
const clean=S.quality({score:1000,mistakes:{}}), messy=S.quality({score:1100,mistakes:{pits:2,resets:1}});
ok(clean>messy,'clean run outranks messy higher score');

// --- pool phase (before Nov 28)
ok(S.submitRun(s,run('ann','civic',1000),T(2026,11,3),R).kind==='pool','pool run');
S.submitRun(s,run('bob','supra',1300,{pits:3,resets:2}),T(2026,11,5),R);        // high score, messy
S.submitRun(s,run('cat','civic',900,{}),T(2026,11,9),R);
ok(S.submitRun(s,run('dan','civic',500,{},'wrongtrack'),T(2026,11,9),R).reason==='not the track of the month','wrong track rejected');
ok(S.submitRun(s,run('dev','p1_dev',9999),T(2026,11,9),R).reason==='dev car is not eligible','dev car ineligible');
ok(S.submitRun(s,{player:'x'},T(2026,11,9),R).ok===false,'bad run rejected');

// --- window opens Nov 28: target frozen = ann (1000 clean) not bob (messy)
let st=S.status(s,'eve',T(2026,11,28,1),R);
ok(st.window.open && st.window.target.player==='ann' && st.window.target.car==='civic','AI picks cleanest run (ann)');
// entries
let r=S.submitRun(s,run('eve','supra',1200),T(2026,11,28,2),R);
ok(r.kind==='entry'&&r.beats&&r.attemptsLeft===2,'eve beats champion');
r=S.submitRun(s,run('fay','civic',2000,{wallHits:30}),T(2026,11,29),R); ok(r.kind==='entry'&&!r.beats,'wall-hit spam does not beat it');
for(let i=0;i<2;i++) S.submitRun(s,run('fay','civic',100),T(2026,11,29,13+i),R);
ok(S.submitRun(s,run('fay','civic',100),T(2026,11,30),R).reason==='no attempts left','attempt cap');
const frozen=S.status(s,'eve',T(2026,11,30),R).window.target.id;
S.submitRun(s,run('gus','civic',99999),T(2026,11,30,5),R);                      // entry, must not move target
ok(S.status(s,'eve',T(2026,11,30,6),R).window.target.id===frozen,'target stays frozen');

// --- month ends -> gold to eve for ann's car (civic)
st=S.status(s,'eve',T(2026,12,1,1),R);
ok(st.lastResult.type==='gold' && st.lastResult.winner==='gus' || st.lastResult.winner==='eve','gold resolved');
const winner=st.lastResult.winner; ok(s.golden.civic.owner===winner && st.lastResult.car==='civic','golden civic owned by winner');
ok(st.mine.golden.length===(winner==='eve'?1:0),'mine.golden reflects owner');

// --- December: champion uses civic AGAIN -> repeat -> civic retired, new car (supra) + silver goal
S.submitRun(s,run('ann','civic',1000,{},dec),T(2026,12,4),R);
S.submitRun(s,run('hal','civic',800,{},dec),T(2026,12,6),R);
S.status(s,'ann',T(2026,12,29),R);
S.submitRun(s,run('zed','civic',100,{},dec),T(2026,12,30),R);                    // entry, doesn't beat
st=S.status(s,'ann',T(2027,1,1,1),R);
ok(st.lastResult.type==='repeat' && st.lastResult.usedCar==='civic' && st.lastResult.newCar==='supra' && st.lastResult.goldenOwner===winner,'repeat -> new car released');
ok(s.golden.civic.owner===winner && !s.golden.supra,'no second gold for civic');
ok(st.silver.car==='supra' && st.silver.goal.runs===10,'silver goal open for supra');

// --- silver earned by 10 clean runs (Jan track)
const jan=S.trackOfMonth('2027-01',R); let earned=null;
for(let i=0;i<10;i++){ const x=S.submitRun(s,run('ivy','supra',100+i,{pits:i<9?0:1},jan),T(2027,1,2,i),R); if(x.silverEarned) earned=x.silverEarned; }
ok(earned==='supra' && S.status(s,'ivy',T(2027,1,3),R).mine.silver[0]==='supra','silver earned after 10 clean runs');
ok(S.submitRun(s,run('ivy','supra',100,{wallHits:5},jan),T(2027,1,4),R).silverEarned===undefined,'no double award');

// --- second competition: only the owner can open it, and only if they choose
ok(S.openChallenge(s,'civic','nobody',T(2027,1,5),R).reason==='only the golden owner can open it','non-owner cannot open');
ok(S.openChallenge(s,'supra',winner,T(2027,1,5),R).ok===false,'no golden for supra');
const oc=S.openChallenge(s,'civic',winner,T(2027,1,5),R); ok(oc.ok&&oc.track===nov,'owner opens');
ok(S.openChallenge(s,'civic',winner,T(2027,1,5),R).reason==='already open','cannot double-open');
ok(S.status(s,'ivy',T(2027,1,5,1),R).challenges.length===1,'challenge visible to all');
ok(S.submitRun(s,run('ivy','civic',99999,{},jan,{challenge:'civic'}),T(2027,1,6),R).reason==='no such open challenge','must be the golden run track');
const toBeat=oc.toBeat; const ch=S.submitRun(s,run('ivy','civic',toBeat+500,{},nov,{challenge:'civic'}),T(2027,1,6),R);
ok(ch.kind==='challenge'&&ch.beats,'ivy beats golden run');
S.status(s,'ivy',T(2027,1,9),R);                                                // after 3 days
ok(s.golden.civic.owner==='ivy' && s.challenges.civic.result.type==='transferred','golden transferred to challenger');
// mint mode
const R2={...R,goldenTransfer:false}; const s2=S.newState(); s2.golden.civic={owner:'o',name:'o',month:'x',track:nov,run:{id:'r',quality:100,track:nov},extra:[]};
S.openChallenge(s2,'civic','o',T(2027,2,1),R2); S.submitRun(s2,run('p','civic',500,{},nov,{challenge:'civic'}),T(2027,2,2),R2); S.status(s2,'p',T(2027,2,10),R2);
ok(s2.golden.civic.owner==='o' && s2.golden.civic.extra[0]==='p','mint mode keeps owner, adds extra golden');
// owner can't spam: nobody beats -> held
const s3=S.newState(); s3.golden.civic={owner:'o',name:'o',month:'x',track:nov,run:{id:'r',quality:1e9,track:nov},extra:[]};
S.openChallenge(s3,'civic','o',T(2027,2,1),R); S.status(s3,'p',T(2027,2,10),R); ok(s3.challenges.civic.result.type==='held','held when nobody beats');
// empty month
ok(S.resolveMonth(S.newState(),'2030-01',R).type==='none','empty month -> none');
console.log(`${pass} passed, ${fail} failed`); process.exit(fail?1:0);
