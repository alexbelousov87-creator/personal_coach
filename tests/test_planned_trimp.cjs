const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require('node:path').join(__dirname,'../app.js'),'utf8');
function setup(profile={maxHr:201,restHr:45,hrZoneMode:'custom',hrZoneBoundaries:[152,168,185,190]}) {
 const c=vm.createContext({state:{profile},PlanStructure:require('../plan-structure.js'),
 matchesAny:(t,p)=>p.some(s=>t.includes(s)),clamp:(v,a,b)=>Math.max(a,Math.min(b,v)),recentReliablePace:()=>4.7,
 plannedTypeForDay:d=>({'Темпо':'tempo','Длительная':'long','Кросс':'easy','Отдых':'rest'})[d.focus]||'easy'});
 const names=['planDayComparableText','plannedLoadScoreForDay','plannedSegmentedLoadScore','plannedWorkoutSegments','plannedSegmentDescription','plannedRepeatWorkDuration','plannedRecoveryDurationAfterRepeat','plannedRecoveryTimeMinutes','plannedStimulusText','plannedEasyHrReserveRatio','plannedRecoveryHrReserveRatio','plannedWorkHrReserveRatio','plannedFastPaceFactor','plannedDurationMinutes','plannedTotalDurationMinutes','plannedDurationFromDistance','plannedDistanceKm','plannedHrReserveRatio','averageRange','estimateTrimpFromHrr','effectiveHrZoneBoundaries','defaultHrZoneBoundaries','normalizeCustomHrZoneBoundaries','plannedPersonalHrReserveRatio','plannedZoneHrReserveRatio'];
 for (const name of names) { const start=source.indexOf('function '+name+'('),end=source.indexOf('\nfunction ',start+1);assert.ok(start>=0,name);vm.runInContext(source.slice(start,end<0?undefined:end),c); }
 return c;
}
function bpm(c,ratio) {const p=c.state.profile;return p.restHr+(p.maxHr-p.restHr)*ratio;}
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`);
test('custom Z2 estimate lies in the profile zone, not hard-coded HRR',()=>{
 const c=setup(), h=c.plannedHrReserveRatio({intensity:'Z2'});
 near(bpm(c,h),164.8);assert.ok(h>.7);
});
test('custom Z1-Z2 combines both zone estimates and is consistent across functions',()=>{
 const c=setup();
 for(const intensity of ['Z1-Z2','z1–z2','Z1 / Z2','Z1-2']) {
 const d={intensity};const value=c.plannedHrReserveRatio(d);
 near(value,(c.plannedPersonalHrReserveRatio(.55)+c.plannedPersonalHrReserveRatio(.68))/2);
 near(c.plannedEasyHrReserveRatio(d),value);near(c.plannedWorkHrReserveRatio(d),value);
 }
});
test('zone-only instructions override heuristic word ordering even with RPE in intensity',()=>{
 const c=setup();const d={focus:'Кросс',intensity:'RPE 1-2/10',details:'40-50 минут очень легко в Z1.'};
 near(c.plannedHrReserveRatio(d),c.plannedPersonalHrReserveRatio(.55));
 near(c.plannedHrReserveRatio({...d,details:'50-60 минут в Z1-Z2.'}),c.plannedZoneHrReserveRatio('Z1-Z2'));
});
test('main intensity wins over zones used only in the warmup text',()=>{
 const c=setup(),d={focus:'Темпо',intensity:'Z4',details:'Разминка 15 минут в Z1, затем 3 x 8 минут в Z4.'};
 near(bpm(c,c.plannedWorkHrReserveRatio(d)),187);
 near(c.plannedHrReserveRatio(d),c.plannedWorkHrReserveRatio(d));
});
test('default and invalid custom profiles retain single-zone defaults',()=>{
 for(const profile of [{maxHr:190,restHr:50,hrZoneMode:'hrr'}, {maxHr:190,restHr:50,hrZoneMode:'custom',hrZoneBoundaries:[160,150,180,185]},{}]) {
 const c=setup(profile);
 for(const [i,expected] of [.55,.68,.76,.84,.9].entries()) near(c.plannedHrReserveRatio({intensity:`Z${i+1}`}),expected);
 }
});
test('selected athlete determines zone calculations; no shared cached profile',()=>{
 const c=setup(),before=c.plannedHrReserveRatio({intensity:'Z2'});
 c.state.profile={maxHr:190,restHr:50,hrZoneMode:'custom',hrZoneBoundaries:[120,135,155,175]};
 const after=c.plannedHrReserveRatio({intensity:'Z2'});
 near(bpm(c,after),132);assert.notEqual(before,after);
});
test('custom threshold is mapped once and warmup remains easy',()=>{
 const c=setup(),d={focus:'Темпо',intensity:'Порог, Z4 185-190',details:'Разминка 15 минут; затем 3 x 8 минут порог, восстановление 3 минуты трусцой; заминка 15 минут.'};
 const parts=c.plannedWorkoutSegments(d);
 near(bpm(c,parts.find(s=>s.kind==='work').hrr),187);
 assert.ok(bpm(c,parts.find(s=>s.kind==='warmup').hrr)<168);
 assert.equal(parts.find(s=>s.kind==='recovery').duration,6);
});
test('warmup and cooldown duration are recognized before and after their names',()=>{
 const c=setup();
 for(const details of ['Разминка 18-20 минут; 3 x 8 минут, восстановление 3 минуты; заминка 15-18 минут.', '18-20 минут разминки; 3 x 8 минут, восстановление 3 минуты; 15-18 минут заминки.']) {
 const parts=c.plannedWorkoutSegments({focus:'Темпо',intensity:'Z4',details});
 assert.equal(parts.filter(s=>s.kind==='warmup').length,1);assert.equal(parts.find(s=>s.kind==='warmup').duration,19);
 assert.equal(parts.filter(s=>s.kind==='cooldown').length,1);assert.equal(parts.find(s=>s.kind==='cooldown').duration,16.5);
 }
});
test('structured phases respect their own zones, not the work intensity throughout',()=>{
 const c=setup(),S=c.PlanStructure;
 const b=(minutes,intensity)=>({...S.range(String(minutes),'min'),intensity});
 const structure={version:1,mode:'repeats',count:3,warmup:b(15,'Z1'),work:b(8,'Z4'),recovery:b(3,'Z1'),cooldown:b(10,'Z2'),notes:''};
 const d={focus:'Темпо',plannedStructure:structure,plannedWorkout:S.format(structure),intensity:'Z4'};
 const parts=c.plannedWorkoutSegments(d);
 assert.deepEqual(Array.from(parts,s=>s.duration),[15,24,6,10]);
 near(parts[0].hrr,c.plannedPersonalHrReserveRatio(.55));near(parts[1].hrr,c.plannedPersonalHrReserveRatio(.84));near(parts[3].hrr,c.plannedPersonalHrReserveRatio(.68));
 near(c.plannedSegmentedLoadScore(d),parts.reduce((sum,s)=>sum+c.estimateTrimpFromHrr(s.duration,s.hrr),0));
});
test('long easy regression: 85 minutes in custom Z1-Z2 is around 145, not 86',()=>{
 const c=setup(),d={focus:'Длительная',intensity:'Z1-Z2, RPE 2-3/10',details:'80-90 минут легкого длительного бега в Z1-Z2, 17-19 км, без быстрого финиша.',targetDistance:'17-19 км'};
 const snapshot=JSON.stringify(d), profile=JSON.stringify(c.state.profile);
 assert.equal(c.plannedLoadScoreForDay(d),145);assert.ok(167<c.plannedLoadScoreForDay(d)*1.35);
 assert.equal(JSON.stringify(d),snapshot);assert.equal(JSON.stringify(c.state.profile),profile);
});
test('easy run with strides retains zone range for the main easy duration',()=>{
 const c=setup(),d={focus:'Кросс',intensity:'RPE 2-3/10',details:'55-65 минут легко в Z1-Z2; опционально 5-6 x 15 секунд strides.',targetDistance:'11-13 км'};
 assert.equal(c.plannedLoadScoreForDay(d),102);
 assert.ok(c.plannedWorkoutSegments(d).find(s=>s.kind==='easy').hrr>.69);
});

test('November 1 total duration excludes inner portions and the reduced alternative regardless of title',()=>{
 const c=setup(),details='90–95 минут непрерывного легкого бега. Первые 15 минут в Z1, затем преимущественно Z1–Z2. При заметной остаточной усталости после пороговой тренировки сократить до 75–85 минут.';
 const d={focus:'Восстановление',title:'Восстановительный день',details,intensity:'Z1–Z2',targetDistance:'19–21 км'};
 const before=JSON.stringify(d);
 assert.equal(c.plannedDurationMinutes(d),93);
 const load=c.plannedLoadScoreForDay(d);
 assert.ok(load>=150 && load<=175,load);
 for(const title of ['', 'Длительная тренировка', 'Восстановительный день']) assert.equal(c.plannedLoadScoreForDay({...d,title}),load);
 assert.equal(JSON.stringify(d),before);
});
test('July 16 total duration does not add first and last portions to the overall run',()=>{
 const c=setup(),d={title:'Восстановительный день',details:'75-85 минут аэробного бега: первые 20 минут очень легко, затем ровно в Z2; при хорошем самочувствии последние 10 минут в верхней части Z2.',intensity:'Z2',targetDistance:'15-18 км'};
 assert.equal(c.plannedDurationMinutes(d),80);
 assert.equal(c.plannedLoadScoreForDay(d),c.plannedLoadScoreForDay({...d,title:''}));
});

test('December 13 ski TRIMP uses the full 90–110 minutes rather than the first 15–20',()=>{
 const c=setup(),d={focus:'лыжная длительная',intensity:'Преимущественно Z1–Z2, RPE 2–3/10',
  plannedWorkout:'90–110 минут непрерывной тренировки на беговых лыжах преимущественно в Z1–Z2, RPE 2–3/10. Первые 15–20 минут спокойно, затем поддерживать ровное аэробное усилие. При накопившейся усталости сократить продолжительность до 70–85 минут.',
  targetDistance:'90–110 минут на лыжах; километраж не нормируется',load:'умеренная'};
 assert.deepEqual(c.PlanStructure.overallDuration(d.plannedWorkout),{basis:'duration',from:5400,to:6600});
 assert.equal(c.plannedDurationMinutes(d),100);
 assert.equal(c.plannedLoadScoreForDay(d),171);
 assert.equal(c.plannedDurationFromDistance({...d,targetDistance:'26–28 км'}),null);
 assert.equal(c.plannedLoadScoreForDay({...d,targetDistance:'26–28 км'}),171);
});

test('ski duration accepts duration after the sport or an explicit total, but not a single phase',()=>{
 const {PlanStructure:S}=setup();
 assert.deepEqual(S.overallDuration('Длительная на лыжах, 90 минут в Z2.'),{basis:'duration',from:5400,to:5400});
 assert.deepEqual(S.overallDuration('SkiErg 45–60 минут. Первые 10 минут спокойно.'),{basis:'duration',from:2700,to:3600});
 assert.deepEqual(S.overallDuration('Общая длительность тренировки 65 минут. Основной блок: лыжные интервалы 5 × 5 минут.'),{basis:'duration',from:3900,to:3900});
 for(const details of ['Первые 15–20 минут на лыжах спокойно.', 'Лыжные интервалы: 5 × 5 минут.', 'Разминка 20 минут на лыжах. Основная часть: 30 минут на лыжах.']) {
  assert.equal(S.overallDuration(details),null,details);
 }
});
test('an explicitly named total includes rather than adds named warmup and cooldown',()=>{
 const c=setup(),d={title:'Восстановительный день',details:'Общая длительность тренировки 60 минут. Разминка 15 минут в Z1; затем 3 x 8 минут в Z4; восстановление 3 минуты; заминка 10 минут.',intensity:'Z4'};
 assert.equal(c.plannedDurationMinutes(d),60);
 assert.equal(c.plannedWorkoutSegments(d).reduce((sum,s)=>sum+s.duration,0),60);
});
test('mobility duration and main quality-work totals are not overall running durations',()=>{
 const S=require('../plan-structure.js');
 for(const text of ['20 минут легкой мобилити.', 'ОФП 40 минут; разминка 10 минут легкого бега.', 'Суммарная качественная работа 24 минуты.']) assert.equal(S.overallDuration(text),null);
 assert.deepEqual(S.timeRange('2 минуты 30 секунд – 3 минуты'),{basis:'duration',from:150,to:180});
 assert.equal(S.timeRange('2:99'),null);
});
test('recovery phrased as between repeats or blocks includes compound minutes',()=>{
 const c=setup();
 for(const text of ['Между повторениями 2 минуты 30 секунд трусцой.', 'Между блоками — 2:30 легко.', 'Пауза между отрезками 2.5 минуты.']) {
  near(c.plannedRecoveryDurationAfterRepeat(text,5,{}),10);
 }
 const parts=c.plannedWorkoutSegments({focus:'Темпо',details:'Разминка 20 минут; затем 2 x 15 минут порог. Между блоками 3 минуты очень легкой трусцы. Заминка 15 минут.',intensity:'Z4'});
 assert.equal(parts.find(s=>s.kind==='recovery').duration,3);
 assert.ok(!parts.some(s=>s.unknownDuration));
});
test('unknown pauses of warmup strides are marked as accessory, not unknown main recovery',()=>{
 const c=setup(),parts=c.plannedWorkoutSegments({focus:'Темпо',details:'Разминка 20 минут + 4 x 15 секунд свободных ускорений с полным восстановлением. Основная часть: 3 x 10 минут порог. Между блоками 3 минуты легкого бега. Заминка 15 минут.'});
 const unknown=parts.filter(s=>s.unknownDuration);
 assert.equal(unknown.length,1);assert.equal(unknown[0].accessory,true);
 assert.equal(parts.filter(s=>s.kind==='recovery'&&!s.accessory).length,1);
});
test('nonnumeric zone label and multi-digit Z10 are not treated as Z1',()=>{
 const c=setup();assert.equal(c.plannedZoneHrReserveRatio('Z10'),null);assert.equal(c.plannedZoneHrReserveRatio('RPE 2-3'),null);
});

test('October 14: strides, bounded recoveries, compound times and chronological order',()=>{
 const c=setup();
 const d={focus:'VO2max',title:'4 × 3 минуты высокой аэробной мощности',intensity:'Высокая аэробная мощность, RPE 8–9/10; ЧСС вторична',details:'Разминка 20 минут легкого бега в Z1–Z2. Затем 4 × 15 секунд свободных ускорений с полным восстановлением. Основная часть: 4 × 3 минуты высокой аэробной интенсивности, RPE 8–9/10, восстановление между повторениями 2 минуты 30 секунд — 3 минуты очень легкой трусцы. Суммарный качественный объем — 12 минут. Первый отрезок выполнять контролируемо, без спринта. Если третий отрезок требует предельного усилия, закончить после трех повторений. Заминка 15 минут легко.'};
 const snapshot=JSON.stringify(d),parts=c.plannedWorkoutSegments(d);
 assert.deepEqual(Array.from(parts,s=>s.kind),['warmup','strides','recovery','work','recovery','cooldown']);
 assert.deepEqual(Array.from(parts,s=>s.duration),[20,1,0,12,8.25,15]);
 assert.equal(parts[2].unknownDuration,true);
 assert.equal(parts[1].approximate,true);
 near(parts[3].hrr,c.plannedPersonalHrReserveRatio(.9));
 assert.ok(bpm(c,parts[3].hrr)<192);
 assert.ok(bpm(c,parts[4].hrr)<152);
 assert.equal(JSON.stringify(d),snapshot);
 const rendered=parts.map(s=>c.plannedSegmentDescription(s,45,201)).join('; ');
 assert.ok(rendered.includes('4 × 15 секунд (всего 1 мин)'));
 assert.ok(rendered.includes('длительность не указана'));
 assert.ok(!c.plannedSegmentDescription(parts[1],45,201).includes('ЧСС'));
 assert.ok(rendered.includes('8.25 мин'));
});

test('recovery measures include compound, clock, second and distance ranges',()=>{
 const c=setup();
 for(const [text,minutes] of [['2 минуты 30 секунд — 3 минуты',2.75],['2:30–3:00',2.75],['2:30',2.5],['2-3 минуты',2.5],['75–90 секунд',1.375],['90 с',1.5],['1,5 минуты',1.5],['2 минуты 30 секунд',2.5]]) {
 near(c.plannedRecoveryDurationAfterRepeat('восстановление между повторениями '+text+' трусцой',4,{}),minutes*3);
 }
 near(c.plannedRecoveryDurationAfterRepeat('через 400 м трусцы',4,{}),3*.4*4.7*1.15);
 near(c.plannedRecoveryDurationAfterRepeat('через 0,4 км трусцы',4,{}),3*.4*4.7*1.15);
 assert.equal(c.plannedRecoveryDurationAfterRepeat('с полным восстановлением. Затем 4 x 3 минуты, восстановление 2 минуты',4,{}),0);
 assert.equal(c.plannedRecoveryDurationAfterRepeat('полное восстановление. Заминка 15 минут',4,{}),0);
});

test('negated sprint does not raise work HR or distance speed factor',()=>{
 const c=setup(),base={focus:'VO2max',intensity:'RPE 8-9/10'};
 for(const details of ['Без спринта.','Не спринт.','Не как спринт.']) {
 near(c.plannedWorkHrReserveRatio({...base,details}),c.plannedPersonalHrReserveRatio(.9));
 near(c.plannedFastPaceFactor({...base,details}),.78);
 }
 near(c.plannedWorkHrReserveRatio({details:'Спринт'}),c.plannedPersonalHrReserveRatio(.92));
 near(c.plannedFastPaceFactor({details:'Спринт'}),.65);
});

test('separate work blocks retain their own zones and recoveries',()=>{
 const c=setup();
 const parts=c.plannedWorkoutSegments({focus:'VO2max',intensity:'Z5',details:'Разминка 15 минут в Z1. Затем 3 x 8 минут в Z4, восстановление 2 минуты. Затем 4 x 1 минуту в Z5, восстановление 90 секунд. Заминка 10 минут в Z1.'});
 const work=parts.filter(s=>s.kind==='work'),recovery=parts.filter(s=>s.kind==='recovery');
 near(work[0].hrr,c.plannedPersonalHrReserveRatio(.84));
 near(work[1].hrr,c.plannedPersonalHrReserveRatio(.9));
 assert.deepEqual(Array.from(recovery,s=>s.duration),[4,4.5]);
});

test('fatigue alternative does not erase cooldown or add backup repetitions',()=>{
 const c=setup();
 const parts=c.plannedWorkoutSegments({intensity:'Z4',details:'Разминка 15 минут. 3 x 8 минут, восстановление 2 минуты. При усталости 2 x 8 минут. Заминка 10 минут.'});
 assert.deepEqual(Array.from(parts,s=>s.duration),[15,24,4,10]);
});

test('total duration reuses blocks instead of title and descriptive totals',()=>{
 const c=setup(),d={title:'4 x 3 минуты',intensity:'Z5',details:'Разминка 20 минут в Z1-Z2; затем 4 x 3 минуты, восстановление 2:30-3:00. Всего качественной работы 12 минут. Заминка 15 минут.'};
 assert.equal(c.plannedWorkoutSegments(d).filter(s=>s.kind==='work').length,1);
 assert.equal(c.plannedDurationMinutes(d),55);
});

test('warmup zone does not leak into following work in the same sentence',()=>{
 const c=setup(),d={focus:'VO2max',intensity:'RPE 8-9/10',details:'Разминка 20 минут в Z1-Z2 затем 4 x 3 минуты быстро, восстановление 3 минуты. Заминка 15 минут.'};
 near(c.plannedWorkoutSegments(d).find(s=>s.kind==='work').hrr,c.plannedPersonalHrReserveRatio(.9));
});

test('local threshold and race effort override general VO2max focus',()=>{
 const c=setup();
 const parts=c.plannedWorkoutSegments({focus:'VO2max',intensity:'RPE 8-9',details:'3 x 8 минут порогового бега, восстановление 2 минуты. Затем 5 x 1000 м в усилии 10 км, восстановление 400 м.'});
 const work=parts.filter(s=>s.kind==='work');
 near(work[0].hrr,c.plannedPersonalHrReserveRatio(.84));
 near(work[1].hrr,c.plannedPersonalHrReserveRatio(.86));
});
