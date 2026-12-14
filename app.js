const STORAGE_KEY = "training-coach-workouts";
const PROFILE_KEY = "training-coach-profile";
const PLANS_KEY = "training-coach-plans";
const PLANS_BY_WEEK_KEY = "training-coach-plans-by-week";
const ACTIVE_PLAN_SOURCE_KEY = "training-coach-active-plan-source";
const SELECTED_WEEK_KEY = "training-coach-selected-week";
const CURRENT_PLAN_KEY = "training-coach-current-plan";
const PLAN_VIEW_MODE_KEY = "training-coach-plan-view-mode";
const LOAD_CHART_PERIOD_KEY = "training-coach-load-chart-period";
const COACH_PROFILE_KEY = "training-coach-coach-profile";
const ATHLETES_KEY = "training-coach-athletes";
const ACTIVE_ATHLETE_KEY = "training-coach-active-athlete";
const CURRENT_ROLE_KEY = "training-coach-current-role";
const AUTH_ROLE_KEY = "training-coach-login-role";
const DEFAULT_COACH_ID = "coach-belousov-aleksey";
const DEFAULT_ATHLETE_ID = "athlete-belousov-aleksey";
const WORKOUT_SYNC_INTERVAL_MS = 5 * 60000;
const POLAR_SYNC_INTERVAL_MS = 10 * 60000;
const API_BASE_URL = window.location.protocol === "file:" ? "http://127.0.0.1:8765" : "";
const WORKOUT_TYPE_OPTIONS = [
  ["auto", "Авто"],
  ["interval", "Интервалы"],
  ["tempo", "Темпо"],
  ["long", "Длительная"],
  ["recovery", "Восстановление"],
  ["easy", "Кросс"],
  ["cross", "Кросс-тренинг"],
];
const WORKOUT_FEEDBACK_OPTIONS = [
  ["", "Не указано"],
  ["very_easy", "Очень легко"],
  ["easy", "Легко"],
  ["normal", "Нормально"],
  ["hard", "Тяжело"],
  ["very_hard", "Очень тяжело"],
];
const HR_ZONE_BOUNDARY_FIELDS = ["z1Max", "z2Max", "z3Max", "z4Max"];

const state = {
  workouts: loadJson(STORAGE_KEY, []),
  plans: loadJson(PLANS_KEY, {}),
  plansByWeek: loadJson(PLANS_BY_WEEK_KEY, {}),
  activePlanSource: loadJson(ACTIVE_PLAN_SOURCE_KEY, "json"),
  selectedWeekStart: loadJson(SELECTED_WEEK_KEY, currentWeekKey()),
  planViewMode: loadJson(PLAN_VIEW_MODE_KEY, "detailed"),
  loadChartPeriod: loadJson(LOAD_CHART_PERIOD_KEY, "day"),
  coachProfile: loadJson(COACH_PROFILE_KEY, {
    id: DEFAULT_COACH_ID,
    name: "Белоусов Алексей",
  }),
  athletes: loadJson(ATHLETES_KEY, []),
  activeAthleteId: loadJson(ACTIVE_ATHLETE_KEY, DEFAULT_ATHLETE_ID),
  currentRole: loadJson(CURRENT_ROLE_KEY, "coach"),
  auth: {
    enabled: false,
    authenticated: false,
    role: "",
    athleteId: "",
    coachId: "",
    coachName: "",
    coachRegistrationAllowed: false,
    coachRegistrationRequiresCode: false,
  },
  planReview: null,
  profile: loadJson(PROFILE_KEY, defaultAthleteProfile()),
};

let authRegisterMode = false;
let workoutFolderSyncInProgress = false;
let connectedIntegrationsSyncInProgress = false;
let runalyzeTokenEditing = false;

function defaultAthleteProfile(name = "") {
  return {
    name,
    goal: "Поддержание формы",
    targetDistance: "10k",
    athleteLevel: "intermediate",
    ageGroup: "adult",
    prepPhase: "auto",
    prepPhaseStartedAt: "",
    prepPhasePlannedWeeks: 0,
    nextPrepPhase: "",
    phaseHistory: [],
    raceDate: "",
    raceDistance: "",
    raceName: "",
    raceHistory: [],
    photoDataUrl: "",
    planningMode: "normal",
    subjectiveFatigue: 3,
    subjectiveFatigueNotes: "",
    subjectiveFatigueUpdatedAt: "",
    maxHr: 185,
    restHr: 50,
    hrZoneMode: "default",
    hrZoneBoundaries: [],
    daysPerWeek: 4,
    constraints: "",
  };
}

function normalizeAthleteProfile(profile, fallbackName = "") {
  const normalized = { ...defaultAthleteProfile(fallbackName), ...(profile || {}) };
  if (!normalized.name) normalized.name = fallbackName;
  if (!normalized.athleteLevel) normalized.athleteLevel = "intermediate";
  if (!normalized.ageGroup) normalized.ageGroup = "adult";
  normalized.subjectiveFatigue = normalizeSubjectiveFatigueValue(normalized.subjectiveFatigue);
  normalized.subjectiveFatigueNotes = String(normalized.subjectiveFatigueNotes || "").trim();
  normalized.subjectiveFatigueUpdatedAt = String(normalized.subjectiveFatigueUpdatedAt || "").trim();
  normalized.prepPhaseStartedAt = normalizeDateInput(normalized.prepPhaseStartedAt);
  normalized.prepPhasePlannedWeeks = Math.max(0, Math.round(Number(normalized.prepPhasePlannedWeeks) || 0));
  normalized.nextPrepPhase = validPreparationPhaseId(normalized.nextPrepPhase) ? normalized.nextPrepPhase : "";
  normalized.phaseHistory = normalizePhaseHistory(normalized.phaseHistory);
  normalized.raceHistory = normalizeRaceHistory(normalized.raceHistory);
  return normalized;
}

function normalizeDateInput(value) {
  const date = dateFromAny(value);
  return date && !Number.isNaN(date.getTime()) ? toDateInputValue(date) : "";
}

function validPreparationPhaseId(value) {
  return ["base", "speed", "specific", "taper", "recovery"].includes(String(value || ""));
}

function normalizePhaseHistory(history) {
  const normalized = (Array.isArray(history) ? history : [])
    .map((item) => {
      const phase = String(item?.phase || item?.id || "");
      const start = normalizeDateInput(item?.start || item?.startedAt);
      const end = normalizeDateInput(item?.end || item?.endedAt);
      if (!validPreparationPhaseId(phase) || !start) return null;
      return { phase, start, end: end || null };
    })
    .filter(Boolean)
    .sort((a, b) => a.start.localeCompare(b.start));

  const unique = new Map();
  normalized.forEach((item) => unique.set(item.phase + "|" + item.start, item));
  return [...unique.values()];
}

function normalizeRaceHistory(history) {
  const normalized = (Array.isArray(history) ? history : [])
    .map((item) => {
      const date = normalizeDateInput(item?.date);
      if (!date) return null;
      const distance = String(item?.distance || "").trim();
      return {
        date,
        name: String(item?.name || "").trim(),
        distance,
        status: String(item?.status || "past_target").trim(),
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.date.localeCompare(b.date));

  const unique = new Map();
  normalized.forEach((item) => unique.set(item.date + "|" + item.distance + "|" + item.name, item));
  return [...unique.values()];
}

function previousDateInput(value) {
  const date = dateFromAny(value);
  if (!date || Number.isNaN(date.getTime())) return toDateInputValue(new Date());
  date.setDate(date.getDate() - 1);
  return toDateInputValue(date);
}

function syncPreparationPhaseHistory(previousProfile, nextProfile) {
  const previousPhase = validPreparationPhaseId(previousProfile?.prepPhase) ? previousProfile.prepPhase : "";
  const previousStart = normalizeDateInput(previousProfile?.prepPhaseStartedAt);
  const nextPhase = validPreparationPhaseId(nextProfile?.prepPhase) ? nextProfile.prepPhase : "";
  const nextStart = normalizeDateInput(nextProfile?.prepPhaseStartedAt);
  let history = normalizePhaseHistory(previousProfile?.phaseHistory);

  if (previousPhase && previousStart && !history.some((item) => item.phase === previousPhase && item.start === previousStart)) {
    history.push({ phase: previousPhase, start: previousStart, end: null });
  }

  if (previousPhase === nextPhase && previousStart && nextStart && previousStart !== nextStart) {
    history = history.map((item) =>
      item.phase === previousPhase && item.start === previousStart && !item.end
        ? { ...item, start: nextStart }
        : item
    );
  } else if (previousPhase && previousStart && previousPhase !== nextPhase) {
    const closeAt = previousDateInput(nextStart || toDateInputValue(new Date()));
    history = history.map((item) =>
      item.phase === previousPhase && item.start === previousStart && !item.end
        ? { ...item, end: closeAt < item.start ? item.start : closeAt }
        : item
    );
  }

  if (nextPhase && nextStart) {
    const existing = history.find((item) => item.phase === nextPhase && item.start === nextStart);
    if (existing) existing.end = null;
    else history.push({ phase: nextPhase, start: nextStart, end: null });
  }

  return normalizePhaseHistory(history);
}

function syncRaceHistory(previousProfile, nextProfile) {
  const history = normalizeRaceHistory(previousProfile?.raceHistory);
  const previousRace = {
    date: normalizeDateInput(previousProfile?.raceDate),
    distance: String(previousProfile?.raceDistance || previousProfile?.targetDistance || "").trim(),
    name: String(previousProfile?.raceName || "").trim(),
    status: "past_target",
  };
  const nextRaceDate = normalizeDateInput(nextProfile?.raceDate);

  if (previousRace.date && previousRace.date !== nextRaceDate) history.push(previousRace);
  return normalizeRaceHistory(history);
}

function normalizeSubjectiveFatigueValue(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 3;
  return Math.min(5, Math.max(1, Math.round(number)));
}

function subjectiveFatigueLabel(value = state.profile.subjectiveFatigue) {
  const fatigue = normalizeSubjectiveFatigueValue(value);
  return {
    1: "1/5 · свежий",
    2: "2/5 · легкая усталость",
    3: "3/5 · нормально",
    4: "4/5 · уставший",
    5: "5/5 · сильная усталость",
  }[fatigue];
}

function subjectiveFatigueGuidance(value = state.profile.subjectiveFatigue) {
  const fatigue = normalizeSubjectiveFatigueValue(value);
  if (fatigue <= 2) return "Субъективно запас хороший: не снижать неделю только из-за высокого TRIMP, если нет других признаков перегруза.";
  if (fatigue === 3) return "Состояние обычное: сопоставлять TRIMP, динамику нагрузки и качество последних тренировок.";
  if (fatigue === 4) return "Есть заметная усталость: осторожнее с ростом объема и количеством тяжелых стимулов.";
  return "Сильная усталость: приоритет восстановления, снизить объем и интенсивность до нормализации состояния.";
}


function athleteSnapshotFromCurrent(base = {}) {
  const profile = normalizeAthleteProfile(state.profile, base.name || "Белоусов Алексей");
  return {
    id: base.id || createAthleteId(profile.name),
    name: profile.name || base.name || "Спортсмен",
    notes: base.notes || "",
    auth: normalizeAthleteAuth(base.auth),
    telegram: normalizeAthleteTelegram(base.telegram),
    isSelf: Boolean(base.isSelf),
    createdAt: base.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    profile,
    workouts: dedupeWorkouts(state.workouts || []).sort((a, b) => new Date(b.date) - new Date(a.date)),
    plans: state.plans || {},
    plansByWeek: state.plansByWeek || {},
    activePlanSource: state.activePlanSource || "json",
    selectedWeekStart: state.selectedWeekStart || currentWeekKey(),
  };
}

function normalizeAthlete(athlete, index = 0) {
  const name = String(athlete?.name || athlete?.profile?.name || (index === 0 ? "Белоусов Алексей" : "Спортсмен")).trim();
  const profile = normalizeAthleteProfile(athlete?.profile, name);
  profile.name = profile.name || name;
  return {
    id: String(athlete?.id || (index === 0 ? DEFAULT_ATHLETE_ID : createAthleteId(name))).trim(),
    name: profile.name || name,
    notes: String(athlete?.notes || "").trim(),
    auth: normalizeAthleteAuth(athlete?.auth),
    telegram: normalizeAthleteTelegram(athlete?.telegram),
    isSelf: athlete?.id === DEFAULT_ATHLETE_ID,
    createdAt: athlete?.createdAt || new Date().toISOString(),
    updatedAt: athlete?.updatedAt || new Date().toISOString(),
    profile,
    workouts: dedupeWorkouts(Array.isArray(athlete?.workouts) ? athlete.workouts : []).sort((a, b) => new Date(b.date) - new Date(a.date)),
    plans: athlete?.plans && typeof athlete.plans === "object" ? athlete.plans : {},
    plansByWeek: athlete?.plansByWeek && typeof athlete.plansByWeek === "object" ? athlete.plansByWeek : {},
    activePlanSource: athlete?.activePlanSource || "json",
    selectedWeekStart: athlete?.selectedWeekStart || currentWeekKey(),
  };
}

function sanitizeAthletesForIsolation(athletes) {
  const normalized = Array.isArray(athletes) ? athletes.map(normalizeAthlete) : [];
  const selfAthlete = normalized.find((athlete) => athlete.id === DEFAULT_ATHLETE_ID);
  const selfFingerprint = workoutsFingerprint(selfAthlete?.workouts);
  return normalized.map((athlete) => {
    const isSelf = athlete.id === DEFAULT_ATHLETE_ID;
    const copiedSelfWorkouts = !isSelf && selfFingerprint && workoutsFingerprint(athlete.workouts) === selfFingerprint;
    return {
      ...athlete,
      isSelf,
      workouts: copiedSelfWorkouts ? [] : athlete.workouts,
    };
  });
}

function workoutsFingerprint(workouts) {
  if (!Array.isArray(workouts) || !workouts.length) return "";
  return JSON.stringify(
    workouts
      .map((workout) => [
        workout?.date || "",
        workout?.source || "",
        workout?.durationMin || "",
        workout?.distanceKm || "",
        workout?.load || "",
      ].join("|"))
      .sort()
  );
}

function normalizeAthleteAuth(auth) {
  if (!auth || typeof auth !== "object") return {};
  return {
    accessCode: String(auth.accessCode || "").trim().toUpperCase(),
    updatedAt: String(auth.updatedAt || "").trim(),
  };
}

function normalizeAthleteTelegram(telegram) {
  if (!telegram || typeof telegram !== "object") return {};
  return {
    chatId: String(telegram.chatId || "").trim(),
    bindCode: String(telegram.bindCode || "").trim().toUpperCase(),
    username: String(telegram.username || "").trim(),
    firstName: String(telegram.firstName || "").trim(),
    lastName: String(telegram.lastName || "").trim(),
    linkedAt: String(telegram.linkedAt || "").trim(),
  };
}

function migrateAthleteState() {
  state.coachProfile = {
    id: state.coachProfile?.id || DEFAULT_COACH_ID,
    name: state.coachProfile?.name || "Белоусов Алексей",
  };

  if (!Array.isArray(state.athletes) || !state.athletes.length) {
    const profile = normalizeAthleteProfile(state.profile, "Белоусов Алексей");
    profile.name = profile.name || "Белоусов Алексей";
    state.profile = profile;
    state.athletes = [
      athleteSnapshotFromCurrent({
        id: DEFAULT_ATHLETE_ID,
        name: "Белоусов Алексей",
        isSelf: true,
      }),
    ];
    state.activeAthleteId = DEFAULT_ATHLETE_ID;
  } else {
    state.athletes = sanitizeAthletesForIsolation(state.athletes);
  }

  if (!state.athletes.some((athlete) => athlete.id === state.activeAthleteId)) {
    state.activeAthleteId = state.athletes[0]?.id || DEFAULT_ATHLETE_ID;
  }
  if (!["coach", "student"].includes(state.currentRole)) state.currentRole = "coach";
  persistAthleteState({ backend: false });
}

function activeAthlete() {
  return state.athletes.find((athlete) => athlete.id === state.activeAthleteId) || state.athletes[0] || null;
}

function syncActiveAthleteFromState() {
  if (!Array.isArray(state.athletes) || !state.athletes.length) return;
  const index = state.athletes.findIndex((athlete) => athlete.id === state.activeAthleteId);
  if (index === -1) return;
  const previous = state.athletes[index];
  const selfAthlete = state.athletes.find((athlete) => athlete.id === DEFAULT_ATHLETE_ID);
  const selfFingerprint = workoutsFingerprint(selfAthlete?.workouts);
  const currentWorkouts = dedupeWorkouts(state.workouts || []).sort((a, b) => new Date(b.date) - new Date(a.date));
  const shouldDropCopiedSelfWorkouts =
    previous.id !== DEFAULT_ATHLETE_ID &&
    selfFingerprint &&
    workoutsFingerprint(currentWorkouts) === selfFingerprint;
  state.athletes[index] = {
    ...athleteSnapshotFromCurrent(previous),
    id: previous.id,
    name: state.profile.name || previous.name,
    notes: previous.notes || "",
    auth: normalizeAthleteAuth(previous.auth),
    telegram: normalizeAthleteTelegram(previous.telegram),
    isSelf: previous.id === DEFAULT_ATHLETE_ID,
    createdAt: previous.createdAt,
    workouts: shouldDropCopiedSelfWorkouts ? [] : currentWorkouts,
  };
  state.athletes = sanitizeAthletesForIsolation(state.athletes);
}

function applyActiveAthleteState() {
  const athlete = activeAthlete();
  if (!athlete) return;
  const normalized = normalizeAthlete(athlete);
  state.activeAthleteId = normalized.id;
  state.profile = normalizeAthleteProfile(normalized.profile, normalized.name);
  state.workouts = dedupeWorkouts(normalized.workouts || []).sort((a, b) => new Date(b.date) - new Date(a.date));
  state.plans = normalized.plans || {};
  state.plansByWeek = normalized.plansByWeek || {};
  state.activePlanSource = normalized.activePlanSource || "json";
  state.selectedWeekStart = normalized.selectedWeekStart || currentWeekKey();
  state.planReview = null;
  saveLegacyAthleteState();
}

function persistAthleteState({ backend = true } = {}) {
  state.athletes = sanitizeAthletesForIsolation(state.athletes);
  saveJson(COACH_PROFILE_KEY, state.coachProfile);
  saveJson(ATHLETES_KEY, state.athletes);
  saveJson(ACTIVE_ATHLETE_KEY, state.activeAthleteId);
  saveJson(CURRENT_ROLE_KEY, state.currentRole);
  if (backend) saveBackendState();
}

function createAthleteId(name) {
  const slug = String(name || "athlete")
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[^a-zа-я0-9]+/gi, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "athlete";
  return `${slug}-${Date.now().toString(36)}`;
}

function isCoachRole() {
  if (state.auth.enabled) return state.auth.authenticated && state.auth.role === "coach";
  return state.currentRole !== "student";
}

function isSelfAthlete() {
  return Boolean(activeAthlete()?.isSelf);
}

function canImportWorkouts() {
  return !isCoachRole();
}

function canUsePolar() {
  return canImportWorkouts();
}

function canUseIntegrations() {
  return canImportWorkouts();
}

const views = document.querySelectorAll(".view");
const navItems = document.querySelectorAll(".nav-item");
const fileInput = document.querySelector("#fileInput");
const dropzone = document.querySelector("#dropzone");
const selectWorkoutFilesButton = document.querySelector("#selectWorkoutFiles");
const importLog = document.querySelector("#importLog");
const importDiagnostics = document.querySelector("#importDiagnostics");
const workoutList = document.querySelector("#workoutList");
const manualForm = document.querySelector("#manualForm");
const settingsForm = document.querySelector("#settingsForm");
const coachPasswordPanel = document.querySelector("#coachPasswordPanel");
const coachPasswordForm = document.querySelector("#coachPasswordForm");
const planJsonInput = document.querySelector("#planJsonInput");
const planEditModal = document.querySelector("#planEditModal");
const planEditForm = document.querySelector("#planEditForm");
let planEditContext = null;
const profilePhotoInput = document.querySelector("#profilePhotoInput");
const profilePhotoPreview = document.querySelector("#profilePhotoPreview");
const sidebarProfilePhoto = document.querySelector("#sidebarProfilePhoto");
const selectProfilePhotoButton = document.querySelector("#selectProfilePhoto");
const removeProfilePhotoButton = document.querySelector("#removeProfilePhoto");
const useDefaultHrZonesButton = document.querySelector("#useDefaultHrZones");
const integrationsStatus = document.querySelector("#integrationsStatus");
const polarStatus = document.querySelector("#polarStatus");
const polarHint = document.querySelector("#polarHint");
const connectPolarButton = document.querySelector("#connectPolar");
const syncPolarButton = document.querySelector("#syncPolar");
const disconnectPolarButton = document.querySelector("#disconnectPolar");
const stravaStatus = document.querySelector("#stravaStatus");
const stravaHint = document.querySelector("#stravaHint");
const connectStravaButton = document.querySelector("#connectStrava");
const syncStravaButton = document.querySelector("#syncStrava");
const syncRunalyzeButton = document.querySelector("#syncRunalyze");
const runalyzeStatus = document.querySelector("#runalyzeStatus");
const runalyzeHint = document.querySelector("#runalyzeHint");
const runalyzeTokenForm = document.querySelector("#runalyzeTokenForm");
const runalyzeTokenInput = document.querySelector("#runalyzeToken");
const runalyzeManageActions = document.querySelector("#runalyzeManageActions");
const changeRunalyzeTokenButton = document.querySelector("#changeRunalyzeToken");
const disconnectRunalyzeButton = document.querySelector("#disconnectRunalyze");
const rolePanel = document.querySelector("#rolePanel");
const studentManager = document.querySelector("#studentManager");
const studentModal = document.querySelector("#studentModal");
const studentForm = document.querySelector("#studentForm");
const authGate = document.querySelector("#authGate");
const authForm = document.querySelector("#authForm");
const logoutButton = document.querySelector("#logoutButton");

init();

async function init() {
  document.body.classList.add("auth-pending");
  wireAuth();
  wireNavigation();
  wireImport();
  wireIntegrations();
  wireForms();
  wireStudentManagement();

  const auth = await loadAuthStatus();
  applyAuthState(auth);
  if (state.auth.enabled && !state.auth.authenticated) {
    showAuthGate();
    return;
  }

  if (authGate) authGate.hidden = true;
  resetRuntimeStateForAuthLoad();
  await loadBackendState();
  migrateAthleteState();
  applyActiveAthleteState();
  if (state.auth.role) state.currentRole = state.auth.role;
  if (!state.auth.enabled) saveBackendState();
  dedupeStoredWorkouts();
  hydrateProfile();
  renderAll();
  restoreCurrentPlanOrGenerate();
  hideAuthGate();

  runStartupBackgroundSync();
  setInterval(() => syncWorkoutFolderChanges(), WORKOUT_SYNC_INTERVAL_MS);
  setInterval(() => syncConnectedIntegrations({ automatic: true }), POLAR_SYNC_INTERVAL_MS);
}

async function runStartupBackgroundSync() {
  try {
    if (!canImportWorkouts()) {
      await refreshPolarStatus();
      return;
    }
    setAiStatus("Идет фоновая проверка новых тренировок...", "");
    const folderAccepted = await syncWorkoutFolderChanges({ render: false });
    await refreshPolarStatus();
    const polarAccepted = await syncConnectedIntegrations({ automatic: true, render: false });
    setAiStatus("Идет уточнение данных тренировок...", "");
    await enrichKnownCsvWorkouts();
    hydrateProfile();
    renderAll();
    restoreCurrentPlanOrGenerate();
    const added = folderAccepted + polarAccepted;
    setAiStatus(added ? `Данные обновлены: добавлено ${added} тренировок.` : "", added ? "ok" : "");
  } catch (error) {
    setAiStatus(`Фоновая загрузка тренировок: ${error.message}`, "error");
  }
}
function dedupeStoredWorkouts() {
  const before = state.workouts.length;
  state.workouts = dedupeWorkouts(state.workouts).sort((a, b) => new Date(b.date) - new Date(a.date));
  if (state.workouts.length !== before) {
    persistWorkouts();
  }
}

function wireNavigation() {
  navItems.forEach((item) => {
    item.addEventListener("click", () => showView(item.dataset.view));
  });

  workoutList?.addEventListener("change", handleWorkoutTypeChange);
  workoutList?.addEventListener("click", handleWorkoutFeedbackClick);
  document.querySelector("#loadPeriodControls")?.addEventListener("change", handleLoadChartPeriodChange);
  document.querySelector("#openImport").addEventListener("click", () => showView("import"));
  document.querySelector("#generatePlan").addEventListener("click", selectLocalPlan);
  document.querySelector("#adjustPlan").addEventListener("click", adjustDisplayedPlan);
  document.querySelector("#adjustLocalPlan").addEventListener("click", adjustPlanLocally);
  document.querySelector("#adjustJsonPlan").addEventListener("click", reloadJsonPlan);
  document.querySelector("#reviewAiPlan")?.addEventListener("click", reviewCurrentPlanWithAi);
  document.querySelector("#generateAiPlan")?.addEventListener("click", selectAiPlan);
  document.querySelector("#loadPlanJson").addEventListener("click", selectJsonPlan);
  document.querySelector("#togglePlanDensity").addEventListener("click", togglePlanDensity);
  document.querySelector("#previousWeek").addEventListener("click", () => changeSelectedWeek(-7));
  document.querySelector("#nextWeek").addEventListener("click", () => changeSelectedWeek(7));
  document.querySelector("#currentWeek").addEventListener("click", () => selectWeek(currentWeekKey()));
  planJsonInput.addEventListener("change", handlePlanJsonFile);
  document.querySelector("#exportPlanJson")?.addEventListener("click", exportCurrentPlanJson);
  document.querySelector("#copyPrompt").addEventListener("click", copyPrompt);
  document.querySelector("#clearData").addEventListener("click", clearWorkouts);
  document.querySelector("#planGrid")?.addEventListener("click", handlePlanGridClick);
  document.querySelector("#cancelPlanEdit")?.addEventListener("click", closePlanEditModal);
  planEditModal?.addEventListener("click", (event) => {
    if (event.target === planEditModal) closePlanEditModal();
  });
  planEditForm?.addEventListener("submit", saveEditedPlanDay);
  planEditForm?.addEventListener("input", syncStructuredPlanEditor);
  planEditForm?.addEventListener("change", syncStructuredPlanEditor);
  document.addEventListener("keydown", (event) => {
    if (!planEditModal || planEditModal.hidden) return;
    if (event.key === "Escape") { event.preventDefault(); closePlanEditModal(); }
    if (event.key === "Tab") {
      const fields = [...planEditForm.querySelectorAll("button, input, select, textarea")]
        .filter(field => !field.disabled && field.getClientRects().length);
      const first = fields[0], last = fields[fields.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }
  });
}

function wireStudentManagement() {
  rolePanel?.addEventListener("change", handleRolePanelChange);
  rolePanel?.addEventListener("click", handleRolePanelClick);
  studentManager?.addEventListener("click", handleStudentManagerClick);
  studentForm?.addEventListener("submit", saveStudentForm);
  document.querySelector("#cancelStudentEdit")?.addEventListener("click", closeStudentModal);
  studentModal?.addEventListener("click", (event) => {
    if (event.target === studentModal) closeStudentModal();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !studentModal?.hidden) closeStudentModal();
  });
}

function wireAuth() {
  logoutButton?.addEventListener("click", logout);
  authForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = new FormData(authForm);
    const role = data.get("role") || "coach";
    const coachLogin = data.get("coachLogin") || "";
    const password = data.get("password") || "";
    const accessCode = data.get("accessCode") || "";
    const coachName = data.get("coachName") || "";
    const registrationCode = data.get("registrationCode") || "";
    const status = document.querySelector("#authStatus");
    if (status) status.textContent = authRegisterMode ? "Регистрируем тренера..." : "Проверяем доступ...";

    try {
      const endpoint = authRegisterMode ? "/api/auth/register-coach" : "/api/auth/login";
      const response = await fetch(`${API_BASE_URL}${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role, coachLogin, password, accessCode, coachName, registrationCode }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || (authRegisterMode ? "не удалось зарегистрировать тренера" : "не удалось войти"));
      saveJson(AUTH_ROLE_KEY, role);
      authRegisterMode = false;
      applyAuthState(payload.enabled === undefined ? await loadAuthStatus() : payload);
      if (authGate) authGate.hidden = true;
      resetRuntimeStateForAuthLoad();
      await loadBackendState();
      migrateAthleteState();
      applyActiveAthleteState();
      if (state.auth.role) state.currentRole = state.auth.role;
      hydrateProfile();
      renderAll();
      restoreCurrentPlanOrGenerate();
      hideAuthGate();
    } catch (error) {
      if (status) status.textContent = error.message;
    }
  });

  authForm?.addEventListener("change", updateAuthFormMode);
  authForm?.querySelector("[data-toggle-coach-register]")?.addEventListener("click", () => {
    authRegisterMode = !authRegisterMode;
    updateAuthFormMode();
  });
}


async function loadAuthStatus() {
  try {
    const response = await fetch(`${API_BASE_URL}/api/auth/status`);
    if (!response.ok) throw new Error("auth status failed");
    return await response.json();
  } catch {
    return { enabled: true, authenticated: false, role: "", error: "Backend недоступен" };
  }
}

function applyAuthState(payload = {}) {
  state.auth = {
    enabled: Boolean(payload.enabled),
    authenticated: !payload.enabled || Boolean(payload.authenticated),
    role: payload.role || (payload.enabled ? "" : "coach"),
    athleteId: payload.athleteId || "",
    coachId: payload.coachId || "",
    coachName: payload.coachName || "",
    coachConfigured: payload.coachConfigured !== false,
    coachRegistrationAllowed: Boolean(payload.coachRegistrationAllowed),
    coachRegistrationRequiresCode: Boolean(payload.coachRegistrationRequiresCode),
  };
  if (state.auth.role) {
    state.currentRole = state.auth.role === "student" ? "student" : "coach";
    saveJson(CURRENT_ROLE_KEY, state.currentRole);
  }
}


function resetRuntimeStateForAuthLoad() {
  if (!state.auth.enabled || !state.auth.authenticated) return;
  state.workouts = [];
  state.plans = {};
  state.plansByWeek = {};
  state.activePlanSource = "json";
  state.selectedWeekStart = currentWeekKey();
  state.planReview = null;
  state.athletes = [];
  state.activeAthleteId = state.auth.athleteId || DEFAULT_ATHLETE_ID;
  state.currentRole = state.auth.role === "student" ? "student" : "coach";
  state.profile = defaultAthleteProfile();
}

function showAuthGate() {
  globalThis.Diagnostics?.clear();
  document.body.classList.remove("auth-pending");
  document.body.classList.add("auth-required");
  if (authGate) authGate.hidden = false;
  updateAuthFormMode();
  const status = document.querySelector("#authStatus");
  if (status) {
    status.textContent = state.auth.coachConfigured === false
      ? "Пароль тренера не настроен в conf.json."
      : "Войдите как тренер или ученик.";
  }
}


function hideAuthGate() {
  document.body.classList.remove("auth-pending", "auth-required");
  if (authGate) authGate.hidden = true;
}

function updateAuthFormMode() {
  if (!authForm) return;
  const role = authForm.elements.role?.value || loadJson(AUTH_ROLE_KEY, "coach");
  authForm.elements.role.value = role;
  const isStudent = role === "student";
  if (isStudent) authRegisterMode = false;

  authForm.querySelectorAll("[data-coach-login]").forEach((element) => {
    element.hidden = isStudent;
  });
  authForm.querySelectorAll("[data-student-login]").forEach((element) => {
    element.hidden = !isStudent;
  });
  authForm.querySelectorAll("[data-coach-register]").forEach((element) => {
    element.hidden = isStudent || !authRegisterMode;
  });
  authForm.querySelectorAll("[data-registration-code]").forEach((element) => {
    element.hidden = !state.auth.coachRegistrationRequiresCode;
  });

  const submit = authForm.querySelector("#authSubmit");
  if (submit) submit.textContent = authRegisterMode ? "Зарегистрироваться" : "Войти";
  const toggle = authForm.querySelector("[data-toggle-coach-register]");
  if (toggle) {
    toggle.hidden = isStudent || !state.auth.coachRegistrationAllowed;
    toggle.textContent = authRegisterMode ? "Уже есть аккаунт" : "Зарегистрировать тренера";
  }
}


async function logout() {
  globalThis.Diagnostics?.clear();
  globalThis.CoachOverview?.clear();
  try {
    await fetch(`${API_BASE_URL}/api/auth/logout`, { method: "POST" });
  } catch {
    // If the backend is down, reloading still clears the current UI state.
  }
  state.auth = { ...state.auth, authenticated: false, role: "", athleteId: "" };
  localStorage.removeItem(CURRENT_ROLE_KEY);
  window.location.reload();
}

function wireImport() {
  fileInput.addEventListener("change", (event) => handleFiles([...event.target.files]));
  selectWorkoutFilesButton.addEventListener("click", () => {
    if (!canImportWorkouts()) {
      showToast("Импорт тренировок доступен только ученику");
      return;
    }
    fileInput.click();
  });

  ["dragenter", "dragover"].forEach((eventName) => {
    dropzone.addEventListener(eventName, (event) => {
      event.preventDefault();
      dropzone.classList.add("dragover");
    });
  });

  ["dragleave", "drop"].forEach((eventName) => {
    dropzone.addEventListener(eventName, (event) => {
      event.preventDefault();
      dropzone.classList.remove("dragover");
    });
  });

  dropzone.addEventListener("drop", (event) => {
    if (!canImportWorkouts()) {
      showToast("Импорт тренировок доступен только ученику");
      return;
    }
    handleFiles([...event.dataTransfer.files]);
  });
}

function wireIntegrations() {
  connectPolarButton?.addEventListener("click", () => connectIntegration("polar"));
  syncPolarButton?.addEventListener("click", () => syncExternalWorkouts("polar", { automatic: false }));
  disconnectPolarButton?.addEventListener("click", () => disconnectIntegration("polar"));
  connectStravaButton?.addEventListener("click", () => connectIntegration("strava"));
  syncStravaButton?.addEventListener("click", () => syncExternalWorkouts("strava", { automatic: false }));
  syncRunalyzeButton?.addEventListener("click", () => syncExternalWorkouts("runalyze", { automatic: false }));
  runalyzeTokenForm?.addEventListener("submit", saveRunalyzeToken);
  changeRunalyzeTokenButton?.addEventListener("click", beginRunalyzeTokenEdit);
  disconnectRunalyzeButton?.addEventListener("click", () => disconnectIntegration("runalyze"));
}

function connectIntegration(provider) {
  if (!canUseIntegrations()) {
    showToast("Подключение источников доступно только ученику");
    return;
  }
  window.location.href = `${API_BASE_URL}/api/integrations/${provider}/connect`;
}
function wireForms() {
  const today = new Date().toISOString().slice(0, 10);
  coachPasswordForm?.addEventListener("submit", changeCoachPassword);
  manualForm.elements.date.value = today;
  selectProfilePhotoButton.addEventListener("click", () => {
    if (isCoachRole()) return;
    profilePhotoInput.click();
  });
  removeProfilePhotoButton.addEventListener("click", () => {
    if (isCoachRole()) return;
    state.profile.photoDataUrl = "";
    profilePhotoInput.value = "";
    renderProfilePhoto();
  });
  profilePhotoInput.addEventListener("change", handleProfilePhotoFile);
  settingsForm.elements.hrZoneMode?.addEventListener("change", updateHrZoneInputsMode);
  settingsForm.elements.prepPhase?.addEventListener("change", () => {
    if (settingsForm.elements.prepPhase.value !== "auto" && !settingsForm.elements.prepPhaseStartedAt.value) {
      settingsForm.elements.prepPhaseStartedAt.value = toDateInputValue(new Date());
    }
  });
  settingsForm.elements.maxHr?.addEventListener("input", updateDefaultHrZoneInputs);
  settingsForm.elements.restHr?.addEventListener("input", updateDefaultHrZoneInputs);
  useDefaultHrZonesButton?.addEventListener("click", () => {
    settingsForm.elements.hrZoneMode.value = "default";
    fillHrZoneBoundaryInputs(defaultHrZoneBoundaries(profileValuesFromSettingsForm()));
    updateHrZoneInputsMode();
  });

  manualForm.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!canImportWorkouts()) {
      showToast("Добавление тренировок доступно только ученику");
      return;
    }
    const data = new FormData(manualForm);
    const workout = normalizeWorkout({
      source: "manual",
      date: data.get("date"),
      sport: data.get("sport"),
      durationMin: numberOrNull(data.get("duration")),
      distanceKm: numberOrNull(data.get("distance")),
      avgHr: numberOrNull(data.get("avgHr")),
      rpe: numberOrNull(data.get("rpe")),
      notes: data.get("notes"),
    });

    addWorkouts([workout]);
    manualForm.reset();
    manualForm.elements.date.value = today;
    showView("dashboard");
  });

  settingsForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const data = new FormData(settingsForm);
    const hrZones = hrZoneSettingsFromForm(data);
    const previousProfile = normalizeAthleteProfile(state.profile);
    const nextProfile = {
      name: data.get("name").trim(),
      goal: data.get("goal"),
      targetDistance: data.get("targetDistance") || "10k",
      athleteLevel: data.get("athleteLevel") || "intermediate",
      ageGroup: data.get("ageGroup") || "adult",
      prepPhase: data.get("prepPhase") || "auto",
      prepPhaseStartedAt: data.get("prepPhaseStartedAt") || "",
      prepPhasePlannedWeeks: Number(data.get("prepPhasePlannedWeeks")) || 0,
      nextPrepPhase: data.get("nextPrepPhase") || "",
      phaseHistory: previousProfile.phaseHistory,
      raceDate: data.get("raceDate") || "",
      raceDistance: data.get("raceDistance") || "",
      raceName: data.get("raceName").trim(),
      raceHistory: previousProfile.raceHistory,
      photoDataUrl: state.profile.photoDataUrl || "",
      planningMode: data.get("planningMode") || "normal",
      subjectiveFatigue: canEditSubjectiveState() ? normalizeSubjectiveFatigueValue(data.get("subjectiveFatigue")) : normalizeSubjectiveFatigueValue(state.profile.subjectiveFatigue),
      subjectiveFatigueNotes: canEditSubjectiveState() ? String(data.get("subjectiveFatigueNotes") || "").trim() : String(state.profile.subjectiveFatigueNotes || "").trim(),
      subjectiveFatigueUpdatedAt: canEditSubjectiveState() ? new Date().toISOString() : String(state.profile.subjectiveFatigueUpdatedAt || ""),
      maxHr: Number(data.get("maxHr")) || 185,
      restHr: Number(data.get("restHr")) || 50,
      hrZoneMode: hrZones.mode,
      hrZoneBoundaries: hrZones.boundaries,
      daysPerWeek: Number(data.get("daysPerWeek")) || 4,
      constraints: data.get("constraints").trim(),
    };
    nextProfile.phaseHistory = syncPreparationPhaseHistory(previousProfile, nextProfile);
    nextProfile.raceHistory = syncRaceHistory(previousProfile, nextProfile);
    state.profile = normalizeAthleteProfile(nextProfile);
    saveJson(PROFILE_KEY, state.profile);
    saveBackendState();
    hydrateProfile();
    renderAll();
    if (isCoachRole()) {
      generatePlan();
    } else {
      restoreCurrentPlanOrGenerate();
    }
    showToast(data.get("hrZoneMode") === "custom" && hrZones.mode !== "custom"
      ? "Профиль сохранен, но пульсовые зоны возвращены к HRR по умолчанию: границы должны возрастать между пульсом покоя и максимумом"
      : "Профиль сохранен");
  });
}

async function changeCoachPassword(event) {
  event.preventDefault();
  if (!isCoachRole() || !state.auth.enabled) return;

  const data = new FormData(coachPasswordForm);
  const currentPassword = String(data.get("currentPassword") || "");
  const newPassword = String(data.get("newPassword") || "");
  const confirmPassword = String(data.get("confirmPassword") || "");
  if (newPassword.length < 8) {
    showToast("Новый пароль должен содержать не менее 8 символов");
    return;
  }
  if (newPassword !== confirmPassword) {
    showToast("Подтверждение нового пароля не совпадает");
    return;
  }

  const submitButton = coachPasswordForm.querySelector('button[type="submit"]');
  if (submitButton) {
    submitButton.disabled = true;
    submitButton.textContent = "Сохраняем...";
  }
  try {
    const response = await fetch(`${API_BASE_URL}/api/auth/change-password`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ currentPassword, newPassword, confirmPassword }),
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "Не удалось изменить пароль");
    coachPasswordForm.reset();
    showToast("Пароль изменён. Остальные сеансы тренера завершены.");
  } catch (error) {
    showToast(error.message);
  } finally {
    if (submitButton) {
      submitButton.disabled = false;
      submitButton.textContent = "Изменить пароль";
    }
  }
}

async function handleProfilePhotoFile(event) {
  if (isCoachRole()) {
    profilePhotoInput.value = "";
    return;
  }
  const file = event.target.files?.[0];
  if (!file) return;
  if (!file.type.startsWith("image/")) {
    showToast("Выберите файл изображения");
    profilePhotoInput.value = "";
    return;
  }

  try {
    state.profile.photoDataUrl = await resizeImageToDataUrl(file, 512);
    renderProfilePhoto();
  } catch {
    showToast("Не удалось загрузить фото");
    profilePhotoInput.value = "";
  }
}

function resizeImageToDataUrl(file, maxSize) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = () => {
      const image = new Image();
      image.onerror = reject;
      image.onload = () => {
        const scale = Math.min(1, maxSize / Math.max(image.width, image.height));
        const width = Math.max(1, Math.round(image.width * scale));
        const height = Math.max(1, Math.round(image.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d");
        context.drawImage(image, 0, 0, width, height);
        resolve(canvas.toDataURL("image/jpeg", 0.86));
      };
      image.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function showView(viewId) {
  const leavingRoster = document.querySelector("#students").classList.contains("active") && viewId !== "students";
  if (viewId === "students" && !isCoachRole()) viewId = "dashboard";
  if (!canImportWorkouts() && ["import", "manual"].includes(viewId)) {
    viewId = "dashboard";
  }
  hideAdjustChoice();
  views.forEach((view) => view.classList.toggle("active", view.id === viewId));
  navItems.forEach((item) => item.classList.toggle("active", item.dataset.view === viewId));
  if (leavingRoster && viewId === "plan") restoreCurrentPlanOrGenerate();
  if (viewId === "students") globalThis.CoachOverview?.refresh();
  if (viewId === "dashboard") renderBars();
  if (viewId === "diagnostics") Diagnostics.refresh(); else Diagnostics.clear();
  if (viewId === "import") {
    refreshImportViewStatus();
  }
}

async function refreshImportViewStatus() {
  renderImportDiagnostics();
  if (!canUsePolar()) {
    updatePolarUi({ configured: false, connected: false, unavailable: false });
    return;
  }
  if (polarStatus) polarStatus.textContent = "Проверяем подключение Polar Flow...";
  if (polarHint) polarHint.textContent = "Статус обновляется отдельно от фоновой синхронизации.";
  await refreshPolarStatus();
}

async function handleFiles(files) {
  if (!files.length) return;
  if (!canImportWorkouts()) {
    showToast("Импорт тренировок доступен только ученику");
    fileInput.value = "";
    return;
  }

  const results = [];
  for (const file of files) {
    try {
      const text = await file.text();
      const parsed = parseWorkoutFile(file.name, text);
      const summary = addWorkouts(parsed, false);
      if (summary.accepted > 0) {
        results.push(`Импортировано: ${file.name} (${summary.accepted})`);
      } else if (summary.duplicates > 0) {
        results.push(`Новых тренировок нет: ${file.name} (${summary.duplicates} уже были загружены)`);
      } else {
        results.push(`Тренировки не добавлены: ${file.name}. Проверьте колонки даты и длительности.`);
      }
      if (summary.skipped > 0) {
        results.push(`Пропущено строк: ${summary.skipped} без даты или длительности.`);
      }
    } catch (error) {
      results.push(`Не удалось прочитать ${file.name}: ${error.message}`);
    }
  }

  persistWorkouts();
  await enrichKnownCsvWorkouts();
  autoAdjustActiveLocalPlanIfNeeded();
  renderAll();
  restoreCurrentPlanOrGenerate();
  importLog.innerHTML = results.map((line) => `<div class="log-line">${escapeHtml(line)}</div>`).join("");
  fileInput.value = "";
}

function parseWorkoutFile(fileName, text) {
  const extension = fileName.split(".").pop().toLowerCase();
  if (extension === "tcx" || text.includes("<TrainingCenterDatabase")) return parseTcx(text, fileName);
  if (extension === "gpx" || text.includes("<gpx")) return parseGpx(text, fileName);
  if (extension === "json") return parseJsonWorkouts(text, fileName);
  if (extension === "csv") return parseCsv(text, fileName);
  throw new Error("формат не распознан");
}

function parseTcx(text, fileName) {
  const doc = parseXml(text);
  const activities = descendants(doc, "Activity");
  return activities.map((activity, index) => {
    const laps = descendants(activity, "Lap");
    const lapSignals = analyzeTcxLaps(laps);
    const workoutStructure = extractTcxWorkoutStructure(laps, lapSignals);
    const maxHr = maxTcxLapHeartRate(laps);
    const lapLoad = estimateTcxLapLoad(laps);
    const durationSec = sumNodes(laps, "TotalTimeSeconds");
    const distanceM = sumNodes(laps, "DistanceMeters");
    const avgHr = average(
      laps
        .map((lap) => {
          const hrBlock = firstDescendant(lap, "AverageHeartRateBpm");
          return hrBlock ? textOf(hrBlock, "Value") : "";
        })
        .filter(Boolean)
        .map(Number)
    );
    const avgSpeed = average(
      laps
        .map((lap) => textOf(lap, "AverageSpeed") || textOf(lap, "AvgSpeed"))
        .filter(Boolean)
        .map(Number)
        .map((speed) => (speed <= 12 ? speed * 3.6 : speed))
    );
    const maxSpeed = Math.max(
      0,
      ...laps
        .map((lap) => numberOrNull(textOf(lap, "MaximumSpeed")))
        .filter(Boolean)
        .map((speed) => (speed <= 12 ? speed * 3.6 : speed))
    );
    return normalizeWorkout({
      source: fileName,
      date: textOf(activity, "Id") || new Date().toISOString(),
      sport: activity.getAttribute("Sport") || "Другое",
      durationMin: durationSec ? Math.round(durationSec / 60) : null,
      distanceKm: distanceM ? round(distanceM / 1000, 2) : null,
      speed: avgSpeed || null,
      maxSpeed: maxSpeed || null,
      lapSignals,
      workoutStructure,
      structureAnalyzed: true,
      avgHr: avgHr ? Math.round(avgHr) : null,
      hrMax: maxHr || null,
      load: lapLoad || null,
      loadSource: lapLoad ? "trimp-laps" : "",
      notes: `TCX #${index + 1}`,
    });
  });
}

function maxTcxLapHeartRate(laps) {
  return Math.max(
    0,
    ...laps
      .map((lap) => {
        const hrBlock = firstDescendant(lap, "MaximumHeartRateBpm");
        return hrBlock ? numberOrNull(textOf(hrBlock, "Value")) : null;
      })
      .filter(Boolean)
  );
}

function estimateTcxLapLoad(laps, hrMax = state.profile.maxHr || 185) {
  const segments = laps
    .map((lap) => {
      const durationSec = numberOrNull(textOf(lap, "TotalTimeSeconds")) || 0;
      const hrBlock = firstDescendant(lap, "AverageHeartRateBpm");
      const avgHr = hrBlock ? numberOrNull(textOf(hrBlock, "Value")) : null;
      return { durationMin: durationSec / 60, avgHr };
    })
    .filter((segment) => segment.durationMin > 0 && segment.avgHr > 0);
  return estimateSegmentedTrimpFromHr(segments, hrMax);
}

function parseGpx(text, fileName) {
  const doc = parseXml(text);
  const points = descendants(doc, "trkpt");
  const times = points.map((point) => new Date(textOf(point, "time")).getTime()).filter(Boolean);
  const hrs = points
    .map((point) => firstDescendant(point, "hr"))
    .map((node) => (node ? Number(node.textContent) : null))
    .filter(Boolean);
  const distanceKm = calculateGpxDistance(points);
  const durationMin = times.length > 1 ? Math.round((Math.max(...times) - Math.min(...times)) / 60000) : null;
  return [
    normalizeWorkout({
      source: fileName,
      date: times.length ? new Date(Math.min(...times)).toISOString() : new Date().toISOString(),
      sport: "Другое",
      durationMin,
      distanceKm,
      avgHr: hrs.length ? Math.round(average(hrs)) : null,
      notes: "GPX импорт",
    }),
  ];
}

function parseJsonWorkouts(text, fileName) {
  const raw = JSON.parse(text);
  const items = Array.isArray(raw) ? raw : raw.exercises || raw.workouts || raw.trainingSessions || [raw];
  return items.map((item) =>
    normalizeWorkout({
      source: fileName,
      date: item.date || item.startTime || item.start_time || item.start || item.created,
      sport: item.sport || item.sportName || item.type || item.exercise || "Другое",
      durationMin: minutesFromAny(item.duration || item.durationMin || item.duration_min),
      distanceKm: kmFromAny(item.distance || item.distanceKm || item.distance_km),
      paceMinPerKm: paceFromAny(item.pace || item.avgPace || item.averagePace || item.paceMinPerKm),
      speed: numberOrNull(item.speed || item.avgSpeed || item.averageSpeed || item.average_speed),
      maxSpeed: numberOrNull(item.maxSpeed || item.maximumSpeed || item.max_speed),
      avgHr: numberOrNull(item.avgHr || item.averageHeartRate || item.heart_rate_avg),
      hrMax: numberOrNull(item.hrMax || item.maxHr || item.maximumHeartRate || item.hr_max),
      hrRest: numberOrNull(item.hrRest || item.restHr || item.restingHeartRate || item.hr_rest),
      load: numberOrNull(item.load || item.trainingLoad || item.cardioLoad || item.trimp),
      rpe: numberOrNull(item.rpe),
      notes: item.notes || item.comment || "JSON импорт",
    })
  );
}

function parseCsv(text, fileName) {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines.length < 2) throw new Error("CSV без строк данных");

  const delimiter = detectCsvDelimiter(lines[0]);
  const headers = splitCsvLine(lines[0], delimiter).map(normalizeHeader);
  const workouts = [];
  const sampleHeaderIndex = lines.findIndex((line, index) => index > 0 && looksLikeCsvHeader(splitCsvLine(line, delimiter)));
  const workoutLines = sampleHeaderIndex > -1 ? lines.slice(1, sampleHeaderIndex) : lines.slice(1);
  const intervalSignals = sampleHeaderIndex > -1 ? analyzeCsvSamples(lines.slice(sampleHeaderIndex), delimiter) : null;
  const sampleLoad = intervalSignals?.segmentedLoad || null;

  for (const line of workoutLines) {
    const values = splitCsvLine(line, delimiter);
    const row = Object.fromEntries(headers.map((header, index) => [header, values[index]]));
    const importedLoad = numberOrNull(pick(row, ["training load", "cardio load", "cardio load (trimp)", "trimp", "load", "кардионагрузка", "тренировочная нагрузка"]));
    workouts.push(normalizeWorkout({
      source: fileName,
      date: dateFromCsvRow(row),
      sport: pick(row, ["sport", "type", "exercise", "вид", "спорт"]) || "Другое",
      durationMin: minutesFromAny(pick(row, ["duration", "duration min", "duration_min", "длительность"])),
      distanceKm: kmFromAny(pick(row, ["distance", "distance km", "distance_km", "total distance", "total distance (km)", "дистанция"])),
      paceMinPerKm: paceFromAny(pick(row, ["pace", "pace (min/km)", "avg pace", "average pace", "average pace (min/km)", "avg_pace", "темп", "средний темп"])),
      speed: numberOrNull(pick(row, ["speed", "speed (km/h)", "avg speed", "average speed", "average speed (km/h)", "avg_speed", "скорость", "средняя скорость"])),
      maxSpeed: numberOrNull(pick(row, ["max speed", "maximum speed", "max speed (km/h)", "max_speed", "максимальная скорость"])),
      avgHr: numberOrNull(pick(row, ["avg hr", "average heart rate", "average heart rate (bpm)", "avg_hr", "hr (bpm)", "средний пульс"])),
      hrMax: numberOrNull(pick(row, ["hr max", "max hr", "maximum heart rate", "maximum heart rate (bpm)", "hr_max"])),
      hrRest: numberOrNull(pick(row, ["hr sit", "hr rest", "rest hr", "resting heart rate", "resting heart rate (bpm)", "hr_rest"])),
      load: importedLoad || sampleLoad,
      loadSource: importedLoad ? "" : sampleLoad ? "trimp-samples" : "",
      rpe: numberOrNull(pick(row, ["rpe", "effort"])),
      notes: pick(row, ["notes", "comment", "заметки"]) || "CSV импорт",
      intervalSignals,
    }));
  }

  return workouts;
}

function addWorkouts(workouts, shouldPersist = true) {
  if (!canImportWorkouts()) {
    return { accepted: 0, skipped: 0, duplicates: 0, parsed: Array.isArray(workouts) ? workouts.length : 0 };
  }
  const validIncoming = workouts.filter((workout) => workout.date && workout.durationMin > 0);
  const byIncomingKey = new Map();

  for (const workout of validIncoming) {
    const key = workoutDedupKey(workout);
    const existing = byIncomingKey.get(key);
    byIncomingKey.set(key, existing ? mergeDuplicateWorkouts(existing, workout) : workout);
  }

  const uniqueIncoming = [...byIncomingKey.values()];
  const skipped = workouts.length - validIncoming.length;
  const duplicateRows = validIncoming.length - uniqueIncoming.length;
  const mergeResult = mergeWorkoutLists(state.workouts, uniqueIncoming);
  state.workouts = dedupeWorkouts(mergeResult.workouts).sort((a, b) => new Date(b.date) - new Date(a.date));
  if (shouldPersist) {
    persistWorkouts();
    autoAdjustActiveLocalPlanIfNeeded();
    renderAll();
    restoreCurrentPlanOrGenerate();
  }
  return { accepted: mergeResult.accepted, skipped, duplicates: duplicateRows + mergeResult.duplicates, parsed: workouts.length };
}

function dedupeWorkouts(workouts) {
  return mergeWorkoutLists([], workouts).workouts;
}

function mergeWorkoutLists(existingWorkouts, incomingWorkouts) {
  const merged = [];
  let accepted = 0;
  let duplicates = 0;

  for (const workout of [...(existingWorkouts || []), ...(incomingWorkouts || [])]) {
    if (!workout || !workout.date || !workout.durationMin) continue;
    const existingIndex = findMergeableWorkoutIndex(workout, merged);
    if (existingIndex >= 0) {
      merged[existingIndex] = mergeDuplicateWorkouts(merged[existingIndex], workout);
      duplicates += existingWorkouts.includes(workout) ? 0 : 1;
    } else {
      merged.push(workout);
      accepted += incomingWorkouts.includes(workout) ? 1 : 0;
    }
  }

  return { workouts: merged, accepted, duplicates };
}

function findMergeableWorkoutIndex(workout, candidates) {
  const key = workoutDedupKey(workout);
  const exactIndex = candidates.findIndex((candidate) => (
    workoutsShareProviderId(workout, candidate) || workoutDedupKey(candidate) === key
  ));
  if (exactIndex >= 0) return exactIndex;
  return candidates.findIndex((candidate) => areSimilarImportedWorkouts(workout, candidate));
}

function areSimilarImportedWorkouts(a, b) {
  if (!a || !b) return false;
  if (!isImportedWorkoutPair(a, b)) return false;
  const aDate = dateFromAny(a.date);
  const bDate = dateFromAny(b.date);
  if (!aDate || !bDate || Number.isNaN(aDate.getTime()) || Number.isNaN(bDate.getTime())) return false;
  const sameDay = aDate.toISOString().slice(0, 10) === bDate.toISOString().slice(0, 10);
  const preciseStart = workoutHasStartTime(a.date) && workoutHasStartTime(b.date);
  const closeStart = Math.abs(aDate.getTime() - bDate.getTime()) <= 30 * 60 * 1000;
  if ((preciseStart && !closeStart) || (!preciseStart && !sameDay)) return false;

  const aSport = normalizedSportKey(a.sport);
  const bSport = normalizedSportKey(b.sport);
  const sportCompatible = aSport === bSport || isGenericSport(a.sport) || isGenericSport(b.sport);
  if (!sportCompatible) return false;

  const durationA = Number(a.durationMin) || 0;
  const durationB = Number(b.durationMin) || 0;
  const durationTolerance = Math.max(2, Math.min(durationA, durationB) * 0.05);
  const closeDuration = durationA > 0 && durationB > 0 && Math.abs(durationA - durationB) <= durationTolerance;
  if (!closeDuration) return false;

  const distanceA = Number(a.manualCorrection?.original?.distanceKm ?? a.distanceKm) || 0;
  const distanceB = Number(b.manualCorrection?.original?.distanceKm ?? b.distanceKm) || 0;
  if (distanceA > 0 && distanceB > 0) {
    const distanceTolerance = Math.max(0.25, Math.min(distanceA, distanceB) * 0.03);
    return Math.abs(distanceA - distanceB) <= distanceTolerance;
  }
  return distanceA === 0 || distanceB === 0;
}

function workoutHasStartTime(value) {
  return /[T ][0-9]{1,2}:[0-9]{2}/.test(String(value || ""));
}
function isImportedWorkoutPair(a, b) {
  const aSource = String(a?.source || "");
  const bSource = String(b?.source || "");
  return isExternalWorkout(a) || isExternalWorkout(b) || (sourceLooksLikeWorkoutFile(aSource) && sourceLooksLikeWorkoutFile(bSource));
}

function isExternalWorkout(workout) {
  const source = String(workout?.source || "").trim().toLowerCase();
  return Object.keys(workoutProviderIds(workout)).length > 0
    || source.startsWith("polar:")
    || source.startsWith("strava:")
    || source.startsWith("runalyze:")
    || isPolarLikeWorkout(workout);
}

function isPolarLikeWorkout(workout) {
  const source = String(workout?.source || "");
  return isPolarApiSource(source) || /^Polar_.+\.TCX$/i.test(fileNameFromSource(source)) || /^Polar_.+\.TCX$/i.test(String(workout?.tcxFile || ""));
}

function isPolarApiSource(source) {
  return String(source || "").trim().toLowerCase().startsWith("polar:");
}

function sourceLooksLikeWorkoutFile(source) {
  return /\.(csv|tcx|gpx|json)$/i.test(fileNameFromSource(source));
}
function workoutDedupKey(workout) {
  const providerIds = workoutProviderIds(workout);
  const provider = Object.keys(providerIds).sort()[0];
  if (provider) return provider + "-" + providerIds[provider];
  const date = dateFromAny(workout?.date);
  const dateKey = date && !Number.isNaN(date.getTime()) ? date.toISOString().slice(0, 16) : "";
  const sportKey = normalizedSportKey(workout?.sport);
  const durationKey = Math.round(Number(workout?.durationMin) || 0);
  const distanceKey = round(Number(workout?.manualCorrection?.original?.distanceKm ?? workout?.distanceKm) || 0, 2).toFixed(2);
  return `${dateKey}-${sportKey}-${durationKey}-${distanceKey}`;
}

function workoutProviderIds(workout) {
  const result = {};
  const values = workout?.providerIds;
  if (values && typeof values === "object" && !Array.isArray(values)) {
    for (const [provider, value] of Object.entries(values)) {
      const cleanProvider = String(provider || "").trim().toLowerCase();
      const cleanValue = String(value || "").trim().toLowerCase();
      if (cleanProvider && cleanValue) result[cleanProvider] = cleanValue;
    }
  }
  const polarId = polarExerciseIdFromSource(workout?.source);
  const stravaId = providerActivityIdFromSource(workout?.source, "strava");
  const runalyzeId = providerActivityIdFromSource(workout?.source, "runalyze");
  if (polarId) result.polar = polarId;
  if (stravaId) result.strava = stravaId;
  if (runalyzeId) result.runalyze = runalyzeId;
  return result;
}

function workoutsShareProviderId(a, b) {
  const aIds = workoutProviderIds(a);
  const bIds = workoutProviderIds(b);
  return Object.entries(aIds).some(([provider, value]) => value && bIds[provider] === value);
}

function providerActivityIdFromSource(source, provider) {
  const value = String(source || "").trim();
  const prefix = provider + ":";
  if (!value.toLowerCase().startsWith(prefix.toLowerCase())) return "";
  return value.slice(prefix.length).trim().toLowerCase();
}
function polarExerciseIdFromSource(source) {
  const value = String(source || "").trim();
  const directMatch = value.match(/^Polar:([^/\\]+)$/i);
  if (directMatch) return directMatch[1].toLowerCase();
  const fileName = fileNameFromSource(value);
  const fileMatch = fileName.match(/^Polar_.+_([A-Za-z0-9-]+)\.TCX$/i);
  return fileMatch ? fileMatch[1].toLowerCase() : "";
}

function normalizedSportKey(sport) {
  const value = String(sport || "").trim().toLowerCase();
  if (value.includes("run") || value.includes("бег")) return "running";
  return value || "unknown";
}

function isRunningWorkout(workout) {
  return normalizedSportKey(workout?.sport) === "running";
}

function isGenericSport(sport) {
  return ["", "other", "polar", "unknown"].includes(String(sport || "").trim().toLowerCase());
}

function tcxFileNameFromWorkout(workout) {
  const explicit = String(workout?.tcxFile || "").trim();
  if (explicit) return fileNameFromSource(explicit);
  const sourceName = fileNameFromSource(workout?.source || "");
  return /\.tcx$/i.test(sourceName) ? sourceName : "";
}

function mergeDuplicateWorkouts(a, b) {
  const useB = workoutRichnessScore(b) > workoutRichnessScore(a);
  const base = { ...(useB ? b : a) };
  const other = useB ? a : b;
  const baseTcxFile = tcxFileNameFromWorkout(base);
  const otherTcxFile = tcxFileNameFromWorkout(other);
  if (!base.tcxFile && otherTcxFile) base.tcxFile = otherTcxFile;
  if (!base.tcxFile && baseTcxFile) base.tcxFile = baseTcxFile;
  if (!isPolarApiSource(base.source) && isPolarApiSource(other.source)) {
    base.source = other.source;
    if (other.notes && (!base.notes || /^TCX/i.test(base.notes))) base.notes = other.notes;
  }
  if (other.loadSource === "imported" && other.load && (!base.loadSource || base.loadSource === "duration")) {
    base.load = other.load;
    base.loadSource = other.loadSource;
  }
  if (isGenericSport(base.sport) && other.sport) {
    base.sport = other.sport;
  }
  for (const key of ["intervalSignals", "lapSignals", "workoutStructure", "structureAnalyzed", "avgSpeed", "maxSpeed", "hrMax", "hrRest"]) {
    if (!base[key] && other[key]) base[key] = other[key];
  }
  if (!base.paceSource && other.paceSource) {
    base.paceMinPerKm = other.paceMinPerKm;
    base.pace = other.pace;
    base.paceSource = other.paceSource;
  }
  if ((!base.loadSource || base.loadSource === "duration") && other.loadSource && other.loadSource !== "duration") {
    base.load = other.load;
    base.loadSource = other.loadSource;
  }
  if (!base.workoutTypeOverride && other.workoutTypeOverride) {
    base.workoutTypeOverride = other.workoutTypeOverride;
  }
  if (!base.feedback && other.feedback) {
    base.feedback = other.feedback;
  }
  const providerIds = { ...workoutProviderIds(base), ...workoutProviderIds(other) };
  if (Object.keys(providerIds).length) base.providerIds = providerIds;
  base.workoutType = classifyWorkout(base);
  return globalThis.WorkoutCorrections?.preserve(base, a, b) || base;
}

function workoutRichnessScore(workout) {
  return [
    String(workout?.source || "").toLowerCase().endsWith(".csv") ? 4 : 0,
    workout?.intervalSignals ? 3 : 0,
    workout?.lapSignals ? 2 : 0,
    workout?.workoutStructure ? 4 : 0,
    workout?.paceSource ? 1 : 0,
    workout?.loadSource === "imported" ? 2 : 0,
    String(workout?.loadSource || "").startsWith("trimp-") ? 2 : 0,
  ].reduce((sum, value) => sum + value, 0);
}

function normalizeWorkout(input) {
  const date = input.date ? dateFromAny(input.date) : null;
  const durationMin = Number(input.durationMin) || 0;
  const distanceKm = Number(input.distanceKm) || 0;
  const avgHr = Number(input.avgHr) || null;
  const rpe = Number(input.rpe) || null;
  const avgSpeed = numberOrNull(input.speed);
  const maxSpeed = numberOrNull(input.maxSpeed);
  const hrMax = numberOrNull(input.hrMax) || state.profile.maxHr || 185;
  const hrRest = numberOrNull(input.hrRest) || state.profile.restHr || 50;
  const trimpHrMax = state.profile.maxHr || hrMax;
  const providedLoad = numberOrNull(input.load);
  const providedLoadSource = String(input.loadSource || "").trim();
  const intervalSignals = input.intervalSignals || null;
  const lapSignals = input.lapSignals || null;
  const workoutStructure = input.workoutStructure || null;
  const trimp = estimateTrimp(durationMin, avgHr, trimpHrMax, hrRest);
  const load = Math.round(providedLoad || trimp || durationMin);
  const loadSource = providedLoad ? (providedLoadSource || "imported") : trimp ? "trimp" : "duration";
  const paceFromImportedDistance = paceFromDistanceDuration(distanceKm, durationMin);
  const paceFromImportedSpeed = paceFromSpeed(avgSpeed);
  const paceMinPerKm = input.paceMinPerKm || paceFromImportedDistance || paceFromImportedSpeed || null;
  const explicitPaceSource = String(input.paceSource || "").trim();
  const sourceName = fileNameFromSource(input.source);
  const sourceIsTcx = /\.tcx$/i.test(sourceName);
  const paceSource = input.paceMinPerKm
    ? (explicitPaceSource || (sourceIsTcx ? "tcx" : "imported"))
    : paceFromImportedDistance
      ? (explicitPaceSource || (sourceIsTcx ? "tcx" : "distance-duration"))
      : paceFromImportedSpeed
        ? (explicitPaceSource || "speed")
        : "";
  const isoDate = date && !Number.isNaN(date.getTime()) ? date.toISOString() : "";
  const sport = String(input.sport || "Другое").trim();
  const workout = {
    id: input.manualCorrection && input.id ? input.id : `${isoDate.slice(0, 16)}-${normalizedSportKey(sport)}-${durationMin}-${distanceKm}`,
    source: input.source || "manual",
    providerIds: workoutProviderIds(input),
    tcxFile: input.tcxFile || (/\.tcx$/i.test(fileNameFromSource(input.source)) ? fileNameFromSource(input.source) : ""),
    date: isoDate,
    sport,
    durationMin,
    distanceKm,
    paceMinPerKm,
    pace: paceSource ? formatPace(paceMinPerKm) : "",
    paceSource,
    avgSpeed,
    maxSpeed,
    intervalSignals,
    lapSignals,
    workoutStructure,
    structureAnalyzed: Boolean(input.structureAnalyzed),
    tcxEnrichmentVersion: numberOrNull(input.tcxEnrichmentVersion),
    avgHr,
    hrMax,
    hrRest,
    rpe,
    subjectiveFeeling: numberOrNull(input.subjectiveFeeling),
    load,
    loadSource,
    notes: String(input.notes || "").trim(),
    feedback: normalizeWorkoutFeedback(input.feedback),
    manualCorrection: input.manualCorrection || null,
    workoutTypeOverride: validWorkoutType(input.workoutTypeOverride) ? input.workoutTypeOverride : "",
    workoutType: classifyWorkout({
      sport,
      durationMin,
      distanceKm,
      paceMinPerKm,
      avgSpeed,
      maxSpeed,
      intervalSignals,
      lapSignals,
      avgHr,
      hrMax,
      hrRest,
      rpe,
      load,
      notes: input.notes,
    }),
  };
  return globalThis.WorkoutCorrections?.apply(workout) || workout;
}

function normalizeWorkoutFeedback(feedback) {
  if (!feedback || typeof feedback !== "object") return null;
  const effort = WORKOUT_FEEDBACK_OPTIONS.some(([value]) => value === feedback.effort) ? feedback.effort : "";
  const notes = String(feedback.notes || "").trim();
  const updatedAt = feedback.updatedAt || "";
  if (!effort && !notes) return null;
  return { effort, notes, updatedAt };
}

function estimateTrimp(durationMin, avgHr, hrMax, hrRest) {
  if (!durationMin || !avgHr || !hrMax || hrMax <= hrRest) return 0;
  const hrReserveRatio = clamp((avgHr - hrRest) / (hrMax - hrRest), 0, 1.1);
  return estimateTrimpFromHrr(durationMin, hrReserveRatio);
}

function estimateSegmentedTrimpFromHr(segments, hrMax = state.profile.maxHr || 185, hrRest = state.profile.restHr || 50) {
  if (!Array.isArray(segments) || !segments.length || !hrMax || hrMax <= hrRest) return 0;
  return segments.reduce((sum, segment) => {
    const durationMin = Number(segment.durationMin) || 0;
    const avgHr = Number(segment.avgHr) || 0;
    if (!durationMin || !avgHr) return sum;
    return sum + estimateTrimp(durationMin, avgHr, hrMax, hrRest);
  }, 0);
}

function estimateTrimpFromHrr(durationMin, hrReserveRatio) {
  if (!durationMin || !hrReserveRatio) return 0;
  if (hrReserveRatio <= 0) return 0;
  return durationMin * hrReserveRatio * 0.64 * Math.exp(1.92 * hrReserveRatio);
}

function renderAll() {
  renderUserContext();
  renderMetrics();
  renderGoalCenter();
  renderTodayPlan();
  renderWorkouts();
  renderImportDiagnostics();
  renderBars();
  renderWeekComparison();
  FitnessTrendView.render();
  Diagnostics.refresh();
  renderProfileHrZones();
  renderWorkoutTemplateLibrary();
  renderPlanWeekLabel();
  updatePlanDensityUi();
  document.querySelector("#storageCount").textContent = formatCount(state.workouts.length);
}

function renderUserContext() {
  document.querySelector("#studentsNav").hidden = !isCoachRole();
  if (!isCoachRole()) {
    globalThis.CoachOverview?.clear();
    if (document.querySelector("#students").classList.contains("active")) showView("dashboard");
  } else if (document.querySelector("#students").classList.contains("active")) {
    globalThis.CoachOverview?.refresh();
  }
  document.body.classList.toggle("role-coach", isCoachRole());
  document.body.classList.toggle("role-student", !isCoachRole());
  if (coachPasswordPanel) coachPasswordPanel.hidden = !isCoachRole() || !state.auth.enabled;
  if (logoutButton) logoutButton.hidden = true;
  renderRolePanel();
  renderStudentManager();
  updatePolarUiForRole();
}

function renderRolePanel() {
  if (!rolePanel) return;
  const athlete = activeAthlete();
  const coachName = state.auth.coachName || state.coachProfile?.name || "Тренер";
  const athleteOptions = state.athletes
    .map((item) => `<option value="${escapeHtml(item.id)}" ${item.id === state.activeAthleteId ? "selected" : ""}>${escapeHtml(item.name)}</option>`)
    .join("");

  rolePanel.innerHTML = `
    <div class="role-field">
      <span>Роль</span>
      ${state.auth.enabled
        ? `<strong>${isCoachRole() ? "Тренер" : "Ученик"}</strong>`
        : `<select data-role-select>
            <option value="coach" ${isCoachRole() ? "selected" : ""}>Тренер</option>
            <option value="student" ${!isCoachRole() ? "selected" : ""}>Ученик</option>
          </select>`}
    </div>
    <div class="role-field">
      <span>Тренер</span>
      <strong>${escapeHtml(coachName)}</strong>
    </div>
    <div class="role-field">
      <span>Спортсмен</span>
      ${isCoachRole()
        ? `<select data-athlete-select>${athleteOptions}</select>`
        : `<strong>${escapeHtml(athlete?.name || "Спортсмен")}</strong>`}
    </div>
    ${isCoachRole() ? `<button class="ghost-btn" data-add-student type="button">Добавить ученика</button>` : ""}
    ${state.auth.enabled && state.auth.authenticated ? `<button class="ghost-btn role-logout" data-logout-inline type="button">Выйти</button>` : ""}
    ${state.auth.enabled && isCoachRole() ? `<small class="context-hint">Новый тренер создается на экране входа после выхода.</small>` : ""}
  `;
}


function renderStudentManager() {
  if (!studentManager) return;
  studentManager.hidden = !isCoachRole();
  if (!isCoachRole()) {
    studentManager.innerHTML = "";
    return;
  }

  studentManager.innerHTML = `
    <div class="panel-head compact-head">
      <div>
        <h2>Ученики</h2>
        <span>Выберите спортсмена, чтобы подгрузить его данные. Для Telegram сгенерируйте код и попросите ученика отправить его боту.</span>
      </div>
      <button class="primary-btn" data-add-student type="button">Добавить</button>
    </div>
    <div class="student-list">
      ${state.athletes.map((athlete) => `
        <article class="student-row ${athlete.id === state.activeAthleteId ? "active" : ""}">
          <div>
            <strong>${escapeHtml(athlete.name)}</strong>
            <span>${escapeHtml(targetDistanceLabel(athlete.profile?.targetDistance || "10k"))} · ${escapeHtml(athleteLevelLabel(athlete.profile?.athleteLevel || "intermediate"))}${athlete.isSelf ? " · вы" : ""}</span>
            <small>${escapeHtml(accessStatusLabel(athlete))}</small>
            <small>${escapeHtml(telegramStatusLabel(athlete))}</small>
            ${athlete.notes ? `<small>${escapeHtml(athlete.notes)}</small>` : ""}
          </div>
          <div class="student-actions">
            <button class="ghost-btn" data-select-student="${escapeHtml(athlete.id)}" type="button">${athlete.id === state.activeAthleteId ? "Выбран" : "Выбрать"}</button>
            <button class="ghost-btn" data-edit-student="${escapeHtml(athlete.id)}" type="button">Править</button>
            <button class="ghost-btn" data-access-code="${escapeHtml(athlete.id)}" type="button">Код входа</button>
            <button class="ghost-btn" data-telegram-code="${escapeHtml(athlete.id)}" type="button">Код Telegram</button>
            <button class="ghost-btn" data-send-telegram="${escapeHtml(athlete.id)}" type="button" ${athlete.telegram?.chatId ? "" : "disabled"}>Отправить план</button>
            <button class="ghost-btn danger" data-delete-student="${escapeHtml(athlete.id)}" type="button" ${athlete.isSelf || state.athletes.length < 2 ? "disabled" : ""}>Удалить</button>
          </div>
        </article>
      `).join("")}
    </div>
  `;
}

function handleRolePanelChange(event) {
  const roleSelect = event.target.closest("[data-role-select]");
  if (roleSelect) {
    syncActiveAthleteFromState();
    state.currentRole = roleSelect.value === "student" ? "student" : "coach";
    persistAthleteState();
    renderAll();
    restoreCurrentPlanOrGenerate();
    refreshPolarStatus();
    return;
  }

  const athleteSelect = event.target.closest("[data-athlete-select]");
  if (athleteSelect) {
    selectAthlete(athleteSelect.value);
  }
}

function handleRolePanelClick(event) {
  if (event.target.closest("[data-logout-inline]")) {
    logout();
    return;
  }
  if (event.target.closest("[data-add-student]")) {
    openStudentModal();
  }
}

function handleStudentManagerClick(event) {
  const addButton = event.target.closest("[data-add-student]");
  if (addButton) {
    openStudentModal();
    return;
  }

  const selectButton = event.target.closest("[data-select-student]");
  if (selectButton) {
    selectAthlete(selectButton.dataset.selectStudent);
    return;
  }

  const editButton = event.target.closest("[data-edit-student]");
  if (editButton) {
    openStudentModal(editButton.dataset.editStudent);
    return;
  }

  const accessCodeButton = event.target.closest("[data-access-code]");
  if (accessCodeButton) {
    createStudentAccessCode(accessCodeButton.dataset.accessCode);
    return;
  }

  const telegramCodeButton = event.target.closest("[data-telegram-code]");
  if (telegramCodeButton) {
    createTelegramBindCode(telegramCodeButton.dataset.telegramCode);
    return;
  }

  const sendTelegramButton = event.target.closest("[data-send-telegram]");
  if (sendTelegramButton) {
    sendTelegramPlanToStudent(sendTelegramButton.dataset.sendTelegram);
    return;
  }

  const deleteButton = event.target.closest("[data-delete-student]");
  if (deleteButton) {
    deleteStudent(deleteButton.dataset.deleteStudent);
  }
}

function selectAthlete(athleteId) {
  if (!state.athletes.some((athlete) => athlete.id === athleteId)) return;
  syncActiveAthleteFromState();
  state.activeAthleteId = athleteId;
  applyActiveAthleteState();
  saveLegacyAthleteState();
  persistAthleteState();
  hydrateProfile();
  renderAll();
  restoreCurrentPlanOrGenerate();
  refreshPolarStatus();
  showToast(`Открыт спортсмен: ${activeAthlete()?.name || "спортсмен"}`);
}

function openStudentModal(athleteId = "") {
  if (!studentModal || !studentForm) return;
  const athlete = athleteId ? state.athletes.find((item) => item.id === athleteId) : null;
  studentForm.reset();
  studentForm.elements.studentId.value = athlete?.id || "";
  studentForm.elements.studentName.value = athlete?.name || "";
  studentForm.elements.studentTargetDistance.value = athlete?.profile?.targetDistance || "10k";
  studentForm.elements.studentAthleteLevel.value = athlete?.profile?.athleteLevel || "intermediate";
  studentForm.elements.studentAgeGroup.value = athlete?.profile?.ageGroup || "adult";
  studentForm.elements.studentNotes.value = athlete?.notes || "";
  document.querySelector("#studentEditHint").textContent = athlete ? "Редактирование карточки спортсмена" : "Новый спортсмен";
  studentModal.hidden = false;
  studentForm.elements.studentName.focus();
}

function closeStudentModal() {
  if (studentModal) studentModal.hidden = true;
}

function createStudentAccessCode(athleteId) {
  syncActiveAthleteFromState();
  const athlete = state.athletes.find((item) => item.id === athleteId);
  if (!athlete) return;
  athlete.auth = {
    ...normalizeAthleteAuth(athlete.auth),
    accessCode: generateStudentAccessCode(),
    updatedAt: new Date().toISOString(),
  };
  persistAthleteState();
  renderAll();
  copyTextToClipboard(athlete.auth.accessCode);
  showToast(`Код входа для ${athlete.name}: ${athlete.auth.accessCode}`);
}

function createTelegramBindCode(athleteId) {
  syncActiveAthleteFromState();
  const athlete = state.athletes.find((item) => item.id === athleteId);
  if (!athlete) return;
  athlete.telegram = {
    ...normalizeAthleteTelegram(athlete.telegram),
    bindCode: generateTelegramBindCode(),
  };
  persistAthleteState();
  renderAll();
  copyTextToClipboard(athlete.telegram.bindCode);
  showToast(`Код Telegram для ${athlete.name}: ${athlete.telegram.bindCode}. Ученик должен отправить его боту.`);
}

async function sendTelegramPlanToStudent(athleteId) {
  const athlete = state.athletes.find((item) => item.id === athleteId);
  if (!athlete?.telegram?.chatId) {
    showToast("Сначала привяжите Telegram ученика по коду");
    return;
  }

  try {
    await saveBackendState();
    const response = await fetch(`${API_BASE_URL}/api/notifications/send`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ athleteId }),
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "не удалось отправить план");
    showToast(`План отправлен в Telegram: ${athlete.name}`);
  } catch (error) {
    showToast(`Telegram: ${error.message}`);
  }
}

function saveStudentForm(event) {
  event.preventDefault();
  syncActiveAthleteFromState();
  const data = new FormData(studentForm);
  const id = String(data.get("studentId") || "").trim();
  const name = String(data.get("studentName") || "").trim();
  if (!name) return;

  const existingIndex = state.athletes.findIndex((athlete) => athlete.id === id);
  const previous = existingIndex >= 0 ? state.athletes[existingIndex] : null;
  const profile = normalizeAthleteProfile(previous?.profile, name);
  profile.name = name;
  profile.targetDistance = data.get("studentTargetDistance") || profile.targetDistance || "10k";
  profile.athleteLevel = data.get("studentAthleteLevel") || profile.athleteLevel || "intermediate";
  profile.ageGroup = data.get("studentAgeGroup") || profile.ageGroup || "adult";

  const athlete = normalizeAthlete({
    ...(previous || {}),
    id: previous?.id || createAthleteId(name),
    name,
    notes: String(data.get("studentNotes") || "").trim(),
    auth: normalizeAthleteAuth(previous?.auth),
    telegram: normalizeAthleteTelegram(previous?.telegram),
    isSelf: Boolean(previous?.isSelf),
    profile,
    workouts: previous?.workouts || [],
    plans: previous?.plans || {},
    plansByWeek: previous?.plansByWeek || {},
    activePlanSource: previous?.activePlanSource || "json",
    selectedWeekStart: previous?.selectedWeekStart || currentWeekKey(),
    createdAt: previous?.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });

  if (existingIndex >= 0) {
    state.athletes[existingIndex] = athlete;
  } else {
    syncActiveAthleteFromState();
    state.athletes.push(athlete);
    state.activeAthleteId = athlete.id;
    applyActiveAthleteState();
  }

  if (athlete.id === state.activeAthleteId) {
    state.profile = normalizeAthleteProfile(athlete.profile, athlete.name);
    saveLegacyAthleteState();
    hydrateProfile();
  }
  persistAthleteState();
  closeStudentModal();
  renderAll();
  restoreCurrentPlanOrGenerate();
  showToast(existingIndex >= 0 ? "Карточка ученика обновлена" : "Ученик добавлен");
}

function deleteStudent(athleteId) {
  syncActiveAthleteFromState();
  const athlete = state.athletes.find((item) => item.id === athleteId);
  if (!athlete || athlete.isSelf || state.athletes.length < 2) {
    showToast("Этот профиль нельзя удалить: он хранит вашу основную историю");
    return;
  }
  if (!window.confirm(`Удалить ученика ${athlete.name}? Его тренировки и планы будут удалены из приложения.`)) return;

  state.athletes = state.athletes.filter((item) => item.id !== athleteId);
  if (state.activeAthleteId === athleteId) {
    state.activeAthleteId = state.athletes[0]?.id || DEFAULT_ATHLETE_ID;
    applyActiveAthleteState();
    saveLegacyAthleteState();
    hydrateProfile();
  }
  persistAthleteState();
  renderAll();
  restoreCurrentPlanOrGenerate();
  showToast("Ученик удален");
}

function saveLegacyAthleteState() {
  saveJson(PROFILE_KEY, state.profile);
  saveJson(STORAGE_KEY, state.workouts);
  saveJson(PLANS_KEY, state.plans);
  saveJson(PLANS_BY_WEEK_KEY, state.plansByWeek);
  saveJson(ACTIVE_PLAN_SOURCE_KEY, state.activePlanSource);
  saveJson(SELECTED_WEEK_KEY, state.selectedWeekStart);
}

function targetDistanceLabel(value) {
  return getTargetDistanceProfile({ targetDistance: value })?.label || value;
}

function athleteLevelLabel(value) {
  return getAthleteLevelProfile({ athleteLevel: value })?.label || value;
}

function telegramStatusLabel(athlete) {
  const telegram = normalizeAthleteTelegram(athlete?.telegram);
  if (telegram.chatId) {
    const user = telegram.username ? `@${telegram.username}` : `chat ${maskTelegramChatId(telegram.chatId)}`;
    return `Telegram подключен: ${user}`;
  }
  if (telegram.bindCode) {
    return `Код Telegram: ${telegram.bindCode}`;
  }
  return "Telegram не подключен";
}

function maskTelegramChatId(chatId) {
  const value = String(chatId || "");
  if (value.length <= 4) return value;
  return `...${value.slice(-4)}`;
}

function generateTelegramBindCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "TC-";
  for (let index = 0; index < 6; index += 1) {
    code += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return code;
}

function generateStudentAccessCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "ST-";
  for (let index = 0; index < 8; index += 1) {
    code += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return code;
}

function accessStatusLabel(athlete) {
  const accessCode = normalizeAthleteAuth(athlete?.auth).accessCode;
  return accessCode ? `Код входа: ${accessCode}` : "Код входа не создан";
}

async function copyTextToClipboard(text) {
  try {
    await navigator.clipboard?.writeText(String(text || ""));
  } catch {
    // The code remains visible in the student card if clipboard access is blocked.
  }
}

function renderMetrics() {
  const week = buildPeriodSummary(7);
  const month = buildPeriodSummary(28);
  const last = state.workouts[0];
  const readiness = getReadiness();

  document.querySelector("#weekLoad").textContent = week.totalLoad;
  document.querySelector("#weekDetails").textContent = formatPeriodSummary(week);
  document.querySelector("#monthLoad").textContent = month.totalLoad;
  document.querySelector("#monthDetails").textContent = formatPeriodSummary(month);
  document.querySelector("#lastWorkout").textContent = last ? formatDate(last.date) : "нет данных";
  document.querySelector("#lastWorkoutType").textContent = last
    ? `${last.sport}, ${last.durationMin} мин, ${formatTrustedPace(last)}, TRIMP ${last.load}`
    : "добавьте файл или запись";
  document.querySelector("#readiness").textContent = readiness.label;
  document.querySelector("#readinessReason").textContent = readiness.reason;
  document.querySelector("#readinessCard").className = `metric readiness ${readiness.level}`;
}

function renderGoalCenter() {
  const container = document.querySelector("#goalCenter");
  if (!container) return;

  const target = getTargetDistanceProfile();
  const phase = getPreparationPhase(selectedWeekStartDate());
  const planningMode = getPlanningModeProfile();
  const athleteLevel = getAthleteLevelProfile();
  const ageGroup = getAgeGroupProfile();
  const race = getRaceSummary();
  const readiness = getReadiness();
  const raceLine = race
    ? `${race.name} · ${race.distanceLabel} · ${race.dateLabel}${race.daysUntil >= 0 ? ` · через ${race.daysUntil} дн.` : " · старт уже прошел"}`
    : "гонка не указана";
  const constraints = state.profile.constraints?.trim() || "без дополнительных ограничений";
  const fatigue = subjectiveFatigueLabel();
  const fatigueNotes = String(state.profile.subjectiveFatigueNotes || "").trim();

  container.innerHTML = `
    <div class="panel-head compact-head">
      <div>
        <h2>Цель и этап</h2>
        <span>контекст, с которым строится план</span>
      </div>
    </div>
    <div class="goal-grid">
      <div class="goal-main">
        <span class="section-label">Цель</span>
        <strong>${escapeHtml(state.profile.goal || "Поддержание формы")} · ${escapeHtml(target.label)}</strong>
        <p>${escapeHtml(raceLine)}</p>
      </div>
      <div>
        <span class="section-label">Этап</span>
        <strong>${escapeHtml(phase.label)}</strong>
        <p>${escapeHtml(phase.description)}</p>
      </div>
      <div>
        <span class="section-label">Режим</span>
        <strong>${escapeHtml(planningMode.label)} · ${Number(state.profile.daysPerWeek) || 4} дн./нед. · ${escapeHtml(readiness.label)}</strong>
        <p>${escapeHtml(planningMode.description)} ${escapeHtml(constraints)}</p>
      </div>
      <div>
        <span class="section-label">Состояние</span>
        <strong>${escapeHtml(fatigue)}</strong>
        <p>${escapeHtml(fatigueNotes || subjectiveFatigueGuidance())}</p>
      </div>
      <div>
        <span class="section-label">Спортсмен</span>
        <strong>${escapeHtml(athleteLevel.label)} · ${escapeHtml(ageGroup.label)}</strong>
        <p>${escapeHtml(athleteLevel.description)} ${escapeHtml(ageGroup.guidance)}</p>
      </div>
    </div>
    ${renderHeartRateZoneStrip()}
  `;
}

function renderHeartRateZoneStrip() {
  const zones = heartRateZonesBpm();
  if (!zones.length) {
    return `
      <div class="hr-zone-strip muted">
        <span class="section-label">Пульсовые зоны</span>
        <p>Укажите корректные максимальный пульс и пульс покоя в профиле.</p>
      </div>
    `;
  }

  return `
    <div class="hr-zone-strip">
      <span class="section-label">Пульсовые зоны HRR</span>
      <div class="hr-zone-grid">
        ${zones.map((zone) => `
          <div class="hr-zone ${zone.className}">
            <strong>${zone.label}</strong>
            <span>${zone.range}</span>
            <small>${zone.note}</small>
          </div>
        `).join("")}
      </div>
    </div>
  `;
}

function renderProfileHrZones() {
  const container = document.querySelector("#profileHrZones");
  if (!container) return;
  const modeLabel = state.profile.hrZoneMode === "custom" ? "свои границы" : "по умолчанию HRR";
  container.innerHTML = `
    <div class="panel-head compact-head">
      <div>
        <h2>Пульсовые зоны</h2>
        <span>${modeLabel}: пульс покоя ${Number(state.profile.restHr) || 0}, максимум ${Number(state.profile.maxHr) || 0}</span>
      </div>
    </div>
    ${renderHeartRateZoneStrip()}
  `;
}

function renderWorkoutTemplateLibrary() {
  const container = document.querySelector("#templateLibrary");
  if (!container) return;
  const templates = workoutTemplateLibrary();
  container.innerHTML = templates
    .map((template) => `
      <article class="template-item ${template.toneClass}">
        <div>
          <span class="section-label">${escapeHtml(template.type)}</span>
          <strong>${escapeHtml(template.name)}</strong>
        </div>
        <p>${escapeHtml(template.structure)}</p>
        <small>${escapeHtml(template.useWhen)}</small>
        <small>${escapeHtml(template.constraints)}</small>
        <div class="template-tags">
          ${template.targets.map((target) => `<span>${escapeHtml(target)}</span>`).join("")}
          ${template.phases.map((phase) => `<span>${escapeHtml(phase)}</span>`).join("")}
        </div>
      </article>
    `)
    .join("");
}

function renderTodayPlan() {
  const container = document.querySelector("#todayPlanPanel");
  if (!container) return;

  const today = startOfDay(new Date());
  const weekStart = startOfTrainingWeek(today);
  const weekKey = toDateInputValue(weekStart);
  const savedPlan = storedPlanForWeekKey(weekKey);
  const planDays = savedPlan?.days || (isCoachRole() ? buildPlan(weekStart) : []);
  const day = planDays.find((item) => sameDay(new Date(item.date), today));
  container.className = "panel today-plan-panel";
  if (!day) {
    container.innerHTML = `
      <div class="panel-head compact-head">
        <div>
          <h2>Сегодня</h2>
          <span>${formatDate(today)}</span>
        </div>
      </div>
      <div class="empty">На сегодня нет задания.</div>
    `;
    return;
  }

  const status = getPlanDayStatus(day);
  const execution = evaluatePlanDayExecution(day);
  const planned = day.plannedWorkout || day.details || "Задание не описано.";
  const actual = actualWorkoutsForPlanDay(day).map(formatActualWorkoutWithStructure);
  const sourceLabel = savedPlan ? planSourceLabel(savedPlan.source) : "локальный черновик";
  const meta = [
    day.targetDistance ? `Ориентир: ${day.targetDistance}` : "",
    day.intensity ? `Интенсивность: ${day.intensity}` : "",
    day.load ? `Плановая нагрузка: ${day.load}` : "",
  ].filter(Boolean);

  container.className = `panel today-plan-panel eval-${execution.level} ${planToneClass(day)}`;
  container.innerHTML = `
    <div class="panel-head compact-head">
      <div>
        <h2>Сегодня</h2>
        <span>${formatDate(today)} · ${escapeHtml(sourceLabel)}</span>
      </div>
      <span class="today-status ${execution.level}">${escapeHtml(status.label)}</span>
    </div>
    <div class="today-plan-grid">
      <div class="today-assignment">
        <span class="section-label">${escapeHtml(day.focus || "Задание")}</span>
        <strong>${escapeHtml(day.title || "Тренировка")}</strong>
        <p>${escapeHtml(planned)}</p>
        ${meta.length ? `<small>${escapeHtml(meta.join(" · "))}</small>` : ""}
      </div>
      <div class="today-fact">
        <span class="section-label">Факт и оценка</span>
        ${actual.length ? `<p>${actual.map((line) => escapeHtml(line)).join("<br>")}</p>` : "<p>Факт пока не найден среди импортированных тренировок.</p>"}
        ${renderPlanStructureComparison(execution.structureComparison)}
        ${execution.show ? `<strong class="${execution.level}">${escapeHtml(execution.label)}</strong><small>${escapeHtml(execution.comment)}</small>` : ""}
      </div>
    </div>
  `;
}

function heartRateZonesBpm(profile = state.profile) {
  const restHr = Number(profile?.restHr) || 0;
  const maxHr = Number(profile?.maxHr) || 0;
  if (!restHr || !maxHr || maxHr <= restHr) return [];

  const boundaries = effectiveHrZoneBoundaries(profile);
  if (!boundaries.length) return [];
  return [
    { label: "Z1", range: `до ${boundaries[0]} уд/мин`, note: "восстановление", className: "zone-z1" },
    { label: "Z2", range: `${boundaries[0]}-${boundaries[1]} уд/мин`, note: "легко", className: "zone-z2" },
    { label: "Z3", range: `${boundaries[1]}-${boundaries[2]} уд/мин`, note: "умеренно", className: "zone-z3" },
    { label: "Z4", range: `${boundaries[2]}-${boundaries[3]} уд/мин`, note: "порог", className: "zone-z4" },
    { label: "Z5", range: `от ${boundaries[3]} уд/мин`, note: "VO2max", className: "zone-z5" },
  ];
}

function effectiveHrZoneBoundaries(profile = state.profile) {
  const restHr = Number(profile?.restHr) || 0;
  const maxHr = Number(profile?.maxHr) || 0;
  if (!restHr || !maxHr || maxHr <= restHr) return [];
  const custom = normalizeCustomHrZoneBoundaries(profile?.hrZoneBoundaries, restHr, maxHr);
  if (profile?.hrZoneMode === "custom" && custom) return custom;
  return defaultHrZoneBoundaries(profile);
}

function defaultHrZoneBoundaries(profile = state.profile) {
  const restHr = Number(profile?.restHr) || 0;
  const maxHr = Number(profile?.maxHr) || 0;
  if (!restHr || !maxHr || maxHr <= restHr) return [];
  return [0.6, 0.7, 0.8, 0.9].map((ratio) => Math.round(restHr + (maxHr - restHr) * ratio));
}

function normalizeCustomHrZoneBoundaries(boundaries, restHr, maxHr) {
  if (!Array.isArray(boundaries) || boundaries.length !== 4) return null;
  const values = boundaries.map((value) => Number(value)).filter(Number.isFinite);
  if (values.length !== 4) return null;
  if (values[0] <= restHr || values[3] >= maxHr) return null;
  for (let index = 1; index < values.length; index += 1) {
    if (values[index] <= values[index - 1]) return null;
  }
  return values.map(Math.round);
}

function profileValuesFromSettingsForm() {
  return {
    maxHr: Number(settingsForm.elements.maxHr?.value) || state.profile.maxHr || 185,
    restHr: Number(settingsForm.elements.restHr?.value) || state.profile.restHr || 50,
  };
}

function fillHrZoneBoundaryInputs(boundaries) {
  HR_ZONE_BOUNDARY_FIELDS.forEach((field, index) => {
    if (settingsForm.elements[field]) {
      settingsForm.elements[field].value = boundaries[index] || "";
    }
  });
}

function updateDefaultHrZoneInputs() {
  if (settingsForm.elements.hrZoneMode?.value !== "default") return;
  fillHrZoneBoundaryInputs(defaultHrZoneBoundaries(profileValuesFromSettingsForm()));
}

function updateHrZoneInputsMode() {
  const custom = settingsForm.elements.hrZoneMode?.value === "custom";
  if (!custom) updateDefaultHrZoneInputs();
  HR_ZONE_BOUNDARY_FIELDS.forEach((field) => {
    if (settingsForm.elements[field]) settingsForm.elements[field].disabled = !custom;
  });
}

function hrZoneSettingsFromForm(data) {
  const mode = data.get("hrZoneMode") === "custom" ? "custom" : "default";
  const values = HR_ZONE_BOUNDARY_FIELDS.map((field) => Number(data.get(field)));
  const { restHr, maxHr } = profileValuesFromSettingsForm();
  const normalized = normalizeCustomHrZoneBoundaries(values, restHr, maxHr);
  return {
    mode: mode === "custom" && normalized ? "custom" : "default",
    boundaries: mode === "custom" && normalized ? normalized : [],
  };
}

function renderWorkouts() {
  globalThis.WorkoutEditor?.checkContext();
  const list = workoutList;
  if (!state.workouts.length) {
    list.innerHTML = `<div class="empty">История пуста</div>`;
    return;
  }

  list.innerHTML = state.workouts
    .slice(0, 12)
    .map(
      (workout) => `
        <article class="workout-row" data-workout-key="${escapeHtml(workoutDedupKey(workout))}">
          <div>
            <strong>${escapeHtml(workout.sport)} · ${escapeHtml(workoutTypeLabel(workout))}</strong>
            <span>${formatDate(workout.date)} · ${workout.durationMin} мин · ${formatDistance(workout.distanceKm)} · ${formatTrustedPace(workout)}</span>
            ${renderWorkoutClassification(workout)}
            ${renderWorkoutTypeControl(workout)}
            ${renderWorkoutFeedbackBlock(workout)}
            ${globalThis.WorkoutEditor?.renderControl(workout) || ""}
          </div>
          <small>${workout.load} TRIMP</small>
        </article>
      `
    )
    .join("");
}

function canEditWorkoutDetails() {
  return state.auth.enabled
    ? state.auth.authenticated && state.auth.role === "student"
    : state.currentRole === "student";
}

function canEditSubjectiveState() {
  return !isCoachRole();
}

function renderWorkoutTypeControl(workout) {
  if (!canEditWorkoutDetails()) {
    const source = workout.workoutTypeOverride ? "вручную" : "авто";
    return `
      <div class="workout-readonly-meta">
        <span>Тип</span>
        <strong>${escapeHtml(workoutTypeLabel(workout))}</strong>
        <small>${source}</small>
      </div>
    `;
  }

  return `
    <label class="workout-type-control">
      Тип
      <select data-workout-type-select>
        ${renderWorkoutTypeOptions(workout)}
      </select>
    </label>
  `;
}

function renderWorkoutFeedbackBlock(workout) {
  if (canEditWorkoutDetails()) {
    return `
      <div class="workout-feedback">
        <label>
          Ощущения
          <select data-feedback-effort>
            ${renderWorkoutFeedbackOptions(workout.feedback?.effort || "")}
          </select>
        </label>
        <label>
          Комментарий
          <textarea data-feedback-notes rows="2" placeholder="Самочувствие, усталость, сон, что было легко или тяжело">${escapeHtml(workout.feedback?.notes || "")}</textarea>
        </label>
        <button class="ghost-btn" data-save-feedback type="button">Сохранить ощущения</button>
      </div>
    `;
  }

  const effort = workoutFeedbackLabel(workout.feedback?.effort) || "не указано";
  const notes = String(workout.feedback?.notes || "").trim();
  return `
    <div class="workout-feedback workout-feedback-readonly">
      <div>
        <span>Ощущения</span>
        <strong>${escapeHtml(effort)}</strong>
      </div>
      <div>
        <span>Комментарий</span>
        <p>${notes ? escapeHtml(notes) : "не указан"}</p>
      </div>
    </div>
  `;
}

function renderWorkoutFeedbackOptions(value) {
  return WORKOUT_FEEDBACK_OPTIONS
    .map(([optionValue, label]) => `<option value="${optionValue}" ${optionValue === value ? "selected" : ""}>${label}</option>`)
    .join("");
}

function workoutFeedbackLabel(value) {
  return WORKOUT_FEEDBACK_OPTIONS.find(([optionValue]) => optionValue === value)?.[1] || "";
}

function renderImportDiagnostics() {
  if (!importDiagnostics) return;
  const diagnostics = buildImportDiagnostics();
  if (!diagnostics.total) {
    importDiagnostics.innerHTML = `<div class="empty">После импорта здесь появится сводка по источникам и качеству данных.</div>`;
    return;
  }

  importDiagnostics.innerHTML = `
    <div class="import-diagnostics-grid">
      <div>
        <span>Всего в БД</span>
        <strong>${diagnostics.total}</strong>
        <small>${diagnostics.running} бег · ${diagnostics.other} другие</small>
      </div>
      <div>
        <span>С темпом</span>
        <strong>${diagnostics.withTrustedPace}</strong>
        <small>${diagnostics.withDistance} с дистанцией</small>
      </div>
      <div>
        <span>С TRIMP</span>
        <strong>${diagnostics.withLoad}</strong>
        <small>${diagnostics.withHeartRate} со средним пульсом</small>
      </div>
      <div class="${diagnostics.suspicious.length ? "warn" : "ok"}">
        <span>Проверить</span>
        <strong>${diagnostics.suspicious.length}</strong>
        <small>${diagnostics.suspicious.length ? "есть подозрительные записи" : "критичных признаков не видно"}</small>
      </div>
    </div>
    <div class="import-diagnostics-columns">
      <div>
        <span class="section-label">Источники</span>
        <ul>${diagnostics.sources.map((item) => `<li>${escapeHtml(item.label)}: ${item.count}</li>`).join("")}</ul>
      </div>
      <div>
        <span class="section-label">Последние файлы / источники</span>
        <ul>${diagnostics.latestSources.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>
      </div>
    </div>
    ${diagnostics.suspicious.length ? `
      <div class="import-issues">
        <span class="section-label">Подозрительные данные</span>
        ${diagnostics.suspicious.map((item) => `
          <article>
            <strong>${escapeHtml(item.title)}</strong>
            <span>${escapeHtml(item.details)}</span>
          </article>
        `).join("")}
      </div>
    ` : ""}
  `;
}

function buildImportDiagnostics() {
  const workouts = state.workouts || [];
  const sourceCounts = new Map();
  const suspicious = [];

  workouts.forEach((workout) => {
    const sourceKind = importSourceKind(workout);
    sourceCounts.set(sourceKind, (sourceCounts.get(sourceKind) || 0) + 1);
    const issue = suspiciousWorkoutIssue(workout);
    if (issue) suspicious.push(issue);
  });

  return {
    total: workouts.length,
    running: workouts.filter(isRunningWorkout).length,
    other: workouts.filter((workout) => !isRunningWorkout(workout)).length,
    withDistance: workouts.filter((workout) => Number(workout.distanceKm) > 0).length,
    withTrustedPace: workouts.filter((workout) => trustedPace(workout)).length,
    withLoad: workouts.filter((workout) => Number(workout.load) > 0).length,
    withHeartRate: workouts.filter((workout) => Number(workout.avgHr) > 0).length,
    sources: [...sourceCounts.entries()]
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count),
    latestSources: [...new Set(workouts.map(workoutSourceLabel))].slice(0, 8),
    suspicious: suspicious.slice(0, 8),
  };
}

function workoutSourceLabel(workout) {
  const source = String(workout?.source || "").trim();
  const tcxFile = String(workout?.tcxFile || "").trim();
  if (source.toLowerCase().startsWith("polar:")) {
    const dateLabel = workout?.date ? formatDate(workout.date) : "без даты";
    return `Polar Flow · ${dateLabel}${tcxFile ? ` · ${tcxFile}` : ""}`;
  }
  if (source.toLowerCase().startsWith("strava:")) {
    const dateLabel = workout?.date ? formatDate(workout.date) : "без даты";
    return `Strava · ${dateLabel}`;
  }
  return fileNameFromSource(source) || source || "без источника";
}

function importSourceKind(workout) {
  const source = String(workout?.source || "").toLowerCase();
  if (source.startsWith("polar:") || source.includes("polar_")) return "Polar";
  if (source.startsWith("strava:")) return "Strava";
  if (source.endsWith(".tcx")) return "TCX";
  if (source.endsWith(".csv")) return "CSV";
  if (source.endsWith(".gpx")) return "GPX";
  if (source.endsWith(".json")) return "JSON";
  if (source === "manual") return "ручной ввод";
  return source ? "другой источник" : "без источника";
}

function suspiciousWorkoutIssue(workout) {
  const title = `${formatDate(workout.date)} · ${workoutTypeLabel(workout)}`;
  const pace = trustedPace(workout);
  if (isRunningWorkout(workout) && pace && (pace < 2.3 || pace > 9)) {
    return {
      title,
      details: `подозрительный темп ${formatPace(pace)}; источник: ${workoutSourceLabel(workout)}`,
    };
  }
  if (isRunningWorkout(workout) && Number(workout.durationMin) >= 20 && !Number(workout.distanceKm)) {
    return {
      title,
      details: `у беговой тренировки ${workout.durationMin} мин нет дистанции`,
    };
  }
  if (Number(workout.distanceKm) > 0 && !trustedPace(workout)) {
    return {
      title,
      details: `есть дистанция ${formatDistance(workout.distanceKm)}, но нет надежного импортированного темпа`,
    };
  }
  if (!Number(workout.load) && Number(workout.durationMin) >= 20) {
    return {
      title,
      details: `нет TRIMP/кардионагрузки для тренировки ${workout.durationMin} мин`,
    };
  }
  return null;
}

function renderWorkoutTypeOptions(workout) {
  const selected = workout.workoutTypeOverride || "auto";
  return WORKOUT_TYPE_OPTIONS
    .map(([value, label]) => `<option value="${value}"${value === selected ? " selected" : ""}>${label}</option>`)
    .join("");
}

function handleWorkoutTypeChange(event) {
  if (!canEditWorkoutDetails()) return;
  const select = event.target.closest("[data-workout-type-select]");
  if (!select) return;
  const row = select.closest(".workout-row");
  const key = row?.dataset.workoutKey || "";
  const workout = state.workouts.find((item) => workoutDedupKey(item) === key);
  if (!workout) return;

  if (select.value === "auto") {
    delete workout.workoutTypeOverride;
  } else {
    workout.workoutTypeOverride = select.value;
  }
  workout.workoutType = classifyWorkout(workout);
  persistWorkouts();
  renderAll();
  restoreCurrentPlanOrGenerate();
  showToast(select.value === "auto" ? "Тип тренировки снова определяется автоматически" : "Тип тренировки задан вручную");
}

function handleWorkoutFeedbackClick(event) {
  if (!canEditWorkoutDetails()) return;
  const button = event.target.closest("[data-save-feedback]");
  if (!button) return;
  const row = button.closest(".workout-row");
  const key = row?.dataset.workoutKey || "";
  const workout = state.workouts.find((item) => workoutDedupKey(item) === key);
  if (!workout) return;

  const effort = row.querySelector("[data-feedback-effort]")?.value || "";
  const notes = row.querySelector("[data-feedback-notes]")?.value?.trim() || "";
  workout.feedback = normalizeWorkoutFeedback({
    effort,
    notes,
    updatedAt: new Date().toISOString(),
  });
  persistWorkouts();
  renderAll();
  restoreCurrentPlanOrGenerate();
  showToast("Ощущения по тренировке сохранены");
}

function handleLoadChartPeriodChange(event) {
  const input = event.target.closest("input[name='loadChartPeriod']");
  if (!input || !["day", "week", "month"].includes(input.value)) return;
  state.loadChartPeriod = input.value;
  saveJson(LOAD_CHART_PERIOD_KEY, input.value);
  renderBars();
}

function buildLoadChartData(workouts, period = "day", now = new Date()) {
  const mode = ["day", "week", "month"].includes(period) ? period : "day";
  const current = new Date(now);
  const anchor = startOfDay(mode === "week" ? startOfTrainingWeek(current) : current);
  if (mode === "month") anchor.setDate(1);
  const count = mode === "day" ? 14 : 12;
  const records = (Array.isArray(workouts) ? workouts : []).filter(w => w && typeof w === "object")
    .map(workout => ({workout, timestamp: new Date(workout.date).getTime()}))
    .filter(row => Number.isFinite(row.timestamp) && row.timestamp <= current.getTime());
  const shortDate = date => date.toLocaleDateString("ru-RU", {day: "2-digit", month: "2-digit"});
  const fullDate = date => date.toLocaleDateString("ru-RU", {day: "numeric", month: "short", year: "numeric"});
  const value = raw => Number.isFinite(Number(raw)) && Number(raw) > 0 ? Number(raw) : 0;
  return Array.from({length: count}, (_, index) => {
    const start = new Date(anchor), offset = index - count + 1;
    if (mode === "month") start.setMonth(anchor.getMonth() + offset);
    else start.setDate(anchor.getDate() + offset * (mode === "week" ? 7 : 1));
    const end = new Date(start);
    if (mode === "month") end.setMonth(end.getMonth() + 1);
    else end.setDate(end.getDate() + (mode === "week" ? 7 : 1));
    const last = new Date(end); last.setDate(last.getDate() - 1);
    const selected = records.filter(row => row.timestamp >= start.getTime() && row.timestamp < end.getTime());
    return {
      start, end, current: index === count - 1, count: selected.length,
      label: mode === "month" ? start.toLocaleDateString("ru-RU", {month: "short"}) : shortDate(start),
      secondaryLabel: mode === "month" ? String(start.getFullYear()) : mode === "week" ? `– ${shortDate(last)}` : "",
      rangeLabel: mode === "day" ? fullDate(start) : `${fullDate(start)} – ${fullDate(last)}`,
      load: selected.reduce((sum, row) => sum + value(row.workout.load), 0),
      distanceKm: selected.reduce((sum, row) => sum + value(row.workout.distanceKm), 0),
      minutes: selected.reduce((sum, row) => sum + value(row.workout.durationMin), 0),
    };
  });
}

function renderBars() {
  const bars = document.querySelector("#loadBars");
  const period = ["day", "week", "month"].includes(state.loadChartPeriod) ? state.loadChartPeriod : "day";
  for (const input of document.querySelectorAll("input[name='loadChartPeriod']")) input.checked = input.value === period;
  const items = buildLoadChartData(state.workouts, period);
  const range = {day: "14 дней, включая сегодня", week: "12 недель · текущая неделя не завершена", month: "12 месяцев · текущий месяц не завершён"};
  document.querySelector("#loadRange").textContent = range[period];
  const maxLoad = Math.max(...items.map((item) => item.load), 0);
  const maxDistance = Math.max(...items.map((item) => item.distanceKm), 0);
  const maxMinutes = Math.max(...items.map((item) => item.minutes), 0);

  document.querySelector("#loadLabel").textContent = items.some(item => item.count)
    ? `пики: ${maxLoad} TRIMP · ${round(maxDistance, 1)} км · ${Math.round(maxMinutes)} мин`
    : "нет данных за выбранный период";
  bars.innerHTML = [
    renderMetricChart("Нагрузка", "TRIMP", items, "load", maxLoad, (value) => Math.round(value), "load"),
    renderMetricChart("Километраж", "км", items, "distanceKm", maxDistance, (value) => round(value, 1), "distance"),
    renderMetricChart("Время", "мин", items, "minutes", maxMinutes, (value) => Math.round(value), "hours"),
  ].join("");
  for (const chart of bars.querySelectorAll(".chart-bars")) chart.scrollLeft = chart.scrollWidth;
}

function renderMetricChart(title, unit, items, key, maxValue, formatValue, className) {
  const scaleMax = Math.max(maxValue, 1);
  return `
    <section class="load-chart">
      <div class="load-chart-head">
        <strong>${title}</strong>
        <span>${formatValue(maxValue)} ${unit}</span>
      </div>
      <div class="chart-bars" style="--bar-count:${items.length}" tabindex="0" role="region" aria-label="${title}, ${unit}">
        ${items
          .map((item) => {
            const value = Number(item[key]) || 0;
            const formatted = formatValue(value);
            const height = value ? Math.max(4, (value / scaleMax) * 120) : 4;
            return `
              <div class="bar-wrap${item.current ? " current" : ""}" title="${escapeHtml(item.rangeLabel)} · ${formatted} ${unit}" aria-label="${escapeHtml(item.rangeLabel)}: ${formatted} ${unit}">
                <span class="bar-value">${value ? formatted : ""}</span>
                <div class="bar ${className}${value ? "" : " zero"}" style="height:${height}px"></div>
                <span class="bar-date">${escapeHtml(item.label)}<small>${escapeHtml(item.secondaryLabel)}</small></span>
              </div>
            `;
          })
          .join("")}
      </div>
    </section>
  `;
}

function renderWeekComparison() {
  const container = document.querySelector("#weekComparison");
  if (!container) return;

  const rows = buildWeekComparison(6);
  const hasData = rows.some((row) => row.actualWorkouts || row.plannedLoad);
  if (!hasData) {
    container.innerHTML = `<div class="empty">Появится после импорта тренировок или сохранения недельного плана.</div>`;
    return;
  }

  container.innerHTML = `
    <div class="week-row head">
      <span>Неделя</span>
      <span>Факт</span>
      <span>План</span>
      <span>Ключевые</span>
    </div>
    ${rows.map((row) => `
      <div class="week-row ${row.weekKey === currentWeekKey() ? "current" : ""}">
        <div>
          <strong>${escapeHtml(row.label)}</strong>
          <small>${row.weekKey === currentWeekKey() ? "текущая" : escapeHtml(row.sourceLabel)}</small>
        </div>
        <div>
          <strong>${Math.round(row.actualLoad)} TRIMP</strong>
          <small>${round(row.actualDistanceKm, 1)} км · ${Math.round(row.actualMinutes)} мин</small>
        </div>
        <div>
          <strong>${row.plannedLoad ? `${row.plannedLoad} TRIMP` : "нет плана"}</strong>
          <small>${row.plannedDistanceKm ? `${round(row.plannedDistanceKm, 1)} км` : escapeHtml(row.sourceLabel)}</small>
        </div>
        <div>
          <strong>${escapeHtml(row.actualKeyLabel)}</strong>
          <small>${escapeHtml(row.plannedKeyLabel)}</small>
        </div>
      </div>
    `).join("")}
  `;
}

function buildWeekComparison(count = 6) {
  const current = startOfTrainingWeek(new Date());
  return Array.from({ length: count }, (_, index) => {
    const weekStart = addDays(current, (index - count + 1) * 7);
    return summarizeWeekForComparison(weekStart);
  });
}

function summarizeWeekForComparison(weekStart) {
  const range = weekRange(weekStart);
  const weekKey = toDateInputValue(range.start);
  const workouts = dedupeWorkouts(state.workouts.filter((workout) => {
    const date = new Date(workout.date);
    return date >= range.start && date < range.end;
  }));
  const planState = storedPlanForWeekKey(weekKey);
  const planDays = planState?.days || [];
  const keyTypes = new Set(["interval", "tempo", "long", "race"]);
  const actualKeyTypes = [...new Set(workouts.filter((workout) => !getWorkoutClassification(workout).needsReview).map(getWorkoutType).filter((type) => keyTypes.has(type)))];
  const unconfirmedTypes = workouts.filter((workout) => getWorkoutClassification(workout).needsReview).length;
  const plannedKeyTypes = [...new Set(planDays.map(plannedTypeForDay).filter((type) => keyTypes.has(type)))];
  const actualLoad = workouts.reduce((sum, workout) => sum + (Number(workout.load) || 0), 0);
  const actualDistanceKm = workouts.reduce((sum, workout) => sum + (Number(workout.distanceKm) || 0), 0);
  const actualMinutes = workouts.reduce((sum, workout) => sum + (Number(workout.durationMin) || 0), 0);
  const plannedLoad = planDays.reduce((sum, day) => sum + plannedLoadScoreForDay(day), 0);
  const plannedDistanceKm = planDays.reduce((sum, day) => sum + plannedDistanceEstimate(day), 0);

  return {
    weekKey,
    label: `${formatDate(range.start)} - ${formatDate(addDays(range.start, 6))}`,
    sourceLabel: planState ? planSourceLabel(planState.source) : "план не сохранен",
    actualWorkouts: workouts.length,
    actualLoad,
    actualDistanceKm,
    actualMinutes,
    plannedLoad,
    plannedDistanceKm,
    actualKeyLabel: [actualKeyTypes.length ? actualKeyTypes.map(actualTypeLabel).join(", ") : "нет подтвержденных", unconfirmedTypes ? `тип уточняется: ${unconfirmedTypes}` : ""].filter(Boolean).join("; "),
    plannedKeyLabel: plannedKeyTypes.length ? `план: ${plannedKeyTypes.map(plannedTypeLabel).join(", ")}` : "ключевых работ в плане нет",
  };
}

function storedPlanForWeekKey(weekKey) {
  const bucket = weekPlans(weekKey);
  const sources = bucket.sources || {};
  const preferred = bucket.activePlanSource || state.activePlanSource || "json";
  const sourceOrder = [...new Set([preferred, "json", "ai", "local"])];
  for (const source of sourceOrder) {
    const normalized = normalizeStoredPlanForWeek(sources[source], weekKey);
    if (normalized) return normalized;
  }
  return null;
}

function planSourceLabel(source) {
  const labels = {
    local: "локальный",
    json: "JSON",
    ai: "ИИ",
  };
  return labels[source] || "сохраненный план";
}

function plannedDistanceEstimate(day) {
  const bounds = plannedDistanceBounds(day);
  if (!bounds) return 0;
  return average([bounds.from, bounds.to]);
}

function plannedDistanceKmForProgress(day) {
  return plannedDistanceKm(day) || plannedDistanceEstimate(day) || 0;
}

function plannedMinutesForProgress(day) {
  return Math.max(plannedDurationMinutes(day) || 0, plannedDurationFromDistance(day) || 0);
}

function requireCoachForPlanChanges() {
  if (isCoachRole()) return true;
  hideAdjustChoice();
  setAiStatus("Создание и изменение плана доступно тренеру. Ученик видит план, назначенный тренером.", "error");
  return false;
}

function generatePlan() {
  if (!requireCoachForPlanChanges()) return;
  hideAdjustChoice();
  const plan = buildPlan();
  const savedPlan = saveCurrentPlan({
    source: "local",
    summary: "Сейчас показан локальный недельный план.",
    days: plan,
  });
  renderPlan(savedPlan?.days || plan);
  updatePlanSourceButtons("local");
  setAiStatus("Сейчас показан локальный недельный план.", "");
}

function selectLocalPlan() {
  if (!requireCoachForPlanChanges()) return;
  hideAdjustChoice();
  const savedPlan = getCurrentWeekPlan("local");
  if (savedPlan) {
    showPlanState(savedPlan);
    return;
  }
  generatePlan();
}

function selectJsonPlan() {
  if (!requireCoachForPlanChanges()) return;
  hideAdjustChoice();
  const savedPlan = getCurrentWeekPlan("json");
  if (savedPlan) {
    showPlanState(savedPlan);
    return;
  }
  planJsonInput.click();
}

function reloadJsonPlan() {
  if (!requireCoachForPlanChanges()) return;
  hideAdjustChoice();
  planJsonInput.click();
}

function selectAiPlan() {
  if (!requireCoachForPlanChanges()) return;
  hideAdjustChoice();
  const savedPlan = getCurrentWeekPlan("ai");
  if (savedPlan) {
    showPlanState(savedPlan);
    return;
  }
  generateAiPlan();
}

function adjustDisplayedPlan() {
  if (!requireCoachForPlanChanges()) return;
  const choice = document.querySelector("#adjustChoice");
  const isOpen = choice.classList.toggle("open");
  document.querySelector("#adjustPlan").classList.toggle("active", isOpen);
}

function hideAdjustChoice() {
  const choice = document.querySelector("#adjustChoice");
  if (!choice) return;
  choice.classList.remove("open");
  document.querySelector("#adjustPlan")?.classList.remove("active");
}

function adjustPlanLocally() {
  if (!requireCoachForPlanChanges()) return;
  hideAdjustChoice();
  const current = loadCurrentPlan() || {source: "local", summary: "Локальный план", days: buildPlan()};
  PlanHistory.review({...current, days: adjustRemainingPlanDays(current.days)}, "Локальная корректировка по выполненным тренировкам");
}

function autoAdjustActiveLocalPlanIfNeeded() {
  // Imported facts update assessments; assignments change only after coach confirmation.
  if (!isCoachRole() || selectedWeekKey() !== currentWeekKey()) return;
  const current = getCurrentWeekPlan("local");
  if (selectedWeekPlans().activePlanSource !== "local" || !current) return;
  const changes = buildPlanAdjustmentChanges(current.days, adjustRemainingPlanDays(current.days), "local-adjust", "Корректировка");
  if (changes.length) setAiStatus("Есть предложение по корректировке оставшихся дней. Проверьте его через «Скорректировать».", "");
}

function adjustRemainingPlanDays(days) {
  const weekStart = selectedWeekStartDate();
  const target = getTargetDistanceProfile();
  const caution = getPlanCaution(getReadiness());
  const adjusted = adaptPlanToCompletedWorkouts(days, weekStart, target, caution).map((day) => ({ ...day }));
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const evaluations = adjusted.map(evaluatePlanDayExecution);

  rescheduleMissedQuality(adjusted, evaluations, "interval", target, caution, today);
  rescheduleMissedQuality(adjusted, evaluations, "tempo", target, caution, today);
  softenAfterHeavyActual(adjusted, evaluations, target, today);
  return adjusted.map((day) => normalizePlanDay(day, day, 0));
}

function rescheduleMissedQuality(days, evaluations, type, target, caution, today) {
  const alreadyCompleted = evaluations.some((item, index) => item.keyCompleted && plannedTypeForDay(days[index]) === type);
  if (alreadyCompleted) return;

  const plannedIndex = days.findIndex((day) => plannedTypeForDay(day) === type);
  if (plannedIndex === -1 || evaluations[plannedIndex]?.level !== "missed") return;

  const replacementIndex = findRescheduleSlot(days, type, today);
  if (replacementIndex === -1) return;

  const date = new Date(days[replacementIndex].date);
  const nextDay = days[replacementIndex + 1];
  const isTempoBeforeLong = type === "tempo" && nextDay && plannedTypeForDay(nextDay) === "long";
  const replacement = type === "interval"
    ? planDay(date, "Интервалы", target.intervalTitle, `${target.intervalDetails} ${caution.quality} Работа перенесена, потому что плановый интервальный день не был закрыт фактом.`, caution.qualityLoad)
    : planDay(date, "Темпо", target.tempoTitle, `${target.tempoDetails} ${caution.quality} ${isTempoBeforeLong ? "Связка темпо + длительная сохранена." : "Темповая работа перенесена после пропуска планового дня."}`, caution.qualityLoad);

  days[replacementIndex] = replacement;
}

function findRescheduleSlot(days, type, today) {
  for (let index = 0; index < days.length; index += 1) {
    const date = new Date(days[index].date);
    date.setHours(0, 0, 0, 0);
    if (date <= today) continue;
    if (["interval", "tempo", "long", "race"].includes(plannedTypeForDay(days[index]))) continue;
    if (type === "interval" && !hasTwoDaysBetweenType(days, index, "tempo")) continue;
    if (type === "tempo") {
      const next = days[index + 1];
      if (next && plannedTypeForDay(next) !== "long") continue;
    }
    return index;
  }
  return -1;
}

function hasTwoDaysBetweenType(days, index, otherType) {
  const otherIndex = days.findIndex((day) => plannedTypeForDay(day) === otherType);
  if (otherIndex === -1) return true;
  return Math.abs(otherIndex - index) >= 3;
}

function softenAfterHeavyActual(days, evaluations, target, today) {
  const hasHeavyActual = evaluations.some((item) => item.level === "harder");
  if (!hasHeavyActual) return;

  for (let index = 0; index < days.length; index += 1) {
    const date = new Date(days[index].date);
    date.setHours(0, 0, 0, 0);
    if (date <= today) continue;
    const type = plannedTypeForDay(days[index]);
    if (["easy", "recovery"].includes(type)) {
      days[index] = planDay(date, "Восстановление", target.recoveryTitle, `${target.recoveryDetails} День смягчен, потому что фактическая нагрузка недели выше плана.`, "низкая нагрузка");
      return;
    }
  }
}

function renderPlan(plan) {
  const planGrid = document.querySelector("#planGrid");
  renderPlanAnalysis(plan);
  renderAiPlanReview();
  renderPlanChangeLog(loadCurrentPlan());
  updatePlanDensityUi();
  planGrid.innerHTML = plan
    .map((day, index) => {
      const status = getPlanDayStatus(day);
      const execution = evaluatePlanDayExecution(day);
      const toneClass = planToneClass(day);
      return `
        <article class="plan-card ${status.className} eval-${execution.level} ${toneClass}" data-plan-day-index="${index}">
          <div class="plan-day-heading">
            <div class="plan-card-head">
              <time>${day.dateLabel}</time>
              ${isCoachRole() ? `<button class="ghost-btn plan-edit-btn" data-edit-plan-day="${index}" type="button" title="Редактировать день">Править</button>` : ""}
            </div>
            <div class="plan-status">${status.label}</div>
            <span>${day.focus}</span>
            <strong>${day.title}</strong>
            <small>${day.load}</small>
          </div>
          ${renderPlanDayDetails(day, true)}
        </article>
      `;
    })
    .join("");
  document.querySelector("#aiPrompt").value = buildAiPrompt(plan);
}

function togglePlanDensity() {
  state.planViewMode = state.planViewMode === "compact" ? "detailed" : "compact";
  saveJson(PLAN_VIEW_MODE_KEY, state.planViewMode);
  updatePlanDensityUi();
}

function updatePlanDensityUi() {
  const planGrid = document.querySelector("#planGrid");
  const button = document.querySelector("#togglePlanDensity");
  const compact = state.planViewMode === "compact";
  planGrid?.classList.toggle("compact-plan", compact);
  if (button) {
    button.textContent = compact ? "Подробно" : "Компактно";
    button.classList.toggle("active", compact);
  }
}

function renderPlanAnalysis(plan) {
  const container = document.querySelector("#planAnalysis");
  if (!container) return;

  const summary = buildWeekExecutionSummary(plan);
  container.innerHTML = `
    <div class="panel-head compact-head">
      <h2>План vs факт</h2>
      <span>${escapeHtml(summary.weekLabel)}</span>
    </div>
    <div class="analysis-grid">
      <div>
        <span>Выполнение</span>
        <strong>${summary.completedDays}/${summary.plannedTrainingDays}</strong>
        <small>${escapeHtml(summary.completionComment)}</small>
      </div>
      <div>
        <span>Километраж факт</span>
        <strong>${round(summary.actualDistanceKm, 1)} км</strong>
        <small>${formatCount(summary.actualWorkouts)} · ${summary.actualLoad} TRIMP</small>
      </div>
      <div>
        <span>Ключевые работы</span>
        <strong>${summary.keyCompleted}/${summary.keyPlanned}</strong>
        <small>${escapeHtml(summary.keyComment)}</small>
      </div>
      <div>
        <span>Коррекция</span>
        <strong>${escapeHtml(summary.adjustmentLevel)}</strong>
        <small>${escapeHtml(summary.adjustmentReason)}</small>
      </div>
    </div>
    ${renderWeekProgress(summary)}
    ${renderPlanControl(summary)}
  `;
}

function renderAiPlanReview() {
  const container = document.querySelector("#aiPlanReview");
  if (!container) return;

  const review = state.planReview;
  if (!review || review.weekKey !== selectedWeekKey()) {
    container.hidden = true;
    container.innerHTML = "";
    return;
  }

  const issues = Array.isArray(review.issues) ? review.issues : [];
  const recommendations = Array.isArray(review.recommendations) ? review.recommendations : [];
  container.hidden = false;
  container.innerHTML = `
    <div class="panel-head compact-head">
      <div>
        <h2>ИИ-ревью плана</h2>
        <span>${escapeHtml(review.modelUsed ? `Модель: ${review.modelUsed}` : "проверка текущей недели")}</span>
      </div>
      <strong class="review-verdict ${escapeHtml(review.verdictLevel)}">${escapeHtml(review.verdict)}</strong>
    </div>
    <p class="review-summary">${escapeHtml(review.summary)}</p>
    ${issues.length ? `
      <div class="review-list">
        ${issues.map((issue) => `
          <article class="review-item ${escapeHtml(issue.severity)}">
            <span>${escapeHtml(issue.day || issue.severityLabel)}</span>
            <strong>${escapeHtml(issue.title)}</strong>
            <p>${escapeHtml(issue.details)}</p>
          </article>
        `).join("")}
      </div>
    ` : `<div class="empty">ИИ не нашел критичных конфликтов в структуре плана.</div>`}
    ${recommendations.length ? `
      <div class="review-recommendations">
        <span class="section-label">Что проверить перед выполнением</span>
        <ul>${recommendations.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>
      </div>
    ` : ""}
  `;
}

async function reviewCurrentPlanWithAi() {
  hideAdjustChoice();
  const current = loadCurrentPlan();
  if (!current) {
    setAiStatus("Для ИИ-ревью сначала создайте, загрузите или выберите план недели.", "error");
    return;
  }

  const button = document.querySelector("#reviewAiPlan");
  button.disabled = true;
  setAiStatus("ИИ проверяет текущий план...", "");

  try {
    const response = await fetch(`${API_BASE_URL}/api/plan/review`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(buildPlanReviewRequest(current)),
    });
    const payload = await response.json();
    if (!response.ok) {
      throw new Error(payload.error || "сервер вернул ошибку");
    }

    state.planReview = normalizePlanReview(payload.review, current);
    renderAiPlanReview();
    setAiStatus(`ИИ-ревью готово: ${state.planReview.summary}`, state.planReview.verdictLevel === "danger" ? "error" : "ok");
  } catch (error) {
    setAiStatus(`ИИ-ревью недоступно: ${error.message}`, "error");
  } finally {
    button.disabled = false;
  }
}

function buildPlanReviewRequest(planState) {
  const aiRequest = buildAiRequest();
  const planDays = planState.days || [];
  return {
    system: "Ты опытный тренер-ревьюер. Проверяй готовый недельный план на риски, противоречия и соответствие цели. Не переписывай план целиком.",
    context: aiRequest.context,
    planningWeek: aiRequest.planningWeek,
    plan: {
      source: planState.source || "",
      sourceLabel: planSourceLabel(planState.source),
      summary: planState.summary || "",
      modelUsed: planState.modelUsed || "",
      weekStart: selectedWeekKey(),
      days: planDays.map((day) => ({
        date: day.date,
        dateLabel: day.dateLabel,
        focus: day.focus,
        title: day.title,
        plannedWorkout: day.plannedWorkout || day.details || "",
      ...(PlanStructure.fromDay(day) ? { plannedStructure: PlanStructure.fromDay(day) } : {}),
        targetDistance: day.targetDistance || "",
        intensity: day.intensity || "",
        load: day.load || "",
        rationale: day.rationale || "",
        plannedType: plannedTypeForDay(day),
        plannedLoadEstimate: plannedLoadScoreForDay(day),
      })),
    },
    localAnalysis: buildWeekExecutionSummary(planDays),
    reviewRules: [
      "Проверь соответствие заголовков и заданий: focus/title не должны противоречить plannedWorkout.",
      "Проверь расстояние между тяжелыми беговыми стимулами, особенно интервалы, темпо, гонка и длительная.",
      "Проверь, что цель, этап подготовки, режим planningMode и ближайшая гонка учтены.",
      "Проверь, что тренировки достаточно конкретны: интервалы, темпо, горки и силовая должны иметь объем, интенсивность и восстановление.",
      "Проверь нагрузку относительно recentWorkoutsDetailed, weeklyHistory, load7Days, load28Days, acuteChronicRatio и локальных предупреждений.",
      "Не предлагай медицинских диагнозов. Если данных мало, прямо укажи, какие данные ограничивают уверенность.",
    ],
  };
}

function normalizePlanReview(review, planState) {
  const raw = review && typeof review === "object" ? review : {};
  const issues = Array.isArray(raw.issues) ? raw.issues : [];
  const normalizedIssues = issues.slice(0, 8).map((issue) => {
    const severity = normalizeReviewSeverity(issue.severity || issue.level);
    return {
      severity,
      severityLabel: reviewSeverityLabel(severity),
      day: String(issue.day || issue.dateLabel || issue.date || "").trim(),
      title: String(issue.title || issue.problem || "Замечание").trim(),
      details: String(issue.details || issue.recommendation || issue.reason || "").trim(),
    };
  }).filter((issue) => issue.title || issue.details);
  const verdictLevel = normalizeReviewVerdict(raw.verdictLevel || raw.level, normalizedIssues);
  return {
    weekKey: selectedWeekKey(),
    source: planState.source || "",
    summary: String(raw.summary || "Проверка готового плана выполнена.").trim(),
    verdict: String(raw.verdict || reviewVerdictLabel(verdictLevel)).trim(),
    verdictLevel,
    issues: normalizedIssues,
    recommendations: Array.isArray(raw.recommendations)
      ? raw.recommendations.map((item) => String(item || "").trim()).filter(Boolean).slice(0, 6)
      : [],
    modelUsed: raw.modelUsed || "",
    reviewedAt: new Date().toISOString(),
  };
}

function normalizeReviewSeverity(value) {
  const text = String(value || "").toLowerCase();
  if (matchesAny(text, ["critical", "danger", "крит", "высок", "сильн"])) return "danger";
  if (matchesAny(text, ["warning", "warn", "сред", "риск", "осторож"])) return "warn";
  return "info";
}

function normalizeReviewVerdict(value, issues) {
  const text = String(value || "").toLowerCase();
  if (matchesAny(text, ["danger", "critical", "крит", "перестро"])) return "danger";
  if (matchesAny(text, ["warn", "caution", "риск", "уточн", "осторож"])) return "warn";
  if (issues.some((issue) => issue.severity === "danger")) return "danger";
  if (issues.some((issue) => issue.severity === "warn")) return "warn";
  return "ok";
}

function reviewSeverityLabel(severity) {
  return {
    danger: "критично",
    warn: "риск",
    info: "замечание",
  }[severity] || "замечание";
}

function reviewVerdictLabel(level) {
  return {
    ok: "план выглядит согласованным",
    warn: "нужна внимательная проверка",
    danger: "лучше скорректировать",
  }[level] || "ревью готово";
}

function renderWeekProgress(summary) {
  const items = [
    weeklyProgressItem("TRIMP", summary.actualLoad, summary.plannedLoad, "TRIMP", (value) => Math.round(value)),
    weeklyProgressItem("Километраж", summary.actualDistanceKm, summary.plannedDistanceKm, "км", (value) => round(value, 1)),
    weeklyProgressItem("Время", summary.actualMinutes, summary.plannedMinutes, "мин", (value) => Math.round(value)),
    weeklyProgressItem("Тренировочные дни", summary.completedDays, summary.plannedTrainingDays, "дн.", (value) => Math.round(value)),
    weeklyProgressItem("Ключевые работы", summary.keyCompleted, summary.keyPlanned, "", (value) => Math.round(value)),
  ];

  return `
    <div class="week-progress-grid">
      ${items.map((item) => `
        <div class="week-progress-item ${item.level}">
          <div class="week-progress-head">
            <span>${escapeHtml(item.label)}</span>
            <strong>${escapeHtml(item.percentLabel)}</strong>
          </div>
          <div class="week-progress-track">
            <div class="week-progress-bar" style="width:${item.width}%"></div>
          </div>
          <small>${escapeHtml(item.details)}</small>
        </div>
      `).join("")}
    </div>
  `;
}

function weeklyProgressItem(label, actual, planned, unit, formatValue) {
  const safeActual = Number(actual) || 0;
  const safePlanned = Number(planned) || 0;
  if (!safePlanned) {
    return {
      label,
      level: "empty",
      width: 0,
      percentLabel: "нет плана",
      details: `${formatValue(safeActual)}${unit ? ` ${unit}` : ""} факт`,
    };
  }

  const ratio = safeActual / safePlanned;
  const percent = Math.round(ratio * 100);
  return {
    label,
    level: weeklyProgressLevel(ratio),
    width: clamp(percent, 0, 100),
    percentLabel: `${percent}%`,
    details: `${formatValue(safeActual)} / ${formatValue(safePlanned)}${unit ? ` ${unit}` : ""}`,
  };
}

function weeklyProgressLevel(ratio) {
  if (ratio < 0.8) return "low";
  if (ratio <= 1.15) return "on-track";
  if (ratio <= 1.35) return "high";
  return "over";
}

function renderPlanControl(summary) {
  const warnings = summary.warnings || [];
  const correctionNotes = summary.correctionNotes || [];
  const correctionTitle = ["снизить", "перестроить", "можно добавить"].includes(summary.adjustmentLevel)
    ? "Почему корректировать"
    : "Контроль выполнения";
  return `
    <div class="plan-control-grid">
      <div class="plan-control-card ${summary.monotony.level}">
        <span class="section-label">Монотонность нагрузки</span>
        <strong>${summary.monotony.label}</strong>
        <p>${escapeHtml(summary.monotony.comment)}</p>
      </div>
      <div class="plan-control-card ${warnings.length ? "warn" : "ok"}">
        <span class="section-label">Предупреждения</span>
        ${warnings.length ? `<ul>${warnings.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>` : "<p>Критичных конфликтов по текущей неделе не видно.</p>"}
      </div>
      <div class="plan-control-card ${summary.adjustmentClass}">
        <span class="section-label">${correctionTitle}</span>
        ${correctionNotes.length ? `<ul>${correctionNotes.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>` : "<p>Пока достаточно наблюдать за фактом и не менять план заранее.</p>"}
      </div>
    </div>
  `;
}

function renderPlanChangeLog(planState) {
  const container = document.querySelector("#planChangeLog");
  if (!container) return;
  const items = normalizePlanChangeLog(planState?.changeLog).slice(0, 8);
  if (!items.length) {
    container.innerHTML = `
      <div class="panel-head compact-head">
        <div>
          <h2>История изменений</h2>
          <span>для выбранного плана пока нет ручных или локальных правок</span>
        </div>
      </div>
      <div class="empty">Изменения появятся здесь после редактирования дня или локальной корректировки плана.</div>
    `;
    return;
  }

  container.innerHTML = `
    <div class="panel-head compact-head">
      <div>
        <h2>История изменений</h2>
        <span>${items.length} последних записей по выбранному плану</span>
      </div>
    </div>
    <div class="change-log-list">
      ${items.map((item) => `
        <article class="change-log-item">
          <div>
            <strong>${escapeHtml(item.title)}</strong>
            <span>${escapeHtml(formatChangeLogDate(item.timestamp))}${item.dayLabel ? ` · ${escapeHtml(item.dayLabel)}` : ""}</span>
          </div>
          <p>${escapeHtml(item.details)}</p>
          ${item.fields?.length ? `<small>${escapeHtml(item.fields.join(", "))}</small>` : ""}
        </article>
      `).join("")}
    </div>
  `;
}

function clearPlanChangeLog(message = "Для выбранной недели нет журнала изменений.") {
  const container = document.querySelector("#planChangeLog");
  if (!container) return;
  container.innerHTML = `<div class="empty">${escapeHtml(message)}</div>`;
}

function clearPlanAnalysis(message = "Для выбранной недели нет плана для анализа.") {
  const container = document.querySelector("#planAnalysis");
  if (!container) return;
  container.innerHTML = `<div class="empty">${escapeHtml(message)}</div>`;
  renderAiPlanReview();
}

async function handlePlanGridClick(event) {
  const confirmationButton = event.target.closest("[data-confirm-plan-day]");
  if (confirmationButton) {
    if (!requireCoachForPlanChanges()) return;
    const plan = loadCurrentPlan();
    const day = plan?.days.find(day => day.date === confirmationButton.dataset.confirmPlanDay);
    const running = day && actualWorkoutsForPlanDay(day).filter(isRunningWorkout);
    if (!day || PlanStructure.skiAssignment(day) || !running.length || !["interval", "tempo", "long", "race"].includes(plannedTypeForDay(day))) return;
    const confirmed = WorkoutComparison.confirmation(day, running);
    if (!confirm(confirmed ? "Отменить ручной зачет этой работы?" :
      "Подтвердить выполнение основной работы после проверки тренировки? Оценка нагрузки и импортированные данные останутся без изменений.")) return;
    if (confirmed) delete day.keyConfirmation;
    else day.keyConfirmation = {
      version: 1, snapshot: WorkoutComparison.confirmationSnapshot(day, running),
      confirmedAt: new Date().toISOString(), by: state.coachProfile?.name || "Тренер",
    };
    const athleteId = state.activeAthleteId, week = selectedWeekKey(), source = plan.source;
    plan.updatedAt = new Date().toISOString();
    const normalized = saveCurrentPlan(plan, false);
    if (!normalized) return;
    confirmationButton.disabled = true;
    const saved = await persistPlans();
    if (athleteId !== state.activeAthleteId || week !== selectedWeekKey() || loadCurrentPlan()?.source !== source || !isCoachRole()) return;
    renderPlan(normalized.days);
    setAiStatus(saved ? (confirmed ? "Ручной зачет отменен." : "Работа подтверждена тренером.") :
      "Изменение сохранено в браузере, но запись в БД не подтверждена. Проверьте соединение.", saved ? "ok" : "error");
    return;
  }
  const button = event.target.closest("[data-edit-plan-day]");
  if (!button) return;
  if (!requireCoachForPlanChanges()) return;
  openPlanDayEditor(Number(button.dataset.editPlanDay));
}

function setPlanEditError(message = "") {
  const error = document.querySelector("#planEditError");
  error.textContent = message;
  error.hidden = !message;
}

function readEditorStructure() {
  const fields = planEditForm.elements;
  function block(name, required = false) {
    const value = fields["structure" + name + "Value"].value.trim();
    if (!value && !required) return null;
    const intensity = name === "Work" ? fields.intensity.value.trim() : fields["structure" + name + "Intensity"].value.trim();
    try { return { ...PlanStructure.range(value, fields["structure" + name + "Unit"].value), intensity }; }
    catch (error) { throw new Error(({Warmup:"Разминка",Work:"Основная часть",Recovery:"Восстановление",Cooldown:"Заминка"})[name] + ": " + error.message); }
  }
  const mode = fields.structureMode.value;
  if (!fields.intensity.value.trim()) throw new Error("Укажите интенсивность основной части.");
  const value = PlanStructure.normalize({
    version: 1, mode, count: mode === "repeats" ? Number(fields.structureCount.value) : 1,
    warmup: block("Warmup"), work: block("Work", true),
    recovery: mode === "repeats" ? block("Recovery", true) : null,
    cooldown: block("Cooldown"), notes: fields.structureNotes.value,
  });
  if (!value) throw new Error("Проверьте количество повторений (2-100), объемы и длину описаний.");
  return value;
}

function syncStructuredPlanEditor(event) {
  if (event?.type === "input" && event.target.name === "editorMode") return;
  const fields = planEditForm.elements;
  let structured = fields.editorMode.value === "structured";
  if (event?.target?.name === "editorMode" && structured && !planEditContext?.structured &&
      fields.plannedWorkout.value.trim() &&
      !confirm("Перейти к конструктору? После заполнения блоков текст задания будет заменен их описанием. Остальные дни не изменятся.")) {
    fields.editorMode.value = "text";
    structured = false;
  }
  const container = document.querySelector("#structureFields");
  container.hidden = !structured;
  container.disabled = !structured;
  fields.plannedWorkout.readOnly = structured;
  const repeats = fields.structureMode.value === "repeats";
  document.querySelector("#structureCountField").hidden = !repeats;
  fields.structureCount.disabled = !repeats;
  document.querySelector("#structureRecoveryRow").hidden = !repeats;
  document.querySelector("#structureMainIntensity").textContent = fields.intensity.value.trim() || "Интенсивность не задана";
  setPlanEditError();
  if (!structured) return;
  try { fields.plannedWorkout.value = PlanStructure.format(readEditorStructure()); }
  catch (error) { setPlanEditError(error.message); }
}

function populateStructuredPlanEditor(day) {
  const fields = planEditForm.elements;
  const value = PlanStructure.fromDay(day);
  fields.editorMode.value = value ? "structured" : "text";
  fields.structureMode.value = value?.mode || "repeats";
  fields.structureCount.value = String(value?.count || 5);
  fields.structureNotes.value = value?.notes || "";
  for (const name of ["Warmup", "Work", "Recovery", "Cooldown"]) {
    const block = value?.[name.toLowerCase()];
    const measure = PlanStructure.inputMeasure(block);
    fields["structure" + name + "Value"].value = measure.value;
    fields["structure" + name + "Unit"].value = measure.unit;
    if (name !== "Work") fields["structure" + name + "Intensity"].value = block ? block.intensity : "Z1-Z2";
  }
  syncStructuredPlanEditor();
}

function structuredPlanFocus(structure, focus) {
  if (structure.mode === "tempo") return "Темпо";
  if (structure.mode === "repeats") return focus === "Темпо" ? "Темпо" : "Интервалы";
  return ["Восстановление", "Кросс", "Длительная"].includes(focus) ? focus : "Кросс";
}

function openPlanDayEditor(index) {
  if (!requireCoachForPlanChanges()) return;
  const current = loadCurrentPlan();
  const day = current?.days?.[index];
  if (!current || !day || !planEditModal || !planEditForm) {
    setAiStatus("Для редактирования сначала создайте или загрузите план выбранной недели.", "error");
    return;
  }

  planEditContext = { athleteId: state.activeAthleteId, week: selectedWeekKey(), source: current.source, original: JSON.stringify(day), structured: !!PlanStructure.fromDay(day) };
  planEditForm.elements.dayIndex.value = String(index);
  planEditForm.elements.focus.value = closestPlanFocusOption(day.focus || "Кросс");
  planEditForm.elements.title.value = day.title || "";
  planEditForm.elements.targetDistance.value = day.targetDistance || "";
  planEditForm.elements.intensity.value = day.intensity || "";
  planEditForm.elements.plannedWorkout.value = day.plannedWorkout || day.details || "";
  planEditForm.elements.load.value = day.load || "";
  planEditForm.elements.rationale.value = day.rationale || "";
  populateStructuredPlanEditor(day);
  document.querySelector("#planEditDate").textContent = day.dateLabel || formatDate(day.date);
  planEditModal.hidden = false;
  planEditForm.elements.title.focus();
}

function closePlanEditModal() {
  if (planEditModal) planEditModal.hidden = true;
  planEditContext = null;
}

function saveEditedPlanDay(event) {
  event.preventDefault();
  if (!requireCoachForPlanChanges()) {
    closePlanEditModal();
    return;
  }
  const current = loadCurrentPlan();
  const index = Number(planEditForm.elements.dayIndex.value);
  const original = current?.days?.[index];
  if (!current || !original || Number.isNaN(index)) {
    closePlanEditModal();
    setAiStatus("Не удалось сохранить день: текущий план не найден.", "error");
    return;
  }

  if (!planEditContext || state.activeAthleteId !== planEditContext.athleteId || selectedWeekKey() !== planEditContext.week ||
      current.source !== planEditContext.source || JSON.stringify(original) !== planEditContext.original) {
    setPlanEditError("План или спортсмен изменился. Закройте редактор и откройте нужный день заново.");
    return;
  }
  let plannedStructure = null;
  try {
    if (planEditForm.elements.editorMode.value === "structured") plannedStructure = readEditorStructure();
  } catch (error) { setPlanEditError(error.message); return; }
  const plannedWorkout = plannedStructure ? PlanStructure.format(plannedStructure) : planEditForm.elements.plannedWorkout.value.trim();
  const edited = {
    ...original,
    focus: plannedStructure ? structuredPlanFocus(plannedStructure, planEditForm.elements.focus.value) : planEditForm.elements.focus.value,
    plannedStructure,
    title: planEditForm.elements.title.value.trim(),
    details: plannedWorkout,
    plannedWorkout,
    targetDistance: planEditForm.elements.targetDistance.value.trim(),
    intensity: planEditForm.elements.intensity.value.trim(),
    load: planEditForm.elements.load.value.trim() || original.load || "умеренная нагрузка",
    rationale: planEditForm.elements.rationale.value.trim(),
  };
  const editedDay = normalizePlanDay(edited, original, index);
  const change = buildManualPlanChange(original, editedDay);
  const days = current.days.map((day, dayIndex) => (dayIndex === index ? editedDay : day));
  const candidate = {
    ...current,
    summary: change ? markPlanSummaryEdited(current.summary) : current.summary,
    updatedAt: new Date().toISOString(),
    changeLog: change ? appendPlanChangeLog(current.changeLog, change) : normalizePlanChangeLog(current.changeLog),
    days,
  };

  closePlanEditModal();
  PlanHistory.review(candidate, "Ручная правка дня");
}

function closestPlanFocusOption(value) {
  const options = [...planEditForm.elements.focus.options].map((option) => option.value);
  if (options.includes(value)) return value;
  const type = planTypeFromFocus(value);
  const mapped = {
    rest: "Отдых",
    recovery: "Восстановление",
    easy: "Кросс",
    long: "Длительная",
    tempo: "Темпо",
    interval: "Интервалы",
    race: "Гонка",
    cross: "ОФП",
  }[type];
  return options.includes(mapped) ? mapped : "Кросс";
}

function markPlanSummaryEdited(summary) {
  const text = String(summary || "").trim() || "План сохранен.";
  return text.includes("Отредактировано вручную") ? text : `${text} Отредактировано вручную.`;
}

function normalizePlanChangeLog(changeLog) {
  if (!Array.isArray(changeLog)) return [];
  return changeLog
    .map((item) => ({
      timestamp: item?.timestamp || new Date().toISOString(),
      type: item?.type || "change",
      title: String(item?.title || "Изменение плана").slice(0, 120),
      details: String(item?.details || "").slice(0, 260),
      dayDate: item?.dayDate || "",
      dayLabel: item?.dayLabel || "",
      fields: Array.isArray(item?.fields) ? item.fields.map(String).slice(0, 8) : [],
    }))
    .filter((item) => item.details || item.fields.length)
    .slice(0, 40);
}

function appendPlanChangeLog(existing, entries) {
  const current = normalizePlanChangeLog(existing);
  const nextEntries = normalizePlanChangeLog(Array.isArray(entries) ? entries : [entries]);
  return [...nextEntries, ...current].slice(0, 40);
}

function buildManualPlanChange(original, edited) {
  const changedFields = changedPlanDayFields(original, edited);
  if (!changedFields.length) return null;
  return {
    timestamp: new Date().toISOString(),
    type: "manual-edit",
    title: "Ручная правка дня",
    details: `${edited.dayLabel || formatDate(edited.date)}: ${edited.focus || "План"} - ${edited.title || "тренировка"}`,
    dayDate: edited.date || "",
    dayLabel: edited.dayLabel || original.dateLabel || "",
    fields: changedFields,
  };
}

function buildPlanAdjustmentChanges(beforeDays, afterDays, type, title) {
  return afterDays
    .map((day, index) => {
      const original = beforeDays[index];
      if (!original) return null;
      const changedFields = changedPlanDayFields(original, day);
      if (!changedFields.length) return null;
      return {
        timestamp: new Date().toISOString(),
        type,
        title,
        details: `${day.dateLabel || formatDate(day.date)}: ${day.focus || "План"} - ${day.title || "тренировка"}`,
        dayDate: day.date || "",
        dayLabel: day.dateLabel || "",
        fields: changedFields,
      };
    })
    .filter(Boolean);
}

function changedPlanDayFields(before, after) {
  const fields = [
    ["focus", "тип"],
    ["title", "заголовок"],
    ["plannedWorkout", "задание"],
    ["plannedStructure", "структура"],
    ["targetDistance", "ориентир"],
    ["intensity", "интенсивность"],
    ["load", "нагрузка"],
    ["rationale", "почему так"],
  ];
  return fields
    .filter(([key]) => planDayFieldValue(before, key) !== planDayFieldValue(after, key))
    .map(([, label]) => label);
}

function planDayFieldValue(day, key) {
  if (key === "plannedStructure") return JSON.stringify(PlanStructure.fromDay(day));
  if (key === "plannedWorkout") return String(day?.plannedWorkout || day?.details || "").trim();
  return String(day?.[key] || "").trim();
}

function formatChangeLogDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("ru-RU", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function showPlanLoading(message = "Идет загрузка плана...") {
  const planGrid = document.querySelector("#planGrid");
  const weekStart = selectedWeekStartDate();
  const placeholders = Array.from({ length: 7 }, (_, index) => addDays(weekStart, index));
  updatePlanDensityUi();
  clearPlanAnalysis("Идет загрузка плана и проверка выполненных тренировок.");
  clearPlanChangeLog("Журнал изменений появится после загрузки плана.");
  planGrid.innerHTML = placeholders
    .map(
      (date) => `
        <article class="plan-card upcoming">
          <time>${date.toLocaleDateString("ru-RU", { weekday: "short", day: "numeric", month: "short" })}</time>
          <div class="plan-status">загрузка</div>
          <span>План</span>
          <strong>${escapeHtml(message)}</strong>
          <div class="plan-section plan-meta">
            <span class="section-label">Статус</span>
            <p>Проверяем сохраненный план и импортированные тренировки.</p>
          </div>
          <small>подождите</small>
        </article>
      `
    )
    .join("");
  document.querySelector("#aiPrompt").value = "";
  setAiStatus(message, "");
}

function restoreCurrentPlanOrGenerate() {
  const savedPlan = loadCurrentPlan();
  if (!savedPlan) {
    if (selectedWeekKey() !== currentWeekKey() || !isCoachRole()) {
      showNoSavedPlanForWeek();
      return;
    }
    generatePlan();
    return;
  }

  showPlanState(savedPlan);
}

function showNoSavedPlanForWeek() {
  const planGrid = document.querySelector("#planGrid");
  updatePlanDensityUi();
  clearPlanAnalysis();
  clearPlanChangeLog();
  planGrid.innerHTML = `
    <div class="empty">
      ${isCoachRole()
        ? "Для выбранной недели нет сохраненного плана. Можно создать локальный план или загрузить JSON."
        : "Для выбранной недели тренер еще не назначил сохраненный план."}
    </div>
  `;
  document.querySelector("#aiPrompt").value = buildAiPrompt();
  updatePlanSourceButtons("");
  setAiStatus("Для выбранной недели нет сохраненного плана.", "");
}

function loadCurrentPlan() {
  migrateLegacyCurrentPlan();
  migrateLegacyPlans();
  const bucket = selectedWeekPlans();
  const sources = [bucket.activePlanSource, state.activePlanSource, "json", "ai", "local"].filter(Boolean);
  for (const source of [...new Set(sources)]) {
    const plan = getCurrentWeekPlan(source);
    if (plan) return plan;
  }
  return null;
}

function saveCurrentPlan(planState, persist = true) {
  const normalized = normalizeStoredPlan(planState);
  if (!normalized) return null;
  const bucket = selectedWeekPlans(true);
  bucket.sources[normalized.source] = normalized;
  bucket.activePlanSource = normalized.source;
  state.activePlanSource = normalized.source;
  state.plans[normalized.source] = normalized;
  if (persist) persistPlans();
  return normalized;
}

function getCurrentWeekPlan(source) {
  if (!source) return null;
  return normalizeStoredPlan(selectedWeekPlans().sources?.[source] || null);
}

function normalizeStoredPlan(planState) {
  if (!planState || !Array.isArray(planState.days) || planState.days.length !== 7) return null;
  if (!isSelectedWeekPlan(planState.days)) return null;

  try {
    const normalized = normalizeAiPlan({
      summary: planState.summary || "",
      modelUsed: planState.modelUsed || "",
      days: planState.days,
    });
    return {
      source: planState.source || "local",
      summary: normalized.summary,
      modelUsed: normalized.modelUsed || planState.modelUsed || "",
      savedAt: planState.savedAt || new Date().toISOString(),
      updatedAt: planState.updatedAt || planState.savedAt || new Date().toISOString(),
      weekStart: normalized.days[0]?.date || "",
      changeLog: normalizePlanChangeLog(planState.changeLog),
      days: normalized.days,
    };
  } catch {
    return null;
  }
}

function showPlanState(planState) {
  const normalized = saveCurrentPlan(planState) || normalizeStoredPlan(planState);
  if (!normalized) {
    if (isCoachRole()) {
      generatePlan();
    } else {
      showNoSavedPlanForWeek();
    }
    return;
  }
  renderPlan(normalized.days);
  updatePlanSourceButtons(normalized.source);
  setAiStatus(currentPlanStatusText(normalized), normalized.source === "local" ? "" : "ok", normalized.source === "local" ? "" : normalized.summary);
}

function persistPlans() {
  saveJson(PLANS_KEY, state.plans);
  saveJson(PLANS_BY_WEEK_KEY, state.plansByWeek);
  saveJson(ACTIVE_PLAN_SOURCE_KEY, state.activePlanSource);
  saveJson(SELECTED_WEEK_KEY, state.selectedWeekStart);
  return saveBackendState();
}

function migrateLegacyCurrentPlan() {
  const legacy = loadJson(CURRENT_PLAN_KEY, null);
  if (!legacy || !Array.isArray(legacy.days)) return;
  const source = legacy.source || "json";
  const weekKey = weekKeyFromPlanDays(legacy.days) || selectedWeekKey();
  const bucket = weekPlans(weekKey, true);
  if (!bucket.sources[source]) {
    const normalized = normalizeStoredPlanForWeek(legacy, weekKey);
    if (normalized) {
      bucket.sources[source] = normalized;
      bucket.activePlanSource = source;
      state.plans[source] = normalized;
      state.activePlanSource = source;
      persistPlans();
    }
  }
  localStorage.removeItem(CURRENT_PLAN_KEY);
}

function migrateLegacyPlans() {
  if (!state.plans || !Object.keys(state.plans).length) return;
  for (const [source, plan] of Object.entries(state.plans)) {
    const weekKey = weekKeyFromPlanDays(plan?.days);
    if (!weekKey) continue;
    const bucket = weekPlans(weekKey, true);
    if (!bucket.sources[source]) {
      const normalized = normalizeStoredPlanForWeek(plan, weekKey);
      if (normalized) bucket.sources[source] = normalized;
    }
  }
}

function isSelectedWeekPlan(days) {
  return isWeekPlan(days, selectedWeekKey());
}

function normalizeStoredPlanForWeek(planState, weekKey) {
  if (!planState || !Array.isArray(planState.days) || planState.days.length !== 7) return null;
  if (!isWeekPlan(planState.days, weekKey)) return null;

  try {
    const normalized = normalizeAiPlan({
      summary: planState.summary || "",
      modelUsed: planState.modelUsed || "",
      days: planState.days,
    });
    return {
      source: planState.source || "local",
      summary: normalized.summary,
      modelUsed: normalized.modelUsed || planState.modelUsed || "",
      savedAt: planState.savedAt || new Date().toISOString(),
      updatedAt: planState.updatedAt || planState.savedAt || new Date().toISOString(),
      weekStart: weekKey,
      changeLog: normalizePlanChangeLog(planState.changeLog),
      days: normalized.days,
    };
  } catch {
    return null;
  }
}

function isWeekPlan(days, weekKey) {
  return weekKeyFromPlanDays(days) === weekKey;
}

function selectedWeekPlans(create = false) {
  return weekPlans(selectedWeekKey(), create);
}

function weekPlans(weekKey, create = false) {
  if (!state.plansByWeek || typeof state.plansByWeek !== "object") state.plansByWeek = {};
  if (!state.plansByWeek[weekKey] && create) {
    state.plansByWeek[weekKey] = {
      activePlanSource: "",
      sources: {},
    };
  }
  const bucket = state.plansByWeek[weekKey] || {};
  if (!bucket.sources) bucket.sources = {};
  return bucket;
}

function selectedWeekStartDate() {
  const parsed = dateFromAny(state.selectedWeekStart);
  return startOfTrainingWeek(parsed && !Number.isNaN(parsed.getTime()) ? parsed : new Date());
}

function selectedWeekKey() {
  return toDateInputValue(selectedWeekStartDate());
}

function currentWeekKey() {
  return toDateInputValue(startOfTrainingWeek(new Date()));
}

function weekKeyFromPlanDays(days) {
  if (!Array.isArray(days) || !days[0]?.date) return "";
  const firstDate = dateFromAny(days[0].date);
  if (!firstDate || Number.isNaN(firstDate.getTime())) return "";
  return toDateInputValue(startOfTrainingWeek(firstDate));
}

function selectWeek(weekKey) {
  if (document.querySelector("#students").classList.contains("active")) {
    state.selectedWeekStart = weekKey;
    renderPlanWeekLabel();
    globalThis.CoachOverview?.refresh(true);
    return;
  }
  state.selectedWeekStart = weekKey;
  saveJson(SELECTED_WEEK_KEY, state.selectedWeekStart);
  saveBackendState();
  renderAll();
  restoreCurrentPlanOrGenerate();
}

function changeSelectedWeek(days) {
  selectWeek(toDateInputValue(addDays(selectedWeekStartDate(), days)));
}

function renderPlanWeekLabel() {
  const label = document.querySelector("#planWeekLabel");
  if (!label) return;
  const currentButton = document.querySelector("#currentWeek");
  const isCurrentWeek = selectedWeekKey() === currentWeekKey();
  const start = selectedWeekStartDate();
  const end = addDays(start, 6);
  const range = `${formatDate(start)} - ${formatDate(end)}`;
  label.textContent = isCurrentWeek ? `${range} · текущая` : range;
  currentButton?.classList.toggle("current", isCurrentWeek);
}

function currentPlanStatusText(planState) {
  if (!["ai", "json"].includes(planState.source)) return "Представлен локальный недельный план.";
  const source = planState.source === "ai" ? "Представлен ИИ-план." : "Представлен план из JSON.";
  const goalSummary = typeof planState.summary?.weekGoal === "string" ? `Цель недели: ${planState.summary.weekGoal}` : planSummaryText(planState.summary || "");
  const summary = cleanPlanSummaryForStatus(goalSummary);
  const goal = summary.match(/(?:^|\s)Цель(?: недели)?:\s*([^.!?\n]+)/i)?.[1]?.trim() || "";
  if (!goal) return source;
  const limit = 120;
  const shortGoal = goal.length <= limit ? goal : goal.slice(0, limit - 3).replace(/\s+\S*$/, "") + "...";
  return `${source} Цель: ${shortGoal}`;
}

function cleanPlanSummaryForStatus(summary) {
  let text = String(summary || "")
    .replace(/(?:\s*Локальная корректировка оставшихся дней выполнена по импортированным тренировкам\.)+/gi, "")
    .replace(/\s+/g, " ")
    .trim();

  const raceGoal = raceGoalSummaryText();
  if (raceGoal) {
    text = expandRaceGoalInSummary(text, raceGoal);
  }

  return text;
}

function expandRaceGoalInSummary(summary, raceGoal) {
  const goalMatch = summary.match(/Цель:\s*Подготовка к старту/i);
  if (!goalMatch) return summary;

  const beforeGoal = summary.slice(0, goalMatch.index);
  const afterGoalStart = goalMatch.index + goalMatch[0].length;
  const afterGoal = summary.slice(afterGoalStart);
  const weekMatch = afterGoal.match(/\s+Неделя:/i);
  const afterGoalBlock = weekMatch ? afterGoal.slice(weekMatch.index) : "";
  return `${beforeGoal}${raceGoal}${afterGoalBlock}`.replace(/\s+/g, " ").trim();
}

function updatePlanSourceButtons(source) {
  const buttons = {
    local: document.querySelector("#generatePlan"),
    json: document.querySelector("#loadPlanJson"),
    ai: document.querySelector("#generateAiPlan"),
  };
  Object.entries(buttons).forEach(([key, button]) => {
    if (button) button.classList.toggle("active", key === source);
  });
}

function renderPlanDayDetails(day, rowLayout = false) {
  const planned = day.plannedWorkout || day.details || "";
  const actualGroups = groupedActualWorkoutsForPlanDay(day);
  const execution = evaluatePlanDayExecution(day);
  const executionDetails = planExecutionDetails(day, execution);
  const structureHtml = renderPlanStructureComparison(execution.structureComparison);
  const meta = [
    day.targetDistance ? `Ориентир: ${day.targetDistance}` : "",
    day.intensity ? `Интенсивность: ${day.intensity}` : "",
  ].filter(Boolean);

  return `
    ${rowLayout ? `<div class="plan-day-content"><div class="plan-day-task">` : ""}
    ${planned ? `
      <div class="plan-section plan-assignment">
        <span class="section-label">Задание</span>
        <p>${escapeHtml(planned)}</p>
      </div>
    ` : ""}
    ${meta.length ? `
      <div class="plan-section plan-meta">
        <span class="section-label">Параметры</span>
        <p>${escapeHtml(meta.join(" · "))}</p>
      </div>
    ` : ""}
    ${rowLayout ? `</div><div class="plan-day-result">` : ""}
    ${actualGroups.length ? `
      <div class="plan-section plan-actual">
        <span class="section-label">Факт</span>
        ${actualGroups.map((group) => `
          <div class="actual-group ${group.kind}">
            ${group.label ? `<strong>${escapeHtml(group.label)}</strong>` : ""}
            ${group.workouts.map((workout) => `
              <div class="actual-workout-entry">
                <p>${escapeHtml(formatActualWorkout(workout))}</p>
                ${renderActualWorkoutStructure(workout)}
                ${renderWorkoutClassification(workout)}
              </div>
            `).join("")}
          </div>
        `).join("")}
      </div>
    ` : ""}
    ${rowLayout && structureHtml ? `
      <details class="plan-structure-details">
        <summary>Сравнение структуры задания и факта</summary>
        ${structureHtml}
      </details>
    ` : structureHtml}
    ${execution.show ? `
      <div class="plan-section plan-execution ${execution.level}">
        <span class="section-label">Оценка</span>
        <p><strong>${escapeHtml(execution.label)}</strong> · ${escapeHtml(execution.comment)}</p>
        ${executionDetails.length ? `
          <details class="execution-more">
            <summary>Подробнее</summary>
            <ul>${executionDetails.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>
          </details>
        ` : ""}
      </div>
    ` : ""}
    ${renderKeyWorkCredit(day, execution, rowLayout)}
    ${rowLayout ? `</div></div>` : ""}
    ${day.rationale ? `
      <div class="plan-section rationale">
        <span class="section-label">Почему так</span>
        <p>${escapeHtml(day.rationale)}</p>
      </div>
    ` : ""}
  `;
}

function planExecutionDetails(day, execution) {
  if (!execution?.show) return [];
  const actual = actualWorkoutsForPlanDay(day);
  const completionActual = planCompletionWorkoutsForDay(day);
  const plannedType = plannedTypeForDay(day);
  const actualLoad = Math.round(actual.reduce((sum, workout) => sum + (Number(workout.load) || 0), 0));
  const plannedLoad = Math.round(plannedLoadScoreForDay(day));
  const items = [
    `Плановый тип: ${plannedTypeLabelForDay(day, plannedType)}.`,
  ];

  if (actual.length) {
    items.push(`Фактические типы: ${[...new Set(actual.map(workoutTypeLabel))].join(", ")}.`);
    items.push(`Фактическая нагрузка: ${actualLoad} TRIMP.`);
  }

  if (plannedLoad) {
    items.push(`Плановый ориентир нагрузки: около ${plannedLoad} TRIMP.`);
    const segments = plannedWorkoutSegments(day);
    const rest = Number(state.profile.restHr) || 50, max = Number(state.profile.maxHr) || 185;
    if (segments.length >= 2 || PlanStructure.fromDay(day)) {
      items.push(`Расчет по частям: ${segments.map(segment => plannedSegmentDescription(segment, rest, max)).join("; ")}.`);
      const extraEasy = PlanStructure.fromDay(day) ? 0 : Math.max(0, (plannedDurationFromDistance(day) || 0) - segments.reduce((sum, segment) => sum + segment.duration, 0));
      if (extraEasy) items.push(`Дополнительно в ориентире TRIMP: около ${Math.round(extraEasy)} мин легкого бега по плановой дистанции и недавнему темпу. Это оценка, а не отдельное задание.`);
      items.push("ЧСС в расчете — приблизительная оценка нагрузки, не целевой пульс каждого отрезка.");
      if (segments.some(segment => segment.unknownDuration)) items.push("Длительность части пауз не указана: они не рассчитаны отдельно, ориентир TRIMP неполный.");
      if (segments.some(segment => segment.approximate)) items.push("Для коротких ускорений нагрузка условно оценена по легкой части тренировки; постоянная высокая ЧСС им не назначается.");
    } else {
      items.push(`Расчетная ЧСС для ориентира: около ${Math.round(rest + (max - rest) * plannedHrReserveRatio(day))} уд/мин. Это оценка внутри заданных зон, не предписание держать точный пульс.`);
    }
    if (!segments.some(segment => segment.unknownDuration)) items.push(`Допуск оценки: легче < ${Math.round(plannedLoad * 0.55)} TRIMP, тяжелее > ${Math.round(plannedLoad * 1.35)} TRIMP, сильно тяжелее > ${Math.round(plannedLoad * 1.7)} TRIMP.`);
  } else {
    items.push("Плановый TRIMP не рассчитан: в задании недостаточно данных о длительности, дистанции или интенсивности.");
  }

  if (actual.length && completionActual.length !== actual.length) {
    items.push(`В зачет задания: ${completionActual.length}; дополнительная нагрузка: ${actual.length - completionActual.length}.`);
  }

  if (execution.comment) {
    items.push(`Итог: ${execution.comment}.`);
  }
  return items;
}

function groupedActualWorkoutsForPlanDay(day) {
  const actual = actualWorkoutsForPlanDay(day);
  if (!actual.length) return [];

  const credited = planCompletionWorkoutsForDay(day);
  const creditedKeys = new Set(credited.map(workoutDedupKey));
  const primary = actual.filter((workout) => creditedKeys.has(workoutDedupKey(workout)));
  const additional = actual.filter((workout) => !creditedKeys.has(workoutDedupKey(workout)));
  const groups = [];

  if (primary.length) {
    groups.push({
      kind: additional.length ? "primary" : "single",
      label: additional.length ? "Зачет задания" : "",
      workouts: primary,
    });
  }
  if (additional.length) {
    groups.push({
      kind: "additional",
      label: "Доп. нагрузка",
      workouts: additional,
    });
  }
  return groups;
}

function buildWeekExecutionSummary(plan) {
  const days = Array.isArray(plan) ? plan : [];
  const weekStart = selectedWeekStartDate();
  const range = weekRange(weekStart);
  const actualWeekWorkouts = dedupeWorkouts(state.workouts.filter((workout) => {
    const date = new Date(workout.date);
    return date >= range.start && date < range.end;
  }));
  const evaluations = days.map(evaluatePlanDayExecution);
  const plannedTrainingDays = days.filter((day) => plannedTypeForDay(day) !== "rest").length || days.length;
  const completedDays = evaluations.filter((item) => item.completed).length;
  const keyTypes = new Set(["interval", "tempo", "long", "race"]);
  const keyPlanned = days.filter((day) => keyTypes.has(plannedTypeForDay(day))).length;
  const keyCompleted = evaluations.filter((item) => item.keyCompleted).length;
  const plannedLoad = days.reduce((sum, day) => sum + plannedLoadScoreForDay(day), 0);
  const plannedDistanceKm = days.reduce((sum, day) => sum + (plannedDistanceKmForProgress(day) || 0), 0);
  const plannedMinutes = days.reduce((sum, day) => sum + (plannedMinutesForProgress(day) || 0), 0);
  const actualLoad = actualWeekWorkouts.reduce((sum, workout) => sum + (Number(workout.load) || 0), 0);
  const actualDistanceKm = actualWeekWorkouts.reduce((sum, workout) => sum + (Number(workout.distanceKm) || 0), 0);
  const actualMinutes = actualWeekWorkouts.reduce((sum, workout) => sum + (Number(workout.durationMin) || 0), 0);
  const previousWeekLoad = sumWorkoutsLoadForRange(addDays(weekStart, -7), weekStart);
  const today = startOfDay(new Date());
  const elapsedIndexes = days
    .map((day, index) => ({ day, index, date: startOfDay(day.date) }))
    .filter((item) => item.date <= today)
    .map((item) => item.index);
  const expectedElapsedLoad = elapsedIndexes.reduce((sum, index) => sum + plannedLoadScoreForDay(days[index]), 0);
  const actualElapsedLoad = actualWeekWorkouts
    .filter((workout) => startOfDay(workout.date) <= today)
    .reduce((sum, workout) => sum + (Number(workout.load) || 0), 0);
  const loadRatio = expectedElapsedLoad ? actualElapsedLoad / expectedElapsedLoad : null;
  const elapsedEvaluations = elapsedIndexes.map((index) => evaluations[index]);
  const elapsedCompletedDays = elapsedEvaluations.filter((item) => item.completed).length;
  const missedPastDays = elapsedEvaluations.filter((item) => item.level === "missed").length;
  const mismatchDays = elapsedEvaluations.filter((item) => item.level === "mismatch").length;
  const uncertainDays = elapsedEvaluations.filter((item) => item.typeUncertain).length;
  const structureReviewDays = elapsedEvaluations.filter((item) => item.structureUncertain || item.structureDifferent).length;
  const heavyDays = elapsedEvaluations.filter((item) => ["harder", "overloaded"].includes(item.level)).length;
  const phase = getPreparationPhase(weekStart);
  const dailyLoads = days.map((day) => {
    const date = startOfDay(day.date);
    return actualWeekWorkouts
      .filter((workout) => sameDay(startOfDay(workout.date), date))
      .reduce((sum, workout) => sum + (Number(workout.load) || 0), 0);
  });
  const monotony = describeLoadMonotony(dailyLoads, actualWeekWorkouts.length);

  let adjustmentLevel = "наблюдать";
  let adjustmentReason = "неделя только началась или факта пока мало";
  let adjustmentClass = "watch";
  if (loadRatio && loadRatio > 1.25 && elapsedCompletedDays > 0) {
    adjustmentLevel = "снизить";
    adjustmentReason = "фактическая нагрузка выше плана на уже выполненную часть недели";
    adjustmentClass = "warn";
  } else if (missedPastDays || mismatchDays) {
    adjustmentLevel = "перестроить";
    adjustmentReason = "есть пропущенные или замененные тренировки";
    adjustmentClass = "warn";
  } else if (loadRatio !== null && loadRatio < 0.55 && elapsedCompletedDays >= 2) {
    adjustmentLevel = "можно добавить";
    adjustmentReason = "фактическая нагрузка заметно ниже плана на прошедшие дни";
    adjustmentClass = "cool";
  } else if (uncertainDays) {
    adjustmentLevel = "уточнить типы";
    adjustmentReason = "нагрузка учтена, но тип части тренировок требует подтверждения ученика";
    adjustmentClass = "watch";
  } else if (structureReviewDays) {
    adjustmentLevel = "проверить структуру";
    adjustmentReason = "есть отличия или неполные данные по рабочей части; это не повод автоматически повторять работу";
    adjustmentClass = "watch";
  } else if (heavyDays && elapsedCompletedDays > 0) {
    adjustmentLevel = "не нужна";
    adjustmentReason = "суммарная нагрузка близка к плану, хотя отдельные дни были тяжелее задания";
    adjustmentClass = "ok";
  } else if (elapsedCompletedDays > 0) {
    adjustmentLevel = "не нужна";
    adjustmentReason = "выполнение идет близко к текущей части плана";
    adjustmentClass = "ok";
  }

  const warningContext = {
    days,
    evaluations,
    actualWeekWorkouts,
    dailyLoads,
    loadRatio,
    actualLoad,
    actualElapsedLoad,
    expectedElapsedLoad,
    previousWeekLoad,
    missedPastDays,
    mismatchDays,
    uncertainDays,
    structureReviewDays,
    heavyDays,
    monotony,
    weekStart,
  };
  const warnings = buildPlanWarnings(warningContext);
  const correctionNotes = buildCorrectionNotes({
    ...warningContext,
    adjustmentLevel,
    adjustmentReason,
    keyPlanned,
    keyCompleted,
  });

  return {
    weekLabel: `${formatDate(weekStart)} - ${formatDate(addDays(weekStart, 6))} · ${phase.label}`,
    plannedTrainingDays,
    completedDays,
    completionComment: completedDays
      ? `${Math.round((completedDays / plannedTrainingDays) * 100)}% дней с фактом`
      : "пока нет выполненных тренировок",
    actualWorkouts: actualWeekWorkouts.length,
    actualLoad,
    actualDistanceKm,
    actualMinutes,
    plannedLoad,
    plannedDistanceKm,
    plannedMinutes,
    keyPlanned,
    keyCompleted,
    keyComment: keyPlanned ? keyExecutionComment(days, evaluations) : "на неделе нет ключевых работ",
    adjustmentLevel,
    adjustmentReason,
    adjustmentClass,
    monotony,
    warnings,
    correctionNotes,
  };
}

function describeLoadMonotony(dailyLoads, workoutCount) {
  const loads = Array.isArray(dailyLoads) ? dailyLoads.map((value) => Number(value) || 0) : [];
  const total = loads.reduce((sum, value) => sum + value, 0);
  const activeDays = loads.filter((value) => value > 0).length;
  if (!workoutCount || activeDays < 3 || total <= 0) {
    return {
      value: null,
      level: "watch",
      label: "мало данных",
      comment: "нужно минимум несколько дней с фактической нагрузкой, чтобы оценить однообразие недели",
    };
  }

  const avg = average(loads);
  const variance = average(loads.map((value) => (value - avg) ** 2));
  const sd = Math.sqrt(variance);
  const value = sd > 0 ? round(avg / sd, 2) : 3;
  if (value >= 2) {
    return {
      value,
      level: "warn",
      label: `${value}`,
      comment: "нагрузка слишком ровная по дням; стоит чередовать тяжелее и легче, чтобы восстановление было заметнее",
    };
  }
  if (value >= 1.5) {
    return {
      value,
      level: "caution",
      label: `${value}`,
      comment: "монотонность умеренно повышена; следите, чтобы легкие дни действительно оставались легкими",
    };
  }
  return {
    value,
    level: "ok",
    label: `${value}`,
    comment: "чередование нагрузки по дням выглядит достаточно разнообразным",
  };
}

function buildPlanWarnings(context) {
  const warnings = [];
  if (context.loadRatio && context.loadRatio > 1.35) {
    warnings.push(`Фактическая нагрузка уже ${Math.round(context.loadRatio * 100)}% от плановой для прошедшей части недели.`);
  }
  if (context.previousWeekLoad && context.actualLoad > context.previousWeekLoad * 1.45) {
    warnings.push(`Нагрузка недели резко выше предыдущей: ${context.actualLoad} TRIMP против ${context.previousWeekLoad}.`);
  }
  if (context.heavyDays) {
    warnings.push(`Есть дни тяжелее плана: ${context.heavyDays}.`);
  }
  if (context.mismatchDays) {
    warnings.push(`Есть дни с другим типом тренировки: ${context.mismatchDays}.`);
  }
  if (context.uncertainDays) {
    warnings.push(`Тип требует уточнения в ${context.uncertainDays} днях: это не подтверждённая замена или пропуск задания.`);
  }
  if (context.structureReviewDays) {
    warnings.push(`Структура требует проверки в ${context.structureReviewDays} днях. Неполные круги или отличие объема не означают отсутствия тренировочного стимула.`);
  }
  if (context.missedPastDays) {
    warnings.push(`Есть пропущенные плановые дни: ${context.missedPastDays}.`);
  }
  if (context.monotony.level === "warn") {
    warnings.push(`Высокая монотонность нагрузки: ${context.monotony.label}.`);
  }

  const backToBack = findBackToBackHeavyActualDays(context.dailyLoads, context.weekStart);
  if (backToBack) {
    warnings.push(`Два дня подряд с высокой фактической нагрузкой: ${backToBack}.`);
  }

  const closeStimulus = findClosePlannedHardStimuli(context.days);
  if (closeStimulus) {
    warnings.push(`Ключевые беговые стимулы стоят слишком близко: ${closeStimulus}.`);
  }

  return warnings;
}

function buildCorrectionNotes(context) {
  const notes = [];
  if (context.expectedElapsedLoad) {
    notes.push(`На прошедшую часть недели было запланировано около ${context.expectedElapsedLoad} TRIMP, выполнено ${context.actualElapsedLoad} TRIMP.`);
  }
  if (context.previousWeekLoad) {
    notes.push(`Предыдущая календарная неделя: ${context.previousWeekLoad} TRIMP, текущая неделя сейчас: ${context.actualLoad} TRIMP.`);
  }
  if (context.heavyDays) {
    if (context.loadRatio && context.loadRatio <= 1.15) {
      notes.push("Отдельные дни были тяжелее задания, но суммарная нагрузка прошедшей части недели близка к плану; легкие дни лучше не усиливать.");
    } else {
      notes.push("Следующие легкие дни лучше не усиливать: фактическая нагрузка выше плана на прошедшую часть недели.");
    }
  }
  if (context.missedPastDays || context.mismatchDays) {
    notes.push("Коррекция нужна не только по TRIMP, но и по структуре: часть плановых стимулов не закрыта нужным типом работы.");
  }
  if (context.keyPlanned) {
    notes.push(`Ключевые работы: закрыто ${context.keyCompleted} из ${context.keyPlanned}.`);
  }
  if (context.monotony.value) {
    notes.push(`Монотонность недели: ${context.monotony.label}. ${context.monotony.comment}`);
  }
  if (!notes.length && context.adjustmentLevel === "не нужна") {
    notes.push("Факт близок к плану, поэтому оставшиеся дни можно выполнять без перестройки.");
  }
  return notes;
}

function findBackToBackHeavyActualDays(dailyLoads, weekStart) {
  const threshold = Math.max(100, average(dailyLoads.filter((value) => value > 0)) * 1.15 || 100);
  for (let index = 1; index < dailyLoads.length; index += 1) {
    if (dailyLoads[index - 1] >= threshold && dailyLoads[index] >= threshold) {
      const first = formatDate(addDays(weekStart, index - 1));
      const second = formatDate(addDays(weekStart, index));
      return `${first} и ${second}`;
    }
  }
  return "";
}

function findClosePlannedHardStimuli(days) {
  const hardTypes = new Set(["interval", "tempo", "race"]);
  const items = days
    .map((day, index) => ({ index, type: plannedTypeForDay(day), label: plannedTypeLabel(plannedTypeForDay(day)) }))
    .filter((item) => hardTypes.has(item.type));
  for (let index = 1; index < items.length; index += 1) {
    const prev = items[index - 1];
    const current = items[index];
    if (current.index - prev.index < 3) {
      return `${prev.label} и ${current.label}`;
    }
  }
  return "";
}

function sumWorkoutsLoadForRange(start, end) {
  const from = startOfDay(start);
  const to = startOfDay(end);
  return dedupeWorkouts(state.workouts.filter((workout) => {
    const date = new Date(workout.date);
    return date >= from && date < to;
  })).reduce((sum, workout) => sum + (Number(workout.load) || 0), 0);
}

function keyExecutionComment(days, evaluations) {
  const labels = { interval: "интервалы", tempo: "темпо", long: "длительная", race: "гонка" };
  const groups = { "предстоит": [], "нужна проверка": [], "есть отличия": [], "нет факта": [] };
  days.forEach((day, index) => {
    const evaluation = evaluations[index], label = labels[plannedTypeForDay(day)];
    if (!label || evaluation.keyCompleted) return;
    const group = evaluation.level === "pending" ? "предстоит" :
      evaluation.level === "missed" ? "нет факта" :
      evaluation.structureComparison?.coreMatches === false ? "есть отличия" : "нужна проверка";
    groups[group].push(label);
  });
  return Object.entries(groups).filter(([, values]) => values.length)
    .map(([label, values]) => label + ": " + [...new Set(values)].join(", ")).join("; ") || "ключевые работы закрыты";
}

function evaluatePlanDayExecution(day) {
  const execution = evaluatePlanDayLoadAndType(day);
  if (PlanStructure.skiAssignment(day)) return execution;
  const running = actualWorkoutsForPlanDay(day).filter(isRunningWorkout);
  const keyWork = ["interval", "tempo", "long", "race"].includes(plannedTypeForDay(day));
  const comparison = WorkoutComparison.compare(day, running);
  if (comparison && running.length) {
    execution.structureComparison = comparison;
    execution.structureUncertain = comparison.coreMatches === null;
    execution.structureDifferent = comparison.coreMatches === false;
    if (comparison.coreMatches !== true) execution.keyCompleted = false;
    // Reliable lap structure may establish the work even when the coarse type is uncertain.
    if (keyWork && ["interval", "tempo"].includes(plannedTypeForDay(day)) &&
        ["repeats", "tempo"].includes(comparison.mode) && comparison.coreMatches === true &&
        (!comparison.actualTypeOverride || comparison.actualTypeOverride === plannedTypeForDay(day))) {
      execution.keyCompleted = true;
      execution.keyCredit = "auto";
      execution.typeUncertain = false;
      if (["uncertain", "mismatch"].includes(execution.level)) execution.level = "matched";
      execution.label = { matched: "основная работа выполнена", harder: "тяжелее плана",
        overloaded: "сильно тяжелее плана", lighter: "легче плана" }[execution.level] || execution.label;
      const actualLoad = actualWorkoutsForPlanDay(day).reduce((sum, workout) => sum + (Number(workout.load) || 0), 0);
      execution.comment = "Основная работа подтверждена по кругам; факт " + Math.round(actualLoad) +
        " TRIMP против ориентира около " + plannedLoadScoreForDay(day);
    }
    if (comparison.status !== "matched") {
      execution.comment = [execution.comment, comparison.summary.toLowerCase()].filter(Boolean).join("; ");
      if (execution.level === "matched" && comparison.coreMatches !== true) {
        execution.level = comparison.status === "different" ? "structure" : "uncertain";
        execution.label = comparison.status === "different" ? "отличается структура" : "структура не подтверждена полностью";
        execution.comment = "Оценка типа и TRIMP близка к плану; " + comparison.summary.toLowerCase();
      }
    }
  }
  const confirmed = keyWork ? WorkoutComparison.confirmation(day, running) : null;
  if (confirmed) {
    execution.keyCompleted = true;
    execution.keyCredit = "manual";
    execution.keyConfirmation = confirmed;
    execution.structureUncertain = false;
    execution.structureDifferent = false;
  } else if (execution.keyCompleted) {
    execution.keyCredit = "auto";
  }
  if (execution.loadUncertain) {
    if (execution.level === "matched") {
      execution.level = "uncertain";
      execution.label = "нагрузка требует уточнения";
    }
    if (!execution.comment.includes("длительность части пауз")) execution.comment += "; в плане не указана длительность части пауз, сравнение нагрузки приблизительное";
  }
  return execution;
}

function renderKeyWorkCredit(day, execution, allowAction = false) {
  if (PlanStructure.skiAssignment(day)) return "";
  if (!["interval", "tempo", "long", "race"].includes(plannedTypeForDay(day))) return "";
  const hasRun = actualWorkoutsForPlanDay(day).some(isRunningWorkout);
  if (!hasRun) return "";
  const confirmed = execution.keyConfirmation;
  const label = confirmed ? "Работа зачтена тренером" : execution.keyCompleted ? "Основная работа зачтена автоматически" :
    execution.structureComparison?.coreMatches === false ? "Основная работа отличается от задания" : "Зачет основной работы требует проверки";
  return `<div class="key-work-credit">
    <strong>${escapeHtml(label)}</strong>
    ${confirmed ? `<small>${escapeHtml(confirmed.by)} · ${escapeHtml(formatChangeLogDate(confirmed.confirmedAt))}</small>` : ""}
    ${allowAction && isCoachRole() && (confirmed || !execution.keyCompleted) ?
      `<button type="button" class="ghost-btn" data-confirm-plan-day="${escapeHtml(day.date)}">${confirmed ? "Отменить подтверждение" : "Подтвердить работу"}</button>` : ""}
  </div>`;
}

function renderLapEvidence(evidence) {
  if (!evidence?.work?.length) return "";
  const rows = [];
  const add = (label, segment) => {
    const seconds = Math.round(Number(segment?.durationSec));
    const duration = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds / 60) + ":" + String(Math.round(seconds % 60)).padStart(2, "0") : "нет данных";
    const distance = Number.isFinite(Number(segment?.distanceM)) && segment?.distanceM != null ? Math.round(segment.distanceM) + " м" : "нет данных";
    const hr = Number(segment?.avgHr) > 0 ? Math.round(segment.avgHr) : "нет данных";
    rows.push(`<tr><th scope="row">${escapeHtml(label)}</th><td>${duration}</td><td>${distance}</td><td>${hr}</td></tr>`);
  };
  evidence.work.forEach((segment, index) => {
    add("Работа " + (index + 1), segment);
    if (index < evidence.work.length - 1) add("Отдых " + (index + 1), evidence.recoveries[index]);
  });
  return `<details class="lap-evidence"><summary>Рабочие круги и восстановление</summary>
    <table><thead><tr><th scope="col">Круг</th><th scope="col">Мин:с</th><th scope="col">Дистанция</th><th scope="col">Ср. ЧСС</th></tr></thead>
    <tbody>${rows.join("")}</tbody></table></details>`;
}

function renderPlanStructureComparison(comparison) {
  if (!comparison) return "";
  return `<section class="structure-comparison" aria-label="Сравнение структуры">
    <span class="section-label">Структура: план / факт</span>
    <p><strong>${escapeHtml(comparison.summary)}</strong></p>
    ${comparison.rows.length ? `<table><thead><tr><th scope="col">Параметр</th><th scope="col">План</th><th scope="col">Факт</th></tr></thead>
      <tbody>${comparison.rows.map((row) => `<tr class="structure-${row.matches === null ? "unknown" : row.matches ? "matched" : "different"}">
        <th scope="row">${escapeHtml(row.label)}</th><td>${escapeHtml(row.planned)}</td><td>${escapeHtml(row.actual)}<small>${row.matches === null ? "не проверено" : row.matches ? "близко" : "отличается"}</small></td>
      </tr>`).join("")}</tbody></table>` : ""}
    ${renderLapEvidence(comparison.lapEvidence)}
    ${comparison.notes.length ? `<details><summary>Основания и ограничения</summary><ul>${comparison.notes.map(note => `<li>${escapeHtml(note)}</li>`).join("")}</ul></details>` : ""}
  </section>`;
}

function evaluatePlanDayLoadAndType(day) {
  const actual = actualWorkoutsForPlanDay(day);
  const planDate = new Date(day.date);
  planDate.setHours(0, 0, 0, 0);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const plannedType = plannedTypeForDay(day);
  const ski = PlanStructure.skiAssignment(day);
  const completionActual = planCompletionWorkoutsForDay(day);
  const expectsNoRun = planExpectsNoRun(day);

  if (!actual.length) {
    if (planDate <= today && PlanStructure.assignmentParts(day.plannedWorkout || day.details).restAllowed) {
      return {show:true,completed:false,keyCompleted:false,level:"pending",label:"отдых допустим",
        comment:"задание разрешает полный отдых; отсутствие тренировки не считается пропуском"};
    }
    if (planDate < today && plannedType !== "rest") {
      return {
        show: true,
        completed: false,
        keyCompleted: false,
        level: "missed",
        label: "нет факта",
        comment: "тренировка в этот день не найдена среди импортированных",
      };
    }
    return {
      show: planDate <= today,
      completed: false,
      keyCompleted: false,
      level: "pending",
      label: planDate.getTime() === today.getTime() ? "ожидает факта" : "предстоит",
      comment: "после импорта тренировки статус обновится автоматически",
    };
  }

  const actualTypes = [...new Set(actual.map(workout => skiSportLabel(PlanStructure.skiSport(workout.sport)) || actualTypeLabel(getWorkoutType(workout))))];
  const actualLoad = actual.reduce((sum, workout) => sum + (Number(workout.load) || 0), 0);
  const plannedLoad = plannedLoadScoreForDay(day);
  const hasRunningActual = actual.some(isRunningWorkout);
  const noRunViolation = !ski && expectsNoRun && hasRunningActual;
  const skiNeedsReview = ski && completionActual.length > 0 && (
    ["interval", "tempo", "race"].includes(plannedType) ||
    (plannedType === "long" && !completionActual.some(workout => actualMatchesPlannedEnvelope(day, workout)))
  );
  const typeMatched = ski ? completionActual.length > 0 && !skiNeedsReview : !noRunViolation && completionActual.some((workout) => {
    const classification = getWorkoutClassification(workout);
    return !classification.needsReview && planTypeMatchesActual(plannedType, classification.type, day, workout);
  });
  const typeUncertain = ski ? Boolean(skiNeedsReview) : !noRunViolation && !typeMatched && (
    completionActual.some((workout) => !getWorkoutClassification(workout).canRejectOtherTypes)
    || (!completionActual.length && actual.some((workout) => getWorkoutClassification(workout).needsReview))
  );
  const typeMismatch = !typeMatched && !typeUncertain;
  const keyCompleted = ["interval", "tempo", "long", "race"].includes(plannedType) && typeMatched;
  const typeMismatchComment = typeMismatch
    ? `по плану ${plannedTypeLabelForDay(day, plannedType)}, по факту ${actualTypes.join(", ")}`
    : skiNeedsReview ? "Вид спорта совпадает; основной объём или структура лыжного задания не подтверждены"
    : typeUncertain ? "Тип требует уточнения: имеющихся признаков недостаточно для уверенного сравнения с заданием" : "";
  const loadComment = plannedLoad ? `факт ${actualLoad} TRIMP против ориентира около ${plannedLoad}` : "";
  const joinedComment = (...parts) => parts.filter(Boolean).join("; ");

  if (!completionActual.length && (ski || planTypeRequiresRunning(plannedType))) {
    return {
      show: true,
      completed: false,
      keyCompleted: false,
      typeUncertain,
      level: typeUncertain ? "uncertain" : "mismatch",
      label: typeUncertain ? "тип требует уточнения" : "есть доп. нагрузка",
      comment: joinedComment(typeMismatchComment || `по плану ${plannedTypeLabelForDay(day, plannedType)}, по факту ${actualTypes.join(", ")}`,
        ski ? "нагрузка учтена в TRIMP, но лыжное задание не закрыто" : "нагрузка учтена в TRIMP, но беговое задание не закрыто", loadComment),
    };
  }

  if (plannedWorkoutSegments(day).some(segment => segment.unknownDuration && !segment.accessory)) {
    return {
      show: true, completed: true, keyCompleted, typeUncertain, loadUncertain: true,
      level: typeMismatch ? "mismatch" : "uncertain",
      label: typeMismatch ? "другой тип" : "нагрузка требует уточнения",
      comment: joinedComment(typeMismatchComment, loadComment, "В плане не указана длительность части пауз; сравнение нагрузки приблизительное"),
    };
  }

  if (plannedLoad && actualLoad > plannedLoad * 1.7) {
    return {
      show: true,
      completed: true,
      keyCompleted,
      typeUncertain,
      level: "overloaded",
      label: typeMismatch ? "сильно тяжелее + другой тип" : "сильно тяжелее плана",
      comment: joinedComment(typeMismatchComment, loadComment),
    };
  }

  if (plannedLoad && actualLoad > plannedLoad * 1.35) {
    return {
      show: true,
      completed: true,
      keyCompleted,
      typeUncertain,
      level: "harder",
      label: typeMismatch ? "тяжелее + другой тип" : "тяжелее плана",
      comment: joinedComment(typeMismatchComment, loadComment),
    };
  }

  if (plannedLoad && actualLoad < plannedLoad * 0.55 && plannedType !== "recovery") {
    return {
      show: true,
      completed: true,
      keyCompleted,
      typeUncertain,
      level: "lighter",
      label: typeMismatch ? "легче + другой тип" : "легче плана",
      comment: joinedComment(typeMismatchComment, loadComment),
    };
  }

  if (typeUncertain) {
    return {
      show: true,
      completed: true,
      keyCompleted: false,
      typeUncertain: true,
      level: "uncertain",
      label: "тип требует уточнения",
      comment: joinedComment(typeMismatchComment, loadComment),
    };
  }
  if (typeMismatch) {
    return {
      show: true,
      completed: true,
      keyCompleted: false,
      level: "mismatch",
      label: "другой тип",
      comment: joinedComment(typeMismatchComment, loadComment),
    };
  }

  return {
    show: true,
    completed: true,
    keyCompleted,
    level: "matched",
    label: "по плану",
    comment: ski ? "вид спорта и нагрузка выглядят близко к заданию" : "тип тренировки и нагрузка выглядят близко к заданию",
  };
}

function plannedTypeForDay(day) {
  const assignmentType = planTypeFromAssignment(`${day.intensity || ""} ${day.plannedWorkout || day.details || ""} ${day.targetDistance || ""}`);
  const focusType = planTypeFromFocus(day.focus);
  if (assignmentType && !["recovery", "easy"].includes(assignmentType)) return assignmentType;
  if (assignmentType === "easy") return focusType === "long" ? "long" : "easy";
  return focusType || assignmentType || "easy";
}

function planToneClass(day) {
  return `plan-tone-${plannedIntensityTone(day)}`;
}

function plannedIntensityTone(day) {
  const type = plannedTypeForDay(day);
  if (type === "rest" || assignmentHasNoRun(day.plannedWorkout || day.details)) return "recovery";
  return PlanStructure.intensityTone(day, type);
}

function planTypeMatchesActual(plannedType, actualType, day = null, workout = null) {
  if (plannedType === actualType) return true;
  if (day && plannedTypeAllowsOptionalEasyRun(day) && ["recovery", "easy", "long"].includes(actualType) && actualMatchesPlannedEnvelope(day, workout)) return true;
  if (day && plannedType === "easy" && actualType === "long" && actualMatchesPlannedEnvelope(day, workout)) return true;
  if (day && plannedType === "long" && actualType === "easy" && actualMatchesPlannedEnvelope(day, workout)) return true;
  if (plannedType === "easy" && ["easy", "cross", "recovery"].includes(actualType)) return true;
  if (plannedType === "recovery" && ["recovery", "easy", "cross"].includes(actualType)) return true;
  if (plannedType === "race") return ["interval", "tempo", "long", "easy"].includes(actualType);
  if (plannedType === "rest") return false;
  return false;
}

function plannedTypeAllowsOptionalEasyRun(day) {
  const text = planDayComparableText(day);
  const optionalRest = matchesAny(text, ["полный отдых либо", "полный отдых или", "отдых либо", "отдых или"]);
  const hasEasyRun = matchesAny(text, ["легко", "очень легко", "z1", "z2", "бег", "мин", "км"]);
  return optionalRest && hasEasyRun;
}

function actualMatchesPlannedEnvelope(day, workout) {
  if (!workout) return false;
  const durationBounds = plannedDurationBounds(day);
  const distanceBounds = plannedDistanceBounds(day);
  const duration = Number(workout.durationMin) || 0;
  const distance = Number(workout.distanceKm) || 0;
  const durationOk = durationBounds ? valueWithinRange(duration, durationBounds, 0.25, 0.15) : false;
  const distanceOk = distanceBounds ? valueWithinRange(distance, distanceBounds, 0.25, 0.15) : false;
  if (durationBounds && distanceBounds) return durationOk || distanceOk;
  if (durationBounds) return durationOk;
  if (distanceBounds) return distanceOk;
  return false;
}

function plannedDurationBounds(day) {
  const overall = PlanStructure.overallDuration(day.plannedWorkout || day.details);
  if (overall) return {from:overall.from/60,to:overall.to/60};
  if (PlanStructure.skiAssignment(day)) return null;
  const text = PlanStructure.assignmentParts(day.plannedWorkout || day.details).text;
  const ranges = [...text.matchAll(/(\d{1,3})\s*[-–—]\s*(\d{1,3})\s*мин\w*/gi)]
    .map((match) => ({ from: Number(match[1]), to: Number(match[2]) }))
    .filter((range) => range.from > 0 && range.to >= range.from);
  if (!ranges.length) return null;
  return ranges.reduce((best, range) => (range.to > best.to ? range : best), ranges[0]);
}

function plannedDistanceBounds(day) {
  const text = `${day.targetDistance || ""} ${PlanStructure.assignmentParts(day.plannedWorkout || day.details).text}`.replace(/,/g,".");
  const ranges = [...text.matchAll(/(\d{1,2}(?:\.\d+)?)\s*[-–—]\s*(\d{1,2}(?:\.\d+)?)\s*км/gi)]
    .map((match) => ({ from: Number(match[1]), to: Number(match[2]) }))
    .filter((range) => range.to > 0 && range.to >= range.from);
  if (!ranges.length) return null;
  return ranges.reduce((best, range) => (range.to > best.to ? range : best), ranges[0]);
}

function valueWithinRange(value, range, lowerSlack, upperSlack) {
  if (!value || !range) return false;
  const lower = range.from * (1 - lowerSlack);
  const upper = range.to * (1 + upperSlack);
  return value >= lower && value <= upper;
}

function planDayComparableText(day) {
  return `${day.focus || ""} ${day.title || ""} ${day.intensity || ""} ${day.targetDistance || ""} ${day.plannedWorkout || ""} ${day.details || ""}`
    .toLowerCase()
    .replace(/,/g, ".");
}

function plannedLoadScoreForDay(day) {
  const segmentedLoad = plannedSegmentedLoadScore(day);
  if (segmentedLoad) return Math.round(segmentedLoad);

  const durationFromStructure = plannedDurationMinutes(day);
  const durationFromDistance = plannedDurationFromDistance(day);
  const duration = Math.max(durationFromStructure || 0, durationFromDistance || 0) || null;
  const hrr = plannedHrReserveRatio(day);
  if (duration && hrr) {
    return Math.round(estimateTrimpFromHrr(duration, hrr));
  }

  const load = String(day.load || "").toLowerCase();
  if (load.includes("сорев")) return 180;
  if (load.includes("высок")) return 130;
  if (load.includes("сред")) return 95;
  if (load.includes("умерен")) return 75;
  if (load.includes("низк")) return 45;
  if (load.includes("без")) return 15;
  return 70;
}

function plannedSegmentedLoadScore(day) {
  const segments = plannedWorkoutSegments(day);
  const structured = PlanStructure.fromDay(day);
  if (!structured && segments.length < 2) return null;

  const structureDuration = segments.reduce((sum, segment) => sum + segment.duration, 0);
  if (!structured && structureDuration < 20) return null;

  const distanceDuration = structured ? 0 : plannedDurationFromDistance(day) || 0;
  const extraEasyDuration = Math.max(0, distanceDuration - structureDuration);
  const load = segments.reduce((sum, segment) => sum + estimateTrimpFromHrr(segment.duration, segment.hrr), 0);
  return load + estimateTrimpFromHrr(extraEasyDuration, plannedEasyHrReserveRatio(day));
}

function plannedWorkoutSegments(day) {
  const structured = PlanStructure.segments(day, recentReliablePace() || 5, plannedFastPaceFactor({ ...day, title: "", details: "", plannedWorkout: "" }));
  if (structured) return structured.map(segment => {
    const segmentDay = { focus: segment.kind === "work" ? day.focus : "Восстановление", intensity: segment.intensity, details: segment.intensity };
    return { ...segment, hrr: segment.kind === "work" ? plannedWorkHrReserveRatio(segmentDay) : plannedHrReserveRatio(segmentDay) };
  });
  // Titles and intensity can repeat the prescription; parse volume from the assignment only.
  const text = PlanStructure.assignmentParts(day.plannedWorkout || day.details || "").text
    .replace(/каждые\s+\d{1,3}\s*[-–—]?\s*\d{0,3}\s*мин[а-яё]*/gi, "");
  const segments = [];
  const addSegment = (duration, hrr, kind, offset, extra = {}) => {
    if (duration < 0 || !hrr) return;
    segments.push({ duration, hrr, kind, offset, ...extra });
  };
  const addNamedDuration = (pattern, kind) => {
    for (const match of text.matchAll(pattern)) {
      const tail = text.slice(match.index + match[0].length).split(/[.;!?\n+]|затем|далее/iu)[0];
      const local = { details: tail, intensity: "" };
      const hrr = kind === "warmup" ? plannedEasyHrReserveRatio(local) : plannedRecoveryHrReserveRatio(local);
      addSegment(averageRange(match[1], match[2]), hrr, kind, match.index);
    }
  };
  addNamedDuration(/размин[а-яё]*\s*(\d{1,3})(?:\s*[-–—]\s*(\d{1,3}))?\s*мин[а-яё]*/gi, "warmup");
  addNamedDuration(/(\d{1,3})(?:\s*[-–—]\s*(\d{1,3}))?\s*мин[а-яё]*\s+размин[а-яё]*/gi, "warmup");
  addNamedDuration(/замин[а-яё]*\s*(\d{1,3})(?:\s*[-–—]\s*(\d{1,3}))?\s*мин[а-яё]*/gi, "cooldown");
  addNamedDuration(/(\d{1,3})(?:\s*[-–—]\s*(\d{1,3}))?\s*мин[а-яё]*\s+замин[а-яё]*/gi, "cooldown");

  const repeatsFound = [...text.matchAll(/(\d{1,2})(?:\s*[-–—]\s*(\d{1,2}))?\s*[xх×]\s*(\d{1,4}(?:[.,]\d+)?)(?:\s*[-–—]\s*(\d{1,4}(?:[.,]\d+)?))?\s*(мин[а-яё]*|сек[а-яё]*|км|метр[а-яё]*|с|м)(?![а-яё])/gi)];
  repeatsFound.forEach((match, index) => {
    const repeats = averageRange(match[1], match[2]);
    const value = averageRange(match[3].replace(",", "."), match[4]?.replace(",", "."));
    // Never borrow recovery or intensity from the next repetition block or cooldown.
    const after = text.slice(match.index + match[0].length, repeatsFound[index + 1]?.index ?? text.length)
      .split(/замин[а-яё]*|основная часть|суммарн[а-яё]*|первый отрезок/iu)[0];
    const effort = after.split(/восстанов[а-яё]*|через|пауза|паузы|между\s+(?:повторени[а-яё]*|блок[а-яё]*|отрез[а-яё]*)/iu)[0];
    const previous = text.slice(0, match.index).split(/[.;!?\n+]|затем|далее|основная часть/iu).pop();
    const localText = plannedStimulusText(`${previous} ${effort}`);
    const strides = (match[5].startsWith("сек") || match[5] === "с") && value <= 30 && /ускор|strides|свободн|расслаблен/u.test(localText) && !/спринт|sprint/u.test(localText);
    const localEffort = /\bz[1-5]\b|vo2|vo₂|порог|threshold|спринт|sprint|усили[а-яё]*\s+\d+\s*км|марафон/u.test(localText);
    const workDay = localEffort ? { focus: "", intensity: effort, details: localText } : { ...day, title: "", details: localText, plannedWorkout: "" };
    const duration = plannedRepeatWorkDuration(value, match[5], repeats, workDay);
    addSegment(duration, strides ? plannedEasyHrReserveRatio(day) : plannedWorkHrReserveRatio(workDay), strides ? "strides" : "work", match.index,
      { label: match[0], approximate: strides });
    const recovery = plannedRecoveryDurationAfterRepeat(after, repeats, day);
    const recoveryText = after.slice(Math.max(0, after.search(/восстанов|через|трусц|пауза|паузы/iu)));
    if (recovery) addSegment(recovery, plannedRecoveryHrReserveRatio({ details: recoveryText }), "recovery", match.index + 0.5);
    else if (repeats > 1) addSegment(0, plannedRecoveryHrReserveRatio({ details: recoveryText }), "recovery", match.index + 0.5,
      { unknownDuration: true, ...(strides ? {accessory:true,approximate:true} : {}) });
  });

  segments.sort((a, b) => a.offset - b.offset);
  const explicitTotal = plannedTotalDurationMinutes(text);
  const totalFromParts = segments.reduce((sum, segment) => sum + segment.duration, 0);
  if (explicitTotal && totalFromParts && explicitTotal > totalFromParts) {
    segments.unshift({ duration: explicitTotal - totalFromParts, hrr: plannedEasyHrReserveRatio(day), kind: "easy" });
  }
  return segments.map(({ offset, ...segment }) => segment);
}

function plannedSegmentDescription(segment, rest, max) {
  const labels = { warmup: "разминка", work: "работа", strides: "ускорения", recovery: "восстановление", cooldown: "заминка", easy: "легкий бег" };
  if (segment.unknownDuration) return "восстановление: длительность не указана";
  const minutes = Math.round(segment.duration * 100) / 100;
  const volume = segment.label ? `${segment.label} (всего ${minutes} мин)` : `${minutes} мин`;
  const hr = segment.approximate ? "; нагрузка оценена условно" : ` при расчетной ЧСС ${Math.round(rest + (max - rest) * segment.hrr)}`;
  return `${labels[segment.kind] || "бег"} ${volume}${hr}`;
}

function plannedRepeatWorkDuration(value, unit, repeats, day) {
  if (!value || !repeats) return 0;
  if (unit.startsWith("сек") || unit === "с") return (repeats * value) / 60;
  if (unit.startsWith("мин")) return repeats * value;

  const distanceKm = unit === "км"
    ? value
    : value / 1000;
  const pace = recentReliablePace() || 5;
  return repeats * distanceKm * pace * plannedFastPaceFactor(day);
}

function plannedRecoveryDurationAfterRepeat(text, repeats, day) {
  const bounded = text.split(/\d{1,2}(?:\s*[-–—]\s*\d{1,2})?\s*[xх×]\s*\d|замин[а-яё]*|основная часть/iu)[0];
  const marker = bounded.match(/(?:восстанов[а-яё]*|трусц[а-яё]*|через|пауз[а-яё]*|между\s+(?:повторени[а-яё]*|блок[а-яё]*|отрез[а-яё]*))[^\d.;!?\n]{0,80}/iu);
  if (!marker) return 0;
  const measure = bounded.slice(marker.index + marker[0].length);
  const time = plannedRecoveryTimeMinutes(measure);
  if (time !== null) return Math.max(0, repeats - 1) * time;
  const distance = measure.match(/^(\d+(?:[.,]\d+)?)(?:\s*[-–—]\s*(\d+(?:[.,]\d+)?))?\s*(км|метр[а-яё]*|м)(?![а-яё])/iu);
  if (!distance) return 0;
  const km = averageRange(distance[1].replace(",", "."), distance[2]?.replace(",", ".")) / (distance[3] === "км" ? 1 : 1000);
  return Math.max(0, repeats - 1) * km * (recentReliablePace() || 5) * 1.15;
}

function plannedRecoveryTimeMinutes(text) {
  const range = PlanStructure.timeRange(text);
  return range ? (range.from+range.to)/120 : null;
}

function plannedPersonalHrReserveRatio(ratio) {
  const profile = state.profile;
  const rest = Number(profile?.restHr), max = Number(profile?.maxHr);
  const custom = normalizeCustomHrZoneBoundaries(profile?.hrZoneBoundaries, rest, max);
  if (profile?.hrZoneMode !== "custom" || !custom || !(rest > 0 && max > rest)) return ratio;
  // Preserve the heuristic's position within its zone, using the athlete's BPM boundaries.
  const standard = [0, 0.6, 0.7, 0.8, 0.9, 1];
  const personal = [0, ...custom.map(hr => (hr - rest) / (max - rest)), 1];
  const value = clamp(ratio, 0, 1);
  const index = Math.min(4, standard.findIndex((end, i) => i > 0 && value <= end) - 1);
  const zone = Math.max(0, index);
  const fraction = (value - standard[zone]) / (standard[zone + 1] - standard[zone]);
  return personal[zone] + fraction * (personal[zone + 1] - personal[zone]);
}

function plannedZoneHrReserveRatio(text, maxZone = 5) {
  const match = String(text || "").match(/\bz([1-5])(?:\s*[-–—/]\s*z?([1-5]))?(?!\d)/i);
  if (!match) return null;
  const from = Number(match[1]), to = Number(match[2] || match[1]);
  if (from > to || to > maxZone) return null;
  const reference = [0, 0.55, 0.68, 0.76, 0.84, 0.9];
  const ratios = [];
  for (let zone = from; zone <= to; zone++) ratios.push(plannedPersonalHrReserveRatio(reference[zone]));
  return ratios.reduce((sum, ratio) => sum + ratio, 0) / ratios.length;
}

function plannedEasyHrReserveRatio(day) {
  const text = planDayComparableText(day);
  const zone = plannedZoneHrReserveRatio(day.intensity, 2)
    ?? plannedZoneHrReserveRatio(day.plannedWorkout || day.details, 2);
  if (zone !== null) return zone;
  if (matchesAny(text, ["очень легко"])) return plannedPersonalHrReserveRatio(0.55);
  return plannedPersonalHrReserveRatio(0.68);
}

function plannedRecoveryHrReserveRatio(day) {
  const text = planDayComparableText(day);
  return plannedPersonalHrReserveRatio(matchesAny(text, ["z2"]) ? 0.62 : 0.55);
}

function plannedWorkHrReserveRatio(day) {
  const zone = plannedZoneHrReserveRatio(day.intensity);
  if (zone !== null) return zone;
  const text = plannedStimulusText(planDayComparableText(day)).replace(/усили[еяи]\s+/gu, "усилие ");
  if (matchesAny(text, ["спринт", "sprint"])) return plannedPersonalHrReserveRatio(0.92);
  if (matchesAny(text, ["усилие 1 км", "усилие 1-3 км", "1-3 км", "1км", "1 km", "1k"])) return plannedPersonalHrReserveRatio(0.92);
  if (matchesAny(text, ["vo2", "vo₂", "z5", "усилие 3-5 км", "усилие 3 км", "3км", "3 km", "3k", "усилие 5 км", "5км", "5 km", "5k"])) return plannedPersonalHrReserveRatio(0.9);
  if (matchesAny(text, ["усилие 10 км", "10км", "10 km", "10k"])) return plannedPersonalHrReserveRatio(0.86);
  if (matchesAny(text, ["порог", "threshold", "z4"])) return plannedPersonalHrReserveRatio(0.84);
  if (matchesAny(text, ["полумарафонск"])) return plannedPersonalHrReserveRatio(0.8);
  if (matchesAny(text, ["марафонск"])) return plannedPersonalHrReserveRatio(0.76);
  if (plannedTypeForDay(day) === "tempo") return plannedPersonalHrReserveRatio(0.82);
  return plannedHrReserveRatio(day);
}

function plannedFastPaceFactor(day) {
  const text = plannedStimulusText(planDayComparableText(day)).replace(/усили[еяи]\s+/gu, "усилие ");
  if (matchesAny(text, ["спринт", "sprint"])) return 0.65;
  if (matchesAny(text, ["усилие 1 км", "усилие 1-3 км", "1-3 км", "1км", "1 km", "1k"])) return 0.68;
  if (matchesAny(text, ["vo2", "vo₂", "усилие 3-5 км", "усилие 3 км", "3км", "3 km", "3k", "усилие 5 км", "5км", "5 km", "5k"])) return 0.78;
  if (matchesAny(text, ["усилие 10 км", "10км", "10 km", "10k"])) return 0.85;
  if (matchesAny(text, ["порог", "threshold"])) return 0.9;
  if (matchesAny(text, ["марафонск", "полумарафонск"])) return 0.95;
  return 0.88;
}

function plannedDurationMinutes(day) {
  const structured = PlanStructure.segments(day, recentReliablePace() || 5, plannedFastPaceFactor({ ...day, title: "", details: "", plannedWorkout: "" }));
  if (structured) return structured.reduce((sum, segment) => sum + segment.duration, 0);
  const primary = PlanStructure.assignmentParts(day.plannedWorkout || day.details || "").text;
  const totalDuration = plannedTotalDurationMinutes(primary);
  if (totalDuration) return totalDuration;
  const segments = plannedWorkoutSegments(day);
  if (segments.some(segment => segment.kind === "work" || segment.kind === "strides")) {
    return Math.round(segments.reduce((sum, segment) => sum + segment.duration, 0));
  }
  let text = primary
    .replace(/каждые\s+\d{1,3}\s*[-–—]?\s*\d{0,3}\s*мин\w*/gi, "");

  let total = 0;
  const repeatedBlockPattern = /(\d{1,2})(?:\s*[-–—]\s*(\d{1,2}))?\s*[xх×]\s*(\d{1,3})(?:\s*[-–—]\s*(\d{1,3}))?\s*мин\w*/gi;
  text = text.replace(repeatedBlockPattern, (match, fromRepeats, toRepeats, fromMinutes, toMinutes) => {
    const repeats = averageRange(fromRepeats, toRepeats);
    const minutes = averageRange(fromMinutes, toMinutes);
    total += repeats * minutes;
    return " ";
  });

  const rangePattern = /(\d{1,3})\s*[-–—]\s*(\d{1,3})\s*мин\w*/gi;
  text = text.replace(rangePattern, (match, fromMinutes, toMinutes) => {
    total += averageRange(fromMinutes, toMinutes);
    return " ";
  });

  const minutePattern = /(\d{1,3})\s*мин\w*/gi;
  text.replace(minutePattern, (match, minutes) => {
    total += Number(minutes) || 0;
    return match;
  });

  return total > 0 ? Math.round(total) : null;
}

function plannedTotalDurationMinutes(text) {
  const range = PlanStructure.overallDuration(text);
  return range ? Math.round((range.from+range.to)/120) : null;
}

function plannedDurationFromDistance(day) {
  if (PlanStructure.skiAssignment(day)) return null;
  const distance = plannedDistanceKm(day);
  const pace = recentReliablePace();
  if (!distance || !pace) return null;
  return Math.round(distance * pace);
}

function plannedDistanceKm(day) {
  const text = `${day.targetDistance || ""} ${PlanStructure.assignmentParts(day.plannedWorkout || day.details || "").text}`.replace(/,/g, ".");
  const ranges = [...text.matchAll(/(\d{1,2}(?:\.\d+)?)\s*[-–—]\s*(\d{1,2}(?:\.\d+)?)\s*км/g)]
    .map((match) => averageRange(match[1], match[2]))
    .filter((value) => value > 0);
  if (ranges.length) return Math.max(...ranges);

  const values = [...text.matchAll(/(\d{1,2}(?:\.\d+)?)\s*км/g)]
    .map((match) => Number(match[1]))
    .filter((value) => value > 0);
  if (values.length) return Math.max(...values);
  return null;
}

function recentReliablePace() {
  const recent = state.workouts
    .filter((workout) => trustedPace(workout) && Number(workout.distanceKm) > 0)
    .slice(0, 12);
  return weightedAveragePace(recent);
}

function plannedHrReserveRatio(day) {
  const intensity = String(day.intensity || "").toLowerCase();
  const zone = plannedZoneHrReserveRatio(intensity)
    ?? plannedZoneHrReserveRatio(day.plannedWorkout || day.details);
  if (zone !== null) return zone;
  const text = plannedStimulusText(`${day.focus || ""} ${day.title || ""} ${day.plannedWorkout || day.details || ""} ${intensity}`);
  const type = plannedTypeForDay(day);

  if (matchesAny(text, ["z5", "vo2", "интервал"])) return plannedPersonalHrReserveRatio(0.9);
  if (matchesAny(text, ["z4", "порог", "threshold"])) return plannedPersonalHrReserveRatio(0.84);
  if (matchesAny(text, ["z2", "легко", "разговорный"])) return plannedPersonalHrReserveRatio(0.68);
  if (matchesAny(text, ["z3", "верхней части легкой"])) return plannedPersonalHrReserveRatio(0.76);
  if (matchesAny(text, ["марафонск"])) return plannedPersonalHrReserveRatio(0.73);
  if (matchesAny(text, ["z1", "очень легко", "восстанов"])) return plannedPersonalHrReserveRatio(0.55);

  if (type === "recovery") return plannedPersonalHrReserveRatio(0.55);
  if (type === "easy" || type === "long") return plannedPersonalHrReserveRatio(0.68);
  if (type === "tempo") return plannedPersonalHrReserveRatio(0.78);
  if (type === "interval" || type === "race") return plannedPersonalHrReserveRatio(0.9);
  if (type === "rest") return plannedPersonalHrReserveRatio(0.2);
  return plannedPersonalHrReserveRatio(0.68);
}

function averageRange(fromValue, toValue) {
  const from = Number(fromValue) || 0;
  const to = Number(toValue) || from;
  return (from + to) / 2;
}

function plannedTypeLabel(type) {
  return {
    interval: "интервалы",
    tempo: "темпо",
    long: "длительная",
    recovery: "восстановление",
    easy: "кросс",
    cross: "кросс-тренинг/ОФП",
    race: "гонка",
    rest: "отдых",
  }[type] || "тренировка";
}

function actualTypeLabel(type) {
  return plannedTypeLabel(type);
}

function skiSportLabel(sport) {
  return sport === "ski" ? "лыжи" : sport === "skierg" ? "SkiErg" : "";
}

function plannedTypeLabelForDay(day, type) {
  const ski = PlanStructure.skiAssignment(day);
  if (ski) {
    const sport = skiSportLabel(ski.sport);
    return type === "cross" ? sport : `${sport} · ${type === "easy" ? "лёгкая работа" : plannedTypeLabel(type)}`;
  }
  if (planExpectsNoRun(day)) return "восстановление без бега";
  return plannedTypeLabel(type);
}

async function generateAiPlan() {
  if (!requireCoachForPlanChanges()) return;
  const button = document.querySelector("#generateAiPlan");
  const athleteId = state.activeAthleteId, week = selectedWeekKey(), source = loadCurrentPlan()?.source;
  setAiStatus("ИИ формирует план...", "");
  if (button) button.disabled = true;
  try {
    const response = await fetch(`${API_BASE_URL}/api/plan`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(buildAiRequest()),
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "сервер вернул ошибку");
    if (!isCoachRole() || state.activeAthleteId !== athleteId || selectedWeekKey() !== week || loadCurrentPlan()?.source !== source) {
      throw new Error("Спортсмен или план изменился. Повторите запрос для выбранного плана.");
    }
    const plan = normalizeAiPlan(payload.plan);
    PlanHistory.review({...plan, source: "ai"}, "План сформирован ИИ", week);
    setAiStatus("План сформирован ИИ. Ожидается подтверждение.", "");
  } catch (error) {
    setAiStatus(`ИИ недоступен: ${error.message}. Сохраненный план не изменен.`, "error");
  } finally { if (button) button.disabled = false; }
}

async function handlePlanJsonFile(event) {
  if (!requireCoachForPlanChanges()) { planJsonInput.value = ""; return; }
  const file = event.target.files?.[0];
  if (!file) return;
  const athleteId = state.activeAthleteId, week = selectedWeekKey(), source = loadCurrentPlan()?.source;
  try {
    const rawPlan = parsePlanJsonText(await file.text());
    if (!isCoachRole() || state.activeAthleteId !== athleteId || selectedWeekKey() !== week || loadCurrentPlan()?.source !== source) {
      throw new Error("Спортсмен или план изменился. Выберите файл заново.");
    }
    const plan = normalizeAiPlan(rawPlan.plan || rawPlan);
    const targetWeek = weekKeyFromPlanDays(plan.days) || week;
    PlanHistory.review({...plan, source: "json"}, "Загрузка плана из JSON", targetWeek);
  } catch (error) {
    setAiStatus(`Не удалось загрузить JSON плана: ${error.message}`, "error");
  } finally { planJsonInput.value = ""; }
}

function parsePlanJsonText(text) {
  const cleaned = String(text || "")
    .trim()
    .replace(/^```(?:json)?/i, "")
    .replace(/```$/i, "")
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start >= 0 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1));
    }
    throw new Error("файл должен содержать JSON-объект со свойствами summary и days");
  }
}

function buildPlan(weekStart = selectedWeekStartDate()) {
  const readiness = getReadiness();
  const target = getTargetDistanceProfile();
  const phase = getPreparationPhase(weekStart);
  const phaseGuidance = getPhaseGuidance(phase.id, target);
  const caution = getPlanCaution(readiness);
  const race = getRaceForWeek(weekStart);
  const athleteLevel = getAthleteLevelProfile();
  const ageGroup = getAgeGroupProfile();

  if (ageGroup.isChild) {
    return adaptPlanToCompletedWorkouts(buildChildPlan(weekStart, target, athleteLevel, ageGroup, readiness, race), weekStart, target, caution);
  }

  if (athleteLevel.id === "beginner" && !race) {
    return adaptPlanToCompletedWorkouts(buildBeginnerPlan(weekStart, target, phaseGuidance, readiness), weekStart, target, caution);
  }

  if (phase.id === "recovery" && !race) {
    return adaptPlanToCompletedWorkouts(buildRecoveryWeekPlan(weekStart, target, phaseGuidance), weekStart, target, caution);
  }

  const monday = readiness.level === "bad"
    ? planDay(weekStart, "Восстановление", "Отдых или очень легкая активность", `Полный отдых, 20-30 минут ходьбы или ${target.recoveryDetails.toLowerCase()} ${caution.recovery} ${phaseGuidance.recovery}`, "без нагрузки")
    : planDay(weekStart, "Восстановление", target.recoveryTitle, `${target.recoveryDetails} ${caution.recovery} ${phaseGuidance.recovery}`, "низкая нагрузка");

  const plan = [
    monday,
    planDay(addDays(weekStart, 1), "Интервалы", phaseGuidance.intervalTitle || target.intervalTitle, `${phaseGuidance.intervalDetails || target.intervalDetails} ${caution.quality} ${phaseGuidance.quality} ${athleteLevel.qualityGuidance}`, phaseGuidance.qualityLoad || caution.qualityLoad),
    planDay(addDays(weekStart, 2), "Кросс", target.easyTitle, `${target.easyDetails} ${caution.easy} ${phaseGuidance.easy}`, phaseGuidance.easyLoad || "умеренная нагрузка"),
    planDay(addDays(weekStart, 3), "Кросс", target.secondEasyTitle, `${target.secondEasyDetails} ${caution.easy} ${phaseGuidance.easy}`, phaseGuidance.easyLoad || "умеренная нагрузка"),
    planDay(addDays(weekStart, 4), "Кросс", target.easyTitle, `${target.easyDetails} ${caution.easy} ${phaseGuidance.easy}`, phaseGuidance.easyLoad || "умеренная нагрузка"),
    planDay(addDays(weekStart, 5), "Темпо", phaseGuidance.tempoTitle || target.tempoTitle, `${phaseGuidance.tempoDetails || target.tempoDetails} ${caution.quality} На следующий день запланирована длительная, поэтому не добирайте лишний объем сверх задания. ${phaseGuidance.quality} ${athleteLevel.qualityGuidance}`, phaseGuidance.qualityLoad || caution.qualityLoad),
    planDay(addDays(weekStart, 6), "Длительная", phaseGuidance.longTitle || target.longTitle, `${phaseGuidance.longDetails || target.longDetails} ${caution.long} ${phaseGuidance.long} ${athleteLevel.volumeGuidance}`, phaseGuidance.longLoad || caution.longLoad),
  ];

  if (race) {
    return adaptPlanToCompletedWorkouts(buildRaceWeekPlan(weekStart, race, target, caution, readiness), weekStart, target, caution);
  }

  return adaptPlanToCompletedWorkouts(plan, weekStart, target, caution);
}

function getPreparationPhase(weekStart = selectedWeekStartDate()) {
  const selected = state.profile.prepPhase || "auto";
  if (selected !== "auto") return preparationPhaseById(selected);

  const race = getRaceSummary();
  if (!race) {
    const target = state.profile.targetDistance || "10k";
    return preparationPhaseById(["1k", "3k", "5k", "10k"].includes(target) ? "speed" : "base");
  }

  const raceDate = dateFromAny(race.date);
  const weekEnd = addDays(weekStart, 6);
  const daysToRaceFromWeekEnd = Math.round((raceDate - weekEnd) / 86400000);
  if (daysToRaceFromWeekEnd < -3) return preparationPhaseById("recovery");
  if (daysToRaceFromWeekEnd <= 10) return preparationPhaseById("taper");
  if (daysToRaceFromWeekEnd <= 56) return preparationPhaseById("specific");
  return preparationPhaseById("base");
}

function getPlanningModeProfile(profile = state.profile) {
  const modes = {
    conservative: {
      id: "conservative",
      label: "консервативный",
      description: "меньше риск, мягче прирост нагрузки, при сомнениях приоритет восстановления.",
      loadGuidance: "держи недельный объем и TRIMP около текущей переносимой базы или ниже; добавляй не больше одного тяжелого бегового стимула, если есть усталость или рост нагрузки",
      qualityGuidance: "предпочитай контролируемый порог, короткую активацию, легкие горки или сокращенные интервалы; избегай VO2max при сомнениях",
      progressionGuidance: "не повышай недельную нагрузку больше чем на 5-8% относительно средней переносимой недели",
    },
    normal: {
      id: "normal",
      label: "нормальный",
      description: "сбалансированный развивающий план с учетом фактического восстановления.",
      loadGuidance: "если состояние стабильное, планируй развивающую неделю около текущей базы с умеренным приростом; тяжелые стимулы дозируй по восстановлению",
      qualityGuidance: "допускается 1-2 качественных беговых стимула плюс длительная, если последние тренировки и нагрузка это позволяют",
      progressionGuidance: "обычный прирост недельной нагрузки держи примерно в пределах 8-12%, если нет признаков перегруза",
    },
    aggressive: {
      id: "aggressive",
      label: "агрессивный",
      description: "смелее развивающий план, но без нарушения предупреждений по восстановлению.",
      loadGuidance: "можно планировать верхнюю часть допустимого объема и более выраженный стимул, если данные показывают хорошую переносимость",
      qualityGuidance: "можно выбирать более специфичные интервалы, темповую связку или длительную с блоком, но не игнорировать усталость, гонку и hardSafetyRules",
      progressionGuidance: "не превышай примерно 12-18% прироста недельной нагрузки и обязательно смягчай план при высоком acute/chronic ratio или тяжелых днях подряд",
    },
  };
  return modes[profile?.planningMode] || modes.normal;
}

function getAthleteLevelProfile(profile = state.profile) {
  const levels = {
    beginner: {
      id: "beginner",
      label: "начинающий",
      description: "приоритет регулярности, техники и восстановления; нагрузка растет осторожно.",
      qualityGuidance: "не больше одного выраженного интенсивного бегового стимула в неделю; интервалы короткие и контролируемые",
      volumeGuidance: "выбирай нижнюю границу длительности и километража, если история тренировок небольшая",
    },
    intermediate: {
      id: "intermediate",
      label: "средний уровень",
      description: "сбалансированная неделя с развивающими стимулами по готовности.",
      qualityGuidance: "допустимы 1-2 качественные беговые работы, если восстановление стабильное",
      volumeGuidance: "используй средний диапазон объема и повышай нагрузку постепенно",
    },
    advanced: {
      id: "advanced",
      label: "высокий уровень",
      description: "можно точнее дозировать специфические работы, но без игнорирования усталости.",
      qualityGuidance: "допустимы более специфичные блоки и верхняя часть диапазона, если данные подтверждают переносимость",
      volumeGuidance: "верхняя граница объема допустима только при стабильной предыдущей нагрузке",
    },
  };
  return levels[profile?.athleteLevel] || levels.intermediate;
}

function getAgeGroupProfile(profile = state.profile) {
  const groups = {
    adult: {
      id: "adult",
      label: "взрослый",
      guidance: "Можно использовать обычную структуру микроцикла с учетом уровня и восстановления.",
      isChild: false,
    },
    youth: {
      id: "youth",
      label: "15-17 лет",
      guidance: "Нагрузка должна расти постепенно; техника, сон и восстановление важнее добора объема.",
      isChild: false,
    },
    teen: {
      id: "teen",
      label: "11-14 лет",
      guidance: "Приоритет техники, координации и общей подготовки; меньше монотонного объема и жестких работ.",
      isChild: true,
    },
    child8: {
      id: "child8",
      label: "8-10 лет",
      guidance: "План должен быть игровым и техническим: короткие ускорения, ОФП, координация, много восстановления, без взрослых объемов.",
      isChild: true,
    },
  };
  return groups[profile?.ageGroup] || groups.adult;
}

function preparationPhaseById(id) {
  const phases = {
    auto: {
      id: "auto",
      label: "авто по гонке",
      description: "этап определяется по дате старта",
    },
    base: {
      id: "base",
      label: "базовый период",
      description: "приоритет аэробного объема, техники и устойчивости к нагрузке",
    },
    speed: {
      id: "speed",
      label: "развитие скорости",
      description: "больше внимания экономичности, коротким ускорениям и VO2max",
    },
    specific: {
      id: "specific",
      label: "специфическая подготовка",
      description: "ключевые работы максимально близки к целевой дистанции",
    },
    taper: {
      id: "taper",
      label: "подводка",
      description: "снижение объема с сохранением короткой активации",
    },
    recovery: {
      id: "recovery",
      label: "восстановительная неделя",
      description: "снижение нагрузки и возвращение свежести",
    },
  };
  return phases[id] || phases.auto;
}

function getPhaseGuidance(phaseId, target) {
  const base = {
    recovery: "",
    quality: "",
    easy: "",
    long: "",
    qualityLoad: "",
    easyLoad: "",
    longLoad: "",
  };

  if (phaseId === "base") {
    return {
      ...base,
      intervalTitle: "Контролируемая развивающая работа",
      intervalDetails: "Разминка 15 минут, затем короткие интервалы по технике и экономичности: 10 x 1 минута бодро с 1 минутой легко, заминка 10 минут.",
      quality: "Главная цель этапа - не максимальная скорость, а чистая техника и запас.",
      easy: "Допускается небольшой прирост объема, если пульс и восстановление стабильны.",
      long: "Длительная остается спокойной, без соревновательного усилия.",
    };
  }

  if (phaseId === "speed") {
    return {
      ...base,
      intervalTitle: target.intervalTitle,
      intervalDetails: target.intervalDetails,
      quality: "Сохраняйте высокое качество быстрых отрезков, но прекращайте работу при распаде техники.",
      easy: "Кроссы должны помогать восстановиться после скорости, а не добавлять скрытое темпо.",
      long: "Длительную держите легче обычного, чтобы скорость не утонула в усталости.",
    };
  }

  if (phaseId === "specific") {
    return {
      ...base,
      quality: "Интенсивность должна быть близка к усилию целевой дистанции, без лишней героики.",
      easy: "Легкие дни поддерживают объем и не конкурируют с ключевыми работами.",
      long: "Добавляйте специфический блок только если неделя идет по плану.",
    };
  }

  if (phaseId === "taper") {
    return {
      ...base,
      intervalTitle: "Короткая активация вместо полной интервальной",
      intervalDetails: "Разминка 15 минут, затем 5 x 1 минута в целевом усилии с полным легким восстановлением, заминка 10 минут.",
      tempoTitle: "Короткое темповое включение",
      tempoDetails: "Разминка 15 минут, затем 2 x 8 минут в целевом усилии с 4 минутами легко, заминка 10 минут.",
      longTitle: "Сокращенная длительная",
      longDetails: "60-80 минут легко, без добора объема и без финишного ускорения.",
      quality: "Объем снижен: задача - сохранить тонус, а не накопить усталость.",
      easy: "Все легкие дни короче обычного и с запасом.",
      long: "Если старт близко, выбирайте нижнюю границу длительности.",
      qualityLoad: "средняя нагрузка",
      easyLoad: "низкая нагрузка",
      longLoad: "средняя нагрузка",
    };
  }

  return base;
}

function buildBeginnerPlan(weekStart, target, phaseGuidance, readiness) {
  const qualityDetails = target.beginnerQualityDetails || phaseGuidance.intervalDetails || target.intervalDetails;
  const qualityTitle = target.beginnerQualityTitle || phaseGuidance.intervalTitle || target.intervalTitle;
  const easy = readiness.level === "bad"
    ? "20-30 минут очень легко или ходьба. Если есть усталость, лучше полный отдых."
    : target.beginnerEasyDetails || target.recoveryDetails;

  return [
    planDay(weekStart, "Восстановление", "Отдых или очень легко", "Полный отдых, прогулка или 15-25 минут очень легко. Главная цель - начать неделю свежим.", "без нагрузки"),
    planDay(addDays(weekStart, 1), "Кросс", target.easyTitle, `${easy} Не добирайте объем любой ценой.`, "низкая нагрузка"),
    planDay(addDays(weekStart, 2), "Восстановление", "ОФП и мобилити", "15-25 минут легкой ОФП: корпус, стопа, тазобедренные, баланс. Без работы до отказа.", "низкая нагрузка"),
    planDay(addDays(weekStart, 3), "Интервалы", qualityTitle, `${qualityDetails} Выполняйте с большим запасом; если техника распадается, остановите быстрые отрезки.`, "средняя нагрузка"),
    planDay(addDays(weekStart, 4), "Отдых", "День восстановления", "Полный отдых или 20 минут прогулки. Сон и восстановление важнее дополнительной тренировки.", "без нагрузки"),
    planDay(addDays(weekStart, 5), "Кросс", target.secondEasyTitle, `${target.beginnerEasyDetails || target.easyDetails} Ровно, разговорно, без ускорения в конце.`, "низкая нагрузка"),
    planDay(addDays(weekStart, 6), "Длительная", target.beginnerLongTitle || target.longTitle, `${target.beginnerLongDetails || target.longDetails} Нижняя граница диапазона предпочтительнее, если неделя была тяжелой.`, "средняя нагрузка"),
  ];
}

function buildChildPlan(weekStart, target, athleteLevel, ageGroup, readiness, race = null) {
  const isYoungChild = ageGroup.id === "child8";
  const quality = isYoungChild
    ? "Разминка 10 минут в игровой форме, затем 6-8 x 20 секунд быстро и расслабленно с полным восстановлением шагом/легким бегом 90-120 секунд, затем 5-10 минут легко. Это не тест и не бег до отказа."
    : target.childQualityDetails || "Разминка 10-12 минут, затем 6 x 1 минута бодро с 2 минутами очень легко, заминка 8-10 минут. Усилие контролируемое, без максимума.";
  const easy = isYoungChild
    ? "20-30 минут легко или игровая аэробная активность. Можно заменить подвижной игрой, если сохраняется легкая интенсивность."
    : "30-40 минут легко в разговорном усилии. В конце 4 x 15 секунд свободно только при свежих ногах.";
  const long = isYoungChild
    ? "30-40 минут очень легко или длительная прогулка/игровая активность. Без контроля темпа и без соревновательного финиша."
    : target.childLongDetails || "40-55 минут легко, без темпового финиша. Главная цель - привычка к ровной аэробной работе, а не взрослый объем под длинную дистанцию.";

  const plan = [
    planDay(weekStart, "Восстановление", "Отдых и подвижность", "Полный отдых, прогулка или 10-15 минут легкой мобилити. Никакой обязательной беговой нагрузки.", "без нагрузки"),
    planDay(addDays(weekStart, 1), "Кросс", "Легкий бег и техника", `${easy} После бега 5-8 минут простых беговых упражнений: стопа, координация, мягкие ускорения.`, "низкая нагрузка"),
    planDay(addDays(weekStart, 2), "ОФП", "Координация и общая подготовка", "15-25 минут: баланс, корпус, прыжки на месте малого объема, упражнения на стопу. Все легко, без отказа и боли.", "низкая нагрузка"),
    planDay(addDays(weekStart, 3), "Интервалы", target.childQualityTitle || "Игровая скорость и техника", `${quality} ${athleteLevel.qualityGuidance}`, "средняя нагрузка"),
    planDay(addDays(weekStart, 4), "Отдых", "Свободный день", "Полный отдых или обычная активность без тренировки. Если есть усталость, бег не добавлять.", "без нагрузки"),
    planDay(addDays(weekStart, 5), "Кросс", "Легкая аэробная активность", easy, "низкая нагрузка"),
    planDay(addDays(weekStart, 6), "Длительная", "Самая длинная легкая активность недели", long, "низкая-средняя нагрузка"),
  ];

  if (race) {
    plan[race.dayIndex] = planDay(
      race.date,
      "Гонка",
      race.name,
      `${race.distanceLabel}. Старт только как возрастной контрольный забег: хорошая разминка, без давления на результат и без продолжения при боли или сильной усталости. После финиша 5-10 минут очень легко.`,
      "соревновательная нагрузка"
    );
  }

  return plan;
}

function buildRecoveryWeekPlan(weekStart, target, phaseGuidance) {
  return [
    planDay(weekStart, "Восстановление", "Отдых или очень легкая активность", "Полный отдых, ходьба или 20-30 минут очень легко. Цель недели - восстановить свежесть.", "без нагрузки"),
    planDay(addDays(weekStart, 1), "Восстановление", target.recoveryTitle, `${target.recoveryDetails} Без ускорений и без контроля темпа.`, "низкая нагрузка"),
    planDay(addDays(weekStart, 2), "Кросс", "Легкий аэробный бег", "35-50 минут спокойно в Z1-Z2. Остановитесь раньше, если ноги тяжелые.", "низкая нагрузка"),
    planDay(addDays(weekStart, 3), "Восстановление", "Отдых или ОФП", "Отдых, мобилити или 20-30 минут очень легко. Силовая только легкая.", "без нагрузки"),
    planDay(addDays(weekStart, 4), "Кросс", target.easyTitle, `${target.easyDetails} ${phaseGuidance.easy || "Держите запас и не добавляйте прогрессии."}`, "низкая нагрузка"),
    planDay(addDays(weekStart, 5), "Кросс", "Легкий бег с короткими ускорениями", "35-45 минут легко, в конце 4 x 15 секунд свободно только при хорошей свежести.", "низкая нагрузка"),
    planDay(addDays(weekStart, 6), "Длительная", "Сокращенная длительная восстановительной недели", "70-90 минут легко для 21/42 км или 55-70 минут для 5/10 км. Без темпового финиша.", "средняя нагрузка"),
  ];
}

function getRaceForWeek(weekStart) {
  const race = getRaceSummary();
  if (!race) return null;
  const raceDate = dateFromAny(race.date);
  raceDate.setHours(0, 0, 0, 0);
  const range = weekRange(weekStart);
  if (raceDate < range.start || raceDate >= range.end) return null;
  return {
    date: raceDate,
    distance: race.distance,
    distanceLabel: race.distanceLabel,
    name: race.name,
    dayIndex: Math.round((raceDate - range.start) / 86400000),
  };
}

function getRaceSummary() {
  if (!state.profile.raceDate) return null;
  const raceDate = dateFromAny(state.profile.raceDate);
  if (!raceDate || Number.isNaN(raceDate.getTime())) return null;
  raceDate.setHours(0, 0, 0, 0);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const raceDistance = state.profile.raceDistance || state.profile.targetDistance || "10k";
  return {
    date: toDateInputValue(raceDate),
    dateLabel: raceDate.toLocaleDateString("ru-RU", { day: "2-digit", month: "long", year: "numeric" }),
    daysUntil: Math.round((raceDate - today) / 86400000),
    distance: raceDistance,
    distanceLabel: raceDistanceLabel(raceDistance),
    name: state.profile.raceName || `Гонка ${raceDistanceLabel(raceDistance)}`,
  };
}

function buildRaceWeekPlan(weekStart, race, target, caution, readiness) {
  const plan = [];
  for (let index = 0; index < 7; index += 1) {
    const date = addDays(weekStart, index);
    const daysToRace = race.dayIndex - index;
    const daysAfterRace = index - race.dayIndex;

    if (index === race.dayIndex) {
      plan.push(planDay(date, "Гонка", race.name, raceDayDetails(race), "соревновательная нагрузка"));
    } else if (daysToRace === 1) {
      plan.push(planDay(date, "Подводка", "Отдых или короткая разминка", "20-30 минут очень легко или полный отдых. Можно 4 x 15 секунд ускорения только если ноги свежие.", "низкая нагрузка"));
    } else if (daysToRace === 2) {
      plan.push(planDay(date, "Кросс", "Короткий легкий бег перед стартом", "30-45 минут в Z1-Z2, без добора объема и без темповой работы. Главная цель - свежесть к гонке.", "низкая нагрузка"));
    } else if (daysToRace >= 3 && daysToRace <= 5 && index === 1 && readiness.level !== "bad") {
      plan.push(planDay(date, "Активация", raceTuneUpTitle(race), `${raceTuneUpDetails(race)} Это не полноценная интервальная тренировка, а короткая активация перед стартом.`, "средняя нагрузка"));
    } else if (daysToRace > 0) {
      plan.push(planDay(date, index === 0 ? "Восстановление" : "Кросс", target.easyTitle, `${target.easyDetails} Неделя старта: оставьте запас, не добавляйте лишние ускорения.`, index === 0 ? "низкая нагрузка" : "умеренная нагрузка"));
    } else if (daysAfterRace === 1) {
      plan.push(planDay(date, "Восстановление", "Восстановление после гонки", "Полный отдых, ходьба или 20-30 минут очень легко по самочувствию. Оцените ноги и общий тонус.", "низкая нагрузка"));
    } else {
      plan.push(planDay(date, "Восстановление", target.recoveryTitle, `${target.recoveryDetails} После гонки держите неделю восстановительной, качество не дублируйте.`, "низкая нагрузка"));
    }
  }
  return plan;
}

function raceDistanceLabel(value) {
  const labels = {
    "1k": "1 км",
    "3k": "3 км",
    "5k": "5 км",
    "10k": "10 км",
    "21k": "21 км",
    "42k": "42 км",
  };
  return labels[value] || value || "целевая дистанция";
}

function toDateInputValue(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function raceDayDetails(race) {
  const warmup = race.distance === "42k"
    ? "10-15 минут очень легко, суставная разминка, без длинных ускорений."
    : "15-20 минут легко, 3-4 коротких ускорения по 10-15 секунд, затем спокойно выйти на старт.";
  return `${race.distanceLabel}. ${warmup} Стартуйте контролируемо: первая часть без форсирования, затем работайте по самочувствию и плану питания/питья.`;
}

function raceTuneUpTitle(race) {
  if (race.distance === "1k") return "Короткая активация под 1 км";
  if (race.distance === "3k") return "Короткая активация под 3 км";
  if (race.distance === "5k") return "Короткая активация под 5 км";
  if (race.distance === "10k") return "Короткая активация под 10 км";
  if (race.distance === "21k") return "Активация под полумарафон";
  return "Легкая активация перед марафоном";
}

function raceTuneUpDetails(race) {
  if (race.distance === "1k") return "Разминка 12-15 минут, затем 4 x 30 секунд в усилии 1 км с полным легким восстановлением, заминка 8-10 минут.";
  if (race.distance === "3k") return "Разминка 15 минут, затем 4 x 1 минута в усилии 3 км с 2 минутами легко, заминка 10 минут.";
  if (race.distance === "5k") return "Разминка 15 минут, затем 5 x 1 минута в усилии 5 км с полным легким восстановлением, заминка 10 минут.";
  if (race.distance === "10k") return "Разминка 15 минут, затем 4 x 2 минуты в усилии 10 км с 2 минутами легко, заминка 10 минут.";
  if (race.distance === "21k") return "Разминка 15 минут, затем 3 x 5 минут в усилии полумарафона с 3 минутами легко, заминка 10 минут.";
  return "40-50 минут легко, в середине 3 x 3 минуты в марафонском усилии с полным контролем пульса.";
}

function getTargetDistanceProfile(profile = state.profile) {
  const value = profile?.targetDistance || "10k";
  const profiles = {
    "1k": {
      label: "1 км",
      intervalTitle: "Скорость и техника под 1 км",
      intervalDetails: "Разминка 15 минут, затем 8 x 200 м в усилии 1-3 км с 200 м очень легко, заминка 10 минут. Отрезки быстрые, но без спринта до отказа.",
      tempoTitle: "Короткая темповая устойчивость",
      tempoDetails: "Разминка 12-15 минут, затем 2 x 6 минут в пороговом усилии с 4 минутами легко, заминка 8-10 минут.",
      longTitle: "Легкая аэробная поддержка",
      longDetails: "45-60 минут легко. Без добора объема и без финишного ускорения.",
      easyTitle: "Легкий бег и техника",
      easyDetails: "30-40 минут легко в Z1-Z2, затем 4-6 x 15 секунд strides при свежих ногах.",
      secondEasyTitle: "Кросс с координацией",
      secondEasyDetails: "25-35 минут легко, затем 8-10 минут беговых упражнений и мобилити.",
      recoveryTitle: "Восстановление",
      recoveryDetails: "20-30 минут очень легко или ходьба, без ускорений.",
      beginnerQualityTitle: "Короткая скорость без максимума",
      beginnerQualityDetails: "Разминка 10-12 минут, затем 6 x 20 секунд быстро и расслабленно с 90-120 секундами легко, заминка 8 минут.",
      beginnerEasyDetails: "20-30 минут легко, разговорно, без контроля темпа.",
      beginnerLongTitle: "Самый длинный легкий бег недели",
      beginnerLongDetails: "35-45 минут очень легко, можно чередовать бег и ходьбу.",
      childQualityTitle: "Игровая скорость под 1 км",
      childQualityDetails: "Разминка 10 минут, затем 6 x 15-20 секунд быстро и расслабленно с полным восстановлением, заминка 5-8 минут. Не соревноваться на тренировке.",
      childLongDetails: "25-35 минут легкой игровой активности или бег/ходьба, без темпа.",
    },
    "3k": {
      label: "3 км",
      intervalTitle: "Интервалы под 3 км",
      intervalDetails: "Разминка 15 минут, затем 6 x 400 м в усилии 3-5 км с 200 м трусцы, заминка 10 минут.",
      tempoTitle: "Пороговая поддержка для 3 км",
      tempoDetails: "Разминка 15 минут, затем 2 x 8 минут в пороговом усилии с 4 минутами легко, заминка 10 минут.",
      longTitle: "Аэробная база для 3 км",
      longDetails: "50-65 минут легко, без темпового финиша. В конце можно 4 x 15 секунд свободно при свежих ногах.",
      easyTitle: "Легкий кросс под 3 км",
      easyDetails: "35-45 минут легко в Z2, ровно и без гонки за темпом.",
      secondEasyTitle: "Кросс с техникой",
      secondEasyDetails: "30-40 минут легко, затем 6 коротких беговых упражнений или strides по 15 секунд.",
      recoveryTitle: "Восстановительный бег",
      recoveryDetails: "25-35 минут очень легко в Z1-Z2, без ускорений.",
      beginnerQualityTitle: "Контролируемый фартлек",
      beginnerQualityDetails: "Разминка 10-12 минут, затем 8 x 1 минута бодро с 90 секундами очень легко, заминка 8-10 минут.",
      beginnerEasyDetails: "25-35 минут легко, с запасом по дыханию.",
      beginnerLongTitle: "Легкая аэробная база",
      beginnerLongDetails: "40-50 минут легко, без ускорения в конце.",
      childQualityTitle: "Игровые отрезки под 3 км",
      childQualityDetails: "Разминка 10 минут, затем 6 x 45 секунд бодро с 2 минутами легко, заминка 8 минут. Усилие контролируемое.",
      childLongDetails: "30-45 минут легко или игровая аэробная активность, без соревновательного финиша.",
    },
    "5k": {
      label: "5 км",
      intervalTitle: "Интервалы под 5 км",
      intervalDetails: "Разминка 15 минут, затем 8 x 400 м или 8 x 90 секунд в усилии 3-5 км с 200 м трусцы, заминка 10 минут.",
      tempoTitle: "Темповая устойчивость для 5 км",
      tempoDetails: "Разминка 15 минут, затем 18-22 минуты ровно в пороговом усилии RPE 7/10, заминка 10 минут.",
      longTitle: "Аэробная база для 5 км",
      longDetails: "60-75 минут легко. В конце 4 x 20 секунд ускорения с полным восстановлением, если ноги свежие.",
      easyTitle: "Легкий кросс для экономичности",
      easyDetails: "35-50 минут в Z2, ровно и без гонки за темпом. После бега 6-8 минут ОФП корпуса.",
      secondEasyTitle: "Кросс с техникой",
      secondEasyDetails: "35-45 минут легко, затем 6 коротких беговых упражнений или ускорений по 15 секунд.",
      recoveryTitle: "Восстановительный бег",
      recoveryDetails: "25-35 минут очень легко в Z1-Z2, без ускорений.",
    },
    "10k": {
      label: "10 км",
      intervalTitle: "Интервалы под 10 км",
      intervalDetails: "Разминка 15 минут, затем 5 x 1000 м в усилии 5-10 км с 2-3 минутами легкого бега, заминка 10 минут.",
      tempoTitle: "Пороговая работа под 10 км",
      tempoDetails: "Разминка 15 минут, затем 3 x 8 минут в районе порога с 3 минутами легко, заминка 10 минут.",
      longTitle: "Длинная спокойная тренировка",
      longDetails: "75-95 минут легко. Держите разговорный темп и ровное усилие.",
      easyTitle: "Аэробный кросс под 10 км",
      easyDetails: "45-55 минут в Z2, последние 10 минут чуть собраннее, но без перехода в темпо.",
      secondEasyTitle: "Легкий кросс",
      secondEasyDetails: "40-50 минут легко, цель - набрать объем без утомления.",
      recoveryTitle: "Восстановительный бег",
      recoveryDetails: "30-40 минут очень легко в Z1-Z2, можно заменить ходьбой при усталости.",
    },
    "21k": {
      label: "21 км",
      intervalTitle: "Длинные интервалы под полумарафон",
      intervalDetails: "Разминка 15 минут, затем 5 x 5 минут в усилии 10 км с 2 минутами легко, заминка 10 минут.",
      tempoTitle: "Темповая выносливость под 21 км",
      tempoDetails: "Разминка 15 минут, затем 2 x 15 минут в устойчивом темпе полумарафона с 5 минутами легко, заминка 10 минут.",
      longTitle: "Длинная для полумарафона",
      longDetails: "90-110 минут легко, последние 15 минут чуть быстрее, если самочувствие ровное.",
      easyTitle: "Аэробный кросс под 21 км",
      easyDetails: "50-65 минут легко в Z2. Главная цель - ровный пульс и экономичность.",
      secondEasyTitle: "Восстановительный кросс",
      secondEasyDetails: "45-55 минут спокойно, без ускорений и без контроля темпа.",
      recoveryTitle: "Восстановительный бег",
      recoveryDetails: "30-45 минут очень легко, держать запас по дыханию.",
    },
    "42k": {
      label: "42 км",
      intervalTitle: "Контролируемые интервалы под марафон",
      intervalDetails: "Разминка 15 минут, затем 6 x 3 минуты в усилии 10 км или в подъем с 2 минутами легко, заминка 10 минут.",
      tempoTitle: "Марафонская устойчивость",
      tempoDetails: "Разминка 15 минут, затем 2 x 20 минут в марафонском усилии с 5 минутами легко, заминка 10 минут.",
      longTitle: "Длинная аэробная для марафона",
      longDetails: "120-150 минут легко. Приоритет - экономичность, питание, питье и ровный пульс.",
      easyTitle: "Аэробный кросс под марафон",
      easyDetails: "60-75 минут легко в Z2, без ускорений. Нагрузка должна ощущаться накопительной, не острой.",
      secondEasyTitle: "Легкий объемный кросс",
      secondEasyDetails: "50-65 минут спокойно, можно по мягкому покрытию.",
      recoveryTitle: "Восстановительный бег",
      recoveryDetails: "35-45 минут очень легко, цель - снять остаточную усталость.",
    },
  };
  return profiles[value] || profiles["10k"];
}

function getPlanCaution(readiness) {
  if (readiness.level === "bad") {
    return {
      quality: "Из-за текущей готовности сократите объем на 30-40% и держите технику без борьбы за темп.",
      recovery: "Если есть тяжелые ноги, замените на ходьбу.",
      easy: "Держите разговорный темп и закончите с ощущением запаса.",
      long: "Сократите длительную на 20-30%, если пульс выше обычного или есть накопленная усталость.",
      qualityLoad: "средняя нагрузка, сниженный объем",
      longLoad: "средняя нагрузка",
    };
  }

  if (readiness.level === "warn") {
    return {
      quality: "Держите верхнюю границу усилия под контролем и не добавляйте лишние повторы.",
      recovery: "Не ускоряйтесь даже при хорошем самочувствии.",
      easy: "Ровное Z2, без добора объема сверх плана.",
      long: "Последнее ускорение выполняйте только при хорошем самочувствии.",
      qualityLoad: "средняя нагрузка",
      longLoad: "средняя нагрузка",
    };
  }

  return {
    quality: "Если самочувствие нормальное, выполняйте полный объем.",
    recovery: "Бег должен ощущаться легче обычного кросса.",
    easy: "Работайте спокойно, это поддержка ключевых тренировок недели.",
    long: "Держите ровное усилие и не превращайте длительную в темповую.",
    qualityLoad: "высокая нагрузка",
    longLoad: "средняя нагрузка",
  };
}

function adaptPlanToCompletedWorkouts(plan, weekStart, target, caution) {
  const completedTypes = completedWorkoutTypesForWeek(weekStart);
  const confirmedTypes = completedWorkoutTypesForWeek(weekStart, true);
  const completionReason = (type, confirmed) => confirmedTypes.has(type) ? confirmed
    : "Тип прошлой работы требует уточнения. До подтверждения не добавляем повторный ключевой стимул, оставляем день легким.";
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  return plan.map((day) => {
    const planDate = new Date(day.date);
    planDate.setHours(0, 0, 0, 0);
    if (planDate <= today || isPlanDayCompleted(day)) return day;

    if (day.focus === "Интервалы" && completedTypes.has("interval")) {
      return planDay(planDate, "Кросс", target.easyTitle, `${target.easyDetails} ${completionReason("interval", "Интервальная работа на этой неделе уже выполнена, повторять ее не нужно.")}`, "умеренная нагрузка");
    }

    if (day.focus === "Темпо" && completedTypes.has("tempo")) {
      return planDay(planDate, "Кросс", target.secondEasyTitle, `${target.secondEasyDetails} ${completionReason("tempo", "Темповая работа на этой неделе уже выполнена, оставьте день аэробным.")}`, "умеренная нагрузка");
    }

    if (day.focus === "Длительная" && completedTypes.has("long")) {
      return planDay(planDate, "Восстановление", target.recoveryTitle, `${target.recoveryDetails} ${completionReason("long", "Длительная на этой неделе уже выполнена, приоритет - восстановление.")}`, "низкая нагрузка");
    }

    if ((completedTypes.has("interval") || completedTypes.has("tempo")) && day.focus === "Кросс") {
      return {
        ...day,
        details: `${day.details} ${confirmedTypes.has("interval") || confirmedTypes.has("tempo") ? "Уже есть качественная работа на этой неделе, держите этот день строго аэробным." : "Тип прошлой работы требует уточнения; до подтверждения держите этот день аэробным."}`,
      };
    }

    return day;
  });
}

function completedWorkoutTypesForWeek(weekStart, confirmedOnly = false) {
  const range = weekRange(weekStart);
  return new Set(
    state.workouts
      .filter((workout) => {
        const date = new Date(workout.date);
        return date >= range.start && date < range.end;
      })
      .filter((workout) => !confirmedOnly || !getWorkoutClassification(workout).needsReview)
      .map(getWorkoutType)
  );
}

function planDay(date, focus, title, details, load) {
  return {
    date: date.toISOString(),
    dateLabel: date.toLocaleDateString("ru-RU", { weekday: "short", day: "numeric", month: "short" }),
    focus,
    title,
    details,
    load,
  };
}

function getReadiness() {
  const subjectiveFatigue = normalizeSubjectiveFatigueValue(state.profile.subjectiveFatigue);
  if (state.workouts.length < 2) {
    return { level: "bad", label: "низкая", reason: "мало истории" };
  }
  if (subjectiveFatigue >= 5) {
    return { level: "bad", label: "восстановление", reason: "спортсмен отметил сильную усталость" };
  }

  const week = sumLoad(7);
  const previousWeek = sumLoadRange(8, 14);
  const last = state.workouts[0];
  const hoursSinceLast = (Date.now() - new Date(last.date).getTime()) / 36e5;

  if (hoursSinceLast < 18 && last.load > 80 && subjectiveFatigue >= 3) {
    return { level: "bad", label: "восстановление", reason: "недавно была заметная нагрузка" };
  }

  if (subjectiveFatigue >= 4) {
    return { level: "warn", label: "осторожно", reason: "спортсмен отметил заметную усталость" };
  }

  if (previousWeek > 0 && week > previousWeek * 1.45) {
    return subjectiveFatigue <= 2
      ? { level: "warn", label: "рабочая нагрузка", reason: "TRIMP вырос, но субъективно запас сохраняется" }
      : { level: "warn", label: "осторожно", reason: "нагрузка выросла быстрее обычного" };
  }

  if (hoursSinceLast > 72 || week < 120) {
    return { level: "good", label: "готов", reason: "есть пространство для тренировки" };
  }

  return { level: "warn", label: "средняя", reason: "держите нагрузку контролируемой" };
}

function buildAiPrompt(plan) {
  const request = buildAiRequest();
  return [
    request.system,
    `Данные спортсмена и тренировок: ${JSON.stringify(request.context, null, 2)}`,
    `Планируемая неделя: ${JSON.stringify(request.planningWeek, null, 2)}`,
    `Верни JSON: ровно 7 дней по датам planningWeek.days. Форма ответа: ${JSON.stringify(aiPlanResponseSchema(), null, 2)}`,
  ].join("\n\n");
}

function workoutForAiContext(workout) {
  return {
    date: String(workout.date || "").slice(0, 10),
    sport: workout.sport,
    workoutType: getWorkoutType(workout),
    workoutClassification: getWorkoutClassification(workout),
    durationMin: workout.durationMin,
    distanceKm: workout.distanceKm,
    paceMinPerKm: trustedPace(workout),
    pace: formatTrustedPace(workout),
    paceSource: workout.paceSource || "",
    avgSpeed: workout.avgSpeed || null,
    maxSpeed: workout.maxSpeed || null,
    intervalSignals: workout.intervalSignals || null,
    lapSignals: workout.lapSignals || null,
    workoutStructure: compactWorkoutStructureForAi(workout.workoutStructure),
    avgHr: workout.avgHr,
    rpe: workout.rpe,
    load: workout.load,
    loadSource: workout.loadSource || "",
    studentFeedback: workout.feedback
      ? {
        ...workout.feedback,
        effortLabel: workoutFeedbackLabel(workout.feedback.effort),
      }
      : null,
    workoutTypeSource: workout.workoutTypeOverride ? "manual" : "auto",
  };
}

function compactWorkoutStructureForAi(structure) {
  if (!structure?.display) return null;
  return {
    kind: structure.kind || "",
    display: structure.display,
    confidence: structure.confidence || null,
    totalWorkMin: structure.totalWorkMin || null,
    totalWorkDistanceKm: structure.totalWorkDistanceKm || null,
    warmupMin: structure.warmupMin || null,
    cooldownMin: structure.cooldownMin || null,
  };
}

function workoutsInDateRange(start, end) {
  return state.workouts.filter((workout) => {
    const date = dateFromAny(workout.date);
    return date && !Number.isNaN(date.getTime()) && date >= start && date < end;
  });
}

function buildRecentWorkoutsDetailed(days = 14) {
  const end = startOfDay(addDays(new Date(), 1));
  const start = startOfDay(addDays(end, -days));
  return workoutsInDateRange(start, end)
    .sort((a, b) => new Date(b.date) - new Date(a.date))
    .map(workoutForAiContext);
}

function compactKeySession(workout) {
  const type = getWorkoutType(workout);
  const parts = [
    String(workout.date || "").slice(0, 10),
    type,
    workout.durationMin ? Math.round(workout.durationMin) + " мин" : "",
    workout.distanceKm ? round(workout.distanceKm, 1) + " км" : "",
    workout.load ? Math.round(workout.load) + " TRIMP" : "",
  ].filter(Boolean);
  return parts.join(" · ");
}

function buildWeeklyTrainingHistory(weeks = 8) {
  const currentWeekStart = startOfTrainingWeek(new Date());
  return Array.from({ length: weeks }, (_, index) => {
    const start = addDays(currentWeekStart, (index - weeks + 1) * 7);
    const end = addDays(start, 7);
    const workouts = workoutsInDateRange(startOfDay(start), startOfDay(end));
    const running = workouts.filter(isRunningWorkout);
    const keySessions = running.filter((workout) =>
      !getWorkoutClassification(workout).needsReview && ["interval", "tempo", "long", "race"].includes(getWorkoutType(workout))
    );
    const qualitySessions = running.filter((workout) =>
      !getWorkoutClassification(workout).needsReview && ["interval", "tempo", "race"].includes(getWorkoutType(workout))
    );
    const longRuns = running.filter((workout) => !getWorkoutClassification(workout).needsReview && getWorkoutType(workout) === "long");

    return {
      weekStart: toDateInputValue(start),
      weekEnd: toDateInputValue(addDays(start, 6)),
      runKm: round(running.reduce((sum, workout) => sum + (Number(workout.distanceKm) || 0), 0), 1),
      runMinutes: Math.round(running.reduce((sum, workout) => sum + (Number(workout.durationMin) || 0), 0)),
      load: Math.round(workouts.reduce((sum, workout) => sum + (Number(workout.load) || 0), 0)),
      sessions: workouts.length,
      runningSessions: running.length,
      unconfirmedTypeSessions: running.filter((workout) => getWorkoutClassification(workout).needsReview).length,
      qualitySessions: qualitySessions.length,
      keySessions: keySessions.map(compactKeySession),
      longRunMin: Math.round(Math.max(0, ...longRuns.map((workout) => Number(workout.durationMin) || 0))),
    };
  });
}

function buildTrainingHistorySummary(days = 28) {
  const end = startOfDay(addDays(new Date(), 1));
  const start = startOfDay(addDays(end, -days));
  const workouts = workoutsInDateRange(start, end);
  const running = workouts.filter(isRunningWorkout);
  return {
    periodDays: days,
    runningKm: round(running.reduce((sum, workout) => sum + (Number(workout.distanceKm) || 0), 0), 1),
    runningMinutes: Math.round(running.reduce((sum, workout) => sum + (Number(workout.durationMin) || 0), 0)),
    runningSessions: running.length,
    unconfirmedTypeSessions: running.filter((workout) => getWorkoutClassification(workout).needsReview).length,
    totalSessions: workouts.length,
    qualitySessions: running.filter((workout) => !getWorkoutClassification(workout).needsReview && ["interval", "tempo", "race"].includes(getWorkoutType(workout))).length,
    longRuns: running.filter((workout) => !getWorkoutClassification(workout).needsReview && getWorkoutType(workout) === "long").length,
    load: Math.round(workouts.reduce((sum, workout) => sum + (Number(workout.load) || 0), 0)),
  };
}

function inferredAutomaticPhaseStart(phaseId, race) {
  if (!race?.date) return "";
  const raceDate = dateFromAny(race.date);
  if (!raceDate || Number.isNaN(raceDate.getTime())) return "";
  const offsets = { specific: -56, taper: -10, recovery: 1 };
  if (!(phaseId in offsets)) return "";
  return toDateInputValue(addDays(raceDate, offsets[phaseId]));
}

function getPreparationPhaseContext(weekStart = selectedWeekStartDate()) {
  const phase = getPreparationPhase(weekStart);
  const race = getRaceSummary();
  const manualPhase = state.profile.prepPhase !== "auto";
  const startedAt = manualPhase
    ? normalizeDateInput(state.profile.prepPhaseStartedAt)
    : inferredAutomaticPhaseStart(phase.id, race);
  const referenceDate = startOfDay(weekStart || new Date());
  const startDate = dateFromAny(startedAt);
  const weeksCompleted = startDate && !Number.isNaN(startDate.getTime())
    ? Math.max(0, Math.floor((referenceDate - startOfDay(startDate)) / (7 * 86400000)))
    : null;
  const plannedDurationWeeks = Number(state.profile.prepPhasePlannedWeeks) || null;
  const automaticNext = {
    base: "specific",
    speed: "specific",
    specific: "taper",
    taper: "recovery",
    recovery: "base",
  }[phase.id] || "";
  const nextPhaseId = validPreparationPhaseId(state.profile.nextPrepPhase)
    ? state.profile.nextPrepPhase
    : automaticNext;

  return {
    ...phase,
    source: manualPhase ? "profile" : "automatic",
    startedAt: startedAt || null,
    weeksCompleted,
    plannedDurationWeeks,
    nextPhase: nextPhaseId ? preparationPhaseById(nextPhaseId) : null,
  };
}

function phaseHistoryForPlanning() {
  const history = normalizePhaseHistory(state.profile.phaseHistory).map((item) => ({
    ...item,
    phaseLabel: preparationPhaseById(item.phase).label,
  }));
  const current = getPreparationPhaseContext();
  if (current.startedAt && !history.some((item) => item.phase === current.id && item.start === current.startedAt)) {
    history.push({
      phase: current.id,
      phaseLabel: current.label,
      start: current.startedAt,
      end: null,
    });
  }
  return history.sort((a, b) => a.start.localeCompare(b.start));
}

function raceHistoryForPlanning() {
  const history = normalizeRaceHistory(state.profile.raceHistory);
  const currentRace = getRaceSummary();
  const today = startOfDay(new Date());

  if (currentRace && currentRace.daysUntil < 0) {
    history.push({
      date: currentRace.date,
      name: currentRace.name,
      distance: currentRace.distance,
      status: "past_target",
    });
  }

  Object.values(state.plansByWeek || {}).forEach((bucket) => {
    const sources = bucket?.sources || {};
    const plan = sources[bucket?.activePlanSource] || Object.values(sources)[0];
    (plan?.days || []).forEach((day) => {
      const date = dateFromAny(day?.date);
      const type = planTypeFromFocus(day?.focus || day?.title);
      if (type !== "race" || !date || Number.isNaN(date.getTime()) || startOfDay(date) >= today) return;
      history.push({
        date: toDateInputValue(date),
        name: String(day.title || day.focus || "Старт"),
        distance: String(day.targetDistance || ""),
        status: "planned_past",
      });
    });
  });

  const byDate = new Map();
  normalizeRaceHistory(history).forEach((race) => {
    if (!byDate.has(race.date) || race.status === "past_target") byDate.set(race.date, race);
  });
  return [...byDate.values()].map((race) => ({
    ...race,
    distanceLabel: raceDistanceLabel(race.distance),
  }));
}

function aiPlanningSystemPrompt() {
  return [
    "Ты опытный тренер по циклическим видам спорта на выносливость. Составь календарный микроцикл с понедельника по воскресенье для указанного спортсмена и дат planningWeek. Цель - развитие с учетом восстановления, а не заполнение семи дней тренировками. Не давай медицинских диагнозов и не назначай лечение.",
    "ДОСТОВЕРНОСТЬ. workoutClassification - качественная уверенность, не вероятность: manual = выбор ученика, high = сильные признаки, medium = косвенные, low = предположение. При needsReview=true тип не доказывает ни выполнение ключевой работы, ни замену задания. Учитывай reasons и limitations. TRIMP, время и дистанция таких занятий входят в общую нагрузку; unconfirmedTypeSessions исключены только из надежных счетчиков типов. Не назначай повторную ключевую работу только из-за неопределенности: она не доказывает отсутствие стимула.",
    "ПРИОРИТЕТЫ при противоречиях, от высшего к низшему: 1) hardSafetyRules и состояние, требующее восстановления; 2) racePlanningRules рядом со стартом; 3) фактические тяжелые тренировки и восстановление после них; 4) preparationPhase и phaseHistory; 5) индивидуальная цель, targetDistance и profile.constraints; 6) subjectiveState и studentFeedback; 7) история нагрузки и метрики; 8) workoutTemplates и типовая структура недели. Выраженная субъективная усталость относится также к первому приоритету. trainingState.recommendedApproach и readiness - расчетные подсказки, не самостоятельный запрет развивающих работ и не полная оценка физиологического состояния.",
    "ПЕРИОДИЗАЦИЯ. preparationPhase и phaseHistory - авторитетная хронология: учитывай startedAt, weeksCompleted, plannedDurationWeeks, nextPhase. Не переключай фазу только по числу дней до гонки. Если длительность неизвестна или история противоречива, не придумывай ее: сохрани текущую фазу и отметь неопределенность в summary.warnings. Возможный переход обоснуй как рекомендацию, а не изменение профиля; racePlanningRules и предсоревновательное снижение нагрузки имеют приоритет. Используй 14 дней подробно для восстановления, 28 дней для объема, weeklyHistory для последовательности стимулов за 8 недель, raceHistory для предыдущих стартов.",
    "СТИМУЛЫ И КАЛЕНДАРЬ. Сначала выбери необходимые стимулы, потом дни. Не фиксируй заранее дни интервалов, темпо и длительной. Для подготовленного спортсмена ориентир - один скоростной/интервальный, один пороговый/специфический стимул и легкая длительная, но это не обязательная квота. Допустим один качественный стимул, отдых и адаптация структуры по истории и восстановлению. Соблюдай keySessionSpacingRules: цель не менее 72 часов, 48-71 час только обоснованное исключение с уменьшением объема, меньше 48 часов не планируй. Учитывай выполненные тяжелые занятия. Календарные даты без времени старта дают только приблизительный интервал: не объявляй его точным, укажи необходимость сохранить паузу по времени суток.",
    "ПРОГРЕССИЯ. Обычно изменяй один главный параметр за раз: скорость, длину отрезка, суммарный качественный объем или восстановление. Не повышай все одновременно. Повтор структуры полезен для закрепления, оценки адаптации или сопоставления условий; объясни повтор, не меняй задания ради новизны. Сверяй weeklyHistory и workoutStructure.totalWorkMin/totalWorkDistanceKm с учетом уверенности распознавания. Не назначай максимальный объем одновременно VO2max и тяжелой работы в усилии 10 км.",
    "ЭТАП SPEED. Это не только короткие быстрые интервалы. По цели и переносимости выбирай 1-2 основных стимула: скорость/экономичность (strides, горки), высокая аэробная мощность (2-5 минут), пороговая устойчивость (блоки 8-20 минут), специфическая выносливость (например, для 10 км отрезки 3-8 минут или 1000-2000 м). Это примеры для подготовленных взрослых, не нормы для детей и начинающих. Чередуй акценты по истории; порог и легкая длительная могут поддерживаться в speed. Не пытайся развивать все качества максимальным объемом в одну неделю.",
    "КОНТРОЛЬ ИНТЕНСИВНОСТИ. Для recovery/easy/long используй ЧСС, RPE и разговорный темп совместно. Для threshold основные ориентиры - устойчивое контролируемое усилие и RPE 6-7/10, ЧСС вторична после стабилизации. Для усилий 10 км/5 км - соревновательное усилие, RPE и надежный релевантный темп. Для VO2max, коротких интервалов, strides и спринта ЧСС не основной контроль из-за запаздывания. Не требуй разгонять пульс до заданного числа. Числовые границы profile.heartRateZones и пользовательские зоны имеют приоритет над общим справочником HRR. Название Z4 не доказывает измеренный порог и не требует занимать всю эту зону. Не объявляй отдельное значение ЧСС пределом или ПАНО без подтвержденного теста. Темповая - формат, порог - усилие, интервалы - организация, VO2max - целевой стимул, strides - короткая активация, не спринт.",
    "УСЛОВИЯ И ТЕМП. Не сравнивай напрямую дорожку, манеж и улицу. Учитывай только известные условия: покрытие, повороты, уклон, вентиляцию, оборудование, RPE и устойчивость отрезков. Явно сообщенные спортсменом скорость и уклон дорожки для этой тренировки приоритетнее ошибочного темпа часов, но не являются уличным эквивалентом; уклон 1% не гарантирует точного соответствия улице. Не придумывай условия и показания оборудования. Не назначай рабочий темп по recentAveragePace или среднему темпу всей интервальной тренировки. Точный темп допустим при надежном paceSource, релевантном типе и сопоставимых условиях, либо явно сообщенной скорости оборудования. Не вычисляй темп из durationMin/distanceKm. При нехватке данных используй усилие, RPE, разговорный темп и индивидуальные зоны как дополнительный ориентир; paceMinPerKm - минуты на километр.",
    "ОБРАТНАЯ СВЯЗЬ И НАГРУЗКА. Учитывай давность subjectiveState.updatedAt. very_hard - значимый тяжелый стимул даже при умеренном TRIMP. Низкая усталость и easy/normal у подготовленного спортсмена не требуют автоматической разгрузки из-за высокого TRIMP, но не отменяют восстановление после гонки и тяжелых работ. Высокая усталость требует уменьшить нагрузку даже при обычных метриках. При высокой монотонности сначала улучшай чередование стимулов и восстановления, а не автоматически снижай весь объем. Учитывай дополнительную небеговую нагрузку, но не засчитывай ее как беговую ключевую работу. Не выдумывай точный плановый TRIMP: load - качественная оценка, расчет выполняет приложение.",
    "ЗАДАНИЯ. Используй workoutReference как словарь и workoutTemplates как адаптируемую библиотеку, подчиненную безопасности, возрасту, уровню, фазе и цели. Соблюдай workoutSpecificationRules. Интервалы/темпо: разминка, N повторов или блоков, время/дистанция каждого, усилие, восстановление, заминка; укажи суммарный качественный объем. Длительная: длительность/дистанция, интенсивность, наличие или отсутствие прогрессии, при необходимости питание и питье. Силовая, горки, прыжковые и ОФП: формат, подходы/повторы/время, интенсивность и место относительно ключевых работ. Название и focus должны соответствовать заданию, не прошлому шаблону.",
    "ВАРИАТИВНОСТЬ ПОВТОРЕНИЙ. Диапазон количества повторений допустим, но не обязателен: выбирай фиксированное количество или диапазон по цели, состоянию и подготовке спортсмена. Когда вариативность полезна, записывай основную работу единым диапазоном, например 4-6 x 3 минуты или 3-4 x 3 км. Это примеры записи, не универсальные назначения. Время/дистанцию каждого отрезка, интенсивность и восстановление укажи отдельно. Краткие критерии выбора нижней и верхней границы помести в rationale: состояние, устойчивость усилия и техника; верхняя граница не обязательная цель. Не дублируй такой диапазон условными альтернативными сериями в details/plannedWorkout. Проверь допустимость верхней границы по возрасту, уровню, восстановлению, прогрессии и общей нагрузке недели; диапазон не разрешает добавлять объем сверх нее. Для диапазона повторений укажи диапазон суммарной основной работы, например 4-6 x 3 минуты = 12-18 минут. Ускорения разминки/strides описывай отдельно и не включай в количество повторений и объем основной работы.",
    "ФАКТ И ФОРМАТ. Выполненные тренировки неизменяемы. Учитывай их при выборе оставшихся стимулов, но не включай факт в details, plannedWorkout или rationale и не возвращай actualWorkout. Верни все 7 дат planningWeek.days с обязательным date, в хронологическом порядке; не выдавай прошлые даты за предстоящие задания. Импорт плана проверяет тренер, факты приложение показывает отдельно. details содержит полное задание; plannedWorkout можно не возвращать, а если возвращаешь - повтори полное details, не сокращай его. summary объясняет цель, фазу, стимулы, объем, прогрессию и ограничения данных. Верни только валидный JSON по предоставленной схеме, без Markdown; текст на русском.",
    "ПРОВЕРКА ПЕРЕД ОТВЕТОМ. Проверь фазу, реальные тяжелые занятия, паузы между стимулами, прогрессию, отсутствие одновременного роста всех параметров, действительно легкие дни, отсутствие скрытой третьей тяжелой работы в длительной, корректное использование ЧСС и условий оборудования, гонку, возраст/уровень, субъективное состояние и точное соответствие семи дат. Объясни принятые решения кратко, не перечисляй внутренние рассуждения.",
  ].join("\n\n");
}

function aiPlanResponseSchema() {
  return {
    summary: {
      weekGoal: "Краткая цель недели",
      phaseDecision: "Как текущая фаза повлияла на план; переход только как обоснованная рекомендация",
      selectedStimuli: ["Основные стимулы недели"],
      loadDecision: "Почему выбран такой объем и интенсивность",
      progressionDecision: "Как неделя продолжает предыдущие стимулы",
      warnings: [],
    },
    days: [{
      date: "ISO дата, точно по planningWeek.days",
      focus: "Тип задания",
      title: "Название, соответствующее заданию",
      details: "Полное конкретное задание, без факта выполнения",
      targetDistance: "Дистанция или диапазон / отдых",
      intensity: "Основной способ контроля интенсивности",
      load: "низкая / умеренная / высокая",
      rationale: "Почему эта работа стоит именно здесь и какой стимул дает",
    }],
  };
}

function buildAiRequest() {
  const recent = buildRecentWorkoutsDetailed(14);
  const planningMode = getPlanningModeProfile();
  const athleteLevel = getAthleteLevelProfile();
  const ageGroup = getAgeGroupProfile();

  return {
    system: aiPlanningSystemPrompt(),
    context: {
      profile: profileForPlanning(),
      race: getRaceSummary(),
      raceHistory: raceHistoryForPlanning(),
      preparationPhase: getPreparationPhaseContext(),
      phaseHistory: phaseHistoryForPlanning(),
      planningMode,
      readiness: getReadiness(),
      subjectiveState: subjectiveStateForPlanning(),
      trainingState: buildTrainingState(),
      load7Days: sumLoad(7),
      load28Days: sumLoad(28),
      previous7DaysLoad: sumLoadRange(8, 14),
      recentWorkoutsDetailed: recent,
      trainingHistory28d: buildTrainingHistorySummary(28),
      weeklyHistory: buildWeeklyTrainingHistory(8),
      workoutReference: workoutReferenceForPlanning(),
      workoutTemplates: workoutTemplateLibrary().map(({ toneClass, ...template }) => template),
      contextScaleRules: [
        "recentWorkoutsDetailed содержит подробные тренировки последних 14 календарных дней и нужен для восстановления и расстановки ближайших работ.",
        "trainingHistory28d показывает общий объем, частоту ключевых работ и нагрузку за 28 дней.",
        "weeklyHistory содержит восемь календарных недель в агрегированном виде и нужен для оценки динамики формы и последовательности стимулов.",
        "phaseHistory и preparationPhase задают хронологию периодизации; не восстанавливай ее только по дням до гонки.",
        "raceHistory показывает предыдущие целевые старты; текущая race описана отдельно.",
      ],
      workoutAccountingRules: [
        "Все импортированные активности учитывай как нагрузку и фактор восстановления.",
        "Если у тренировки есть workoutStructure, это распознанная фактическая структура основной части. Используй display, totalWorkMin и totalWorkDistanceKm для оценки качественного объема, а не только общий тип, длительность и TRIMP.",
        "Беговые задания плана закрываются только беговыми тренировками.",
        "Небеговые активности не заменяют интервалы, темпо, длительную или легкий бег, но могут требовать снижения оставшихся беговых нагрузок.",
      ],
      weeklyPlanningGuidelines: [
        "Планируй неделю как набор тренировочных стимулов, а не как фиксированный шаблон вторник-суббота-воскресенье.",
        `Режим генерации: ${planningMode.label}. ${planningMode.loadGuidance}. ${planningMode.qualityGuidance}. ${planningMode.progressionGuidance}.`,
        `Уровень спортсмена: ${athleteLevel.label}. ${athleteLevel.qualityGuidance}. ${athleteLevel.volumeGuidance}.`,
        `Субъективная усталость: ${subjectiveFatigueLabel()}. ${subjectiveFatigueGuidance()}`,
        `Возрастная группа: ${ageGroup.label}. ${ageGroup.guidance}`,
        "Для подготовленного спортсмена ориентир - один скоростной/интервальный, один пороговый/специфический стимул и легкая длительная. Это не квота: по состоянию и истории может быть полезнее один качественный стимул; не заполняй неделю работами механически.",
        "Длительная чаще всего удобна в воскресенье, но ее можно перенести, если это лучше по гонке, восстановлению или фактически выполненным тренировкам.",
        "Тяжелая работа + легкая длительная в соседние дни допустимы только у подготовленного спортсмена при хорошей переносимости; длительная без прогрессии и быстрого блока, связка не обязательна.",
        "Если меняешь базовую структуру, явно объясни, почему выбран другой стимул или другой день.",
      ],
      allowedWorkoutTypes: [
        "отдых",
        "восстановительный бег",
        "легкий кросс",
        "длительная",
        "прогрессивный бег",
        "марафонский темп",
        "темповая работа",
        "пороговые интервалы",
        "VO2max / высокая аэробная мощность",
        "короткие контролируемые интервалы",
        "длинные интервалы под 10 км / полумарафон",
        "бег в гору",
        "фартлек",
        "ускорения / strides",
        "силовая",
        "прыжковые упражнения",
        "ОФП / мобилити",
        "кросс-тренинг",
      ],
      keySessionSpacingRules: [
        "Полноценными тяжелыми беговыми стимулами считай VO2max, интервалы в усилии 3/5/10 км, пороговую или тяжелую темповую работу, тяжелые горки, гонку и длительную с быстрым блоком.",
        "Между двумя полноценными тяжелыми беговыми стимулами целевой интервал - не менее 72 часов: при двух работах сначала ищи расстановку, которая дает обе выполнить качественно. Вторник-пятница или среда-суббота дают примерно 72 часа только при одинаковом времени начала. Без времени старта не заявляй точную паузу; учитывай время суток, особенно при 48-часовом исключении.",
        "Интервал 48-71 час - исключение только для подготовленного спортсмена с низкой субъективной усталостью, устойчивой переносимостью подобных недель и конкретной целью плотного микроцикла. Объясни его в rationale и сократи объем хотя бы одного стимула.",
        "Меньше 48 часов между полноценными тяжелыми беговыми стимулами не планируй. Учитывай также тяжелые фактические тренировки из recentWorkoutsDetailed и уже выполненные дни планируемой недели.",
        "Легкая длительная полностью в Z1-Z2 без прогрессии и быстрого финиша не равна интенсивной работе, но учитывай ее длительность и TRIMP. Тяжелая работа + легкая длительная на следующий день допустимы у подготовленного спортсмена, если длительная остается действительно легкой.",
        "Если два стимула физиологически близки, например VO2max и интервалы в усилии 10 км, оценивай их общий качественный объем и не назначай максимальный объем обоих шаблонов в одной неделе.",
        "Перед ответом проверь интервалы между всеми тяжелыми фактическими и плановыми стимулами. Не выбирай 48 часов только потому, что это формально допустимо.",
      ],
      hardSafetyRules: [
        "Для начинающего спортсмена не ставь две тяжелые беговые работы на неделе, если история тренировок не показывает устойчивую переносимость.",
        "Для детей 8-10 лет не используй взрослые объемы, марафонские длительные, жесткие темповые блоки и тренировки до отказа; приоритет - игра, техника, координация, короткие ускорения и восстановление.",
        "Для возраста 11-14 лет ограничивай монотонный объем и жесткие анаэробные работы; делай акцент на технике, ОФП и контролируемых коротких стимулах.",
        "Не ставь больше двух тяжелых беговых работ в неделю плюс длительную, если данные не показывают очень хорошую переносимость.",
        "Применяй context.keySessionSpacingRules ко всем фактическим и планируемым тяжелым беговым стимулам.",
        "Силовую и прыжковые упражнения не ставь накануне тяжелой беговой работы или длительной при признаках усталости.",
        "В recovery и taper не добавляй новые тяжелые стимулы; приоритет - свежесть и восстановление.",
        "Небеговые тренировки учитывай как нагрузку, но не считай их заменой ключевой беговой работы.",
      ],
      racePlanningRules: [
        "если race.date попадает в неделю локального плана, день race.date является главным стартом недели",
        "за 1 день до гонки - отдых или короткая разминка, без темпо и интервалов",
        "за 2 дня до гонки - только короткий легкий бег",
        "после гонки - восстановление; не дублировать длительную, темпо или интервалы",
        "если в неделе нет гонки, применяй базовые принципы развивающей недели, но не фиксируй заранее дни ключевых работ",
      ],
      preparationBlockRules: [
        "если preparationPhase.id = base, приоритет аэробный объем, техника, силовая устойчивость; интервалы контролируемые",
        "если preparationPhase.id = speed, выбирай 1-2 стимула скорости/экономичности, высокой аэробной мощности, пороговой или специфической выносливости по цели; не ограничивай этап короткими интервалами. Легкая длительная допустима для поддержания базы, легкие дни восстанавливают",
        "если preparationPhase.id = specific, ключевые работы должны быть максимально близки к целевой дистанции спортсмена",
        "если preparationPhase.id = taper, снижай объем и оставляй короткую активацию без накопления усталости",
        "если preparationPhase.id = recovery, неделя восстановительная: без полноценной интервальной и без тяжелой темповой",
      ],
      workoutSpecificationRules: [
        "Используй context.workoutReference как словарь терминов: не смешивай темповую работу, порог, интервалы, VO2max, strides и спринт.",
        "Используй context.workoutTemplates как библиотеку типовых тренировок: выбирай подходящие шаблоны и адаптируй объем/интенсивность под цель, этап и состояние спортсмена.",
        "Если задание заметно отходит от шаблона библиотеки, объясни это в rationale.",
        "details/plannedWorkout должны содержать только задание на тренировку, а не факт выполнения",
        "не возвращай поле actualWorkout и не пиши факт выполнения в details, plannedWorkout или rationale; факт приложение покажет само из импортированных тренировок",
        "для интервальной тренировки details/plannedWorkout должен содержать: разминка; N x дистанция или время отрезка (при необходимости диапазон N-M); целевая интенсивность; восстановление между отрезками; заминка",
        "пример интервальной формулировки: разминка 15 минут, затем 6 x 1000 м в усилии 10 км или 3:55-4:05 мин/км при наличии импортированных темпов, восстановление 400 м трусцой, заминка 10 минут",
        "для темповой тренировки details/plannedWorkout должен содержать: разминка; длительность или блоки темпо; интенсивность; восстановление между блоками; заминка",
        "для длительной details/plannedWorkout должен содержать: длительность или диапазон километража, интенсивность, допустимый прогресс/ускорение и питание/питье для длинных целей",
        "для бега в гору, силовой, прыжковых упражнений, ОФП или мобилити укажи конкретные подходы/повторы/длительность, интенсивность и место в неделе относительно беговых работ",
        "точный темп допустим только при надежном paceSource для релевантной работы в сопоставимых условиях либо явно сообщенной скорости оборудования. Средний темп всей интервальной тренировки не равен рабочему; иначе используй усилие/RPE/разговорный темп, ЧСС для качественной работы вторична",
      ],
    },
    planningWeek: buildPlanningWeek(),
  };
}

function workoutReferenceForPlanning() {
  return {
    runningTypes: {
      recovery: "Восстановительный бег: очень легкий бег для восстановления, RPE 1-2/10, темп не важен.",
      easy: "Легкий бег / easy: спокойный аэробный бег, RPE 2-3/10, свободный разговор предложениями.",
      long: "Длительный бег: продолжительный преимущественно легкий бег для аэробной выносливости, обычно RPE 2-3/10.",
      progressive: "Прогрессивный бег: интенсивность постепенно растет от легкой к заранее заданной более высокой без резкого ускорения.",
      strides: "Strides / ускорения: 10-30 секунд быстро и расслабленно, не спринт, с полным восстановлением.",
      fartlek: "Фартлек: чередование быстрых и легких участков без обязательной строгой дистанции.",
      hillRunning: "Бег в гору: короткие или средние интенсивные отрезки в подъем для силы, техники и экономичности.",
    },
    qualityIntensities: {
      tempoWorkout: "Темповая работа - формат тренировки, а не одна физиологическая зона; может включать порог, соревновательное усилие или специфический темп.",
      threshold: "Пороговое усилие: устойчиво тяжелая, но контролируемая работа, обычно RPE 6-7/10. ЧСС вторична и не обязана занимать всю пользовательскую Z4. Качественный объем зависит от подготовки и этапа; для подготовленных взрослых часто около 20-40 минут, не обязательная норма.",
      effort10k: "Усилие соревновательных 10 км: контролируемо тяжело, обычно RPE 7-8/10; соотношение с порогом зависит от уровня и длительности гонки, не выводится только из ЧСС.",
      effort5k: "Усилие 5 км: RPE около 8/10, выше порога, обычно в интервальной работе.",
      vo2max: "Высокая аэробная мощность / VO2max: повторные отрезки примерно 2-5 минут, RPE 8-9/10. Цель - накопить время на высокой аэробной мощности, сохраняя технику; не спринт и не погоня за пульсом.",
      shortIntervals: "Короткие интервалы: 30 секунд - 2 минуты, контролируемо и повторно. Интенсивность и паузы зависят от стимула; не автоматически VO2max и не обязательно быстрее усилия 5 км.",
      sprint: "Спринт: очень короткое почти максимальное или максимальное ускорение; отдельный стимул, не VO2max и не strides.",
    },
    additionalWork: {
      strength: "Силовая: упражнения с внешним сопротивлением или весом тела для силы и устойчивости.",
      plyometrics: "Прыжковые упражнения / плиометрика: короткие взрывные упражнения для беговой экономичности.",
      generalPhysicalPreparation: "ОФП: корпус, баланс, стабильность, силовая выносливость и общая физическая подготовленность.",
      mobility: "Мобилити: контролируемая подвижность суставов и диапазон движения; не тяжелая силовая.",
      crossTraining: "Кросс-тренинг: небеговая аэробная нагрузка; учитывается как нагрузка, но не заменяет ключевую беговую работу автоматически.",
    },
    intensityScale: ["восстановительный", "легкий", "длительный легкий", "порог", "усилие 10 км", "усилие 5 км", "VO2max", "спринт"],
    heartRateZonePriority: "Проценты ниже - общий справочник HRR, а не замена индивидуальным границам profile.heartRateZones. Названия зон не подтверждают измеренный физиологический порог.",
    heartRateZones: {
      z1: "Восстановительная зона: RPE 1-2/10, ниже 60% HRR.",
      z2: "Легкая аэробная зона: RPE 2-3/10, 60-70% HRR.",
      z3: "Умеренная аэробная зона: steady-усилие, RPE 4-5/10, 70-80% HRR.",
      z4: "Z4 в стандартной HRR-схеме: 80-90% HRR. Название зоны не означает, что порог измерен или совпадает со всей зоной.",
      z5: "Высокая аэробная / VO2max зона: RPE 8-10/10, выше 90% HRR.",
    },
    heartRateCaveat: "Не используй ЧСС как самоцель: для threshold важнее RPE и устойчивость, для VO2max, коротких интервалов, strides и спринта ЧСС запаздывает. Отдельное число ЧСС не доказывает физиологическую границу. Для легкого бега сверяй индивидуальные зоны с RPE и разговорным темпом.",
  };
}

function workoutTemplateLibrary() {
  return [
    {
      id: "recovery-run",
      type: "восстановление",
      name: "Восстановительный бег или отдых",
      targets: ["5 км", "10 км", "21 км", "42 км"],
      phases: ["base", "speed", "specific", "taper", "recovery"],
      structure: "Отдых либо 20-45 минут очень легко в Z1-Z2, без ускорений и без контроля темпа.",
      useWhen: "После тяжелой работы, гонки, длительной или при признаках накопленной усталости.",
      constraints: "Не закрывает ключевую работу; при усталости лучше выбрать отдых.",
      toneClass: "tone-recovery",
    },
    {
      id: "easy-run",
      type: "кросс",
      name: "Легкий аэробный кросс",
      targets: ["5 км", "10 км", "21 км", "42 км"],
      phases: ["base", "speed", "specific", "taper"],
      structure: "35-75 минут легко в Z2, разговорный темп, ровно; опционально 4-6 x 15 секунд strides при свежих ногах.",
      useWhen: "Для набора объема между ключевыми стимулами и поддержания аэробной базы.",
      constraints: "Не превращать в скрытую темповую работу; strides не делать при усталости.",
      toneClass: "tone-easy",
    },
    {
      id: "threshold-tempo",
      type: "темповая",
      name: "Пороговая темповая работа",
      targets: ["10 км", "21 км", "42 км"],
      phases: ["base", "speed", "specific"],
      structure: "Разминка 15 минут; затем 2-3 x 8-12 минут в устойчивом пороговом усилии, RPE 6-7/10, восстановление 3-5 минут легко, заминка 10-15 минут. ЧСС вторична, не разгонять ее до верхней границы Z4.",
      useWhen: "Когда нужна устойчивость на контролируемо тяжелом усилии без VO2max-нагрузки.",
      constraints: "Целевой интервал до полноценной интервальной работы - не менее 72 часов; 48-71 час только как обоснованное исключение со снижением качественного объема.",
      toneClass: "tone-threshold",
    },
    {
      id: "race-pace-block",
      type: "специфическая",
      name: "Блок в целевом соревновательном усилии",
      targets: ["10 км", "21 км", "42 км"],
      phases: ["specific", "taper"],
      structure: "Разминка 15 минут, затем 20-50 минут суммарно в целевом усилии дистанции блоками, восстановление легко, заминка 10 минут.",
      useWhen: "В специфическом этапе, чтобы связать аэробный объем с целевым усилием гонки.",
      constraints: "В taper резко сокращать объем; не добавлять темповый финиш перед длительной без причины.",
      toneClass: "tone-10k",
    },
    {
      id: "10k-intervals",
      type: "интервалы",
      name: "Длинные интервалы под 10 км",
      targets: ["5 км", "10 км", "21 км"],
      phases: ["speed", "specific"],
      structure: "Разминка 15-20 минут + 4 x 15 секунд свободно; затем 4-6 x 1000 м или 4-6 x 3-4 минуты в усилии 10 км, восстановление 2-3 минуты легко, заминка 10-15 минут.",
      useWhen: "Для развития скорости, экономичности и способности держать контролируемо высокое усилие.",
      constraints: "Не делать как спринт; при распаде техники сокращать количество повторов.",
      toneClass: "tone-10k",
    },
    {
      id: "short-controlled-intervals",
      type: "интервалы",
      name: "Короткие контролируемые интервалы",
      targets: ["1 км", "3 км", "5 км", "10 км"],
      phases: ["speed", "specific"],
      structure: "Разминка 15-20 минут; затем 6-10 x 30 секунд - 2 минуты в контролируемом быстром усилии, восстановление 1-3 минуты легко до устойчивой техники; заминка 10-15 минут. Выбрать одну длительность отрезка и задать ее явно.",
      useWhen: "Для скорости и экономичности с дозированным качественным объемом; не автоматически VO2max.",
      constraints: "Пример для подготовленного взрослого, не норма для ребенка. Не спринт; адаптировать объем и паузы под стимул, не контролировать короткий отрезок по пульсу.",
      toneClass: "tone-5k",
    },
    {
      id: "aerobic-power-intervals",
      type: "интервалы",
      name: "Высокая аэробная мощность",
      targets: ["3 км", "5 км", "10 км"],
      phases: ["speed", "specific"],
      structure: "Разминка 15-20 минут; затем 4-5 x 3-5 минут, RPE 8-9/10, восстановление 2-3 минуты легко; заминка 10-15 минут. Выбрать длительность и число повторов по переносимости.",
      useWhen: "Для накопления времени на высокой аэробной мощности с сохранением техники у подготовленного спортсмена.",
      constraints: "Не спринт и не погоня за ЧСС. Не брать максимум объема вместе с тяжелой работой 10 км; не переносить взрослый шаблон на детей или начинающих.",
      toneClass: "tone-vo2",
    },
    {
      id: "hill-repeats",
      type: "горки",
      name: "Бег в гору",
      targets: ["5 км", "10 км", "21 км", "42 км"],
      phases: ["base", "speed"],
      structure: "Разминка 15 минут; затем 8-12 x 20-60 секунд в подъем технично и мощно, спуск/трусца до восстановления, заминка 10 минут.",
      useWhen: "Для силы, техники и экономичности без жесткой привязки к темпу.",
      constraints: "Не выполнять максимально; не ставить накануне тяжелой работы или длительной.",
      toneClass: "tone-5k",
    },
    {
      id: "fartlek",
      type: "фартлек",
      name: "Контролируемый фартлек",
      targets: ["5 км", "10 км", "21 км"],
      phases: ["base", "speed", "specific"],
      structure: "45-70 минут всего: после разминки 8-12 чередований 1-3 минуты бодро / 1-3 минуты легко, заминка легко.",
      useWhen: "Когда нужен развивающий стимул без жесткой дорожки и точных отрезков.",
      constraints: "Быстрые части контролируемые; не превращать в гонку.",
      toneClass: "tone-threshold",
    },
    {
      id: "long-run",
      type: "длительная",
      name: "Длительная легкая",
      targets: ["10 км", "21 км", "42 км"],
      phases: ["base", "speed", "specific"],
      structure: "75-150 минут преимущественно в Z2; для марафона длительная обычно не короче 100 минут, с питанием/питьем каждые 30-40 минут.",
      useWhen: "Для развития аэробной выносливости и устойчивости к длительной работе.",
      constraints: "Не добавлять финишное темпо при признаках усталости или после тяжелой недели.",
      toneClass: "tone-long",
    },
    {
      id: "long-run-with-block",
      type: "длительная",
      name: "Длительная с целевым блоком",
      targets: ["21 км", "42 км"],
      phases: ["specific"],
      structure: "90-150 минут: основа Z2, внутри или ближе к концу 20-45 минут суммарно в целевом усилии 21/42 км, без рывков.",
      useWhen: "В специфическом этапе при хорошей переносимости предыдущей нагрузки.",
      constraints: "Не ставить после перегруза; следующий день восстановительный.",
      toneClass: "tone-long",
    },
    {
      id: "strength-mobility",
      type: "дополнительно",
      name: "Силовая / ОФП / мобилити",
      targets: ["5 км", "10 км", "21 км", "42 км"],
      phases: ["base", "speed", "specific", "recovery"],
      structure: "20-45 минут: корпус, ягодичные, стопа, баланс, мобилити; 2-4 упражнения по 2-4 подхода без отказа.",
      useWhen: "Для устойчивости, профилактики перегруза и поддержки техники.",
      constraints: "Не ставить тяжелую силовую накануне ключевой беговой работы или длительной.",
      toneClass: "tone-recovery",
    },
  ];
}

function buildPlanningWeek() {
  const weekStart = selectedWeekStartDate();
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = addDays(weekStart, index);
    return {
      date: date.toISOString(),
      dateLabel: date.toLocaleDateString("ru-RU", {
        weekday: "short",
        day: "numeric",
        month: "short",
      }),
      weekday: date.toLocaleDateString("ru-RU", { weekday: "long" }),
    };
  });

  return {
    weekStart: days[0]?.date || "",
    weekEnd: days[6]?.date || "",
    days,
    targetDistance: getTargetDistanceProfile().label,
    preparationPhase: getPreparationPhaseContext(weekStart),
    race: getRaceSummary(),
    instruction:
      "Сформируй план именно на эти 7 дат с понедельника по воскресенье. Используй фактические тренировки и состояние спортсмена, а не текущий отображаемый план. Не фиксируй заранее дни ключевых работ: выбирай стимулы недели и расставляй их по календарю по восстановлению, цели и гонке.",
  };
}

function subjectiveStateForPlanning() {
  const fatigue = normalizeSubjectiveFatigueValue(state.profile.subjectiveFatigue);
  return {
    fatigueScale: "1-5, где 1 = свежий, 5 = сильная усталость",
    fatigue,
    fatigueLabel: subjectiveFatigueLabel(fatigue),
    fatigueGuidance: subjectiveFatigueGuidance(fatigue),
    notes: String(state.profile.subjectiveFatigueNotes || "").trim(),
    updatedAt: String(state.profile.subjectiveFatigueUpdatedAt || ""),
  };
}

function profileForPlanning() {
  const { photoDataUrl, phaseHistory, raceHistory, ...profile } = state.profile || {};
  const athleteLevel = getAthleteLevelProfile();
  const ageGroup = getAgeGroupProfile();
  return {
    ...profile,
    targetDistanceLabel: getTargetDistanceProfile().label,
    athleteLevelLabel: athleteLevel.label,
    athleteLevelGuidance: `${athleteLevel.qualityGuidance}. ${athleteLevel.volumeGuidance}`,
    ageGroupLabel: ageGroup.label,
    ageGroupGuidance: ageGroup.guidance,
    subjectiveFatigueLabel: subjectiveFatigueLabel(),
    subjectiveFatigueGuidance: subjectiveFatigueGuidance(),
    heartRateZones: heartRateZonesBpm(state.profile).map((zone) => ({
      zone: zone.label,
      range: zone.range,
      purpose: zone.note,
    })),
  };
}

function buildTrainingState() {
  const load7 = sumLoad(7);
  const load28 = sumLoad(28);
  const previous7 = sumLoadRange(8, 14);
  const weekStart = selectedWeekStartDate();
  const completedThisWeek = completedWorkoutTypesForWeek(weekStart);
  const avg7From28 = Math.round(load28 / 4);
  const monotony = avg7From28 ? round(load7 / avg7From28, 2) : null;
  const rampRate = previous7 ? round(load7 / previous7, 2) : null;
  const workouts7 = countWorkouts(7);
  const workouts28 = countWorkouts(28);
  const rollingDailyLoads = lastDays(7).map((day) =>
    state.workouts
      .filter((workout) => sameDay(new Date(workout.date), day))
      .reduce((sum, workout) => sum + (Number(workout.load) || 0), 0)
  );
  const loadMonotony7Days = describeLoadMonotony(rollingDailyLoads, workouts7);
  const last = state.workouts[0];
  const hoursSinceLast = last ? Math.round((Date.now() - new Date(last.date).getTime()) / 36e5) : null;
  const longestRecent = maxBy(state.workouts.slice(0, 12), "durationMin");
  const hardestRecent = maxBy(state.workouts.slice(0, 12), "load");
  const paceSamples = state.workouts
    .filter((workout) => trustedPace(workout))
    .slice(0, 12)
    .map((workout) => trustedPace(workout))
    .filter(Boolean);

  return {
    load7,
    load28,
    previous7,
    avgWeeklyLoadFrom28Days: avg7From28,
    acuteChronicRatio: monotony,
    rampRate,
    loadMonotony7Days,
    workouts7,
    workouts28,
    hoursSinceLast,
    longestRecentWorkoutMin: longestRecent?.durationMin || 0,
    hardestRecentWorkoutLoad: hardestRecent?.load || 0,
    recentAveragePaceMinPerKm: paceSamples.length ? round(average(paceSamples), 2) : null,
    recentAveragePace: paceSamples.length ? formatPace(average(paceSamples)) : "нет данных",
    completedWorkoutTypesThisWeek: [...completedThisWeek],
    recommendedApproach: chooseTrainingApproach(load7, avg7From28, rampRate, hoursSinceLast),
    targetDistance: getTargetDistanceProfile().label,
    athleteLevel: getAthleteLevelProfile(),
    ageGroup: getAgeGroupProfile(),
    preparationPhase: getPreparationPhaseContext(weekStart),
    planningMode: getPlanningModeProfile(),
    race: getRaceSummary(),
  };
}

function chooseTrainingApproach(load7, avg7From28, rampRate, hoursSinceLast) {
  if (hoursSinceLast !== null && hoursSinceLast < 18 && load7 > 250) {
    return "сначала восстановить свежесть, затем вернуться к развивающей работе";
  }
  if (rampRate && rampRate > 1.45) {
    return "не наращивать объем резко; оставить одну качественную, но контролируемую тренировку";
  }
  if (avg7From28 && load7 < avg7From28 * 0.8) {
    return "можно планировать развивающую тренировку и умеренное увеличение объема";
  }
  if (avg7From28 && load7 <= avg7From28 * 1.15) {
    return "поддерживать текущую базу и добавить один качественный стимул";
  }
  return "держать нагрузку умеренной и следить за восстановлением";
}

function normalizeAiPlan(plan) {
  if (!plan || !Array.isArray(plan.days)) {
    throw new Error("ИИ вернул план в неожиданном формате");
  }

  const fallback = buildPlan(selectedWeekStartDate());
  const days = plan.days.slice(0, 7).map((day, index) => normalizePlanDay(day, fallback[index], index));

  while (days.length < 7) {
    days.push(fallback[days.length]);
  }

  return {
    summary: planSummaryText(plan.summary),
    modelUsed: plan.modelUsed || "",
    days,
  };
}

function normalizePlanDay(day, fallbackDay, index) {
  const fallbackDate = addDays(selectedWeekStartDate(), index).toISOString();
  const date = day.date || fallbackDay?.date || fallbackDate;
  const dateLabel =
    day.dateLabel ||
    new Date(date).toLocaleDateString("ru-RU", {
      weekday: "short",
      day: "numeric",
        month: "short",
      });
  const splitDetails = splitPlanAndActual(day);
  const details = splitDetails.planned || fallbackDay?.details || "Детали не указаны.";
  const plannedStructure = PlanStructure.fromDay(day);
  const keyConfirmation = WorkoutComparison.normalizeConfirmation(day.keyConfirmation);
  const focus = plannedStructure ? structuredPlanFocus(plannedStructure, day.focus) : normalizedPlanFocus(day, fallbackDay, details);
  const title = normalizedPlanTitle(day, fallbackDay, focus, details);

  return {
    date,
    dateLabel,
    focus,
    title,
    details,
    plannedWorkout: splitDetails.planned,
    ...(plannedStructure ? { plannedStructure } : {}),
    ...(keyConfirmation ? { keyConfirmation } : {}),
    actualWorkout: "",
    intensity: day.intensity || "",
    targetDistance: day.targetDistance || "",
    load: day.load || day.loadLevel || fallbackDay?.load || "умеренная нагрузка",
    rationale: day.rationale || day.purpose || "",
  };
}

function splitPlanAndActual(day) {
  const explicitPlanned = day.plannedWorkout || "";
  const details = String(day.details || "").trim();
  if (!details) return { planned: explicitPlanned, actual: "" };

  const actualMatch = details.match(/^(?:Выполнено|Факт|Actual)\s*:\s*/i);
  if (!actualMatch) {
    return {
      planned: explicitPlanned || details,
      actual: "",
    };
  }

  const rest = details.slice(actualMatch[0].length).trim();
  const planMarker = rest.search(/(?:Структура работы|План|Задание|Разминка|Основной блок)\s*:/i);
  if (planMarker === -1) {
    return {
      planned: explicitPlanned,
      actual: "",
    };
  }

  const planned = rest.slice(planMarker).trim();
  return {
    planned: explicitPlanned || planned,
    actual: "",
  };
}

function normalizedPlanFocus(day, fallbackDay, details) {
  const explicitFocus = day.focus || fallbackDay?.focus || "План";
  const explicitType = planTypeFromFocus(explicitFocus);
  const assignmentType = planTypeFromAssignment(`${details} ${day.intensity || ""}`);
  if (explicitType === "long" && ["easy", "recovery"].includes(assignmentType)) return explicitFocus;
  if (assignmentType === "easy") {
    const ski = PlanStructure.skiAssignment({details});
    if (ski) return ski.sport === "ski" ? "Лыжи" : "SkiErg";
  }
  if (assignmentType && !explicitType) {
    return focusForPlannedType(assignmentType);
  }
  if (assignmentType && explicitType && assignmentType !== explicitType) {
    return focusForPlannedType(assignmentType);
  }
  return explicitFocus;
}

function normalizedPlanTitle(day, fallbackDay, focus, details) {
  const title = day.title || fallbackDay?.title || "Тренировка";
  const focusType = planTypeFromFocus(focus);
  const titleType = planTypeFromFocus(title);
  if (focus === "Лыжи" || focus === "SkiErg") {
    if ((titleType && titleType !== "easy") || (titleMentionsRun(title) && !PlanStructure.skiSport(title)) ||
        (titleMentionsStrides(title) && !PlanStructure.hasStrides(details))) {
      return focus === "Лыжи" ? "Лёгкая лыжная тренировка" : "Лёгкая тренировка на SkiErg";
    }
    return title;
  }
  if (titleMentionsRun(title) && assignmentHasNoRun(details)) {
    return defaultTitleForPlannedType(focusType || "recovery", details);
  }
  if (titleMentionsStrides(title) && !PlanStructure.hasStrides(details)) {
    return defaultTitleForPlannedType(focusType || "easy", details);
  }
  if (focusType && titleType && focusType !== titleType) {
    return defaultTitleForPlannedType(focusType, details);
  }
  return title;
}

function plannedStimulusText(value) {
  return PlanStructure.stimulusText(value);
}

function planTypeFromFocus(value) {
  const text = plannedStimulusText(value);
  if (matchesAny(text, ["гонка", "старт", "race"])) return "race";
  if (matchesAny(text, ["отдых"])) return "rest";
  if (matchesAny(text, ["интервал", "vo2"])) return "interval";
  if (matchesAny(text, ["темпо", "порог", "threshold"])) return "tempo";
  if (matchesAny(text, ["длитель", "long"])) return "long";
  if (matchesAny(text, ["восстанов", "recovery"])) return "recovery";
  if (matchesAny(text, ["офп", "мобилити", "силов", "координац"])) return "cross";
  if (matchesAny(text, ["кросс", "легк", "аэроб"])) return "easy";
  return "";
}

function primaryPlannedStimulusText(value) {
  const parts = PlanStructure.assignmentParts(value);
  return plannedStimulusText(parts.restFirst ? value : parts.text);
}

function planTypeFromAssignment(value) {
  const text = primaryPlannedStimulusText(value);
  if (matchesAny(text, ["гонка", "старт", "race"])) return "race";
  if (matchesAny(text, ["полный отдых", "день отдыха", "без нагрузки"])) return "rest";
  if (matchesAny(text, ["без дополнительного бегового задания", "без бегового задания"])) return "recovery";
  if (assignmentHasTempoStructure(text)) return "tempo";
  if (assignmentHasIntervalStructure(text)) return "interval";
  if (matchesAny(text, ["длитель", "long"]) || PlanStructure.assignmentParts(value).alternatives.some(part=>/сократ[а-я]*\s+длительн/u.test(part))) return "long";
  const runningText = PlanStructure.primaryRunText(text);
  if (matchesAny(text, ["офп", "мобилити", "силов", "координац", "баланс"]) && !runningText) return "cross";
  if (assignmentHasEasyRunVolume(runningText || text)) return "easy";
  if (/спокойн[а-я]*\s+тренировк|аэробн[а-я]*\s+усили/u.test(text) && PlanStructure.skiAssignment({details:text})) return "easy";
  if (matchesAny(text, ["восстановительный бег", "очень легко", "z1"])) return "recovery";
  if (matchesAny(text, ["легк", "легкого бега", "z1-z2", "z2", "разговорн", "аэроб"])) return "easy";
  return "";
}

function assignmentHasEasyRunVolume(text) {
  const hasEasyCue = matchesAny(text, ["легко", "легкий", "легкого бега", "z1-z2", "z2", "разговорн", "аэроб"]);
  if (!hasEasyCue) return false;

  const minuteRanges = [...text.matchAll(/(\d{1,3})\s*[-–]\s*(\d{1,3})\s*(?:мин|минут)/gi)]
    .map((match) => Math.max(Number(match[1]) || 0, Number(match[2]) || 0));
  const singleMinutes = [...text.matchAll(/(?:^|\s)(\d{2,3})\s*(?:мин|минут)/gi)]
    .map((match) => Number(match[1]) || 0);
  const kmRanges = [...text.matchAll(/(\d{1,2}(?:[.,]\d+)?)\s*[-–]\s*(\d{1,2}(?:[.,]\d+)?)\s*км/gi)]
    .map((match) => Math.max(Number(String(match[1]).replace(",", ".")) || 0, Number(String(match[2]).replace(",", ".")) || 0));

  return minuteRanges.some((minutes) => minutes >= 45)
    || singleMinutes.some((minutes) => minutes >= 45)
    || kmRanges.some((km) => km >= 8);
}

function assignmentHasTempoStructure(text) {
  if (matchesAny(text, ["темповая работа", "темповый блок", "темповое включение", "порог", "threshold"])) return true;
  const hasTempoEffort = matchesAny(text, ["марафонск", "полумарафонск", "tempo"]);
  if (!hasTempoEffort) return false;

  const minuteBlocks = [...text.matchAll(/(\d{1,2})\s*[xх×]\s*(\d{1,3}(?:[.,]\d+)?)\s*(мин|минут|минуту)/gi)]
    .map((match) => Number(String(match[2]).replace(",", ".")) || 0);
  return minuteBlocks.some((minutes) => minutes >= 8);
}

function assignmentHasIntervalStructure(text) {
  if (matchesAny(text, ["интервал", "vo2", "повтор", "отрез"])) return true;
  if (matchesAny(text, ["400 м", "800 м", "1000 м"])) return true;

  const repeatPattern = /(\d{1,2})\s*[xх×]\s*(\d{1,4}(?:[.,]\d+)?)\s*(сек|с|мин|минут|минуту|м|метр|км)/gi;
  const blocks = [...text.matchAll(repeatPattern)].map((match) => ({
    repeats: Number(match[1]) || 0,
    value: Number(String(match[2]).replace(",", ".")) || 0,
    unit: match[3],
  }));
  return blocks.some((block) => {
    if (block.repeats < 3) return false;
    if (block.unit.startsWith("сек") || block.unit === "с") return block.repeats >= 6 && block.value >= 30;
    if (block.unit.startsWith("мин")) return block.value >= 1;
    if (block.unit === "м" || block.unit.startsWith("метр")) return block.value >= 200;
    if (block.unit === "км") return block.value >= 0.2;
    return false;
  });
}

function assignmentHasNoRun(value) {
  const text = String(value || "").toLowerCase();
  return matchesAny(text, ["без дополнительного бегового задания", "без бегового задания", "0 км дополнительно"]);
}

function titleMentionsRun(value) {
  const text = String(value || "").toLowerCase();
  return matchesAny(text, ["бег", "кросс", "run"]);
}

function assignmentForbidsStrides(value) {
  return /ускорени[а-яё]*|strides/iu.test(String(value || "")) && !PlanStructure.hasStrides(value);
}

function titleMentionsStrides(value) {
  return PlanStructure.hasStrides(value);
}
function focusForPlannedType(type) {
  return {
    race: "Гонка",
    rest: "Отдых",
    interval: "Интервалы",
    tempo: "Темпо",
    long: "Длительная",
    recovery: "Восстановление",
    easy: "Кросс",
  }[type] || "План";
}

function defaultTitleForPlannedType(type, details) {
  const text = String(details || "").toLowerCase();
  if (assignmentHasNoRun(text) && matchesAny(text, ["мобилити", "офп", "растяж"])) return "Мобилити без бега";
  if (assignmentHasNoRun(text)) return "Восстановительный день без бега";
  if (type === "easy" && PlanStructure.hasStrides(text)) return "Легкий бег с ускорениями";
  return {
    race: "Старт",
    rest: "Отдых",
    interval: "Интервальная работа",
    tempo: "Темповая работа",
    long: "Длительная тренировка",
    recovery: "Восстановительный день",
    easy: "Легкий аэробный бег",
  }[type] || "Тренировка";
}

function planDayDetailsText(day) {
  const splitDetails = splitPlanAndActual(day);
  const parts = [
    splitDetails.planned || "",
    day.targetDistance ? `Ориентир по дистанции: ${day.targetDistance}` : "",
    day.intensity ? `Интенсивность: ${day.intensity}` : "",
  ].filter(Boolean);
  return parts.join(" ");
}

function planSummaryText(summary) {
  if (!summary) return "Проверьте самочувствие перед выполнением.";
  if (typeof summary === "string") return summary;
  if (typeof summary !== "object") return String(summary);

  return [
    summary.weekGoal ? `Цель недели: ${summary.weekGoal}` : "",
    summary.phaseDecision,
    Array.isArray(summary.selectedStimuli) && summary.selectedStimuli.length ? `Стимулы: ${summary.selectedStimuli.join(", ")}.` : "",
    summary.loadDecision,
    summary.progressionDecision,
    Array.isArray(summary.warnings) && summary.warnings.length ? `Ограничения: ${summary.warnings.join("; ")}` : "",
    summary.mainDecision,
    summary.loadComment,
    planGoalSummaryText(summary.goal),
    summary.week ? `Неделя: ${summary.week}` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

function planGoalSummaryText(goal) {
  const text = String(goal || "").trim();
  if (!text) return "";

  const raceGoal = raceGoalSummaryText();
  if (raceGoal && text.toLowerCase() === "подготовка к старту") {
    return raceGoal;
  }

  return `Цель: ${text}`;
}

function raceGoalSummaryText() {
  const race = getRaceSummary();
  if (!race) return "";
  return `Цель: подготовка к старту ${race.name}, ${race.distanceLabel}, ${race.dateLabel}`;
}

function setAiStatus(message, level, explanation = "") {
  const status = document.querySelector("#aiStatus");
  status.textContent = message;
  status.className = `ai-status ${level || ""}`.trim();
  const details = document.querySelector("#planSummaryDetails");
  const full = document.querySelector("#planSummaryFull");
  const text = explanation ? planSummaryText(explanation).trim() : "";
  if (details && full) {
    if (full.textContent !== text || !text) details.open = false;
    full.textContent = text;
    details.hidden = !text;
  }
}

function clearWorkouts() {
  if (!confirm("Удалить все сохраненные тренировки из браузера и локальной БД?")) return;
  state.workouts = [];
  persistWorkouts();
  renderAll();
  restoreCurrentPlanOrGenerate();
}

async function copyPrompt() {
  const field = document.querySelector("#aiPrompt");
  const prompt = field.value;

  if (!prompt.trim()) {
    showToast("Контекст для ИИ пока пуст");
    return;
  }

  const copied = await copyTextToClipboard(prompt, field);
  if (copied) {
    showToast("Контекст скопирован");
    return;
  }

  setAiStatus("Не удалось скопировать контекст. Выделите текст вручную.", "error");
  showToast("Не удалось скопировать");
}

function exportCurrentPlanJson() {
  const current = loadCurrentPlan();
  if (!current) {
    setAiStatus("Для выбранной недели нет плана для экспорта.", "error");
    showToast("Нет плана для экспорта");
    return;
  }

  const payload = buildExportPlanPayload(current);
  const source = payload.source || "plan";
  const filename = `training_plan_${selectedWeekKey()}_${source}.json`;
  downloadJsonFile(filename, payload);
  setAiStatus(`План экспортирован: ${filename}`, "ok");
  showToast("План экспортирован в JSON");
}

function buildExportPlanPayload(planState) {
  const normalized = normalizeStoredPlan(planState) || planState;
  return {
    summary: normalized.summary || "",
    source: normalized.source || "local",
    modelUsed: normalized.modelUsed || "",
    weekStart: selectedWeekKey(),
    exportedAt: new Date().toISOString(),
    days: (normalized.days || []).map((day) => ({
      date: day.date,
      dateLabel: day.dateLabel,
      focus: day.focus || "",
      title: day.title || "",
      plannedWorkout: day.plannedWorkout || day.details || "",
      ...(PlanStructure.fromDay(day) ? { plannedStructure: PlanStructure.fromDay(day) } : {}),
      targetDistance: day.targetDistance || "",
      intensity: day.intensity || "",
      load: day.load || "",
      rationale: day.rationale || "",
    })),
  };
}

function downloadJsonFile(filename, payload) {
  const blob = new Blob([`${JSON.stringify(payload, null, 2)}\n`], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

async function copyTextToClipboard(text, sourceField) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Some browsers allow clipboard access only in secure contexts.
    }
  }

  if (sourceField && copyFromTextField(sourceField)) {
    return true;
  }

  const tempField = document.createElement("textarea");
  tempField.value = text;
  tempField.setAttribute("readonly", "");
  tempField.style.position = "fixed";
  tempField.style.left = "-9999px";
  tempField.style.top = "0";
  document.body.appendChild(tempField);

  const copied = copyFromTextField(tempField);
  tempField.remove();
  return copied;
}

function copyFromTextField(field) {
  const wasReadonly = field.hasAttribute("readonly");

  try {
    if (wasReadonly) {
      field.removeAttribute("readonly");
    }
    try {
      field.focus({ preventScroll: true });
    } catch {
      field.focus();
    }
    field.select();
    field.setSelectionRange(0, field.value.length);
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    if (wasReadonly) {
      field.setAttribute("readonly", "");
    }
    window.getSelection()?.removeAllRanges();
  }
}

function hydrateProfile() {
  renderProfilePhoto();
  settingsForm.elements.name.value = state.profile.name || "";
  settingsForm.elements.goal.value = state.profile.goal || "Поддержание формы";
  settingsForm.elements.targetDistance.value = state.profile.targetDistance || "10k";
  settingsForm.elements.athleteLevel.value = state.profile.athleteLevel || "intermediate";
  settingsForm.elements.ageGroup.value = state.profile.ageGroup || "adult";
  settingsForm.elements.prepPhase.value = state.profile.prepPhase || "auto";
  settingsForm.elements.prepPhaseStartedAt.value = state.profile.prepPhaseStartedAt || "";
  settingsForm.elements.prepPhasePlannedWeeks.value = state.profile.prepPhasePlannedWeeks || "";
  settingsForm.elements.nextPrepPhase.value = state.profile.nextPrepPhase || "";
  settingsForm.elements.planningMode.value = state.profile.planningMode || "normal";
  if (settingsForm.elements.subjectiveFatigue) {
    settingsForm.elements.subjectiveFatigue.value = normalizeSubjectiveFatigueValue(state.profile.subjectiveFatigue);
    settingsForm.elements.subjectiveFatigue.disabled = !canEditSubjectiveState();
  }
  if (settingsForm.elements.subjectiveFatigueNotes) {
    settingsForm.elements.subjectiveFatigueNotes.value = state.profile.subjectiveFatigueNotes || "";
    settingsForm.elements.subjectiveFatigueNotes.readOnly = !canEditSubjectiveState();
  }
  document.querySelector("#subjectiveFatigueHint")?.replaceChildren(document.createTextNode(canEditSubjectiveState()
    ? "Оценка попадет в контекст ИИ и поможет не снижать нагрузку только по TRIMP, если запас хороший."
    : "Оценку состояния заполняет ученик; тренер видит ее как входной сигнал для плана."));
  settingsForm.elements.raceDate.value = state.profile.raceDate || "";
  settingsForm.elements.raceDistance.value = state.profile.raceDistance || "";
  settingsForm.elements.raceName.value = state.profile.raceName || "";
  settingsForm.elements.maxHr.value = state.profile.maxHr || 185;
  settingsForm.elements.restHr.value = state.profile.restHr || 50;
  settingsForm.elements.hrZoneMode.value = state.profile.hrZoneMode === "custom" ? "custom" : "default";
  fillHrZoneBoundaryInputs(effectiveHrZoneBoundaries(state.profile));
  updateHrZoneInputsMode();
  settingsForm.elements.daysPerWeek.value = state.profile.daysPerWeek || 4;
  settingsForm.elements.constraints.value = state.profile.constraints || "";
}

function renderProfilePhoto() {
  const photo = state.profile.photoDataUrl || "";
  if (!profilePhotoPreview) return;
  profilePhotoPreview.innerHTML = photo
    ? `<img src="${photo}" alt="Фото профиля">`
    : "<span>Фото</span>";
  document.querySelector(".student-only-photo")?.toggleAttribute("hidden", isCoachRole());
  removeProfilePhotoButton.disabled = !photo || isCoachRole();
  selectProfilePhotoButton.disabled = isCoachRole();
  renderSidebarProfilePhoto();
}

function renderSidebarProfilePhoto() {
  const photo = state.profile.photoDataUrl || "";
  if (!sidebarProfilePhoto) return;
  sidebarProfilePhoto.hidden = !photo;
  sidebarProfilePhoto.innerHTML = photo
    ? `<img src="${photo}" alt="Фото профиля">`
    : "";
}

function persistWorkouts() {
  saveJson(STORAGE_KEY, state.workouts);
  saveBackendState();
}

async function loadBackendState() {
  try {
    const response = await fetch(`${API_BASE_URL}/api/state`);
    if (!response.ok) return false;
    const payload = await response.json();
    const replaceState = state.auth.enabled;
    const hasBackendWorkouts = Array.isArray(payload.workouts) && (payload.workouts.length > 0 || replaceState);
    const hasBackendProfile = payload.profile && typeof payload.profile === "object";
    const hasBackendPlans = payload.plans && typeof payload.plans === "object" && (Object.keys(payload.plans).length > 0 || replaceState);
    const hasBackendPlansByWeek = payload.plansByWeek && typeof payload.plansByWeek === "object" && (Object.keys(payload.plansByWeek).length > 0 || replaceState);
    const hasBackendActivePlanSource = typeof payload.activePlanSource === "string" && payload.activePlanSource;
    const hasBackendSelectedWeekStart = typeof payload.selectedWeekStart === "string" && payload.selectedWeekStart;
    const hasBackendAthletes = Array.isArray(payload.athletes) && payload.athletes.length > 0;
    const hasBackendCoachProfile = payload.coachProfile && typeof payload.coachProfile === "object";
    const hasBackendActiveAthleteId = typeof payload.activeAthleteId === "string" && payload.activeAthleteId;
    const hasBackendCurrentRole = typeof payload.currentRole === "string" && payload.currentRole;
    let backendStateChanged = false;

    if (hasBackendCoachProfile) {
      state.coachProfile = { ...state.coachProfile, ...payload.coachProfile };
      saveJson(COACH_PROFILE_KEY, state.coachProfile);
    }
    if (hasBackendAthletes) {
      state.athletes = sanitizeAthletesForIsolation(payload.athletes);
      saveJson(ATHLETES_KEY, state.athletes);
    }
    if (hasBackendActiveAthleteId) {
      state.activeAthleteId = payload.activeAthleteId;
      saveJson(ACTIVE_ATHLETE_KEY, state.activeAthleteId);
    }
    if (hasBackendCurrentRole && ["coach", "student"].includes(payload.currentRole)) {
      state.currentRole = payload.currentRole;
      saveJson(CURRENT_ROLE_KEY, state.currentRole);
    }

    if (hasBackendWorkouts) {
      state.workouts = dedupeWorkouts(payload.workouts).sort((a, b) => new Date(b.date) - new Date(a.date));
      backendStateChanged = state.workouts.length !== payload.workouts.length;
      saveJson(STORAGE_KEY, state.workouts);
    }
    if (hasBackendProfile) {
      state.profile = replaceState ? payload.profile : { ...state.profile, ...payload.profile };
      saveJson(PROFILE_KEY, state.profile);
    }
    if (hasBackendPlans) {
      state.plans = replaceState ? payload.plans : { ...state.plans, ...payload.plans };
      saveJson(PLANS_KEY, state.plans);
    }
    if (hasBackendPlansByWeek) {
      state.plansByWeek = replaceState ? payload.plansByWeek : { ...state.plansByWeek, ...payload.plansByWeek };
      saveJson(PLANS_BY_WEEK_KEY, state.plansByWeek);
    }
    if (hasBackendActivePlanSource) {
      state.activePlanSource = payload.activePlanSource;
      saveJson(ACTIVE_PLAN_SOURCE_KEY, state.activePlanSource);
    }
    if (hasBackendSelectedWeekStart) {
      state.selectedWeekStart = payload.selectedWeekStart;
      saveJson(SELECTED_WEEK_KEY, state.selectedWeekStart);
    }
    if (state.auth.enabled && state.auth.role) {
      state.currentRole = state.auth.role;
      saveJson(CURRENT_ROLE_KEY, state.currentRole);
    }
    if (replaceState && hasBackendAthletes) {
      applyActiveAthleteState();
    }

    if (
      !state.auth.enabled &&
      (
        (!hasBackendWorkouts && state.workouts.length) ||
        (!hasBackendProfile && state.profile) ||
        (!hasBackendPlans && Object.keys(state.plans || {}).length) ||
        (!hasBackendPlansByWeek && Object.keys(state.plansByWeek || {}).length) ||
        (!hasBackendActivePlanSource && state.activePlanSource) ||
        (!hasBackendSelectedWeekStart && state.selectedWeekStart) ||
        (!hasBackendAthletes && state.athletes.length) ||
        (!hasBackendCoachProfile && state.coachProfile) ||
        (!hasBackendActiveAthleteId && state.activeAthleteId) ||
        (!hasBackendCurrentRole && state.currentRole) ||
        backendStateChanged
      )
    ) {
      saveBackendState();
    }
    return true;
  } catch {
    return false;
  }
}

async function syncWorkoutFolderChanges(options = {}) {
  if (!canImportWorkouts() || workoutFolderSyncInProgress) return 0;
  workoutFolderSyncInProgress = true;
  try {
    const accepted = await autoImportKnownWorkoutFiles();
    if (!accepted) return 0;

    await enrichKnownCsvWorkouts();
    if (options.render !== false) {
      autoAdjustActiveLocalPlanIfNeeded();
      renderAll();
      restoreCurrentPlanOrGenerate();
    }
    return accepted;
  } finally {
    workoutFolderSyncInProgress = false;
  }
}

async function refreshPolarStatus() {
  return refreshIntegrationsStatus();
}

async function refreshIntegrationsStatus() {
  if (!integrationsStatus && !polarStatus) return null;
  if (!canUseIntegrations()) {
    updateIntegrationsUi({ providers: {} });
    return null;
  }
  const athleteId = state.activeAthleteId, role = state.currentRole;
  try {
    const response = await fetch(`${API_BASE_URL}/api/integrations/status`);
    if (!response.ok) throw new Error("status failed");
    const status = await response.json();
    if (athleteId !== state.activeAthleteId || role !== state.currentRole) return null;
    updateIntegrationsUi(status);
    return status;
  } catch {
    if (athleteId !== state.activeAthleteId || role !== state.currentRole) return null;
    updateIntegrationsUi({ unavailable: true, providers: {} });
    return null;
  }
}

function updateIntegrationsUi(status = {}) {
  const providers = status.providers || {};
  updateProviderUi("polar", providers.polar || {}, {
    statusEl: polarStatus,
    hintEl: polarHint,
    connectButton: connectPolarButton,
    syncButton: syncPolarButton,
    connectText: "Подключить Polar",
    connectedText: "Polar подключен",
    disabledText: "Polar не настроен",
    disabledHint: "Добавьте данные приложения Polar в секцию polar файла conf.json.",
    notConnectedText: "Polar Flow не подключен",
    notConnectedHint: "Нажмите «Подключить Polar» и разрешите доступ к тренировкам.",
    connectedHint: "Сервер автоматически проверяет новые тренировки этого ученика, даже если приложение закрыто.",
  }, status.unavailable);
  updateProviderUi("strava", providers.strava || {}, {
    statusEl: stravaStatus,
    hintEl: stravaHint,
    connectButton: connectStravaButton,
    syncButton: syncStravaButton,
    connectText: "Подключить Strava",
    connectedText: "Strava подключена",
    disabledText: "Strava не настроена",
    disabledHint: "Добавьте integrations.strava.enabled=true, clientId, clientSecret и redirectUri в conf.json. Redirect URI для сервера: https://runflow.pro/api/strava/callback.",
    notConnectedText: "Strava не подключена",
    notConnectedHint: "После настройки clientId/clientSecret ученик сможет подключить Strava одной кнопкой.",
    connectedHint: "Можно подтягивать новые активности Strava в профиль ученика.",
  }, status.unavailable);
  updateProviderUi("runalyze", providers.runalyze || {}, {
    statusEl: runalyzeStatus,
    hintEl: runalyzeHint,
    connectButton: null,
    syncButton: syncRunalyzeButton,
    connectText: "",
    connectedText: "Runalyze активен",
    disabledText: "Runalyze выключен",
    disabledHint: "Включите integrations.runalyze.enabled в conf.json, если хотите сохранить token ученика.",
    notConnectedText: "Runalyze token не указан",
    notConnectedHint: "Сохраните новый Personal API token с правом чтения activities.",
    inactiveText: providers.runalyze?.readAccess === "denied"
      ? "Токен сохранен, чтение недоступно"
      : "Токен сохранен, чтение не подтверждено",
    inactiveHint: providers.runalyze?.lastError
      || "Для активации Runalyze нужен Personal API token с правом чтения activities.",
    connectedHint: "Сервер автоматически проверяет новые тренировки Runalyze и объединяет их с записями других источников.",
  }, status.unavailable);

  const polarConnected = Boolean(providers.polar?.connected);
  if (connectPolarButton) connectPolarButton.hidden = polarConnected;
  if (disconnectPolarButton) disconnectPolarButton.hidden = !polarConnected || !canUseIntegrations();
  updateRunalyzeIntegrationControls(providers.runalyze || {}, Boolean(status.unavailable));

  const connectedCount = Object.values(providers).filter((item) => item?.active ?? item?.connected).length;
  if (integrationsStatus) {
    integrationsStatus.textContent = canUseIntegrations()
      ? `Подключено источников: ${connectedCount}`
      : "Источники подключает сам ученик";
  }
  if (runalyzeTokenInput && providers.runalyze?.connected && !runalyzeTokenEditing) runalyzeTokenInput.value = "";
}

function updateRunalyzeIntegrationControls(status = {}, unavailable = false) {
  const connected = Boolean(status.connected);
  const canManage = canUseIntegrations()
    && !unavailable
    && status.enabled !== false
    && Boolean(status.configured);
  const editing = connected && runalyzeTokenEditing;

  if (runalyzeTokenForm) runalyzeTokenForm.hidden = !canManage || (connected && !editing);
  if (runalyzeManageActions) runalyzeManageActions.hidden = !canManage || !connected;
  if (changeRunalyzeTokenButton) {
    changeRunalyzeTokenButton.textContent = editing ? "Отменить изменение" : "Изменить токен";
    changeRunalyzeTokenButton.disabled = !canManage;
  }
  if (disconnectRunalyzeButton) disconnectRunalyzeButton.disabled = !canManage;
  if (syncRunalyzeButton) {
    syncRunalyzeButton.hidden = status.active !== true;
    syncRunalyzeButton.disabled = !canManage || status.active !== true || status.sync?.state === "running";
  }
  if (runalyzeTokenInput) runalyzeTokenInput.disabled = !canManage;
}

function updateProviderUi(provider, status, refs, unavailable = false) {
  const configured = Boolean(status.configured);
  const enabled = status.enabled !== false;
  const connected = Boolean(status.connected);
  const active = status.active === undefined ? connected : Boolean(status.active);
  const card = document.querySelector(`[data-provider-card="${provider}"]`);
  card?.classList.toggle("connected", active);
  card?.classList.toggle("restricted", connected && !active);
  card?.classList.toggle("unavailable", Boolean(unavailable));

  if (!canUseIntegrations()) {
    if (refs.statusEl) refs.statusEl.textContent = "Доступно ученику";
    if (refs.hintEl) refs.hintEl.textContent = "Тренер видит результат, но источники тренировок подключает сам ученик.";
    if (refs.connectButton) refs.connectButton.disabled = true;
    if (refs.syncButton) refs.syncButton.disabled = true;
    return;
  }
  if (unavailable) {
    if (refs.statusEl) refs.statusEl.textContent = "Backend недоступен";
    if (refs.hintEl) refs.hintEl.textContent = "Проверьте, что сервер приложения запущен.";
    if (refs.connectButton) refs.connectButton.disabled = true;
    if (refs.syncButton) refs.syncButton.disabled = true;
    return;
  }
  if (!enabled || !configured) {
    if (refs.statusEl) refs.statusEl.textContent = !enabled ? "Источник выключен" : refs.disabledText;
    if (refs.hintEl) refs.hintEl.textContent = refs.disabledHint || refs.notConnectedHint || "Источник нужно настроить в conf.json.";
    if (refs.connectButton) {
      refs.connectButton.textContent = !enabled ? "Источник выключен" : "Нужны настройки";
      refs.connectButton.disabled = true;
    }
    if (refs.syncButton) refs.syncButton.disabled = true;
    return;
  }
  if (refs.connectButton) {
    refs.connectButton.textContent = connected ? refs.connectedText : refs.connectText;
    refs.connectButton.classList.toggle("connected", connected);
    refs.connectButton.disabled = connected;
  }
  if (refs.syncButton) refs.syncButton.disabled = !active;
  if (!connected) {
    if (refs.statusEl) refs.statusEl.textContent = refs.notConnectedText;
    if (refs.hintEl) refs.hintEl.textContent = refs.notConnectedHint;
    return;
  }
  if (!active) {
    if (refs.statusEl) refs.statusEl.textContent = refs.inactiveText || "Источник не активен";
    if (refs.hintEl) refs.hintEl.textContent = refs.inactiveHint || "Синхронизация недоступна.";
    return;
  }
  const lastSync = status.lastSync ? new Date(Number(status.lastSync) * 1000).toLocaleString("ru-RU") : "еще не выполнялась";
  const attempt = status.sync;
  if (refs.syncButton) refs.syncButton.disabled = attempt?.state === "running";
  if (refs.statusEl) refs.statusEl.textContent = attempt?.state === "running"
    ? `Синхронизация выполняется · ${attempt.durationSeconds || 0} с`
    : `${refs.connectedText} · данные получены: ${lastSync}`;
  if (refs.hintEl) refs.hintEl.textContent = attempt?.message || (attempt?.state === "success"
    ? `Последняя попытка: получено ${attempt.received}, добавлено ${attempt.added}, совпадений ${attempt.duplicates}.`
    : refs.connectedHint);
}

function updatePolarUi(status) {
  updateIntegrationsUi({ providers: { polar: status || {} }, unavailable: status?.unavailable });
}

function updatePolarUiForRole() {
  if (!canUseIntegrations()) updateIntegrationsUi({ providers: {} });
}

async function syncPolarWorkouts(options = {}) {
  return syncExternalWorkouts("polar", options);
}

async function syncConnectedIntegrations(options = {}) {
  if (!canUseIntegrations() || connectedIntegrationsSyncInProgress) return 0;
  connectedIntegrationsSyncInProgress = true;
  try {
    const status = await refreshIntegrationsStatus();
    const providers = status?.providers || {};
    let accepted = 0;
    for (const provider of ["polar", "strava", "runalyze"]) {
      if (providers[provider]?.connected) {
        if (options.automatic && provider === "runalyze" && providers[provider]?.readAccess === "denied") continue;
        accepted += await syncExternalWorkouts(provider, { ...options, skipStatus: true });
      }
    }
    return accepted;
  } finally {
    connectedIntegrationsSyncInProgress = false;
  }
}

async function syncExternalWorkouts(provider, options = {}) {
  if (!canUseIntegrations()) {
    if (!options.automatic) showToast("Синхронизация источников доступна только ученику");
    return 0;
  }
  const athleteId = state.activeAthleteId, role = state.currentRole;
  const stillCurrent = () => athleteId === state.activeAthleteId && role === state.currentRole;
  const status = options.skipStatus ? null : await refreshIntegrationsStatus();
  if (!stillCurrent()) return 0;
  if (!options.skipStatus && !status?.providers?.[provider]?.connected) return 0;

  const statusEl = { polar: polarStatus, strava: stravaStatus, runalyze: runalyzeStatus }[provider] || polarStatus;
  const syncButton = { polar: syncPolarButton, strava: syncStravaButton, runalyze: syncRunalyzeButton }[provider] || null;
  if (!options.automatic && statusEl) statusEl.textContent = `Синхронизация ${providerLabel(provider)}...`;
  if (syncButton) syncButton.disabled = true;

  try {
    const response = await fetch(`${API_BASE_URL}/api/integrations/sync`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider }),
    });
    const payload = await response.json();
    if (!stillCurrent()) return 0;
    if (!response.ok) throw new Error(payload.error || `${provider} sync failed`);
    if (payload.skipped) {
      if (!options.automatic) showToast(payload.message || `${providerLabel(provider)}: синхронизация уже выполняется`);
      return 0;
    }

    const summary = addWorkouts(Array.isArray(payload.workouts) ? payload.workouts : [], false);
    const folderAccepted = provider === "polar" ? await autoImportKnownWorkoutFiles() : 0;
    if (provider === "polar") await enrichKnownCsvWorkouts();

    if (!stillCurrent()) return 0;
    const hasSyncChanges = summary.accepted || folderAccepted || payload.savedTcx?.length;
    if (hasSyncChanges) persistWorkouts();
    if (options.render !== false) {
      autoAdjustActiveLocalPlanIfNeeded();
      renderAll();
      restoreCurrentPlanOrGenerate();
    }

    const backendAccepted = Number(payload.added) || 0;
    const accepted = Math.max(summary.accepted, backendAccepted);
    if (!options.automatic) {
      showToast(`${providerLabel(provider)}: получено ${payload.count || 0}, добавлено ${accepted}`);
    }
    return accepted + folderAccepted;
  } catch (error) {
    if (stillCurrent() && !options.automatic) showToast(`${providerLabel(provider)}: ${error.message}`);
    return 0;
  } finally {
    if (stillCurrent()) {
      if (syncButton) syncButton.disabled = false;
      await refreshIntegrationsStatus();
      Diagnostics.refresh();
    }
  }
}

function beginRunalyzeTokenEdit() {
  if (!canUseIntegrations()) return;
  runalyzeTokenEditing = !runalyzeTokenEditing;
  if (runalyzeTokenForm) runalyzeTokenForm.hidden = !runalyzeTokenEditing;
  if (changeRunalyzeTokenButton) {
    changeRunalyzeTokenButton.textContent = runalyzeTokenEditing ? "Отменить изменение" : "Изменить токен";
  }
  if (!runalyzeTokenEditing && runalyzeTokenInput) runalyzeTokenInput.value = "";
  if (runalyzeTokenEditing) runalyzeTokenInput?.focus();
}

async function disconnectIntegration(provider) {
  if (!canUseIntegrations()) {
    showToast("Отключение источников доступно только ученику");
    return;
  }
  const label = providerLabel(provider);
  if (!window.confirm(`Отключить ${label}? Уже импортированные тренировки останутся в приложении.`)) return;

  const button = provider === "polar" ? disconnectPolarButton : disconnectRunalyzeButton;
  if (button) button.disabled = true;
  try {
    const response = await fetch(`${API_BASE_URL}/api/integrations/disconnect`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider }),
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || `${label}: disconnect failed`);
    if (provider === "runalyze") {
      runalyzeTokenEditing = false;
      if (runalyzeTokenInput) runalyzeTokenInput.value = "";
    }
    showToast(`${label} отключен. Импортированные тренировки сохранены.`);
    await refreshIntegrationsStatus();
  } catch (error) {
    showToast(`${label}: ${error.message}`);
  } finally {
    if (button) button.disabled = false;
  }
}

async function saveRunalyzeToken(event) {
  event.preventDefault();
  if (!canUseIntegrations()) {
    showToast("Runalyze подключает сам ученик");
    return;
  }
  const token = String(runalyzeTokenInput?.value || "").trim();
  if (!token) {
    showToast("Укажите Runalyze token");
    return;
  }
  try {
    const response = await fetch(`${API_BASE_URL}/api/integrations/runalyze/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "Runalyze token failed");
    runalyzeTokenInput.value = "";
    runalyzeTokenEditing = false;
    showToast(payload.active
      ? "Runalyze подключен: чтение тренировок подтверждено"
      : (payload.warning || "Token сохранен, но чтение тренировок недоступно"));
    await refreshIntegrationsStatus();
  } catch (error) {
    showToast(`Runalyze: ${error.message}`);
  }
}

function providerLabel(provider) {
  return { polar: "Polar Flow", strava: "Strava", runalyze: "Runalyze" }[provider] || provider;
}
async function autoImportKnownWorkoutFiles() {
  try {
    const response = await fetch(`${API_BASE_URL}/api/workout-files`);
    if (!response.ok) return 0;
    const payload = await response.json();
    const files = Array.isArray(payload.files) ? payload.files : [];
    if (!files.length) return 0;

    const csvStems = new Set(files.filter((file) => file.type === "csv").map((file) => fileStem(file.name)));
    const importedNames = importedWorkoutFileNames();
    const importable = files
      .filter((file) => file.type !== "tcx" || !csvStems.has(fileStem(file.name)))
      .filter((file) => !importedNames.has(String(file.name || "").toLowerCase()))
      .sort((a, b) => importPriority(a.type) - importPriority(b.type) || a.name.localeCompare(b.name));
    if (!importable.length) return 0;

    const results = [];
    let accepted = 0;
    for (const file of importable) {
      try {
        const fileResponse = await fetch(`${API_BASE_URL}${file.url}`);
        if (!fileResponse.ok) continue;
        const parsed = parseWorkoutFile(file.name, await fileResponse.text());
        const summary = addWorkouts(parsed, false);
        accepted += summary.accepted;
        if (summary.accepted > 0) {
          results.push(`Автоимпорт: ${file.name} (${summary.accepted})`);
        }
      } catch {
        // Ignore individual files; manual import can still show a detailed error.
      }
    }

    if (accepted > 0) {
      persistWorkouts();
      importLog.innerHTML = results.map((line) => `<div class="log-line">${escapeHtml(line)}</div>`).join("");
    }
    return accepted;
  } catch {
    // Auto scan works only when the local backend is running.
    return 0;
  }
}

function importPriority(type) {
  return { csv: 1, json: 2, gpx: 3, tcx: 4 }[type] || 9;
}

function fileStem(name) {
  return String(name || "").replace(/\.[^.]+$/, "").toLowerCase();
}

function importedWorkoutFileNames() {
  return new Set(
    state.workouts
      .flatMap((workout) => [fileNameFromSource(workout.source), workout?.tcxFile])
      .filter(Boolean)
      .map((name) => String(name).toLowerCase())
  );
}

async function enrichKnownCsvWorkouts() {
  const candidates = state.workouts.filter(needsWorkoutEnrichment);
  if (!candidates.length) return;

  const parsedBySource = new Map();
  let changed = false;

  for (const workout of candidates) {
    const sourceName = fileNameFromSource(workout.source);
    if (!sourceName || !/\.(csv|tcx)$/i.test(sourceName)) continue;

    if (!parsedBySource.has(sourceName)) {
      parsedBySource.set(sourceName, sourceName.toLowerCase().endsWith(".tcx")
        ? await fetchKnownTcxWorkouts(sourceName)
        : await fetchKnownCsvWorkouts(sourceName));
    }

    const parsedWorkouts = parsedBySource.get(sourceName);
    let parsed = findMatchingParsedWorkout(parsedWorkouts, workout);
    if (sourceName.toLowerCase().endsWith(".csv")) {
      const tcxSourceName = sourceName.replace(/\.csv$/i, ".TCX");
      if (!parsedBySource.has(tcxSourceName)) {
        parsedBySource.set(tcxSourceName, await fetchKnownTcxWorkouts(tcxSourceName));
      }
      const tcxParsed = findMatchingParsedWorkout(parsedBySource.get(tcxSourceName), workout);
      if (tcxParsed) {
        parsed = {
          ...(parsed || {}),
          lapSignals: tcxParsed.lapSignals,
          workoutStructure: tcxParsed.workoutStructure,
          structureAnalyzed: tcxParsed.structureAnalyzed,
          maxSpeed: parsed?.maxSpeed || tcxParsed.maxSpeed,
          load: parsed?.load || tcxParsed.load,
          loadSource: parsed?.loadSource || tcxParsed.loadSource,
        };
      }
    }
    if (!parsed) continue;

    const enriched = mergeWorkoutEnrichment(workout, parsed);
    if (enriched !== workout) {
      Object.assign(workout, enriched);
      changed = true;
    }
  }

  if (changed) {
    state.workouts.sort((a, b) => new Date(b.date) - new Date(a.date));
    persistWorkouts();
  }
}

function needsWorkoutEnrichment(workout) {
  return Boolean(
      workout &&
      workout.source &&
      (!workout.intervalSignals || !workout.lapSignals || !workout.structureAnalyzed || workout.lapSignals?.hasTempoLaps || !workout.avgSpeed || !workout.maxSpeed || !workout.loadSource || workout.loadSource === "trimp" || !workout.workoutType)
  );
}

async function fetchKnownCsvWorkouts(sourceName) {
  try {
    const url = `${API_BASE_URL}/Workouts/CSV/${encodeURIComponent(sourceName)}`;
    const response = await fetch(url);
    if (!response.ok) return null;
    return parseCsv(await response.text(), sourceName);
  } catch {
    return null;
  }
}

async function fetchKnownTcxWorkouts(sourceName) {
  try {
    const url = `${API_BASE_URL}/Workouts/TCX/${encodeURIComponent(sourceName)}`;
    const response = await fetch(url);
    if (!response.ok) return null;
    return parseTcx(await response.text(), sourceName);
  } catch {
    return null;
  }
}

function findMatchingParsedWorkout(parsedWorkouts, workout) {
  if (!Array.isArray(parsedWorkouts) || !parsedWorkouts.length) return null;
  const workoutTime = new Date(workout.date).getTime();
  return (
    parsedWorkouts.find((parsed) => parsed.id === workout.id) ||
    parsedWorkouts.find((parsed) => {
      const parsedTime = new Date(parsed.date).getTime();
      const sameStart = Number.isFinite(workoutTime) && Number.isFinite(parsedTime) && Math.abs(parsedTime - workoutTime) < 60000;
      const sameDuration = Math.abs((Number(parsed.durationMin) || 0) - (Number(workout.durationMin) || 0)) <= 1;
      return sameStart && sameDuration;
    }) ||
    (parsedWorkouts.length === 1 ? parsedWorkouts[0] : null)
  );
}

function mergeWorkoutEnrichment(workout, parsed) {
  let changed = false;
  const enriched = { ...workout };

  for (const key of ["avgSpeed", "maxSpeed", "hrMax", "hrRest"]) {
    if (!enriched[key] && parsed[key]) {
      enriched[key] = parsed[key];
      changed = true;
    }
  }

  for (const key of ["intervalSignals", "lapSignals", "workoutStructure", "structureAnalyzed"]) {
    if (parsed[key] && JSON.stringify(enriched[key] || null) !== JSON.stringify(parsed[key])) {
      enriched[key] = parsed[key];
      changed = true;
    }
  }

  const parsedLoadSource = String(parsed.loadSource || "");
  const currentLoadSource = String(enriched.loadSource || "");
  const canUseParsedLoad =
    parsed.load &&
    currentLoadSource !== "imported" &&
    (
      !currentLoadSource ||
      currentLoadSource === "duration" ||
      parsedLoadSource === "imported" ||
      parsedLoadSource.startsWith("trimp-")
    );
  if (canUseParsedLoad) {
    enriched.load = parsed.load;
    enriched.loadSource = parsedLoadSource || "trimp";
    changed = true;
  }

  const trimp = estimateTrimp(
    Number(enriched.durationMin) || 0,
    Number(enriched.avgHr) || 0,
    state.profile.maxHr || numberOrNull(enriched.hrMax) || 185,
    numberOrNull(enriched.hrRest) || state.profile.restHr || 50
  );
  const hasSegmentedTrimp = String(enriched.loadSource || "").startsWith("trimp-");
  if (enriched.loadSource !== "imported" && !hasSegmentedTrimp && trimp && Math.round(trimp) !== enriched.load) {
    enriched.load = Math.round(trimp);
    enriched.loadSource = "trimp";
    changed = true;
  }

  if (!enriched.paceMinPerKm && parsed.paceMinPerKm) {
    enriched.paceMinPerKm = parsed.paceMinPerKm;
    enriched.pace = parsed.pace;
    enriched.paceSource = parsed.paceSource;
    changed = true;
  }

  Object.assign(enriched, globalThis.WorkoutCorrections?.apply(enriched) || enriched);
  const workoutType = classifyWorkout(enriched);
  if (enriched.workoutType !== workoutType) {
    enriched.workoutType = workoutType;
    changed = true;
  }

  return changed ? enriched : workout;
}

function fileNameFromSource(source) {
  return String(source || "").split(/[\\/]/).pop();
}

async function saveBackendState() {
  syncActiveAthleteFromState();
  state.athletes = sanitizeAthletesForIsolation(state.athletes);
  const active = activeAthlete();
  if (active) {
    state.workouts = dedupeWorkouts(active.workouts || []).sort((a, b) => new Date(b.date) - new Date(a.date));
    state.profile = normalizeAthleteProfile(active.profile, active.name);
    state.plans = active.plans || {};
    state.plansByWeek = active.plansByWeek || {};
    state.activePlanSource = active.activePlanSource || "json";
    state.selectedWeekStart = active.selectedWeekStart || currentWeekKey();
  }
  saveLegacyAthleteState();
  saveJson(ATHLETES_KEY, state.athletes);
  saveJson(ACTIVE_ATHLETE_KEY, state.activeAthleteId);
  saveJson(CURRENT_ROLE_KEY, state.currentRole);
  saveJson(COACH_PROFILE_KEY, state.coachProfile);
  try {
    const saved = await fetch(`${API_BASE_URL}/api/state`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        workouts: state.workouts,
        profile: state.profile,
        plans: state.plans,
        plansByWeek: state.plansByWeek,
        activePlanSource: state.activePlanSource,
        selectedWeekStart: state.selectedWeekStart,
        coachProfile: state.coachProfile,
        athletes: state.athletes,
        activeAthleteId: state.activeAthleteId,
        currentRole: state.currentRole,
      }),
    });
    if (saved.ok) globalThis.CoachOverview?.refresh(true);
    return saved.ok;
  } catch {
    // Keep localStorage as a fallback if backend is unavailable.
    return false;
  }
}

function sumLoad(days) {
  return sumLoadRange(0, days);
}

function buildPeriodSummary(days) {
  const workouts = workoutsForLastDays(days);
  const totalLoad = workouts.reduce((sum, workout) => sum + workout.load, 0);
  const totalDistance = workouts.reduce((sum, workout) => sum + (Number(workout.distanceKm) || 0), 0);
  const weightedPace = weightedAveragePace(workouts);

  return {
    days,
    workouts,
    count: workouts.length,
    totalLoad,
    avgDistanceKm: workouts.length ? totalDistance / workouts.length : 0,
    avgLoad: workouts.length ? totalLoad / workouts.length : 0,
    avgPaceMinPerKm: weightedPace,
  };
}

function workoutsForLastDays(days) {
  const now = Date.now();
  const from = now - days * 864e5;
  return state.workouts.filter((workout) => new Date(workout.date).getTime() >= from);
}

function weightedAveragePace(workouts) {
  const samples = workouts
    .map((workout) => ({
      pace: trustedPace(workout),
      distance: Number(workout.distanceKm) || 0,
    }))
    .filter((sample) => sample.pace && sample.distance > 0);

  const totalDistance = samples.reduce((sum, sample) => sum + sample.distance, 0);
  if (!totalDistance) return null;
  const totalPaceDistance = samples.reduce((sum, sample) => sum + sample.pace * sample.distance, 0);
  return totalPaceDistance / totalDistance;
}

function formatPeriodSummary(summary) {
  if (!summary.count) return "нет тренировок";
  return `${formatCount(summary.count)} · ${round(summary.avgDistanceKm, 1)} км/тр · ${formatPace(summary.avgPaceMinPerKm)} · ${Math.round(summary.avgLoad)} TRIMP/тр`;
}

function countWorkouts(days) {
  const now = Date.now();
  const from = now - days * 864e5;
  return state.workouts.filter((workout) => new Date(workout.date).getTime() >= from).length;
}

function sumLoadRange(fromDaysAgo, toDaysAgo) {
  const now = Date.now();
  const from = now - toDaysAgo * 864e5;
  const to = now - fromDaysAgo * 864e5;
  return state.workouts
    .filter((workout) => {
      const time = new Date(workout.date).getTime();
      return time >= from && time <= to;
    })
    .reduce((sum, workout) => sum + workout.load, 0);
}

function parseXml(text) {
  const doc = new DOMParser().parseFromString(text, "application/xml");
  if (doc.querySelector("parsererror")) throw new Error("XML поврежден");
  return doc;
}

function calculateGpxDistance(points) {
  let meters = 0;
  for (let index = 1; index < points.length; index += 1) {
    meters += haversine(points[index - 1], points[index]);
  }
  return round(meters / 1000, 2);
}

function haversine(a, b) {
  const radius = 6371000;
  const lat1 = toRad(Number(a.getAttribute("lat")));
  const lat2 = toRad(Number(b.getAttribute("lat")));
  const dLat = lat2 - lat1;
  const dLon = toRad(Number(b.getAttribute("lon")) - Number(a.getAttribute("lon")));
  const value =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * radius * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
}

function detectCsvDelimiter(headerLine) {
  return [",", ";", "\t"]
    .map((delimiter) => ({ delimiter, columns: splitCsvLine(headerLine, delimiter).length }))
    .sort((a, b) => b.columns - a.columns)[0].delimiter;
}

function splitCsvLine(line, delimiter = ",") {
  const result = [];
  let value = "";
  let quoted = false;

  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === '"' && quoted && line[index + 1] === '"') {
      value += '"';
      index += 1;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (char === delimiter && !quoted) {
      result.push(value.trim());
      value = "";
    } else {
      value += char;
    }
  }
  result.push(value.trim());
  return result;
}

function looksLikeCsvHeader(values) {
  const normalized = values.map(normalizeHeader);
  const headerWords = ["date", "duration", "time", "hr (bpm)", "pace (min/km)", "speed (km/h)", "sample rate"];
  return normalized.filter((value) => headerWords.includes(value)).length >= 2;
}

function normalizeHeader(value) {
  return String(value || "")
    .replace(/^\uFEFF/, "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

function pick(row, keys) {
  for (const key of keys) {
    const normalizedKey = normalizeHeader(key);
    if (row[normalizedKey] !== undefined && row[normalizedKey] !== "") return row[normalizedKey];
  }
  return null;
}

function dateFromCsvRow(row) {
  const date = pick(row, ["date", "start date", "дата"]);
  const time = pick(row, ["start time", "start_time", "time", "время"]);
  if (date && time && !String(date).includes(":")) return `${date} ${time}`;
  return date || time;
}

function tcxLapRows(laps) {
  return laps
    .map((lap, index) => {
      const duration = numberOrNull(textOf(lap, "TotalTimeSeconds")) || 0;
      const distance = numberOrNull(textOf(lap, "DistanceMeters")) || 0;
      const trigger = textOf(lap, "TriggerMethod") || "";
      const hrBlock = firstDescendant(lap, "AverageHeartRateBpm");
      const avgHr = hrBlock ? numberOrNull(textOf(hrBlock, "Value")) : null;
      const speed = duration && distance ? (distance / duration) * 3.6 : null;
      return { index, duration, distance, trigger, speed, avgHr: avgHr ? Math.round(avgHr) : null };
    })
    .filter((lap) => lap.duration > 0 || lap.distance > 0);
}

function analyzeTcxLaps(laps) {
  const lapRows = tcxLapRows(laps);
  if (!lapRows.length) return null;

  const manualLaps = lapRows.filter((lap) => lap.trigger.toLowerCase() === "manual");
  const distanceLaps = lapRows.filter((lap) => lap.trigger.toLowerCase() === "distance");
  const manualRatio = manualLaps.length / lapRows.length;
  const speeds = lapRows.map((lap) => lap.speed).filter(Boolean);
  const speedRange = speeds.length >= 2 ? percentile(speeds, 0.85) - percentile(speeds, 0.2) : 0;
  const shortManualLaps = manualLaps.filter((lap) => lap.duration >= 45 && lap.duration <= 420 && lap.distance >= 150 && lap.distance <= 1600);
  const longManualLaps = manualLaps.filter((lap) => lap.duration >= 600 || lap.distance >= 2500);
  const hasAutoDistanceOnly = distanceLaps.length >= Math.max(3, lapRows.length * 0.8) && manualLaps.length === 0;
  const hasManualStructure = manualLaps.length >= 2 && manualRatio >= 0.5;
  const hasIntervalLaps = hasManualStructure && hasTcxIntervalRepeats(manualLaps);
  const hasTempoLaps =
    hasManualStructure &&
    !hasIntervalLaps &&
    manualLaps.length >= 3 &&
    (
      longManualLaps.length >= 2 ||
      (longManualLaps.length >= 1 && speedRange >= 0.8)
    );

  return {
    lapCount: lapRows.length,
    manualCount: manualLaps.length,
    distanceCount: distanceLaps.length,
    manualRatio: round(manualRatio, 2),
    shortManualCount: shortManualLaps.length,
    longManualCount: longManualLaps.length,
    speedRange: round(speedRange, 2),
    hasAutoDistanceOnly,
    hasIntervalLaps,
    hasTempoLaps,
  };
}

function hasTcxIntervalRepeats(manualRows) {
  const core = [...manualRows];
  if (core.length >= 3 && isTcxBoundaryLap(core[0], core.slice(1))) core.shift();
  if (core.length >= 2 && isTcxBoundaryLap(core[core.length - 1], core.slice(0, -1))) core.pop();
  const [fast, recovery] = splitTcxLapIntensity(core);
  // Count alternating work/recovery, not warmup/cooldown or short strides.
  const work = fast.filter((row) => row.duration >= 30 && row.duration <= 600 && row.distance >= 100 && row.distance <= 2200);
  if (work.length < 3) return false;
  const separatedRepeats = work.slice(1).filter((right, index) => {
    const left = work[index];
    return recovery.some((rest) => left.index < rest.index && rest.index < right.index && rest.duration >= 15 &&
      Math.min(left.speed, right.speed) - rest.speed >= 1.2);
  }).length;
  return separatedRepeats >= 2 && separatedRepeats >= (work.length - 1) * 0.75;
}

function extractTcxWorkoutStructure(laps, lapSignals = null) {
  const rows = tcxLapRows(laps);
  const manualRows = rows.filter((row) => row.trigger.toLowerCase() === "manual");
  if (manualRows.length < 3) return null;

  const signals = lapSignals || analyzeTcxLaps(laps);
  if (!signals || (!signals.hasIntervalLaps && !signals.hasTempoLaps)) return null;

  const core = [...manualRows];
  let warmup = null;
  let cooldown = null;
  if (core.length >= 3 && isTcxBoundaryLap(core[0], core.slice(1))) {
    warmup = core.shift();
  }
  if (core.length >= 2 && isTcxBoundaryLap(core[core.length - 1], core.slice(0, -1))) {
    cooldown = core.pop();
  }
  if (!core.length) return null;

  let kind;
  let confidence;
  let workRows;
  let recoveryRows;

  if (signals.hasIntervalLaps) {
    [workRows, recoveryRows] = splitTcxLapIntensity(core);
    if (workRows.length < 2 || !recoveryRows.length) return null;
    kind = "intervals";
    confidence = workRows.length >= 4 ? 0.96 : 0.9;
  } else {
    kind = "tempo-blocks";
    if (core.length === 1) {
      workRows = core;
      recoveryRows = [];
      kind = "tempo-continuous";
    } else {
      [workRows, recoveryRows] = splitTcxLapIntensity(core);
      if (!workRows.length) return null;
      if (workRows.length === 1) kind = "tempo-continuous";
    }
    confidence = workRows.length >= 2 ? 0.92 : 0.86;
  }

  const workGroups = summarizeTcxLapGroups(workRows);
  if (!workGroups.length) return null;
  const recoveryGroups = summarizeTcxLapGroups(recoveryRows, true);
  const display = formatTcxStructureDisplay(kind, workGroups, recoveryGroups);
  if (!display) return null;

  const workSet = new Set(workRows);
  return {
    kind,
    source: "tcx-manual-laps",
    confidence,
    confidenceLabel: confidence >= 0.9 ? "высокая" : "средняя",
    display,
    warmupMin: warmup ? Math.round(warmup.duration / 60) : null,
    cooldownMin: cooldown ? Math.round(cooldown.duration / 60) : null,
    totalWorkMin: round(workRows.reduce((sum, row) => sum + row.duration, 0) / 60, 1),
    totalWorkDistanceKm: round(workRows.reduce((sum, row) => sum + row.distance, 0) / 1000, 2),
    workGroups,
    recoveryGroups,
    segments: core.slice(0, 50).map((row) => ({
      role: workSet.has(row) ? "work" : "recovery",
      durationSec: Math.round(row.duration || 0),
      distanceM: Math.round(row.distance || 0),
      avgHr: row.avgHr || null,
    })),
  };
}

function isTcxBoundaryLap(row, others) {
  if (!row?.speed || !others?.length) return false;
  const otherSpeeds = others.map((item) => item.speed).filter(Boolean);
  if (!otherSpeeds.length) return false;
  const isLong = row.duration >= 600 || row.distance >= 2500;
  return isLong && row.speed <= Math.max(...otherSpeeds) * 0.95;
}

function splitTcxLapIntensity(rows) {
  const usable = rows.filter((row) => row.speed);
  if (usable.length < 2) return [usable, []];

  let lowCenter = Math.min(...usable.map((row) => row.speed));
  let highCenter = Math.max(...usable.map((row) => row.speed));
  if (highCenter - lowCenter < 1.2) return [usable, []];

  for (let index = 0; index < 8; index += 1) {
    const threshold = (lowCenter + highCenter) / 2;
    const lowRows = usable.filter((row) => row.speed < threshold);
    const highRows = usable.filter((row) => row.speed >= threshold);
    if (!lowRows.length || !highRows.length) break;
    lowCenter = average(lowRows.map((row) => row.speed));
    highCenter = average(highRows.map((row) => row.speed));
  }

  const threshold = (lowCenter + highCenter) / 2;
  const workRows = rows.filter((row) => row.speed && row.speed >= threshold);
  const workSet = new Set(workRows);
  return [workRows, rows.filter((row) => !workSet.has(row))];
}

function summarizeTcxLapGroups(rows, recovery = false) {
  const usable = rows.filter((row) => row.duration || row.distance);
  if (!usable.length) return [];

  const distanceClusters = clusterTcxLaps(usable, "distance", 0.18);
  const meaningful = distanceClusters.filter((cluster) => cluster.length >= 2);
  const covered = meaningful.reduce((sum, cluster) => sum + cluster.length, 0);
  const useDistanceClusters = meaningful.length > 1 && covered >= usable.length * 0.75;
  const clusters = useDistanceClusters ? meaningful : [usable];

  return clusters
    .map((cluster) => {
      const basis = useDistanceClusters ? "distance" : chooseTcxGroupBasis(cluster, recovery);
      const values = cluster.map((row) => row[basis]).filter(Boolean);
      if (!values.length) return null;
      const median = medianTcx(values);
      return {
        count: cluster.length,
        basis,
        value: snapTcxGroupTarget(median, basis),
        median: round(median, 1),
        firstIndex: Math.min(...cluster.map((row) => row.index)),
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.firstIndex - b.firstIndex);
}

function clusterTcxLaps(rows, key, tolerance) {
  const ordered = rows.filter((row) => row[key]).sort((a, b) => a[key] - b[key]);
  const clusters = [];
  for (const row of ordered) {
    if (!clusters.length) {
      clusters.push([row]);
      continue;
    }
    const current = clusters[clusters.length - 1];
    const center = medianTcx(current.map((item) => item[key]));
    if (center && Math.abs(row[key] - center) / center <= tolerance) {
      current.push(row);
    } else {
      clusters.push([row]);
    }
  }
  return clusters;
}

function chooseTcxGroupBasis(rows, recovery = false) {
  const distances = rows.map((row) => row.distance).filter(Boolean);
  const durations = rows.map((row) => row.duration).filter(Boolean);
  if (!distances.length) return "duration";
  if (!durations.length) return "distance";

  const distanceScore = tcxMetricScore(distances, medianTcx(distances), "distance");
  const durationScore = tcxMetricScore(durations, medianTcx(durations), "duration");
  if (recovery) return distanceScore + 0.02 < durationScore ? "distance" : "duration";
  return distanceScore <= durationScore ? "distance" : "duration";
}

function tcxMetricScore(values, median, basis) {
  if (!values.length || !median) return 10;
  const mean = average(values);
  const variance = average(values.map((value) => (value - mean) ** 2));
  const coefficient = mean ? Math.sqrt(variance) / mean : 1;
  const standards = basis === "distance" ? tcxDistanceStandards() : tcxDurationStandards();
  const nearest = standards.reduce((best, value) => Math.abs(value - median) < Math.abs(best - median) ? value : best);
  return coefficient + Math.abs(nearest - median) / median;
}

function snapTcxGroupTarget(value, basis) {
  const standards = basis === "distance" ? tcxDistanceStandards() : tcxDurationStandards();
  const nearest = standards.reduce((best, item) => Math.abs(item - value) < Math.abs(best - value) ? item : best);
  if (value && Math.abs(nearest - value) / value <= 0.1) return nearest;
  const step = basis === "distance" ? 10 : 5;
  return Math.round(value / step) * step;
}

function tcxDistanceStandards() {
  return [100, 150, 200, 300, 400, 500, 600, 800, 1000, 1200, 1600, 2000, 3000, 5000];
}

function tcxDurationStandards() {
  return [15, 20, 30, 45, 60, 75, 90, 120, 150, 180, 240, 300, 360, 480, 600, 720, 900, 1200, 1800];
}

function formatTcxStructureDisplay(kind, workGroups, recoveryGroups) {
  const workLabels = workGroups.map(formatTcxWorkGroup).filter(Boolean);
  if (!workLabels.length) return "";

  let main;
  if (kind.startsWith("tempo")) {
    main = kind === "tempo-continuous" && workGroups.length === 1 && workGroups[0].count === 1
      ? `${formatTcxGroupValue(workGroups[0])} темпо`
      : `${workLabels.join(" + ")} темпо`;
  } else {
    main = workLabels.join(" + ");
  }

  const recoveryValues = [...new Set(recoveryGroups.map(formatTcxGroupValue).filter(Boolean))];
  if (recoveryValues.length) main += `, восстановление около ${recoveryValues.join(" / ")}`;
  return main;
}

function formatTcxWorkGroup(group) {
  const value = formatTcxGroupValue(group);
  return value ? `${group.count} × ${value}` : "";
}

function formatTcxGroupValue(group) {
  const value = Math.round(Number(group?.value) || 0);
  if (!value) return "";
  if (group.basis === "distance") return `${value} м`;
  if (value < 60) return `${value} с`;
  if (value % 60 === 0) return `${value / 60} мин`;
  return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, "0")} мин`;
}

function medianTcx(values) {
  const ordered = values.filter((value) => value !== null && value !== undefined).sort((a, b) => a - b);
  if (!ordered.length) return 0;
  const middle = Math.floor(ordered.length / 2);
  return ordered.length % 2 ? ordered[middle] : (ordered[middle - 1] + ordered[middle]) / 2;
}
function analyzeCsvSamples(lines, delimiter) {
  if (lines.length < 10) return null;

  const headers = splitCsvLine(lines[0], delimiter).map(normalizeHeader);
  const points = lines
    .slice(1)
    .map((line) => {
      const values = splitCsvLine(line, delimiter);
      const row = Object.fromEntries(headers.map((header, index) => [header, values[index]]));
      return {
        seconds: secondsFromAny(pick(row, ["time", "время"])),
        speed: numberOrNull(pick(row, ["speed", "speed (km/h)", "скорость"])),
        hr: numberOrNull(pick(row, ["hr", "hr (bpm)", "heart rate", "пульс"])),
      };
    })
    .filter((point) => Number.isFinite(point.seconds) && ((point.speed && point.speed > 0) || point.hr));

  if (points.length < 30) return null;

  const buckets = buildSampleBuckets(points, 30);
  const speedBuckets = buckets.filter((bucket) => bucket.speed > 3);
  const speeds = speedBuckets.map((bucket) => bucket.speed);
  const hrs = buckets.map((bucket) => bucket.hr).filter(Boolean);
  if (speeds.length < 6) return null;

  const avgSpeed = average(speeds);
  const maxSpeed = Math.max(...speeds);
  const p20 = percentile(speeds, 0.2);
  const p50 = percentile(speeds, 0.5);
  const p85 = percentile(speeds, 0.85);
  const highThreshold = Math.max(p85, avgSpeed * 1.12);
  const lowThreshold = Math.max(5, p50 * 0.92);
  const fastSegments = countSegments(speedBuckets, (bucket) => bucket.speed >= highThreshold, 2);
  const recoverySegments = countSegments(speedBuckets, (bucket) => bucket.speed <= lowThreshold, 2);
  const hrRange = hrs.length ? Math.max(...hrs) - Math.min(...hrs) : 0;
  const speedRange = p85 - p20;
  const speedSurgeRatio = avgSpeed ? maxSpeed / avgSpeed : 0;
  const segmentedLoad = estimateSegmentedTrimpFromHr(
    buckets
      .filter((bucket) => bucket.hr > 0)
      .map((bucket) => ({ durationMin: 30 / 60, avgHr: bucket.hr }))
  );
  const hasIntervalPattern =
    fastSegments >= 3 &&
    recoverySegments >= 2 &&
    speedRange >= 2 &&
    (speedSurgeRatio >= 1.18 || hrRange >= 18);

  return {
    hasIntervalPattern,
    fastSegments,
    recoverySegments,
    avgSpeed: round(avgSpeed, 2),
    maxSpeed: round(maxSpeed, 2),
    speedRange: round(speedRange, 2),
    speedSurgeRatio: round(speedSurgeRatio, 2),
    hrRange: Math.round(hrRange),
    segmentedLoad: segmentedLoad ? Math.round(segmentedLoad) : null,
  };
}

function buildSampleBuckets(points, bucketSeconds) {
  const buckets = new Map();
  for (const point of points) {
    const key = Math.floor(point.seconds / bucketSeconds);
    if (!buckets.has(key)) buckets.set(key, { speeds: [], hrs: [] });
    buckets.get(key).speeds.push(point.speed);
    if (point.hr) buckets.get(key).hrs.push(point.hr);
  }

  return [...buckets.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, bucket]) => ({
      speed: bucket.speeds.length ? average(bucket.speeds) : null,
      hr: bucket.hrs.length ? average(bucket.hrs) : null,
    }))
    .filter((bucket) => bucket.speed || bucket.hr);
}

function countSegments(items, predicate, minLength) {
  let count = 0;
  let current = 0;
  for (const item of items) {
    if (predicate(item)) {
      current += 1;
    } else {
      if (current >= minLength) count += 1;
      current = 0;
    }
  }
  if (current >= minLength) count += 1;
  return count;
}

function dateFromAny(value) {
  if (value instanceof Date) return value;

  const text = String(value || "").trim();
  if (!text) return null;

  const hasTimezone = /(?:z|[+-]\d{2}:?\d{2})$/i.test(text);
  if (hasTimezone) {
    const timezoneDate = new Date(text);
    if (!Number.isNaN(timezoneDate.getTime())) return timezoneDate;
  }

  const isoMatch = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (isoMatch) {
    const [, year, month, day, hour = "0", minute = "0", second = "0"] = isoMatch;
    return new Date(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second));
  }

  const directDate = new Date(text);
  if (!Number.isNaN(directDate.getTime())) return directDate;

  const match = text.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (!match) return null;

  const [, day, month, rawYear, hour = "0", minute = "0", second = "0"] = match;
  const year = rawYear.length === 2 ? Number(`20${rawYear}`) : Number(rawYear);
  return new Date(year, Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second));
}

function minutesFromAny(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") return value > 10000 ? Math.round(value / 60) : value;
  const text = String(value);
  if (text.includes(":")) {
    const parts = text.split(":").map(Number);
    if (parts.length === 3) return parts[0] * 60 + parts[1] + Math.round(parts[2] / 60);
    if (parts.length === 2) return parts[0] * 60 + parts[1];
  }
  const number = numericFromText(text);
  if (!Number.isFinite(number)) return null;
  return number > 10000 ? Math.round(number / 60) : number;
}

function paceFromAny(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") return value > 0 ? round(value, 2) : null;
  const text = String(value).trim().toLowerCase();
  if (!text) return null;

  if (text.includes(":")) {
    const parts = text.split(":").map((part) => Number(part.replace(",", ".")));
    if (parts.length === 2 && parts.every(Number.isFinite)) {
      return round(parts[0] + parts[1] / 60, 2);
    }
    if (parts.length === 3 && parts.every(Number.isFinite)) {
      return round(parts[0] * 60 + parts[1] + parts[2] / 60, 2);
    }
  }

  const number = numericFromText(text);
  return Number.isFinite(number) && number > 0 ? round(number, 2) : null;
}

function paceFromSpeed(speed) {
  const value = numberOrNull(speed);
  if (!value) return null;
  const kmh = value <= 7 ? value * 3.6 : value;
  return kmh > 0 ? round(60 / kmh, 2) : null;
}

function paceFromDistanceDuration(distanceKm, durationMin) {
  const distance = numberOrNull(distanceKm);
  const duration = numberOrNull(durationMin);
  if (!distance || !duration) return null;
  return round(duration / distance, 2);
}

function kmFromAny(value) {
  const number = numberOrNull(value);
  if (!number) return null;
  return number > 1000 ? round(number / 1000, 2) : number;
}

function textOf(root, selector) {
  const node = firstDescendant(root, selector);
  return node ? node.textContent.trim() : "";
}

function firstDescendant(root, localName) {
  return [...root.getElementsByTagName("*")].find((node) => node.localName === localName) || null;
}

function descendants(root, localName) {
  return [...root.getElementsByTagName("*")].filter((node) => node.localName === localName);
}

function sumNodes(nodes, selector) {
  return nodes.map((node) => Number(textOf(node, selector))).filter(Boolean).reduce((sum, value) => sum + value, 0);
}

function average(values) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}

function maxBy(items, key) {
  return items.reduce((best, item) => (!best || Number(item[key]) > Number(best[key]) ? item : best), null);
}

function numberOrNull(value) {
  if (value === null || value === undefined || value === "") return null;
  const number = numericFromText(value);
  return Number.isFinite(number) ? number : null;
}

function numericFromText(value) {
  const match = String(value).replace(",", ".").match(/-?\d+(?:\.\d+)?/);
  return match ? Number(match[0]) : NaN;
}

function secondsFromAny(value) {
  if (value === null || value === undefined || value === "") return NaN;
  if (typeof value === "number") return value;
  const parts = String(value).trim().split(":").map(Number);
  if (parts.length === 3 && parts.every(Number.isFinite)) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2 && parts.every(Number.isFinite)) return parts[0] * 60 + parts[1];
  return numberOrNull(value);
}

function percentile(values, ratio) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * ratio)));
  return sorted[index];
}

function loadJson(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) || fallback;
  } catch {
    return fallback;
  }
}

function saveJson(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

function formatDate(date) {
  return new Date(date).toLocaleDateString("ru-RU", { day: "2-digit", month: "short", year: "numeric" });
}

function formatDistance(distanceKm) {
  return distanceKm ? `${round(distanceKm, 2)} км` : "без дистанции";
}

function trustedPace(workout) {
  return workout.paceSource ? workout.paceMinPerKm : null;
}

function formatTrustedPace(workout) {
  return formatPace(trustedPace(workout));
}

function formatPace(paceMinPerKm) {
  if (!paceMinPerKm) return "темп неизвестен";
  const minutes = Math.floor(paceMinPerKm);
  const seconds = Math.round((paceMinPerKm - minutes) * 60);
  return `${minutes}:${String(seconds).padStart(2, "0")} мин/км`;
}

function getWorkoutType(workout) {
  return getWorkoutClassification(workout).type;
}

function validWorkoutType(type) {
  return WORKOUT_TYPE_OPTIONS.some(([value]) => value !== "auto" && value === type);
}

function workoutClassificationResult(type, confidence, source, reasons, limitations = []) {
  return {
    type, confidence, source, reasons, limitations,
    needsReview: confidence === "low",
    canRejectOtherTypes: ["manual", "high"].includes(confidence),
  };
}

function getWorkoutClassification(workout) {
  if (validWorkoutType(workout?.workoutTypeOverride)) {
    return workoutClassificationResult(workout.workoutTypeOverride, "manual", "manual",
      ["Тип выбран учеником вручную; автоматическое предположение не используется."],
      ["Ручная отметка подтверждает выбор типа, но не оценивает качество выполнения."]);
  }
  return getAutomaticWorkoutClassification(workout);
}

function classifyWorkout(workout) {
  return getAutomaticWorkoutClassification(workout).type;
}

function getAutomaticWorkoutClassification(workout = {}, profile = state.profile) {
  const notes = String(workout.notes || "").toLowerCase();
  const sport = String(workout.sport || "").toLowerCase();
  const duration = Number(workout.durationMin) || 0;
  const distance = Number(workout.distanceKm) || 0;
  const avgHr = Number(workout.avgHr) || 0;
  const rpe = Number(workout.rpe) || 0;
  const load = Number(workout.load) || 0;
  const intervalSignals = workout.intervalSignals || null;
  const lapSignals = workout.lapSignals || null;
  const structure = workout.workoutStructure || null;
  const maxHr = profile.maxHr || numberOrNull(workout.hrMax) || 185;
  const hrRatio = avgHr ? avgHr / maxHr : 0;
  const targetDistance = profile.targetDistance || "10k";
  const longMin = targetDistance === "42k" ? 100 : targetDistance === "21k" ? 85 : targetDistance === "10k" ? 70 : targetDistance === "5k" ? 60 : targetDistance === "3k" ? 55 : 45;
  const longKm = targetDistance === "42k" ? 24 : targetDistance === "21k" ? 18 : targetDistance === "10k" ? 14 : targetDistance === "5k" ? 11 : targetDistance === "3k" ? 9 : 7;
  const isLongByDuration = duration >= longMin;
  const isLongByDistance = targetDistance !== "42k" && duration >= longMin * 0.95 && distance >= longKm * 1.1;
  const result = workoutClassificationResult;
  const textLimit = "Заметка может описывать задание, отрицание или отдельную часть занятия; она не подтверждает структуру факта.";
  const noteGroups = [
    ["interval", ["интервал", "interval", "повтор", "repeat", "vo2", "400", "800", "1000", "фартлек", "fartlek"]],
    ["tempo", ["темпо", "tempo", "порог", "threshold", "марафонск", "полумарафонск"]],
    ["long", ["длитель", "long run", "longrun", "long"]],
    ["recovery", ["восстанов", "recovery", "easy", "легко", "отдых"]],
  ];
  for (const [type, patterns] of noteGroups) {
    if (matchesAny(notes, patterns)) {
      const conflict = (lapSignals?.hasIntervalLaps && type !== "interval") || (lapSignals?.hasTempoLaps && type !== "tempo");
      return result(type, "low", "notes", ["Тип предположен по словам или обозначениям в описании тренировки."],
        [textLimit, ...(conflict ? ["Описание и признаки ручных кругов указывают на разные типы."] : [])]);
    }
  }
  if (!sport.includes("run") && !sport.includes("бег")) {
    const known = !["", "other", "polar", "unknown"].includes(sport.trim());
    return result("cross", known ? "high" : "low", "sport",
      [known ? `В источнике указан небеговой вид спорта: ${workout.sport}.` : "В источнике не указан определённый вид спорта."],
      known ? [] : ["Недостаточно данных даже для уверенного разделения бега и кросс-тренинга."]);
  }
  if (lapSignals?.hasIntervalLaps) {
    const repeated = (structure?.workGroups || []).reduce((sum, group) => sum + (Number(group.count) || 0), 0);
    const strong = lapSignals.manualCount >= 6 && lapSignals.manualRatio >= 0.5 && lapSignals.speedRange >= 1.2 &&
      structure?.kind === "intervals" && repeated >= 3 && structure.recoveryGroups?.length;
    return result("interval", strong ? "high" : "medium", "manual-laps",
      ["В ручных кругах обнаружено чередование быстрых отрезков и восстановления.",
        ...(structure?.kind === "intervals" && structure.display ? [structure.display] : []),
        `Ручных кругов: ${lapSignals.manualCount || "не указано"}; разброс скорости: ${Number(lapSignals.speedRange || 0).toFixed(1)} км/ч.`],
      ["Круги подтверждают интервальный формат, но сами по себе не определяют усилие 5 км, 10 км или VO2max."]);
  }
  if (lapSignals?.hasTempoLaps) {
    const sustained = ["tempo-blocks", "tempo-continuous"].includes(structure?.kind) && Number(structure.totalWorkMin) >= 10;
    return result("tempo", sustained ? "medium" : "low", "manual-laps",
      [sustained ? `В ручных кругах выделена продолжительная работа: около ${Math.round(structure.totalWorkMin)} мин.` : "Найдены длинные ручные круги, но продолжительная рабочая часть не подтверждена."],
      ["Длинные круги могут быть разминкой или заминкой; пороговое усилие нельзя установить только по их длине."]);
  }
  if (!lapSignals?.hasAutoDistanceOnly && hasStrongSampleIntervalPattern(intervalSignals, duration, longMin)) {
    return result("interval", "medium", "samples",
      [`По временным данным найдено быстрых участков: ${intervalSignals.fastSegments}; участков восстановления: ${intervalSignals.recoverySegments}.`],
      ["Колебания скорости и пульса могут зависеть от рельефа и остановок; ручные круги не подтверждают эти повторения."]);
  }
  if (rpe >= 8 && duration < longMin) {
    return result("interval", "low", "rpe", [`Субъективная тяжесть RPE ${rpe}/10 при длительности ${duration} мин.`],
      ["Высокий RPE отражает тяжесть, но не доказывает чередование работы и восстановления."]);
  }
  if (isLongByDuration || isLongByDistance) {
    return result("long", "medium", "duration",
      [isLongByDuration ? `Длительность ${duration} мин достигла порога ${longMin} мин для цели ${targetDistance}.` : `Дистанция ${distance} км и длительность ${duration} мин достигли ориентиров длительного бега для цели ${targetDistance}.`],
      ["Это оценка по объёму: длительная запись может включать и другие виды работы."]);
  }
  if (rpe >= 7 || hrRatio >= 0.83 || (duration > 0 && load >= duration * 2.2)) {
    const evidence = [];
    if (rpe >= 7) evidence.push(`Субъективная тяжесть RPE ${rpe}/10.`);
    if (hrRatio >= 0.83) evidence.push(`Средний пульс ${avgHr} уд/мин составляет ${Math.round(hrRatio * 100)}% от максимального ${maxHr}.`);
    if (duration > 0 && load >= duration * 2.2) evidence.push(`Нагрузка ${load} TRIMP при длительности ${duration} мин.`);
    return result("tempo", "low", "summary", evidence,
      ["Средний пульс, TRIMP и RPE не показывают, была ли работа непрерывной или интервальной."]);
  }
  if (duration <= 40 && hrRatio && hrRatio < 0.72) {
    return result("recovery", "medium", "summary",
      [`Короткий бег (${duration} мин), средний пульс ${avgHr} ниже 72% от максимального ${maxHr}.`],
      ["Средние показатели не описывают отдельные ускорения внутри тренировки."]);
  }
  const sufficient = duration > 0 && (avgHr > 0 || (rpe > 0 && rpe <= 3));
  return result("easy", sufficient ? "medium" : "low", "summary",
    ["Выбран кросс: в доступных данных не обнаружено более специфических признаков работы.",
      ...(lapSignals?.hasAutoDistanceOnly ? ["В файле только автоматические круги по дистанции."] : [])],
    ["Отсутствие признаков интервалов не доказывает, что их не было.",
      ...(!sufficient ? ["Для уточнения не хватает длительности, пульса, ощущений или структуры кругов."] : [])]);
}

function renderWorkoutClassification(workout) {
  const classification = getWorkoutClassification(workout);
  const labels = { manual: "Тип задан вручную", high: "Высокая уверенность", medium: "Средняя уверенность", low: "Тип требует уточнения · низкая уверенность" };
  return `<details class="workout-classification confidence-${classification.confidence}">
    <summary>${labels[classification.confidence]}</summary>
    <ul>${[...classification.reasons, ...classification.limitations].map((reason) => `<li>${escapeHtml(reason)}</li>`).join("")}</ul>
  </details>`;
}

function hasStrongSampleIntervalPattern(intervalSignals, duration, longMin) {
  if (!intervalSignals?.hasIntervalPattern) return false;
  if (duration > Math.max(longMin, 100)) return false;
  if (intervalSignals.fastSegments < 4 || intervalSignals.recoverySegments < 3) return false;
  if (intervalSignals.speedRange < 2.8) return false;
  return intervalSignals.speedSurgeRatio >= 1.18 || intervalSignals.hrRange >= 25;
}

function matchesAny(text, patterns) {
  return patterns.some((pattern) => text.includes(pattern));
}

function workoutTypeLabel(workout) {
  const labels = {
    interval: "интервалы",
    tempo: "темпо",
    long: "длительная",
    recovery: "восстановление",
    easy: "кросс",
    cross: "кросс-тренинг",
  };
  const classification = getWorkoutClassification(workout);
  const label = labels[classification.type] || "тренировка";
  return classification.needsReview ? `предположительно ${label}` : label;
}

function isPlanDayCompleted(day) {
  return planCompletionWorkoutsForDay(day).length > 0;
}

function actualWorkoutsForPlanDay(day) {
  const planDate = new Date(day.date);
  if (Number.isNaN(planDate.getTime())) return [];
  return dedupeWorkouts(state.workouts
    .filter((workout) => sameDay(new Date(workout.date), planDate))
  ).sort((a, b) => new Date(a.date) - new Date(b.date));
}

function planCompletionWorkoutsForDay(day) {
  const actual = actualWorkoutsForPlanDay(day);
  const ski = PlanStructure.skiAssignment(day);
  if (ski) return actual.filter(workout => PlanStructure.skiSport(workout.sport) === ski.sport);
  const plannedType = plannedTypeForDay(day);
  if (planExpectsNoRun(day)) return actual;
  if (plannedTypeAllowsOptionalEasyRun(day)) return actual.filter(isRunningWorkout);
  if (plannedType === "rest") return [];
  if (planTypeRequiresRunning(plannedType)) {
    return actual.filter(isRunningWorkout);
  }
  return actual;
}

function planExpectsNoRun(day) {
  return assignmentHasNoRun(`${day.plannedWorkout || ""} ${day.details || ""} ${day.targetDistance || ""}`);
}

function planTypeRequiresRunning(type) {
  return ["interval", "tempo", "long", "easy", "recovery", "race"].includes(type);
}

function formatActualWorkout(workout) {
  const parts = [
    skiSportLabel(PlanStructure.skiSport(workout.sport)) || workoutTypeLabel(workout),
    workout.durationMin ? `${workout.durationMin} мин` : "",
    formatDistance(workout.distanceKm),
    formatTrustedPace(workout),
    workout.avgHr ? `ср. пульс ${workout.avgHr}` : "",
    workout.load ? `TRIMP ${workout.load}` : "",
    formatWorkoutFeedback(workout.feedback),
  ].filter(Boolean);
  return parts.join(" · ");
}

function formatActualWorkoutWithStructure(workout) {
  const summary = formatActualWorkout(workout);
  const structure = workout?.workoutStructure?.display;
  return structure ? `${summary} · структура: ${structure}` : summary;
}

function renderActualWorkoutStructure(workout) {
  const structure = workout?.workoutStructure;
  if (!structure?.display) return "";
  const boundaries = [
    structure.warmupMin ? `разминка около ${structure.warmupMin} мин` : "",
    structure.cooldownMin ? `заминка около ${structure.cooldownMin} мин` : "",
  ].filter(Boolean);
  const source = structure.source === "tcx-manual-laps" ? "по ручным кругам TCX" : "по данным тренировки";
  const confidence = structure.confidenceLabel ? `выделение отрезков: ${structure.confidenceLabel} уверенность` : "";

  return `
    <div class="actual-structure">
      <span>Структура</span>
      <p>${escapeHtml(structure.display)}</p>
      <small>${escapeHtml([boundaries.join(" · "), source, confidence].filter(Boolean).join(" · "))}</small>
    </div>
  `;
}

function formatWorkoutFeedback(feedback) {
  if (!feedback) return "";
  const label = workoutFeedbackLabel(feedback.effort);
  const notes = String(feedback.notes || "").trim();
  if (label && notes) return `ощущения: ${label}; ${notes}`;
  if (label) return `ощущения: ${label}`;
  if (notes) return `ощущения: ${notes}`;
  return "";
}

function getPlanDayStatus(day) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const planDate = new Date(day.date);
  planDate.setHours(0, 0, 0, 0);

  if (isPlanDayCompleted(day)) return { className: "completed", label: "выполнено" };
  if (sameDay(planDate, today)) return { className: "today", label: "сегодня" };
  if (planDate > today) return { className: "upcoming", label: "предстоит" };
  return { className: "past", label: "без записи" };
}

function formatCount(count) {
  const tail = count % 10;
  if (count % 100 >= 11 && count % 100 <= 14) return `${count} тренировок`;
  if (tail === 1) return `${count} тренировка`;
  if (tail >= 2 && tail <= 4) return `${count} тренировки`;
  return `${count} тренировок`;
}

function lastDays(count) {
  return Array.from({ length: count }, (_, index) => addDays(new Date(), index - count + 1));
}

function startOfTrainingWeek(date) {
  const start = new Date(date);
  start.setHours(12, 0, 0, 0);
  const day = start.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  start.setDate(start.getDate() + diff);
  return start;
}

function startOfDay(date) {
  const start = new Date(date);
  start.setHours(0, 0, 0, 0);
  return start;
}

function weekRange(weekStart) {
  const start = startOfDay(weekStart);
  const end = new Date(start);
  end.setDate(end.getDate() + 7);
  return { start, end };
}

function addDays(date, days) {
  const next = new Date(date);
  next.setHours(12, 0, 0, 0);
  next.setDate(next.getDate() + days);
  return next;
}

function sameDay(a, b) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

function toRad(value) {
  return (value * Math.PI) / 180;
}

function round(value, digits = 0) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function showToast(message) {
  importLog.innerHTML = `<div class="log-line">${escapeHtml(message)}</div>`;
}
