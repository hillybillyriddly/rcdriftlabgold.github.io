import * as S from './season.js';
let pass=0,fail=0; const ok=(c,m)=>{c?pass++:(fail++,console.log('FAIL',m))};
const R={...S.RULES,tracks:['a','b','c'],fleet:['civic','supra'],launchAt:'2027-01-01T00:00:00Z',cupsOpenAfterDays:90,
  prizeOverrides:{'2027-04':'mclaren_x'},openWithinDays:14,warnDays:3,
  styles:{list:['s1','s2','s3'],perCar:{},signature:{mclaren_x:'sig_mclaren'}},
  eggs:{mclaren_x:{map:'warehouse',styles:['k1','k2'],from:'Hunter',grant:'drivers'}}};
const T=(y,m,d,h=12)=>Date.UTC(y,m-1,d,h);
const run=(player,car,score,track,mistakes={},extra={})=>({player,name:player,car,track,score,mistakes,ghost:'g',...extra});
const s=S.newState(); const tr=(k)=>S.trackOfMonth(k,R);

// --- first 3 months: champion is recognised, but NO gold
ok(S.status(s,'x',T(2027,1,10),R).cups.open===false,'cups closed in month 1');
S.submitRun(s,run('ann','civic',1000,tr('2027-01')),T(2027,1,5),R);
ok(S.status(s,'x',T(2027,1,29),R).window.open===false,'no frozen window during lockout');
S.status(s,'x',T(2027,2,2),R); ok(s.months['2027-01'].result.type==='practice' && Object.keys(s.golden).length===0,'Jan resolves as practice, no golden');
S.submitRun(s,run('ann','civic',1000,tr('2027-03')),T(2027,3,5),R); S.status(s,'x',T(2027,4,2),R);
ok(s.months['2027-03'].result.type==='practice','Mar (last lockout month) is practice');

// --- April: first gold cup, prize is the specific McLaren (not the champion's civic)
ok(S.status(s,'x',T(2027,4,10),R).cups.prize==='mclaren_x','status advertises the prize car');
S.submitRun(s,run('ann','civic',1000,tr('2027-04')),T(2027,4,5),R);
ok(S.status(s,'x',T(2027,4,28,1),R).window.open,'April window opens (gold cup)');
ok(S.submitRun(s,run('bob','supra',1500,tr('2027-04')),T(2027,4,29),R).beats,'bob beats the champion');
let st=S.status(s,'bob',T(2027,5,1,1),R);
ok(st.lastResult.type==='gold'&&st.lastResult.car==='mclaren_x'&&st.lastResult.winner==='bob','gold McLaren (override) goes to bob');
ok(/14 days/.test(st.lastResult.warning)&&/safe keeping/.test(st.lastResult.warning),'award carries the explicit warning');
ok(st.mine.golden[0]==='mclaren_x'&&st.notices[0].type==='open_by'&&st.notices[0].daysLeft===14&&!st.notices[0].urgent,'notice: 14 days left, not urgent');
st=S.status(s,'bob',T(2027,5,12),R); ok(st.notices[0].urgent&&st.notices[0].daysLeft<=3,'urgent within warnDays');
// --- styles drip: one per month, signature at the end
ok(JSON.stringify(S.status(s,'bob',T(2027,5,2),R).mine.styles.mclaren_x)===JSON.stringify(['s1']),'month 0: first style');
st=S.status(s,'bob',T(2027,5,16),R); ok(st.mine.vault[0]==='mclaren_x'&&!st.mine.golden.length&&st.notices[0].type==='vaulted','not opened in 14d -> vaulted, out of garage');
ok(st.mine.styles.mclaren_x.includes('s1'),'vaulted owner keeps earned styles');
ok(S.claimKey(s,'mclaren_x','bob','warehouse',T(2027,5,17),R).reason==='you need that golden in your garage','cannot claim key while vaulted');
// --- owner opens -> back in garage
const oc=S.openChallenge(s,'mclaren_x','bob',T(2027,5,20),R); ok(oc.ok,'vaulted owner can open the competition');
st=S.status(s,'bob',T(2027,5,20,1),R); ok(st.mine.golden[0]==='mclaren_x'&&!st.mine.vault.length&&!st.notices.length,'back in garage, no more nags');
// --- key easter egg
ok(S.claimKey(s,'mclaren_x','ann','warehouse',T(2027,5,21),R).reason==='you need that golden in your garage','non-owner cannot claim key');
ok(S.claimKey(s,'mclaren_x','bob','carpark',T(2027,5,21),R).reason==='wrong map','wrong map');
const k=S.claimKey(s,'mclaren_x','bob','warehouse',T(2027,5,21),R);
ok(k.ok&&k.from==='Hunter'&&/glad you found the key/i.test(k.message)&&k.grant==='drivers','key claimed: DM + grant');
ok(S.claimKey(s,'mclaren_x','bob','warehouse',T(2027,5,22),R).reason==='already claimed','one claim per player per car');
st=S.status(s,'bob',T(2027,5,22),R);
ok(st.mine.styles.mclaren_x.includes('k1')&&st.mine.styles.mclaren_x.includes('k2'),'key styles added');
ok(st.inbox.length===1&&st.inbox[0].from==='Hunter'&&!st.inbox[0].read&&st.mine.access.includes('drivers'),'DM in inbox + access granted');
S.readInbox(s,'bob'); ok(S.status(s,'bob',T(2027,5,22),R).inbox[0].read,'inbox read');
// --- second competition resolves: challenger takes the golden and gets the warning + their own clock
S.submitRun(s,run('cy','civic',1e6,oc.track,{},{challenge:'mclaren_x'}),T(2027,5,21,5),R);
st=S.status(s,'cy',T(2027,5,24),R);
ok(s.golden.mclaren_x.owner==='cy'&&st.mine.golden[0]==='mclaren_x','cy takes the golden');
ok(st.inbox.some(m=>m.from==='Drift Lab'&&/safe keeping/.test(m.text)),'new owner is DM-warned about the clock');
ok(st.notices[0].type==='open_by'&&st.notices[0].daysLeft>=13,'new owner has their own 14-day clock');
ok(S.status(s,'bob',T(2027,5,24),R).mine.styles.mclaren_x.includes('k1'),'old owner keeps the styles they earned');
// --- finishing the pass gives the signature style (to cy, counted from their own start)
st=S.status(s,'cy',T(2027,9,2),R);
ok(st.mine.styles.mclaren_x.slice(-1)[0]==='sig_mclaren'&&st.mine.styles.mclaren_x.includes('s3'),'signature style after the pass');
// --- showcase: creator can open a cup early
const s2=S.newState(); S.admin(s2,{action:'openCup'},T(2027,2,10),R);
S.submitRun(s2,run('ann','civic',1000,tr('2027-02')),T(2027,2,12),R);
ok(S.status(s2,'x',T(2027,2,26),R).window.open,'early/showcase cup freezes a champion');
S.status(s2,'x',T(2027,3,2),R); ok(s2.months['2027-02'].result.type==='gold'&&s2.golden.civic.owner==='ann','showcase cup awards gold during lockout');
console.log(`${pass} passed, ${fail} failed`); process.exit(fail?1:0);
