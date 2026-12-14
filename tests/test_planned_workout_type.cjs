const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../app.js'),'utf8');
function setup() {
 const c=vm.createContext({matchesAny:(text,parts)=>parts.some(part=>text.includes(part)),
  PlanStructure:require('../plan-structure.js'),WorkoutComparison:require('../workout-comparison.js'),
  selectedWeekStartDate:()=>new Date('2026-10-12T07:00:00Z'),addDays:(d,n)=>new Date(d.getTime()+n*86400000)});
 const names=['plannedStimulusText','primaryPlannedStimulusText','planTypeFromFocus','planTypeFromAssignment','assignmentHasTempoStructure','assignmentHasIntervalStructure','assignmentHasEasyRunVolume','plannedTypeForDay','plannedIntensityTone','skiSportLabel','plannedTypeLabel','plannedTypeLabelForDay',
 'normalizedPlanFocus','normalizedPlanTitle','defaultTitleForPlannedType','focusForPlannedType','titleMentionsRun','titleMentionsStrides','assignmentHasNoRun','assignmentForbidsStrides','splitPlanAndActual','normalizePlanDay','structuredPlanFocus','groupedActualWorkoutsForPlanDay','planCompletionWorkoutsForDay','planExpectsNoRun','planTypeRequiresRunning','plannedTypeAllowsOptionalEasyRun','planDayComparableText','evaluatePlanDayLoadAndType','evaluatePlanDayExecution','planTypeMatchesActual','actualMatchesPlannedEnvelope','plannedDurationBounds','plannedDistanceBounds','valueWithinRange'];
 for(const name of names) {const start=source.indexOf('function '+name+'('),end=source.indexOf('\nfunction ',start+1);assert.ok(start>=0,name);vm.runInContext(source.slice(start,end<0?undefined:end),c);}
 return c;
}
const sunday={date:'2026-10-18T07:00:00.000Z',focus:'легкая длительная',title:'Поддерживающая длительная без ускорений',
 details:'75–85 минут спокойного бега. Первые 15 минут в Z1, далее преимущественно Z1–Z2, RPE 2–3/10, свободный разговорный темп. Без прогрессии, темповых блоков и быстрого финиша. При остаточной усталости после субботней пороговой работы сократить длительную до 60–70 минут или заменить восстановительным бегом. Пить по жажде с учетом условий тренировки. Интенсивный SkiErg после длительной не добавлять.',
 targetDistance:'16–18 км; при выраженной усталости меньше',intensity:'Z1–Z2, RPE 2–3/10',load:'умеренная'};

test('October 18 easy long run is not threshold and keeps its title and intensity strip',()=>{
 const c=setup(),before=JSON.stringify(sunday),d=c.normalizePlanDay(sunday,sunday,6);
 assert.equal(c.plannedTypeForDay(d),'long');assert.equal(c.plannedIntensityTone(d),'long');
 assert.equal(d.focus,sunday.focus);assert.equal(d.title,sunday.title);assert.equal(d.details,sunday.details);
 assert.equal(JSON.stringify(sunday),before);
});
test('already saved wrong tempo label is repaired by normalizing the unchanged assignment',()=>{
 const c=setup(),d=c.normalizePlanDay({...sunday,focus:'Темпо',title:'Темповая работа'},sunday,6);
 assert.equal(d.focus,'Длительная');assert.equal(c.plannedTypeForDay(d),'long');assert.equal(c.plannedIntensityTone(d),'long');
 assert.equal(d.details,sunday.details);
});
test('other-day references are not prescriptions, including titles',()=>{
 const c=setup();
 for(const reference of ['после субботней пороговой работы','перед завтрашними интервалами','после вчерашней длительной','накануне гонки']) {
  assert.equal(c.planTypeFromAssignment('60 минут легко в Z2 '+reference),'easy',reference);
 }
 assert.equal(c.planTypeFromFocus('Восстановительный кросс после интервалов'),'recovery');
 assert.equal(c.planTypeFromFocus('Восстановление после длительной'),'recovery');
});
test('negative lists and non-sprint strides do not create intensive sessions',()=>{
 const c=setup();
 for(const prohibition of ['Без темповой работы.','Без прогрессии, темповых блоков и быстрого финиша.','Без интервалов и порога.']) {
  assert.equal(c.planTypeFromAssignment('60 минут легко в Z2. '+prohibition),'easy');
 }
 const d={focus:'Кросс',details:'50-60 минут легко в Z2. В конце 4 x 15 секунд strides, без максимального ускорения.',intensity:'Z2, strides свободные, не спринт'};
 assert.equal(c.plannedTypeForDay(d),'easy');assert.equal(c.plannedIntensityTone(d),'easy');
});
test('real threshold and intervals survive references and negative caveats',()=>{
 const c=setup();
 assert.equal(c.planTypeFromAssignment('Разминка 20 минут; затем 3 x 8 минут в пороговом усилии. Без быстрого финиша.'),'tempo');
 assert.equal(c.planTypeFromAssignment('После разминки 4 x 3 минуты VO2max, восстановление 2 минуты. Без спринта.'),'interval');
 assert.equal(c.planTypeFromAssignment('Без спринта, затем 3 x 8 минут порог.'),'tempo');
 assert.equal(c.planTypeFromAssignment('20 минут без пауз в пороговом усилии.'),'tempo');
 assert.equal(c.plannedTypeForDay({focus:'Длительная',details:'Длительная с блоком 20 минут пороговой работы.'}),'tempo');
});
test('explicit long run stays long with purely easy instructions, stale interval label is corrected',()=>{
 const c=setup(),details='80 минут легко в Z2, разговорный темп.';
 assert.equal(c.normalizedPlanFocus({focus:'Длительная'},null,details),'Длительная');
 assert.equal(c.plannedTypeForDay({focus:'Длительная',details}),'long');
 assert.equal(c.normalizedPlanFocus({focus:'Интервалы'},null,details),'Кросс');
});
const monday={date:'2026-10-12T07:00:00.000Z',focus:'восстановительный бег',title:'Восстановление после длительной',
 details:'35–45 минут очень легкого бега преимущественно в Z1, до 152 уд/мин, RPE 1–2/10. Темп свободный, без ускорений, прогрессии и горок. Если после воскресной длительной сохраняется выраженная усталость, сократить до 25–35 минут или выбрать полный отдых. Дополнительную интенсивную небеговую работу не проводить.',
 targetDistance:'7–9 км или отдых при выраженной усталости',intensity:'Z1, RPE 1–2/10',load:'низкая'};
function withActual(actual) {
 const c=setup();c.actualWorkoutsForPlanDay=()=>actual;c.workoutDedupKey=w=>w.id;c.isRunningWorkout=w=>w.sport==='Running';
 c.getWorkoutType=w=>w.sport==='Running'?'easy':'cross';
 c.getWorkoutClassification=w=>({type:c.getWorkoutType(w),confidence:'medium',needsReview:false,canRejectOtherTypes:false});
 c.plannedWorkoutSegments=()=>[];c.plannedLoadScoreForDay=()=>54;c.actualTypeLabel=type=>type;
 return c;
}
const mondayRun={id:'run',date:'2026-10-12T06:00:00Z',sport:'Running',durationMin:48,distanceKm:10.1,avgHr:139,load:60};

test('October 12 primary run is not replaced by the conditional full-rest fallback',()=>{
 const c=withActual([mondayRun]),snapshot=JSON.stringify(monday);
 const d=c.normalizePlanDay(monday,monday,0);
 assert.ok(['easy','recovery'].includes(c.plannedTypeForDay(d)));
 const groups=c.groupedActualWorkoutsForPlanDay(d);
 assert.equal(groups.length,1);assert.equal(groups[0].kind,'single');assert.equal(groups[0].label,'');
 assert.equal(groups[0].workouts[0].id,'run');
 const result=c.evaluatePlanDayLoadAndType(d);
 assert.equal(result.level,'matched');assert.equal(result.completed,true);assert.equal(result.label,'по плану');
 assert.equal(JSON.stringify(monday),snapshot);assert.equal(mondayRun.load,60);assert.equal(d.details,monday.details);
});
test('existing rest label is repaired without editing the saved workout fact',()=>{
 const c=withActual([mondayRun]);
 const d=c.normalizePlanDay({...monday,focus:'Отдых',title:'Отдых'},monday,0);
 assert.notEqual(c.plannedTypeForDay(d),'rest');assert.notEqual(d.title,'Отдых');
 assert.equal(c.planCompletionWorkoutsForDay(d).length,1);
});
test('non-running extra load remains separated and counted in the load assessment',()=>{
 const c=withActual([mondayRun,{id:'skierg',sport:'SkiErg',load:40}]),d=c.normalizePlanDay(monday,monday,0);
 const groups=c.groupedActualWorkoutsForPlanDay(d);
 assert.equal(groups[0].kind,'primary');assert.equal(groups[0].workouts[0].id,'run');
 assert.equal(groups[1].kind,'additional');assert.equal(groups[1].workouts[0].id,'skierg');
 assert.equal(c.evaluatePlanDayLoadAndType(d).level,'overloaded');
});
test('true rest is not converted to a running day by zone metadata or walking',()=>{
 const c=withActual([mondayRun]);
 for(const details of ['Полный отдых. Можно 30 минут ходьбы.', 'День отдыха без нагрузки.', 'Полный отдых. 30 минут бега запрещены.']) {
  const d={focus:'Отдых',details,intensity:'Z1'};
  assert.equal(c.plannedTypeForDay(d),'rest');assert.equal(c.planCompletionWorkoutsForDay(d).length,0);
  assert.equal(c.groupedActualWorkoutsForPlanDay(d)[0].kind,'additional');
 }
});
test('rest-first optional easy run remains creditable; fatigued-run fallback works both orders',()=>{
 const c=withActual([{...mondayRun,durationMin:35,distanceKm:6}]);
 const optional={focus:'Отдых',details:'Полный отдых либо 30-40 минут очень легко в Z1.'};
 assert.equal(c.plannedTypeForDay(optional),'rest');assert.equal(c.planCompletionWorkoutsForDay(optional).length,1);
 assert.equal(c.evaluatePlanDayLoadAndType(optional).level,'matched');
 for(const details of ['40 минут легкого бега в Z1 или полный отдых при усталости.', 'При выраженной усталости выбрать полный отдых. Иначе 40 минут легкого бега в Z1.']) {
  assert.notEqual(c.planTypeFromAssignment(details),'rest');
 }
});
test('a reference to prior rest does not erase a real conditional quality session',()=>{
 const c=setup();
 // This wording remains outside the fatigue-fallback rule; its primary text must not be erased.
 assert.match(c.primaryPlannedStimulusText('Разминка 15 минут легкого бега. Если вчера был полный отдых, выполнить 5 x 1000 м.'),/5 x 1000/);
});
const thursday={date:'2026-10-15T07:00:00.000Z',focus:'восстановительный бег',title:'Восстановительный кросс после интервалов',
 details:'40–50 минут очень спокойного бега преимущественно в Z1, RPE 1–2/10. Темп не форсировать. Без strides, горок, темповых вставок и прогрессивного финиша. Допустимы 10–15 минут легкой мобилити без силового утомления. При выраженной остаточной усталости уменьшить продолжительность.',
 targetDistance:'8–10 км',intensity:'Преимущественно Z1, RPE 1–2/10'};
test('October 15 supplementary mobility does not replace the prescribed recovery run',()=>{
 const c=withActual([{...mondayRun,durationMin:57,distanceKm:12.06,load:89}]);
 c.plannedLoadScoreForDay=()=>78;
 const original=JSON.stringify(thursday),d=c.normalizePlanDay(thursday,thursday,3);
 assert.equal(c.plannedTypeForDay(d),'recovery');
 assert.equal(c.evaluatePlanDayLoadAndType(d).typeUncertain,undefined);
 assert.equal(c.evaluatePlanDayLoadAndType(d).level,'matched');
 assert.equal(c.planCompletionWorkoutsForDay(d).length,1);
 assert.equal(JSON.stringify(thursday),original);
 const structure=c.WorkoutComparison.compare(d,[{id:'run',durationMin:57,distanceKm:12.06}]);
 assert.equal(structure.mode,'easy');assert.equal(structure.status,'different');
 assert.equal(structure.rows[0].matches,false);assert.equal(structure.rows[1].matches,false);
 const execution=c.evaluatePlanDayExecution(d);
 assert.equal(execution.level,'structure');assert.equal(execution.structureUncertain,false);
 assert.equal(execution.structureDifferent,true);assert.ok(!execution.typeUncertain);
});
test('easy running plus supplementary strength is not a strength-only day',()=>{
 const c=setup();
 for(const extra of ['Допустимы 10 минут мобилити.', 'Дополнительно 15 минут ОФП.', 'После бега упражнения на баланс.', 'Затем легкая силовая работа.']) {
  assert.equal(c.planTypeFromAssignment('50-60 минут легко в Z2. '+extra),'easy',extra);
 }
 assert.equal(c.planTypeFromAssignment('Легкий бег 50 минут; дополнительно ОФП.'),'easy');
});
test('standalone strength and strength with a running warmup remain cross-training',()=>{
 const c=setup();
 for(const text of ['ОФП 40 минут, легко в Z1.', '20 минут легкой мобилити.', 'Силовая 40 минут. Разминка 10 минут легкого бега.', 'Разминка 10 минут легкого бега; затем силовая 30 минут.']) {
  assert.equal(c.planTypeFromAssignment(text),'cross',text);
 }
});
test('real threshold and interval prescriptions still outrank additional mobility',()=>{
 const c=setup();
 assert.equal(c.planTypeFromAssignment('Разминка 15 минут. Затем 5 x 1000 м; восстановление 2 минуты. Дополнительно мобилити.'),'interval');
 assert.equal(c.planTypeFromAssignment('3 x 10 минут порог; пауза 2 минуты. Затем ОФП.'),'tempo');
});
const october26={date:'2026-10-26T07:00:00.000Z',focus:'Кросс',title:'Легкий бег с ускорениями',
 details:'45–50 минут очень легкого бега преимущественно в Z1, RPE 1–2/10. Темп свободный, дыхание комфортное. Не добавлять ускорения, горки и прогрессию. При выраженной остаточной усталости сократить бег до 35–40 минут. После пробежки 10 минут легкой мобилити без силового утомления.',
 intensity:'Преимущественно Z1, RPE 1–2/10',targetDistance:'9–10 км'};
test('October 26 saved title is corrected without altering prescription or inventing strides',()=>{
 const c=setup(),snapshot=JSON.stringify(october26),d=c.normalizePlanDay(october26,october26,0);
 assert.equal(d.title,'Легкий аэробный бег');assert.equal(d.details,october26.details);
 assert.equal(d.plannedWorkout,october26.details);assert.equal(JSON.stringify(october26),snapshot);
 assert.equal(c.defaultTitleForPlannedType('easy',october26.details),'Легкий аэробный бег');
 assert.equal(c.WorkoutComparison.parse(d).mode,'easy');
 assert.equal(c.normalizePlanDay(d,d,0).title,d.title);
});
test('equivalent stride prohibitions never create a positive stride title',()=>{
 const c=setup();
 for(const prohibition of ['Не добавлять ускорения, горки и прогрессию.', 'Не выполняйте ускорения.', 'Не следует добавлять strides.', 'Ускорения не нужны.', 'Ускорения не выполнять.', 'Strides исключены.', 'Без дополнительных ускорений.', 'Без длинных ускорений.', 'Без финишного ускорения.']) {
  const details='50 минут легко в Z2. '+prohibition;
  const d=c.normalizePlanDay({...october26,details},null,0);
  assert.equal(d.title,'Легкий аэробный бег',prohibition);
  assert.equal(c.defaultTitleForPlannedType('easy',details),'Легкий аэробный бег',prohibition);
  assert.equal(c.WorkoutComparison.parse(d).mode,'easy',prohibition);
 }
});
test('stale strides title is removed even when new assignment does not mention strides',()=>{
 const c=setup(),details='50 минут легко в Z2.';
 assert.equal(c.normalizedPlanTitle(october26,null,'Кросс',details),'Легкий аэробный бег');
 assert.equal(c.normalizedPlanTitle({title:'Легкий бег без ускорений'},null,'Кросс',details),'Легкий бег без ускорений');
});
test('real and optional strides survive restrictions on extra work or sprinting',()=>{
 const c=setup();
 for(const details of [
  '50 минут легко в Z2; затем 4 x 15 секунд strides. Не добавлять лишние ускорения.',
  '50 минут легко в Z2. При хорошем самочувствии 4 x 15 секунд ускорения, не как спринт.',
  '50 минут легко в Z2; в конце 4 x 15 секунд strides. Без финишного ускорения.',
  'Не добавлять горки; затем 4 x 15 секунд ускорения.'
 ]) {
  assert.equal(c.normalizedPlanTitle(october26,null,'Кросс',details),october26.title,details);
  assert.equal(c.defaultTitleForPlannedType('easy',details),october26.title,details);
 }
});
test('references to previous or next strides do not prescribe them today',()=>{
 const c=setup();
 for(const reference of ['после вчерашних ускорений','перед завтрашними strides']) {
  const details='50 минут легкого бега '+reference+'.';
  assert.equal(c.normalizedPlanTitle(october26,null,'Кросс',details),'Легкий аэробный бег');
 }
});
test('directive prohibitions apply to types too, without deleting later real work',()=>{
 const c=setup();
 assert.equal(c.planTypeFromAssignment('50 минут легко в Z2. Не выполнять интервалы и темповую работу.'),'easy');
 assert.equal(c.planTypeFromAssignment('Не добавлять ускорения; затем 3 x 8 минут пороговой работы.'),'tempo');
 assert.equal(c.planTypeFromAssignment('Не добавлять горки, затем 5 x 1000 м в усилии 10 км.'),'interval');
});

test('October 16 adjectival running prescription outranks optional mobility',()=>{
 const c=setup(),details='55–65 минут ровного легкого бега в Z1–Z2. Дополнительно можно выполнить 10 минут легкой мобилити.';
 assert.equal(c.plannedTypeForDay({focus:'План',details,intensity:'Z1–Z2'}),'easy');
});
test('race-week references cannot turn ordinary running into a race',()=>{
 const c=setup();
 for(const details of ['60-75 минут легко в Z2. Неделя старта: оставьте запас.', '60 минут легко на неделе гонки.']) {
  assert.equal(c.plannedTypeForDay({focus:'Гонка',details}),'easy');
 }
 assert.equal(c.plannedTypeForDay({focus:'Гонка',details:'Стартуйте контролируемо. Гонка 42 км.'}),'race');
});
test('allowed complete rest is not a missed session and does not invent a completed run',()=>{
 const c=withActual([]),d={date:'2026-08-08T07:00:00Z',focus:'Отдых',details:'20-30 минут очень легко или полный отдых. Можно 4 x 15 секунд ускорения только если ноги свежие.'};
 const result=c.evaluatePlanDayLoadAndType(d);
 assert.equal(result.level,'pending');assert.equal(result.label,'отдых допустим');assert.equal(result.completed,false);
 const required=c.normalizePlanDay({...d,details:'20-30 минут очень легко.'},null,0);
 assert.equal(c.evaluatePlanDayLoadAndType(required).level,'missed');
});
test('accessory unknown pauses cannot override a known normal main load assessment',()=>{
 const c=withActual([mondayRun]);
 c.plannedWorkoutSegments=()=>[{kind:'recovery',unknownDuration:true,accessory:true}];
 assert.equal(c.evaluatePlanDayLoadAndType({date:'2026-10-12T07:00:00Z',focus:'Кросс',details:'50 минут легко в Z2.'}).level,'matched');
 c.plannedWorkoutSegments=()=>[{kind:'recovery',unknownDuration:true}];
 assert.equal(c.evaluatePlanDayLoadAndType({date:'2026-10-12T07:00:00Z',focus:'Кросс',details:'50 минут легко в Z2.'}).loadUncertain,true);
});

const skiWorkout={id:'ski',sport:'CROSS_COUNTRY_SKIING',durationMin:91,distanceKm:20,load:60};
const skiDay=(details,extra={})=>({date:'2026-12-12T07:00:00.000Z',details,...extra});

test('easy and long skiing count as the main activity without changing the planned stimulus',()=>{
 for(const [details,type] of [
  ['60 минут легко на беговых лыжах в Z2.','easy'],
  ['Длительная на лыжах, 90 минут в Z1–Z2.','long'],
  ['Разминка 10 минут бегом. Основная работа: лыжи 80–95 минут легко.','easy'],
 ]){
  const w={...skiWorkout,durationMin:type==='long'?91:60},c=withActual([w]),d=skiDay(details);
  assert.equal(c.plannedTypeForDay(d),type,details);
  assert.equal(c.groupedActualWorkoutsForPlanDay(d)[0].kind,'single');
  assert.match(c.plannedTypeLabelForDay(d,type),/^лыжи/);
  const result=c.evaluatePlanDayExecution(d);
  assert.equal(result.completed,true);assert.equal(result.level,'matched');
  assert.equal(result.keyCompleted,type==='long');
  assert.equal(result.structureComparison,undefined);
 }
});

test('skiing and SkiErg are not interchangeable; other sports remain additional',()=>{
 const erg={id:'erg',sport:'SKIERG',load:22},run={...mondayRun,load:18};
 const d=skiDay('Лыжи 60 минут в Z2.'),c=withActual([skiWorkout,erg,run]);
 const groups=c.groupedActualWorkoutsForPlanDay(d);
 assert.equal(groups[0].label,'Зачет задания');assert.equal(groups[0].workouts[0].id,'ski');
 assert.equal(groups[1].label,'Доп. нагрузка');assert.equal(groups[1].workouts.length,2);
 assert.equal(c.evaluatePlanDayLoadAndType(d).level,'overloaded');
 const withoutSki=withActual([erg,run]);
 const missed=withoutSki.evaluatePlanDayLoadAndType(d);
 assert.equal(missed.completed,false);assert.match(missed.comment,/лыжное задание не закрыто/);
 assert.equal(c.planCompletionWorkoutsForDay(skiDay('SkiErg 35 минут легко в Z1.'))[0].id,'erg');
 assert.equal(c.PlanStructure.skiSport('NordicSki'),'ski');
 for(const sport of ['AlpineSki','Downhill Skiing','горные лыжи','лыжероллеры','Roller Skiing']) assert.equal(c.PlanStructure.skiSport(sport),'');
});

test('December 12 restriction on threshold work does not turn easy skiing into tempo',()=>{
 const w={...skiWorkout,sport:'XC_SKIING_FREESTYLE',durationMin:90};
 const d=skiDay('60–75 минут спокойной тренировки на беговых лыжах, преимущественно Z1–Z2. На подъёмах снижать интенсивность, не допуская продолжительной пороговой работы. Не выполнять скоростные интервалы.',
  {focus:'Темпо',intensity:'Z1–Z2',targetDistance:'60–75 минут на лыжах; километраж не нормируется'});
 const c=withActual([w]);
 assert.equal(c.plannedTypeForDay(d),'easy');
 assert.equal(c.plannedTypeForDay(c.normalizePlanDay(d,d,5)),'easy');
 assert.equal(c.groupedActualWorkoutsForPlanDay(d)[0].kind,'single');
 assert.equal(c.evaluatePlanDayExecution(d).typeUncertain,undefined);
 assert.equal(c.planTypeFromAssignment('60 минут легко, не допуская пороговой работы на разминке; затем 3 x 8 минут в пороговом усилии.'),'tempo');
});

test('December 19: a ban on a list of stimuli does not turn easy skiing into intervals',()=>{
 const c=setup(),details='75–90 минут спокойной тренировки на беговых лыжах классическим или свободным стилем по выбору. Первые 15–20 минут очень легко, далее устойчивое аэробное усилие RPE 2–3/10. Основное внимание уделять технике, расслабленному скольжению и экономичности движений. На подъёмах допустимо естественное кратковременное повышение ЧСС, но без продолжительной напряжённой работы. Специальные интервальные серии, тяжёлые подъёмы и соревновательные ускорения не выполнять. При выраженной мышечной усталости сократить продолжительность до 50–60 минут. Дополнительную беговую тренировку не назначать.';
 const d={date:'2026-12-19',focus:'Интервалы',title:'Интервальная работа',plannedWorkout:details,details,
  intensity:'Лёгкое аэробное усилие, RPE 2–3/10; ЧСС с учётом лыжной специфики',targetDistance:'75–90 минут на лыжах; дистанция не нормируется'};
 const fixed=c.normalizePlanDay(d,d,5);
 assert.equal(c.plannedTypeForDay(d),'easy');
 assert.equal(fixed.focus,'Лыжи');
 assert.equal(fixed.title,'Лёгкая лыжная тренировка');
 assert.equal(fixed.plannedWorkout,details);
 assert.equal(c.plannedTypeForDay(fixed),'easy');
 assert.equal(c.plannedIntensityTone(fixed),'easy');
 assert.equal(c.PlanStructure.hasStrides(details),false);
 assert.deepEqual(c.normalizePlanDay(fixed,fixed,5),fixed);
});

test('a trailing prohibition leaves the preceding prescribed work intact',()=>{
 const c=setup();
 assert.equal(c.planTypeFromAssignment('Лыжные интервалы 5 × 3 минуты, дополнительные подъёмы и ускорения не выполнять.'),'interval');
 assert.equal(c.planTypeFromAssignment('60 минут легко в Z2. Пороговые блоки, интервалы и ускорения не добавлять.'),'easy');
 assert.equal(c.planTypeFromAssignment('Лёгкий бег 60 минут. Интервальные серии не выполнять.'),'easy');
});

test('skiing mentioned as an option, prohibition, warmup or context does not take over a run',()=>{
 const c=withActual([mondayRun,skiWorkout]);
 for(const details of [
  '50 минут лёгкого бега. Дополнительно можно 20 минут на лыжах.',
  '50 минут лёгкого бега + лыжи 20 минут дополнительно.',
  'Без лыж. 50 минут лёгкого бега в Z2.',
  'Если снежно, можно лыжи. 50 минут легко в Z2.',
  'Лыжи не добавлять. 50 минут легко в Z2.',
  'Разминка 10 минут на лыжах. Основной блок: 50 минут лёгкого бега.',
  'После вчерашних лыж. 50 минут лёгкого бега.',
 ]) {
  const d=skiDay(details,{focus:'Кросс'});
  assert.equal(c.planCompletionWorkoutsForDay(d).length,1,details);
  assert.equal(c.planCompletionWorkoutsForDay(d)[0].id,'run',details);
 }
 const rest=skiDay('Полный отдых. Можно 20 минут на лыжах.',{focus:'Отдых'});
 assert.equal(c.planCompletionWorkoutsForDay(rest).length,0);
});

test('running records cannot confirm ski intervals, and too-short skiing does not confirm a long assignment',()=>{
 const c=withActual([{...skiWorkout,durationMin:20,distanceKm:5},mondayRun]);
 c.WorkoutComparison={compare(){throw Error('Running comparison must not evaluate skis');}};
 for(const details of ['Лыжные интервалы: 5 × 5 минут через 2 минуты.','Длительная на лыжах 90–100 минут.']) {
  const d=skiDay(details);
  const result=c.evaluatePlanDayExecution(d);
  assert.equal(result.completed,true);assert.equal(result.keyCompleted,false);
  assert.equal(result.typeUncertain,true);
  assert.match(result.comment,/Вид спорта совпадает/);
 }
});
