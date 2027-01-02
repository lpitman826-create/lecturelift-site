/* Pattern rules for text that changes: numbers, names, dates. Each rule is [pattern, function(m, L)].
   L.t(text) gives the Welsh for a piece of text (looking it up, then trying these rules), or null.
   Return null to leave the text alone. Numbers stay as figures; the noun after a figure is singular,
   as Welsh does after numbers, and takes the mutation that dau/dwy would give it when the number is 2. */
var DAY={Monday:'Dydd Llun',Tuesday:'Dydd Mawrth',Wednesday:'Dydd Mercher',Thursday:'Dydd Iau',Friday:'Dydd Gwener',Saturday:'Dydd Sadwrn',Sunday:'Dydd Sul'};
var DY={Mon:'Llun',Tue:'Maw',Wed:'Mer',Thu:'Iau',Fri:'Gwe',Sat:'Sad',Sun:'Sul'};
var DW={Mon:'Llun',Tue:'Mawrth',Wed:'Mercher',Thu:'Iau',Fri:'Gwener',Sat:'Sadwrn',Sun:'Sul'};
var DWS={Mon:'Lun',Tue:'Fawrth',Wed:'Fercher',Thu:'Iau',Fri:'Wener',Sat:'Sadwrn',Sun:'Sul'}; /* after "nos" */
var F2S={Monday:'Mon',Tuesday:'Tue',Wednesday:'Wed',Thursday:'Thu',Friday:'Fri',Saturday:'Sat',Sunday:'Sun'};
var MON={January:'Ionawr',February:'Chwefror',March:'Mawrth',April:'Ebrill',May:'Mai',June:'Mehefin',July:'Gorffennaf',August:'Awst',September:'Medi',October:'Hydref',November:'Tachwedd',December:'Rhagfyr'};
var MO={Jan:'Ion',Feb:'Chwef',Mar:'Maw',Apr:'Ebr',May:'Mai',Jun:'Meh',Jul:'Gorff',Aug:'Awst',Sep:'Medi',Sept:'Medi',Oct:'Hyd',Nov:'Tach',Dec:'Rhag'};
var D3='(Mon|Tue|Wed|Thu|Fri|Sat|Sun)', DF='(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)';
var M3='(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)', MF='(January|February|March|April|May|June|July|August|September|October|November|December)';
var TM='(\\d{1,2}:\\d{2})', PR='(£\\d+(?:\\.\\d{2})?)';
var BLK={morning:1,lunchtime:1,afternoon:1,evening:1};
function re(s){ return new RegExp('^'+s+'$'); }
/* Welsh for a piece, keeping text without letters (times, prices) as it is. null if there is no Welsh. */
function T(L,s){ return /[A-Za-z]/.test(s)?L.t(s):s; }
/* Same, but keeps the English when there is no Welsh (names typed by people, for example). */
function K(L,s){ var w=T(L,s); return w==null?s:w; }
function lc1(s){ return s.charAt(0).toLowerCase()+s.slice(1); }
function uc1(s){ return s.charAt(0).toUpperCase()+s.slice(1); }
function n2(n,one,two){ n=+n; return n+' '+(n===2&&two?two:one); }
function mins(n){ return n2(n,'munud','funud'); }
function dur(h,m){ var p=[]; if(h) p.push(h+' awr'); if(m) p.push(mins(m)); return p.join(' '); }
function hrs(n){ return n+' awr'; }
/* "and" before a number: "ac" when the number is said with a vowel first (un, wyth, un ar ddeg, wyth deg...) */
function ac(n){ return (/^(1|8|11|8\d)$/.test(String(n))?'ac ':'a ')+n; }
/* "45 min", "1h", "1h 30 min" in a sentence: written out in full */
function fdur(s){ var m=/^(?:(\d+)h)? ?(?:(\d+) min)?$/.exec(s); return m&&(m[1]||m[2])?dur(m[1],m[2]):null; }
function plr(n){ return n+' chwaraewr'; }
function plans(n){ n=+n; return n+' '+(n===2?'gynllun':(n===3||n===6)?'chynllun':'cynllun'); }
function events(n){ return n2(n,'digwyddiad','ddigwyddiad'); }
function runs(n){ return n2(n,'rhediad','rediad'); }
function days(n){ return n2(n,'diwrnod','ddiwrnod'); }
/* "Mon morning" -> "bore Llun", "Wed evening" -> "nos Fercher" */
function dayBlock(d,b){
  b=b.toLowerCase();
  if(b==='morning') return 'bore '+DW[d];
  if(b==='lunchtime') return 'amser cinio dydd '+DW[d];
  if(b==='afternoon') return 'prynhawn '+DW[d];
  if(b==='evening') return 'nos '+DWS[d];
  return null;
}
function list(L,s){
  var p=s.split(', '), o=[];
  for(var i=0;i<p.length;i++){ var w=T(L,p[i]); if(w==null) return null; o.push(w); }
  return o.join(', ');
}
var R=[];
function add(p,f){ R.push([typeof p==='string'?re(p):p,f]); }

/* ---------- times, durations, dates ---------- */
add('(\\d+) mins?', function(m){ return mins(m[1]); });
add('(\\d+)s', function(m){ return m[1]+' eil'; });
add('\\+(\\d+)s', function(m){ return '+'+m[1]+' eil'; });
add('(\\d+)h(?: (\\d+) min)?', function(m){ return dur(m[1],m[2]); });
add('(\\d+) seconds?', function(m){ return m[1]+' eiliad'; });
add('(\\d+) hours?', function(m){ return hrs(m[1]); });
add('Free Plus ends on (\\d{1,2}) '+MF+'\\.', function(m){ return 'Mae Plus am ddim yn dod i ben ar '+m[1]+' '+MON[m[2]]+'.'; });
add('Your gift is added\\. You have Plus until (\\d{1,2}) '+MF+' (\\d{4})\\.', function(m){ return 'Mae eich anrheg wedi’i hychwanegu. Mae gennych chi Plus tan '+m[1]+' '+MON[m[2]]+' '+m[3]+'.'; });
add('(\\d{1,2}) '+MF+' (\\d{4})', function(m){ return m[1]+' '+MON[m[2]]+' '+m[3]; });
add('(\\d{1,2}) '+M3, function(m){ return m[1]+' '+MO[m[2]]; });
add(D3+' (\\d{1,2}) '+M3, function(m){ return DY[m[1]]+' '+m[2]+' '+MO[m[3]]; });
add(D3+' (\\d{1,2}) '+M3+' v (.+)', function(m){ return DY[m[1]]+' '+m[2]+' '+MO[m[3]]+' v '+m[4]; });
add(DF+',? (\\d{1,2}) '+MF, function(m){ return DAY[m[1]]+' '+m[2]+' '+MON[m[3]]; });
add(DF+', '+MF+' (\\d{1,2})', function(m){ return DAY[m[1]]+' '+m[3]+' '+MON[m[2]]; });
add('Today, '+DF, function(m){ return 'Heddiw, '+lc1(DAY[m[1]]); });

/* ---------- planner slots and session lines ---------- */
add('(.+), (\\d+) min', function(m,L){ var a=T(L,m[1]); return a==null?null:a+', '+mins(m[2]); });
add(D3+' '+TM+' \\((\\d+) min\\)', function(m){ return DY[m[1]]+' '+m[2]+' ('+mins(m[3])+')'; });
add(D3+' '+TM+': (.+)', function(m,L){ var a=T(L,m[3]); return a==null?null:DY[m[1]]+' '+m[2]+': '+a; });
add(DF+' '+TM+': (.+)', function(m,L){ var a=T(L,m[3]); return a==null?null:DAY[m[1]]+' '+m[2]+': '+a; });
add('\\{(\\d+)\\}'+D3+' '+TM+'\\{/(\\d+)\\} (.+)', function(m,L){ var a=T(L,m[5]); return a==null?null:'{'+m[1]+'}'+DY[m[2]]+' '+m[3]+'{/'+m[4]+'} '+a; });
add(TM+' (Gym|Run)', function(m,L){ return m[1]+'  '+L.t(m[2]); });
add('(.+) \\(done\\)', function(m,L){ var a=T(L,m[1]); return a==null?null:a+' (wedi gorffen)'; });
add('(.+) ✓', function(m,L){ var a=T(L,m[1]); return a==null?null:a+' ✓'; });
add(D3+'( \\(today\\))?: (?:(\\d+) sessions?|rest day)', function(m){ return DY[m[1]]+(m[2]?' (heddiw)':'')+': '+(m[3]?m[3]+' sesiwn':'diwrnod gorffwys'); });
add('(.+) \\(today\\)', function(m,L){ return K(L,m[1])+' (heddiw)'; });
add('(Mark done|Done): '+TM+' (.+)', function(m,L){ var a=T(L,m[3]); return a==null?null:(m[1]==='Done'?'Wedi gorffen':'Marcio’n gyflawn')+': '+m[2]+' '+a; });
add('Move (.+) to another free time', function(m,L){ var a=T(L,m[1]); return a==null?null:'Symud '+a+' i amser rhydd arall'; });
add('Nothing planned for '+D3+'\\. It is a free day\\.', function(m){ return 'Does dim byd wedi’i gynllunio ar gyfer dydd '+DW[m[1]]+'. Mae’n ddiwrnod rhydd.'; });
add(D3+': no training planned \\((.+)\\)\\.', function(m,L){ return DY[m[1]]+': dim hyfforddiant wedi’i gynllunio ('+K(L,m[2])+').'; });
function takeOut(w){ return 'Tynnwch '+(w==='a lecture or'?'ddarlith':'rai oriau gwaith')+' neu ymrwymiad i wneud lle.'; }
add(D3+': no room for a gym session\\. Remove (a lecture or|some work hours or a) commitment to make room\\.', function(m){ return DY[m[1]]+': does dim lle i sesiwn gampfa. '+takeOut(m[2]); });
add(D3+': no room for a run\\. Remove (a lecture or|some work hours or a) commitment to make room\\.', function(m){ return DY[m[1]]+': does dim lle i redeg. '+takeOut(m[2]); });
add('Next session: '+D3+' '+TM+', (.+)\\.', function(m,L){ var a=T(L,m[3]); return a==null?null:'Sesiwn nesaf: '+DY[m[1]]+' '+m[2]+', '+a+'.'; });
add('(Rest day today\\.|Done for today\\. Nice work\\.) Next up: '+DF+' '+TM+', (.+)\\.', function(m,L){
  var a=T(L,m[4]); if(a==null) return null;
  return (m[1].charAt(0)==='R'?'Diwrnod gorffwys heddiw.':'Wedi gorffen am heddiw. Gwaith da.')+' Nesaf: '+DAY[m[2]]+' '+m[3]+', '+a+'.';
});
/* the Today page: "Gym at 12:00, then training at 18:00." and the lines down the day (v141) */
var DO={gym:'campfa','a run':'rhediad',run:'rhediad',training:'hyfforddiant',match:'gêm','a match':'gêm'};
add('((?:Gym|Run|Training|Match) at '+TM+'(?:, then (?:gym|a run|training|a match) at '+TM+')*)\\.', function(m){
  return uc1(m[1].split(', then ').map(function(p){ var x=p.split(' at '); return DO[lc1(x[0])]+' am '+x[1]; }).join(', yna '))+'.';
});
add('(\\d+) minutes(?:, (\\d+) moves?)?', function(m){ return mins(m[1])+(m[2]?', '+m[2]+' symudiad':''); });
add('(\\d+) moves?', function(m){ return m[1]+' symudiad'; });
add('(Lectures?|Work|Free|Busy) until '+TM, function(m){ return ({Lecture:'Darlith',Lectures:'Darlithoedd',Work:'Gwaith',Free:'Yn rhydd',Busy:'Yn brysur'})[m[1]]+' tan '+m[2]; });
add('(\\d+) going so far', function(m){ return m[1]+' yn dod hyd yma'; });
add('\\{(\\d+)\\}'+D3+' (\\d{1,2}) '+M3+'\\{/\\1\\}, '+TM, function(m){ return '{'+m[1]+'}'+DY[m[2]]+' '+m[3]+' '+MO[m[4]]+'{/'+m[1]+'}, '+m[5]; });
add('Your first session is (today|'+DF.slice(1,-1)+') at '+TM+': (.+)\\.', function(m,L){
  var a=T(L,m[3]); if(a==null) return null;
  return 'Mae eich sesiwn gyntaf '+(m[1]==='today'?'heddiw':'ddydd '+DW[F2S[m[1]]])+' am '+m[2]+': '+a+'.';
});

/* ---------- summaries and counts ---------- */
add('(This week|'+DF.slice(1,-1)+'): (\\d+) gym sessions?, (\\d+) runs?(?: \\(about (.+?) of training\\))?, (?:(\\d+) hours? of (?:lectures|work)|(no )?(lectures|work)(?: on (\\d) days?)?)(?:, (\\d+) hours? of other commitments)?(?:, (\\d+) hours? of match time)?, and (about )?(\\d+) hours? of free time\\.', function(m,L){
  var t=(m[1]==='This week'?'Yr wythnos hon':DAY[m[1]])+': '+m[2]+' sesiwn gampfa, '+runs(m[3]);
  if(m[4]){ var d=fdur(m[4]); t+=' (tua '+(d==null?m[4]:d)+' o hyfforddi)'; }
  t+=', '+(m[5]?hrs(m[5])+(/ of work\b/.test(m[0])?' o waith':' o ddarlithoedd')
    :m[6]?(m[7]==='work'?'dim gwaith':'dim darlithoedd'):(m[7]==='work'?'gwaith':'darlithoedd')+(m[8]?' ar '+days(m[8]):''));      // v151: their days, when the hours would be our guess
  if(m[9]) t+=', '+hrs(m[9])+' o ymrwymiadau eraill';
  if(m[10]) t+=', '+hrs(m[10])+' o amser gêm';
  return t+', '+(m[11]?'a thua '+m[12]:ac(m[12]))+' awr o amser rhydd.';
});
add('You and your mate are both free for (\\d+) hours? this week\\.', function(m){ return 'Rydych chi a’ch ffrind yn rhydd ar yr un pryd am '+hrs(m[1])+' yr wythnos hon.'; });
add('About (?:(\\d+)h)? ?(?:(\\d+) min)? of training in total\\.', function(m){ return 'Tua '+dur(m[1],m[2])+' o hyfforddi i gyd.'; });
add('(\\d+) of (\\d+)', function(m){ return m[1]+' o '+m[2]; });
add('(\\d+) of (\\d+) done this week', function(m){ return m[1]+' o '+m[2]+' wedi’u gwneud yr wythnos hon'; });
add('(\\d+) of (\\d+) sessions done this week(\\.?)', function(m){ return m[1]+' o '+m[2]+' sesiwn wedi’u gwneud yr wythnos hon'+m[3]; });
add('(\\d+) of (\\d+) done(\\. All done, nice work\\.)?', function(m){ return m[1]+' o '+m[2]+' wedi’u gwneud'+(m[3]?'. Y cyfan wedi’i wneud, gwaith da.':''); });
add('(\\d+) of (\\d+) (sessions?|weeks|hours)', function(m){ return m[1]+' o '+m[2]+' '+({session:'sesiwn',sessions:'sesiwn',weeks:'wythnos',hours:'awr'})[m[3]]; });
add('(\\d+) of (\\d+) characters', function(m){ return m[1]+' o '+m[2]+' nod'; });
add('(\\d+) sessions?', function(m){ return m[1]+' sesiwn'; });
add('(\\d+)-week streak', function(m){ return m[1]+' wythnos yn olynol'; });
add('(\\d+)-week streak\\. Keep it going\\.', function(m){ return m[1]+' wythnos yn olynol. Daliwch ati.'; });
add('(\\d+) sessions? to go this week\\.', function(m){ return m[1]+' sesiwn ar ôl yr wythnos hon.'; });
add('(\\d+) days? a week, (\\d+) min', function(m){ return days(m[1])+' yr wythnos, '+mins(m[2]); });
add('Last week: (\\d+) of (\\d+) sessions done\\. Fresh week started\\.', function(m){ return 'Yr wythnos ddiwethaf: '+m[1]+' o '+m[2]+' sesiwn wedi’u gwneud. Mae wythnos newydd wedi dechrau.'; });
add('(\\d+) earlier sessions? this week (?:is|are) not ticked\\. If you did (?:it|them), tick (?:it|them)\\. If not, don’t double up: just do your next session\\. One missed day doesn’t undo your week\\.', function(m){
  var one=+m[1]===1;
  return 'Dydy '+m[1]+' sesiwn gynharach yr wythnos hon ddim wedi’'+(one?'i thicio':'u ticio')+'. Os gwnaethoch chi '+(one?'hi, ticiwch hi':'nhw, ticiwch nhw')+'. Os na, peidiwch â dyblu: gwnewch eich sesiwn nesaf. Dydy un diwrnod wedi’i golli ddim yn dadwneud eich wythnos.';
});
add('New milestones?: (.+)\\. Nice work\\.', function(m,L){ var a=list(L,m[1]); if(a==null) return null; return (m[1].indexOf(', ')>-1?'Cerrig milltir newydd: ':'Carreg filltir newydd: ')+a+'. Gwaith da.'; });
add('Rest timer started for (\\d+) seconds\\.', function(m){ return 'Mae’r amserydd gorffwys wedi dechrau am '+m[1]+' eiliad.'; });
/* weights people type stay as typed: "Last: 60 kg · 7 Dec · Best: 65 kg · New best!" */
add('Last: (.+?) · (\\d{1,2}) '+M3+'(?: · Best: (.+?))?(?: · Try (.+?) kg)?( · New best!)?', function(m,L){ return 'Diwethaf: '+K(L,m[1])+' · '+m[2]+' '+MO[m[3]]+(m[4]?' · Gorau: '+K(L,m[4]):'')+(m[5]?' · Rhowch gynnig ar '+m[5]+' kg':'')+(m[6]?' · Gorau newydd!':''); });
add('Session time (\\d+:\\d{2})', function(m){ return 'Amser y sesiwn '+m[1]; });
add('Session complete: (\\d+) min(?:, (\\d+) sets?)?(?:, (\\d+) new bests?)?', function(m){ return 'Sesiwn wedi’i chwblhau: '+mins(m[1])+(m[2]?', '+m[2]+' set':'')+(m[3]?', '+m[3]+' gorau newydd':''); });
add('Best: (.+?)( · New best!)?', function(m,L){ return 'Gorau: '+K(L,m[1])+(m[2]?' · Gorau newydd!':''); });
add('([\\d.,]+) kg', function(m){ return m[1]+' kg'; });
add('New badge: (.+)!', function(m,L){ var a=m[1].split(', ').map(function(x){ return K(L,x); }); return (a.length>1?'Bathodynnau newydd: ':'Bathodyn newydd: ')+a.join(', ')+'!'; });
add('You did (\\d+) of (\\d+) sessions', function(m){ return 'Gwnaethoch '+m[1]+' o '+m[2]+' sesiwn'; });
add('([\\d.,]+) kg · (Up|Hold|Down)', function(m){ return m[1]+' kg · '+({Up:'I fyny',Hold:'Dal',Down:'I lawr'})[m[2]]; });
add('New weight for (.+)', function(m,L){ return 'Pwysau newydd ar gyfer '+K(L,m[1]); });

/* ---------- exercise library ---------- */
add('Showing (\\d+) of (\\d+) exercises', function(m){ return 'Yn dangos '+m[1]+' o '+m[2]+' ymarfer'; });
add('Showing 12 of (\\d+)\\. See the rest in the library\\.', function(m){ return 'Yn dangos 12 o '+m[1]+'. Gweld y gweddill yn y llyfrgell.'; });
add('Show all (\\d+) .+', function(m){ return 'Dangos y cyfan ('+m[1]+')'; });
add('Remove (.+) from my moves', function(m,L){ var a=T(L,m[1]); return a==null?null:'Tynnu '+a+' o fy symudiadau'; });
add('Save (.+) to my moves', function(m,L){ var a=T(L,m[1]); return a==null?null:'Cadw '+a+' yn fy symudiadau'; });
add('Weight lifted for (.+)', function(m,L){ return 'Pwysau a godwyd ar gyfer '+K(L,m[1]); });
add('(\\d+) core moves are included\\. The other (\\d+) are locked and come with Plus\\.', function(m){ return 'Mae '+m[1]+' symudiad craidd wedi’u cynnwys. Mae’r '+m[2]+' arall wedi’u cloi ac yn dod gyda Plus.'; });
add('\\{(\\d+)\\}Free plan view\\.\\{/\\1\\} (\\d+) core moves are included\\. The other (\\d+) are locked and come with Plus\\.', function(m){ return '{'+m[1]+'}Golwg y cynllun am ddim.{/'+m[1]+'} Mae '+m[2]+' symudiad craidd wedi’u cynnwys. Mae’r '+m[3]+' arall wedi’u cloi ac yn dod gyda Plus.'; });
add('\\{(\\d+)\\}Free plan\\.\\{/\\1\\} (\\d+) core moves are included\\. The other (\\d+) come with \\{(\\d+)\\}Plus\\{/\\4\\}\\.', function(m){ return '{'+m[1]+'}Cynllun am ddim.{/'+m[1]+'} Mae '+m[2]+' symudiad craidd wedi’u cynnwys. Mae’r '+m[3]+' arall yn dod gyda {'+m[4]+'}Plus{/'+m[4]+'}.'; });
add('\\{(\\d+)\\}Plus preview\\.\\{/\\1\\} All (\\d+) moves are unlocked right now\\. The Free plan includes (\\d+), and the (\\d+) marked Plus, including every sport-specific move, are part of Plus\\.', function(m){ return '{'+m[1]+'}Rhagolwg Plus.{/'+m[1]+'} Mae pob un o’r '+m[2]+' symudiad wedi’u datgloi ar hyn o bryd. Mae’r cynllun am ddim yn cynnwys '+m[3]+', ac mae’r '+m[4]+' sydd wedi’u marcio’n Plus, gan gynnwys pob symudiad ar gyfer campau penodol, yn rhan o Plus.'; });
add('All (\\d+) moves are unlocked right now\\. The Free plan includes (\\d+), and the (\\d+) marked Plus, including every sport-specific move, are part of Plus\\.', function(m){ return 'Mae pob un o’r '+m[1]+' symudiad wedi’u datgloi ar hyn o bryd. Mae’r cynllun am ddim yn cynnwys '+m[2]+', ac mae’r '+m[3]+' sydd wedi’u marcio’n Plus, gan gynnwys pob symudiad ar gyfer campau penodol, yn rhan o Plus.'; });
add('\\{(\\d+)\\}Plus\\.\\{/\\1\\} All (\\d+) moves are unlocked with your plan\\.', function(m){ return '{'+m[1]+'}Plus.{/'+m[1]+'} Mae pob un o’r '+m[2]+' symudiad wedi’u datgloi gyda’ch cynllun.'; });
add('\\{(\\d+)\\}Swap for:\\{/\\1\\} (.+)', function(m,L){ var a=T(L,m[2]); return a==null?null:'{'+m[1]+'}Dewis arall:{/'+m[1]+'} '+a; });
add('Search the exercise library for “(.+)”\\{(\\d+)\\}Library\\{/\\2\\}', function(m){ return 'Chwilio’r llyfrgell ymarferion am “'+m[1]+'”{'+m[2]+'}Llyfrgell{/'+m[2]+'}'; });

/* A move with a different number of sets (long sessions add a set): borrow the Welsh of the same move with another set count. */
var setBusy=false;
add('([^:]+): (\\d+) × (.+)', function(m,L){ if(setBusy) return null; setBusy=true; try{ for(var n=2;n<=5;n++){ if(n===+m[2]) continue; var w=L.t(m[1]+': '+n+' × '+m[3]); if(w) return w.replace(n+' ×',m[2]+' ×'); } }finally{ setBusy=false; } return null; });
/* ---------- prices ---------- */
add('Save '+PR+' a month \\((\\d+)% less\\)', function(m){ return 'Arbed '+m[1]+' y mis ('+m[2]+'% yn llai)'; });
add(PR+' a month \\('+PR+' a year\\)', function(m){ return m[1]+' y mis ('+m[2]+' y flwyddyn)'; });
add('You pay '+PR, function(m){ return 'Rydych chi’n talu '+m[1]; });
add('About (\\d+)p a player a month', function(m){ return 'Tua '+m[1]+'c y chwaraewr y mis'; });
add('Up to (\\d+) players, the standard Club plan covers you for '+PR+' a month\\. Club\\+ adds (\\d+)p for each player after that\\.', function(m){ return 'Hyd at '+plr(m[1])+', mae’r cynllun clwb safonol yn eich cynnwys am '+m[2]+' y mis. Mae Clwb+ yn ychwanegu '+m[3]+'c am bob chwaraewr ar ôl hynny.'; });
add('Club\\+ for (\\d+) players \\('+PR+' \\+ (\\d+) × (\\d+)p\\)', function(m){ return 'Clwb+ ar gyfer '+plr(m[1])+' ('+m[2]+' + '+m[3]+' × '+m[4]+'c)'; });
add('Compared with (\\d+) standard Club plans \\('+PR+'\\)', function(m){ return 'O’i gymharu â chost '+plans(m[1])+' clwb safonol ('+m[2]+')'; });
add('Compared with everyone on Plus monthly \\('+PR+'\\)', function(m){ return 'O’i gymharu â phawb ar Plus misol ('+m[1]+')'; });
add('Compared with everyone on Plus yearly \\('+PR+' a month\\)', function(m){ return 'O’i gymharu â phawb ar Plus blynyddol ('+m[1]+' y mis)'; });
add(PR+' a month, founding member price \\(usually '+PR+'\\)', function(m){ return m[1]+' y mis, pris aelod sefydlu ('+m[2]+' fel arfer)'; });
add(PR+' a year, founding member price \\(usually '+PR+'\\)', function(m){ return m[1]+' y flwyddyn, pris aelod sefydlu ('+m[2]+' fel arfer)'; });
add('Founding member price: Plus from '+PR+' a month\\.', function(m){ return 'Pris aelod sefydlu: Plus o '+m[1]+' y mis.'; });
add('Plus is £2.99 a month or £19.99 a year\\. You can cancel any time\\. Founding members pay '+PR+' a month and keep that price while they stay subscribed\\.', function(m,L){ return L.t('Plus is £2.99 a month or £19.99 a year. You can cancel any time.')+' Mae aelodau sefydlu yn talu '+m[1]+' y mis ac yn cadw’r pris hwnnw tra byddan nhw’n tanysgrifio.'; });
add('This feature is part of Plus', function(){ return 'Mae’r nodwedd hon yn rhan o Plus'; });
add('(.+) is part of Plus', function(m,L){ var a=T(L,m[1]); return a==null?null:a+': rhan o Plus'; });
add('Plus, (monthly|yearly)', function(m){ return 'Plus, '+(m[1]==='monthly'?'yn fisol':'yn flynyddol'); });
/* plans that renew: the payment page, the cancel page and the countdown for free Plus (v140) */
add(PR+' today, then '+PR+' every (month|year) until you cancel\\.( That is about '+PR+' a month\\.)?', function(m){ return m[1]+' heddiw, yna '+m[2]+(m[3]==='month'?' bob mis':' bob blwyddyn')+' nes i chi ganslo.'+(m[4]?' Mae hynny tua '+m[5]+' y mis.':''); });
add(PR+', for one (month|year)\\. You can stop after that\\.', function(m){ return m[1]+', am un '+(m[2]==='month'?'mis':'flwyddyn')+'. Gallwch chi stopio ar ôl hynny.'; });
add('You have (monthly Plus|yearly Plus|the Club plan)\\. It is paid up to (\\d{1,2}) '+MF+' (\\d{4})\\.', function(m){ return 'Mae gennych '+({'monthly Plus':'chi Plus misol','yearly Plus':'chi Plus blynyddol','the Club plan':'chi’r cynllun Clwb'})[m[1]]+'. Rydych chi wedi talu tan '+m[2]+' '+MON[m[3]]+' '+m[4]+'.'; });
add('You have a term pass\\. It ends by itself on (\\d{1,2}) '+MF+' (\\d{4}), so there is nothing to cancel\\.', function(m){ return 'Mae gennych chi docyn tymor. Mae’n dod i ben ar ei ben ei hun ar '+m[1]+' '+MON[m[2]]+' '+m[3]+', felly does dim byd i’w ganslo.'; });
add('Your free Plus ends in (\\d+) days?\\. (?:(12 more weeks is )|Keep it from )'+PR+'( a month)?\\.', function(m){ return 'Mae eich Plus am ddim yn dod i ben ymhen '+days(m[1])+'. '+(m[2]?'Mae 12 wythnos arall yn '+m[3]+'.':'Cadwch ef o '+m[3]+' y mis.'); });

/* ---------- planner extras: programmes, saved weeks, import, invites ---------- */
add('(?:Gym: (.+?) \\((\\d+) sessions in rotation\\))?(?:\\. )?(?:Runs: (.+?) \\((\\d+) sessions in rotation\\))?\\. Open the planner and tap "See the session" under each item\\.', function(m,L){
  var p=[];
  if(m[1]){ var g=T(L,m[1]); if(g==null) return null; p.push('Campfa: '+g+' ('+m[2]+' sesiwn yn eu tro)'); }
  if(m[3]){ var r=T(L,m[3]); if(r==null) return null; p.push('Rhediadau: '+r+' ('+m[4]+' sesiwn yn eu tro)'); }
  if(!p.length) return null;
  return p.join('. ')+'. Agorwch y cynllunydd a thapiwch “Gweld y sesiwn” o dan bob eitem.';
});
add('(Updated|Saved|Deleted|Loaded) "(.+)"\\.( Open the planner to see it\\.)?', function(m){
  return ({Updated:'Wedi diweddaru',Saved:'Wedi cadw',Deleted:'Wedi dileu',Loaded:'Wedi llwytho'})[m[1]]+' “'+m[2]+'”.'+(m[3]?' Agorwch y cynllunydd i’w gweld.':'');
});
add('(\\d+) lectures? added, from the week of (\\d{1,2}) '+M3+'\\.', function(m){ return 'Ychwanegwyd '+m[1]+' darlith, o’r wythnos sy’n dechrau '+m[2]+' '+MO[m[3]]+'.'; });
add('Your timetable is linked\\. Last checked on (\\d{1,2}) '+M3+'\\.', function(m){ return 'Mae eich amserlen wedi’i chysylltu. Gwiriwyd ddiwethaf ar '+m[1]+' '+MO[m[2]]+'.'; });
add('Your link didn’t open on (\\d{1,2}) '+M3+'\\. Your lectures are as you left them\\.', function(m){ return 'Wnaeth eich dolen ddim agor ar '+m[1]+' '+MO[m[2]]+'. Mae eich darlithoedd fel y gadawsoch chi nhw.'; });
add('A friend invited you \\(code ([A-Z0-9]+)\\)\\. You both get a free month of Plus\\.', function(m){ return 'Cawsoch chi wahoddiad gan ffrind (cod '+m[1]+'). Bydd y ddau ohonoch chi’n cael mis o Plus am ddim.'; });
add('(Hi|Good morning|Good afternoon|Good evening), ([^.!?]{1,40})', function(m){ return ({'Hi':'Helo','Good morning':'Bore da','Good afternoon':'Prynhawn da','Good evening':'Noswaith dda'})[m[1]]+', '+m[2]; });
add('Welcome back, (.+)\\. Picking up where you left off\\.', function(m){ return 'Croeso’n ôl, '+m[1]+'. Rydyn ni’n parhau o’r man lle gadawoch chi.'; });
add('Tip: (.+)', function(m,L){ var a=T(L,m[1]); return a==null?null:'Awgrym: '+a; });
add('LectureLift: (.+)', function(m,L){ var a=T(L,m[1]); return a==null?null:'LectureLift: '+a; });

/* ---------- club mode ---------- */
add('Only (.+) \\((\\d+)\\)', function(m,L){ var a=T(L,m[1]); return a==null?null:'Dim ond '+lc1(a)+' ('+m[2]+')'; });
add('Whole squad \\((\\d+)\\)', function(m){ return 'Y garfan gyfan ('+m[1]+')'; });
add('(.+) \\(coach\\)', function(m,L){ return (m[1]==='Your club'?K(L,m[1]):m[1])+' (hyfforddwr)'; });  /* a club name stays as typed */
add('(.+) \\(player preview\\)', function(m,L){ return (m[1]==='Your club'?K(L,m[1]):m[1])+' (rhagolwg chwaraewr)'; });
add('Selected (\\d+) (.+)\\.', function(m,L){ var a=T(L,uc1(m[2])); return a==null?null:'Wedi dewis '+lc1(a)+' ('+m[1]+').'; });
add('No players are in (.+) yet\\.', function(m,L){ var a=T(L,m[1]); return a==null?null:'Does dim chwaraewyr yn y grŵp “'+a+'” eto.'; });
add('(\\d+) players? selected\\.', function(m){ return +m[1]===1?'1 chwaraewr wedi’i ddewis.':plr(m[1])+' wedi’u dewis.'; });
add('Removed all sessions for (\\d+) players?\\.', function(m){ return 'Wedi tynnu pob sesiwn ar gyfer '+plr(m[1])+'.'; });
add('(.+) is busy at (\\d+) times?\\. Busy times entered for (\\d+) of (\\d+) players? so far\\.', function(m){ return 'Mae '+m[1]+' yn brysur ar '+m[2]+' adeg. Amseroedd prysur wedi’u rhoi ar gyfer '+m[3]+' o '+plr(m[4])+' hyd yma.'; });
add(DF+' (morning|lunchtime|afternoon|evening), (free|busy)', function(m){ return uc1(dayBlock(F2S[m[1]],m[2]))+', yn '+(m[3]==='busy'?'brysur':'rhydd'); });
add('in for (\\d+) of (\\d+) sessions?', function(m){ return 'yn dod i '+m[1]+' o '+m[2]+' sesiwn'; });
add('Tap a time when (.+) is busy\\. Tap it again to clear it\\.', function(m){ return 'Tapiwch amser pan fydd '+m[1]+' yn brysur. Tapiwch ef eto i’w glirio.'; });
add('(.+) is busy on '+D3+' (morning|lunchtime|afternoon|evening)', function(m){ return 'Mae '+m[1]+' yn brysur '+dayBlock(m[2],m[3]); });
add('When (.+) is busy, by day and time of day', function(m){ return 'Pryd mae '+m[1]+' yn brysur, fesul diwrnod ac adeg o’r dydd'; });
add('How many of the (\\d+) people are free, by day and time of day', function(m){ return 'Faint o’r '+m[1]+' sy’n rhydd, fesul diwrnod ac adeg o’r dydd'; });
add('Busy times entered for (\\d+) of (\\d+) players?\\. Anyone without busy times shows as free\\.', function(m){ return 'Amseroedd prysur wedi’u rhoi ar gyfer '+m[1]+' o '+plr(m[2])+'. Mae unrhyw un heb amseroedd prysur yn ymddangos yn rhydd.'; });
add(D3+' (Morning|Lunchtime|Afternoon|Evening): (\\d+) of (\\d+) free\\. Pick this time', function(m){ return uc1(dayBlock(m[1],m[2]))+': '+m[3]+' o '+m[4]+' yn rhydd. Dewis yr amser hwn'; });
add('Best weekday time: '+D3+' (morning|lunchtime|afternoon|evening), with (\\d+) of (\\d+) free\\.(?: Not free: (.+)\\.| (Everyone is free)\\.)', function(m){
  return 'Yr amser gorau yn ystod yr wythnos: '+dayBlock(m[1],m[2])+', gyda '+m[3]+' o '+m[4]+' yn rhydd.'+(m[5]?' Ddim yn rhydd: '+m[5]+'.':' Mae pawb yn rhydd.');
});
add('(.+?) ?\\{(\\d+)\\}Pick this time\\{/\\2\\}', function(m,L){ return K(L,m[1])+' {'+m[2]+'}Dewis yr amser hwn{/'+m[2]+'}'; });
add('Picked '+D3+' (morning|lunchtime|afternoon|evening): (\\d+) of (\\d+) selected players are free\\. Choose a type and tap Add to selected plans\\.', function(m){
  return 'Wedi dewis '+dayBlock(m[1],m[2])+': mae '+m[3]+' o’r '+plr(m[4])+' a ddewiswyd yn rhydd. Dewiswch fath a thapiwch “Ychwanegu at y cynlluniau a ddewiswyd”.';
});
add('Picked '+D3+' (morning|lunchtime|afternoon|evening): (\\d+) of (\\d+) free, and the free players are selected\\. Choose a type and tap Add to selected plans\\.', function(m){
  return 'Wedi dewis '+dayBlock(m[1],m[2])+': mae '+m[3]+' o '+m[4]+' yn rhydd, ac mae’r chwaraewyr sy’n rhydd wedi’u dewis. Dewiswch fath a thapiwch “Ychwanegu at y cynlluniau a ddewiswyd”.';
});
add('Added a position session on '+D3+' (morning|lunchtime|afternoon|evening) for (\\d+) players?\\.(?: (\\d+) without a position group were skipped\\.)?', function(m){
  return 'Wedi ychwanegu sesiwn safle '+dayBlock(m[1],m[2])+' ar gyfer '+plr(m[3])+'.'+(m[4]?' Cafodd '+m[4]+' heb grŵp safle eu hepgor.':'');
});
add('Added to (\\d+) plans?\\.', function(m){ return 'Wedi ychwanegu at '+plans(m[1])+'.'; });
add('Added (\\d+) sessions to (\\d+) plans?\\.', function(m){ return 'Wedi ychwanegu '+m[1]+' sesiwn at '+plans(m[2])+'.'; });
add('Saved (\\d+) players?\\.(?: (\\d+) left out \\(repeats, or more than 30\\)\\.)? Your squad is kept on this device only\\.', function(m){
  return 'Wedi cadw '+plr(m[1])+'.'+(m[2]?' Cafodd '+m[2]+' eu gadael allan (enwau dwbl, neu fwy na 30).':'')+' Mae eich carfan yn cael ei chadw ar y ddyfais hon yn unig.';
});
add('Squad saved: (\\d+) players?\\.', function(m){ return 'Carfan wedi’i chadw: '+plr(m[1])+'.'; });
add('Cleared (.+)’s busy times\\.', function(m){ return 'Wedi clirio amseroedd prysur '+m[1]+'.'; });
/* sport names as the club setup stores them (lower case), and after "i" (soft mutation) */
var SPL={rugby:'rygbi',football:'pêl-droed',hockey:'hoci',netball:'pêl-rwyd',basketball:'pêl-fasged',cricket:'criced'};
var SPLi={rugby:'rygbi',football:'bêl-droed',hockey:'hoci',netball:'bêl-rwyd',basketball:'bêl-fasged',cricket:'griced'};
/* what each position group gets: "Forwards: gym, scrum strength: neck, back and legs. Backs: run, ..." */
add('(.+): (gym|run|match|other), (.+)\\.', function(m,L){
  var segs=m[0].slice(0,-1).split('. '), out=[];
  for(var i=0;i<segs.length;i++){
    var x=/^(.+?): (gym|run|match|other), (.+)$/.exec(segs[i]); if(!x) return null;
    var g=T(L,x[1]), f=T(L,uc1(x[3])); if(g==null||f==null) return null;
    out.push(g+': '+({gym:'campfa',run:'rhedeg',match:'gêm',other:'arall'})[x[2]]+', '+lc1(f));
  }
  return out.join('. ')+'.';
});
add('Position group: (.+) \\((rugby|football|hockey|netball|basketball|cricket)\\)', function(m,L){ var g=T(L,m[1]); return g==null?null:'Grŵp safle: '+g+' ('+SPL[m[2]]+')'; });
add('Sport changed to (.+)\\. Position groups are different for each sport, so set them again if you want position sessions\\.', function(m,L){ return 'Camp wedi newid i '+(SPLi[m[1]]||K(L,m[1]))+'. Mae grwpiau safle yn wahanol ar gyfer pob camp, felly gosodwch nhw eto os ydych chi eisiau sesiynau safle.'; });
add('Message from your coach: ([\\s\\S]+)', function(m){ return 'Neges gan eich hyfforddwr: '+m[1]; });
add('Posted: ([\\s\\S]+)', function(m){ return 'Wedi’i phostio: '+m[1]; });
add('Message: ([\\s\\S]+)', function(m){ return 'Neges: '+m[1]; });
add('Club sessions shown for (.+)\\.', function(m){ return 'Sesiynau clwb ar gyfer '+m[1]+'.'; });
add('(This week|Next week): (\\d+) gym, (\\d+) runs?, (\\d+) club sessions?(?:, (\\d+) match(?:es)?)?\\.(?: (\\d+) club sessions? (?:is|are) in a busy part of your day\\.)?(?: (\\d+) days? (?:has|have) more than one session\\.)?', function(m){
  var t=(m[1]==='This week'?'Yr wythnos hon':'Yr wythnos nesaf')+': '+m[2]+' sesiwn gampfa, '+runs(m[3])+', '+m[4]+' sesiwn glwb'+(m[5]?', '+m[5]+' gêm':'')+'.';
  if(m[6]) t+=' Mae '+m[6]+' sesiwn glwb mewn rhan brysur o’ch diwrnod.';
  if(m[7]) t+=' Mae gan '+days(m[7])+' fwy nag un sesiwn.';
  return t;
});
add('Match tomorrow against (.+)\\. Keep today light and rest well\\.', function(m){ return (m[1]==='a fixture'?'Gêm yfory':'Gêm yfory yn erbyn '+m[1])+'. Cadwch heddiw’n ysgafn a gorffwyswch yn dda.'; });
add('Match yesterday against (.+)\\. Easy movement only today\\.', function(m){ return (m[1]==='a fixture'?'Gêm ddoe':'Gêm ddoe yn erbyn '+m[1])+'. Dim ond symud yn ysgafn heddiw.'; });
add('Match: (.+) on '+D3+' (\\d{1,2}) '+M3+'(?: at '+TM+')?\\. Rest day '+D3+' (\\d{1,2}) '+M3+', recovery day '+D3+' (\\d{1,2}) '+M3+'\\.', function(m){
  return 'Gêm: '+(m[1]==='Fixture'?'':m[1]+', ')+DY[m[2]]+' '+m[3]+' '+MO[m[4]]+(m[5]?' am '+m[5]:'')+'. Diwrnod gorffwys: '+DY[m[6]]+' '+m[7]+' '+MO[m[8]]+'. Diwrnod adfer: '+DY[m[9]]+' '+m[10]+' '+MO[m[11]]+'.';
});
add('Match: (.+?)(?: at '+TM+')?', function(m){ return (m[1]==='a fixture'?'Gêm':'Gêm: '+m[1])+(m[2]?' am '+m[2]:''); });
/* a club session with the coach's note: "Gym - bring boots" (the note stays as typed) */
add('(Gym|Run|Match|Other) - (.+)', function(m,L){ return L.t(m[1])+' - '+K(L,m[2]); });
/* the coach's list: "Alex | Mon, Morning: Gym - bring boots" */
add('(.+) \\| '+D3+', (Morning|Lunchtime|Afternoon|Evening): (Gym|Run|Match|Other)(?: - (.+))?', function(m,L){ return m[1]+' | '+uc1(dayBlock(m[2],m[3]))+': '+L.t(m[4])+(m[5]?' - '+K(L,m[5]):''); });
/* the same line in a player's own list, without the name: "Mon, Morning: Gym - Lower body strength" */
add(D3+', (Morning|Lunchtime|Afternoon|Evening): (Gym|Run|Match|Other)(?: - (.+))?', function(m,L){ return uc1(dayBlock(m[1],m[2]))+': '+L.t(m[3])+(m[4]?' - '+K(L,m[4]):''); });
/* the player's week: day headings and tick boxes */
add(DF+'\\{(\\d+)\\}Today\\{/\\2\\}', function(m){ return DAY[m[1]]+'{'+m[2]+'}Heddiw{/'+m[2]+'}'; });
add('Done: (.+?), '+DF+' (.+)', function(m,L){
  var tag=T(L,m[1]); if(tag==null) return null;
  var b=dayBlock(F2S[m[2]],m[3]);
  return 'Wedi gorffen: '+tag+', '+(b||DAY[m[2]]+' '+K(L,m[3]));
});
add('Your coach set this for the (morning|lunchtime|afternoon|evening)\\. Check the exact time with your coach\\.', function(m){
  return 'Mae eich hyfforddwr wedi gosod y sesiwn hon '+({morning:'yn y bore',lunchtime:'amser cinio',afternoon:'yn y prynhawn',evening:'gyda’r nos'})[m[1]]+'. Gwiriwch yr union amser gyda’ch hyfforddwr.';
});
add('Nothing to add yet for (this|next) week\\.', function(m){ return 'Does dim i’w ychwanegu eto ar gyfer '+(m[1]==='this'?'yr wythnos hon':'yr wythnos nesaf')+'.'; });
add('Calendar file ready \\((\\d+) events?\\)\\. Open it to add them\\. (Lectures|Work hours) are not included\\.', function(m){ return 'Mae’r ffeil galendr yn barod ('+events(m[1])+'). Agorwch hi i’w hychwanegu. Dydy '+(m[2]==='Lectures'?'darlithoedd':'oriau gwaith')+' ddim wedi’u cynnwys.'; });
add('(\\d+)\\. Sessions added \\((\\d+)\\)', function(m){ return m[1]+'. Sesiynau wedi’u hychwanegu ('+m[2]+')'; });
add('(.+) \\((\\d+) hours?\\)', function(m,L){ var a=T(L,m[1]); return a==null?null:a+' ('+hrs(m[2])+')'; });
add('(.+) training this week', function(m){ return m[1]==='Club'?'Hyfforddiant y clwb yr wythnos hon':'Hyfforddiant '+m[1]+' yr wythnos hon'; });
add(D3+' (morning|lunchtime|afternoon|evening), (gym|run|match|other)(?: \\((.+?)\\))?: (.+)', function(m,L){
  var who=m[5]==='whole squad'?'y garfan gyfan':K(L,m[5]);
  return uc1(dayBlock(m[1],m[2]))+', '+({gym:'campfa',run:'rhedeg',match:'gêm',other:'arall'})[m[3]]+(m[4]?' ('+K(L,m[4])+')':'')+': '+who;
});

/* ---------- odds and ends ---------- */
/* one line of a shared session: "- Squat: 3 sets of 8" */
add('- (.+)', function(m,L){ var a=T(L,m[1]); return a==null?null:'- '+a; });
add('(.+) position group', function(m){ return 'Grŵp safle '+m[1]; });
add('Sport training \\((.+)\\)', function(m,L){ return 'Hyfforddi ar gyfer camp ('+K(L,m[1])+')'; });
/* club week templates: "Mon morning gym, Tue evening run." */
add('((?:'+D3.slice(1,-1)+') (?:morning|lunchtime|afternoon|evening) (?:gym|run)(?:, )?)+\\.', function(m){
  var p=m[0].slice(0,-1).split(', '), o=[];
  for(var i=0;i<p.length;i++){ var x=/^(\S+) (\S+) (gym|run)$/.exec(p[i]); if(!x) return null; o.push((x[3]==='gym'?'campfa ':'rhedeg ')+dayBlock(x[1],x[2])); }
  return uc1(o.join(', '))+'.';
});

/* a calendar event title in club mode: "Club: Gym - bring boots", "Gym: Upper body, 45 min" */
add('(Club|Gym|Run|Rest|Recovery|Lecture|Work|Other): (.+)', function(m,L){ var a=T(L,m[2]); return a==null?null:L.t(m[1])+': '+a; });

/* a time that stays as it is, then the session: "{1/} Easy run, 30 min" */
add('\\{(\\d+)/\\} (.+)', function(m,L){ var a=T(L,m[2]); return a==null?null:'{'+m[1]+'/} '+a; });

/* the finished week: "3 gym sessions and 2 runs, fitted around your 9 hours of lectures." (or "of work") */
function gymRun(g,r){ var a=g?g+' sesiwn gampfa':'', b=r?runs(r):''; return a&&b?a+' '+ac(r).replace(/\d+$/,'')+b:a||b; }
add('(?:(\\d+) gym sessions?)?(?: and )?(?:(\\d+) runs?)?(?:, fitted around your (\\d+) hours? of (?:lectures|work)| in your week)\\.', function(m){
  if(!m[1]&&!m[2]) return null;
  return gymRun(m[1],m[2])+(m[3]?', wedi’u ffitio o gwmpas eich '+hrs(m[3])+(/ of work\./.test(m[0])?' o waith.':' o ddarlithoedd.'):' yn eich wythnos.');
});
/* v151: "..., fitted around your lectures on Mon, Tue and Thu." (or "your work on"), and "..., fitted around a typical week of lectures." */
add('(?:(\\d+) gym sessions?)?(?: and )?(?:(\\d+) runs?)?, fitted around (?:your (lectures|work) on ((?:'+D3.slice(1,-1)+')(?:(?:, | and )(?:'+D3.slice(1,-1)+'))*)|a typical week of lectures)\\.', function(m){
  if(!m[1]&&!m[2]) return null;
  var d=m[4]?m[4].split(/, | and /).map(function(x){ return DW[x]; }):[], z=d.pop();
  return gymRun(m[1],m[2])+', wedi’u ffitio o gwmpas '+(!z?'wythnos arferol o ddarlithoedd':'eich '+(m[3]==='work'?'gwaith':'darlithoedd')+' ar ddydd '+(d.length?d.join(', ')+(z==='Iau'?' ac ':' a '):'')+z)+'.';
});
/* ---------- v151: the week that comes just before lectures start again ---------- */
add('Email it to me on Sunday (\\d{1,2}) '+MF, function(m){ return 'E-bostiwch hi ddydd Sul '+m[1]+' '+MON[m[2]]; });
add('You’re set for Sunday (\\d{1,2}) '+MF, function(m){ return 'Mae popeth yn barod ar gyfer dydd Sul '+m[1]+' '+MON[m[2]]; });
add('Send it again in (\\d+)s', function(m){ return 'Anfon eto ymhen '+m[1]+' eiliad'; });
/* ---------- v150: coming back to your week, and the Sunday email ---------- */
function toDay(w){ return w==='tomorrow'?'yfory':w==='a week today'?'wythnos i heddiw':lc1(DAY[w]); }
var ON='(tomorrow|a week today|'+DF.slice(1,-1)+')';
add('(.+) today', function(m,L){ var a=T(L,m[1]); return a==null?null:a+' heddiw'; });
add('Next: '+ON+' '+TM, function(m){ return 'Nesaf: '+toDay(m[1])+' '+m[2]; });
add('Then at '+TM+': (.+)', function(m,L){ var a=T(L,m[2]); return a==null?null:'Yna am '+m[1]+': '+a; });
add('(Tomorrow|'+D3.slice(1,-1)+') '+TM, function(m){ return (m[1]==='Tomorrow'?'Yfory':DY[m[1]])+' '+m[2]; });
add('(.+) moved to '+ON+' at '+TM+'\\.', function(m,L){ var a=T(L,m[1]); return a==null?null:a+' wedi’i symud i '+toDay(m[2]).replace(/^d/,'dd')+' am '+m[3]+'.'; });
add('(.+) skipped this week\\.', function(m,L){ var a=T(L,m[1]); return a==null?null:a+' wedi’i hepgor yr wythnos hon.'; });
add('This week is in your inbox now, and the next one comes on Sunday (\\d{1,2}) '+MF+'\\. (.+)', function(m,L){ var a=T(L,m[3]); return a==null?null:'Mae’r wythnos hon yn eich mewnflwch nawr, a daw’r un nesaf ddydd Sul '+m[1]+' '+MON[m[2]]+'. '+a; });
add('Last updated (\\d{1,2}) '+MF+' (\\d{4})\\. (.+)', function(m,L){ var a=T(L,m[4]); return a==null?null:'Diweddarwyd ddiwethaf: '+m[1]+' '+MON[m[2]]+' '+m[3]+'. '+a; });

add('First up: (today|tomorrow|'+D3.slice(1,-1)+') '+TM, function(m){ return 'Yn gyntaf: '+({today:'heddiw',tomorrow:'yfory'}[m[1]]||DY[m[1]])+' '+m[2]; });

/* the Clubs page */
add('(\\d+) players?', function(m){ return plr(m[1]); });

/* the Plus page: a day on a programme */
add('Your '+DF+' on', function(m){ return 'Eich '+lc1(DAY[m[1]])+' ar'; });
add('and (\\d+) more', function(m){ return 'a '+m[1]+' arall'; });

/* ---------- page titles and lists (keep these last) ---------- */
add('(.+?) · (.+)', function(m,L){ var a=T(L,m[1]), b=T(L,m[2]); return a==null||b==null?null:a+' · '+b; });
add("[A-Z][A-Za-z’'()\\- ]*(?:, [A-Z][A-Za-z’'()\\- ]*)+", function(m,L){ return list(L,m[0]); });

/* last resort for a label with a count after it, such as "Forwards (3)" */
add('(.+?) \\((\\d+)\\)', function(m,L){ var w=T(L,m[1]); return w==null?null:w+' ('+m[2]+')'; });
