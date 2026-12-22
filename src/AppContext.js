import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import builtInQuestions from './data/questions.json';
import { backend } from './backend';
import { storage } from './storage';
import { THEMES, ThemeContext } from './theme';
import { translate } from './i18n';
import { checkPassword, cleanNamePart, isEmail, isNamePart, leaderboardFrom, maskEmail, publicName, shuffle } from './utils';
import { APP_VERSION, LOCK_MINUTES, MAX_ATTEMPTS, PW_LINK_MINUTES, normalizeCategory } from './config';

const AppContext = createContext(null);
export const useApp = () => useContext(AppContext);

const DEFAULT_PREFS = { hideName: true, theme: 'day' };

// Old data may use a category that was merged into another one (e.g. "nature" → "science")
const fixQuestion = (q) => ({ ...q, category: normalizeCategory(q.category) });
const fixGame = (g) => ({ ...g, category: normalizeCategory(g.category), answers: g.answers.map((a) => ({ ...a, category: normalizeCategory(a.category) })) });
const DAY = 24 * 60 * 60 * 1000;

// Firebase error codes → keys in i18n.js
const DAY_MS = 24 * 60 * 60000;

const ERRORS = {
  'auth/email-already-in-use': 'err.exists',
  'auth/invalid-email': 'err.email',
  'auth/weak-password': 'err.pwRules',
  'auth/invalid-credential': 'err.badLogin',
  'auth/wrong-password': 'err.badLogin',
  'auth/user-not-found': 'err.badLogin',
  'auth/too-many-requests': 'err.tooMany',
  'auth/network-request-failed': 'err.network',
  'auth/requires-recent-login': 'err.reauth',
  'auth/admin-restricted-operation': 'err.guestOff',
  'auth/operation-not-allowed': 'err.guestOff',
  'permission-denied': 'err.permission',
  unavailable: 'err.network',
  'duel/not-found': 'duel.errNotFound',
  'duel/full': 'duel.errFull',
  'duel/started': 'duel.errStarted',
  'duel/own-room': 'duel.errOwn',
  'duel/try-again': 'err.generic',
  'pw/link-used': 'pw.errUsed',
  'pw/link-expired': 'pw.errExpired',
  'pw/recent': 'pw.errRecent',
  'auth/invalid-action-code': 'pw.errUsed',
  'auth/expired-action-code': 'pw.errExpired',
  'link/no-account': 'link.noAccount',
};

export function AppProvider({ children }) {
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState(null);
  const [games, setGames] = useState([]);
  const [community, setCommunity] = useState([]);
  const [route, setRoute] = useState({ screen: 'Home', params: {}, n: 0 });
  const [lang, setLangState] = useState('tr');
  const pendingProfile = useRef(null); // filled in by sign-up / guest before Firebase signs the user in
  const resetCodeUsed = useRef(false); // the reset code was spent (temporary password set, user signed in)
  const [showWhatsNew, setShowWhatsNew] = useState(false);
  // 'recent' | 'rules' | null: the password was reset on Firebase's page to one the app doesn't allow
  const [mustChangePw, setMustChangePw] = useState(null);
  // Set when the web version was opened from an emailed password-change link
  const [pwLink, setPwLink] = useState(() => {
    if (!backend.isConfigured || typeof window === 'undefined' || !window.location?.href) return null;
    try {
      return backend.readResetLink(window.location.href);
    } catch {
      return null;
    }
  });

  const t = useCallback((key, vars) => translate(lang, key, vars), [lang]);
  const errorText = useCallback((e) => t(ERRORS[e?.code] || 'err.generic'), [t]);
  const navigate = useCallback((screen, params = {}) => setRoute({ screen, params, n: Date.now() }), []);

  useEffect(() => {
    storage.lang().then((l) => setLangState(l === 'en' ? 'en' : 'tr'));
    if (!backend.isConfigured) {
      setLoading(false);
      return undefined;
    }
    return backend.onAuth(async (authUser) => {
      if (!authUser) {
        setUser(null);
        setMustChangePw(null);
        setGames([]);
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        let profile = await backend.getProfile(authUser.uid);
        if (!profile) {
          profile = pendingProfile.current || newProfile(authUser.email ? authUser.email.split('@')[0] : 'Player', authUser);
          pendingProfile.current = null;
          await backend.createProfile(authUser.uid, profile);
        }
        const [g, q] = await Promise.all([backend.listGames(authUser.uid), backend.listApprovedQuestions()]);
        setGames(g.map(fixGame));
        // Leaderboard entry rebuilt from the whole history (also for players who played before it existed)
        if (!authUser.isAnonymous && g.length) {
          const shown = publicName(profile.fullName, { ...DEFAULT_PREFS, ...(profile.prefs || {}) }.hideName);
          backend.setLeaderboard(authUser.uid, leaderboardFrom(g.map(fixGame), shown)).catch((e) => console.warn('Leaderboard not saved', e?.code || e));
        }
        setCommunity(q.map(fixQuestion));
        if (!authUser.isAnonymous) backend.mustChangePassword(authUser.uid).then((r) => r && setMustChangePw(r));
        setUser({ ...profile, uid: authUser.uid, isAnonymous: authUser.isAnonymous });
        setRoute({ screen: 'Home', params: {}, n: Date.now() });
        // "Yenilikler" pops up once after each new version
        storage.seenVersion().then((v) => setShowWhatsNew(v !== APP_VERSION));
      } catch (e) {
        console.warn('Loading profile failed', e);
        setUser(null);
      }
      setLoading(false);
    });
  }, []);

  function newProfile(fullName, authUser, names = {}) {
    return {
      fullName,
      firstName: names.first || null,
      lastName: names.last || null,
      email: authUser?.email || null,
      provider: authUser?.isAnonymous ? 'guest' : 'email',
      role: 'user',
      createdAt: Date.now(),
      prefs: DEFAULT_PREFS,
      holidays: [],
    };
  }

  async function setLang(l) {
    setLangState(l);
    await storage.saveLang(l);
  }

  // ---------- Accounts ----------
  // Week-11 feedback: first name and surname are kept in separate fields
  async function signUp({ first, last, email, password, consent }) {
    const e = email.trim().toLowerCase();
    if (!cleanNamePart(first)) return t('err.firstName');
    if (!cleanNamePart(last)) return t('err.lastName');
    if (!isNamePart(first) || !isNamePart(last)) return t('err.nameChars');
    const names = { first: cleanNamePart(first), last: cleanNamePart(last) };
    const fullName = `${names.first} ${names.last}`;
    if (!isEmail(e)) return t('err.email');
    if (!checkPassword(password).valid) return t('err.pwRules');
    if (!consent) return t('err.consent');
    pendingProfile.current = { ...newProfile(fullName, { email: e }, names), consentAt: Date.now() };
    try {
      await backend.signUp({ email: e, password });
      return null;
    } catch (err) {
      pendingProfile.current = null;
      return errorText(err);
    }
  }

  // Wrong passwords pause only THIS device (stored on the device, not on the account), so someone
  // who knows your email can't lock you out of your own account (week-11 feedback).
  // When it is paused, the real owner can still get in with an emailed sign-in link.
  async function logIn({ email, password }) {
    const e = email.trim().toLowerCase();
    const attempts = await storage.attempts();
    const a = attempts[e] || { count: 0, level: 0, lockedUntil: 0 };
    const locked = a.lockedUntil > Date.now();
    // A reset email was asked for from this paused device: the new password may be tried a few
    // times (3) so the owner isn't kept waiting after resetting; a guesser still gets only 3 tries.
    const resetTry = locked && a.resetAt && Date.now() - a.resetAt < DAY_MS && (a.resetTries || 0) < 3;
    if (locked && !resetTry) return { error: t('err.locked', { n: Math.ceil((a.lockedUntil - Date.now()) / 60000) }), offerLink: true };
    if (resetTry) {
      a.resetTries = (a.resetTries || 0) + 1;
      attempts[e] = a;
      await storage.saveAttempts(attempts);
    }
    try {
      const res = await backend.logIn({ email: e, password });
      if (res?.mustChange) setMustChangePw(res.reason || 'recent');
      delete attempts[e];
      await storage.saveAttempts(attempts);
      return null;
    } catch (err) {
      if (err?.code === 'auth/too-many-requests') return { error: t('err.tooMany'), offerLink: true };
      if (ERRORS[err?.code] !== 'err.badLogin') return { error: errorText(err) };
      if (resetTry) return { error: t('err.locked', { n: Math.ceil((a.lockedUntil - Date.now()) / 60000) }), offerLink: true };
      a.count += 1;
      let res = { error: t('err.wrongPw', { n: MAX_ATTEMPTS - a.count }), offerLink: a.count >= 2 };
      if (a.count >= MAX_ATTEMPTS) {
        const min = LOCK_MINUTES[Math.min(a.level, LOCK_MINUTES.length - 1)];
        a.lockedUntil = Date.now() + min * 60000;
        a.level += 1;
        a.count = 0;
        res = { error: t('err.lockedNow', { n: min }), offerLink: true };
      }
      attempts[e] = a;
      await storage.saveAttempts(attempts);
      return res;
    }
  }

  // Password reset email ("Şifremi unuttum", or the button on a paused device)
  async function sendPasswordReset(email) {
    const e = email.trim().toLowerCase();
    if (!isEmail(e)) return { error: t('err.email') };
    try {
      await backend.sendPasswordReset(e);
      // Remember it on this device, so a paused device lets the new password in (see logIn)
      const attempts = await storage.attempts();
      if (attempts[e]) {
        // The 3 tries are per day: asking for more emails doesn't give more tries
        const fresh = attempts[e].resetAt && Date.now() - attempts[e].resetAt < DAY_MS;
        attempts[e] = { ...attempts[e], resetAt: fresh ? attempts[e].resetAt : Date.now(), resetTries: fresh ? attempts[e].resetTries || 0 : 0 };
        await storage.saveAttempts(attempts);
      }
      return { text: t('link.sent', { e: maskEmail(e), m: PW_LINK_MINUTES }) };
    } catch (err) {
      return { error: errorText(err) };
    }
  }

  async function guestLogIn() {
    const name = `${t('guestName')} ${Math.floor(100 + Math.random() * 900)}`;
    pendingProfile.current = { ...newProfile(name, { isAnonymous: true }), consentAt: Date.now() };
    try {
      await backend.guest();
      return null;
    } catch (err) {
      pendingProfile.current = null;
      return errorText(err);
    }
  }

  async function logOut() {
    await backend.logOut();
    navigate('Home');
  }

  // Password change from Profile: check the current password, then email a 60-minute reset link
  async function requestPasswordChange(current) {
    if (!current) return { error: t('err.currentPw') };
    try {
      const res = await backend.requestPasswordChange(current);
      return { ...res, minutes: PW_LINK_MINUTES };
    } catch (err) {
      return { error: ERRORS[err?.code] === 'err.badLogin' ? t('err.currentPw') : errorText(err) };
    }
  }

  // Reset page (web): is the emailed code still valid? Returns { email } or { error }
  async function checkResetLink() {
    try {
      return { email: await backend.checkResetCode(pwLink.oobCode) };
    } catch (err) {
      return { error: errorText(err) };
    }
  }

  // Reset page: the new password must follow the rules and not be one of the last 5
  async function finishPasswordChange(email, next, again) {
    if (!checkPassword(next).valid) return t('err.newPwRules');
    if (next !== again) return t('pw.errMatch');
    try {
      await backend.finishReset(pwLink.oobCode, email, next, resetCodeUsed.current);
      resetCodeUsed.current = true;
      // The owner proved they read this inbox: the wrong-password pause on this device ends
      const attempts = await storage.attempts();
      delete attempts[email.toLowerCase()];
      await storage.saveAttempts(attempts);
      return null;
    } catch (err) {
      if (err?.code === 'pw/recent') resetCodeUsed.current = true; // signed in with the temporary password
      return errorText(err);
    }
  }

  // After a reset on Firebase's page: the new password broke a rule, so a new one is chosen here
  async function setForcedPassword(next, again) {
    if (!checkPassword(next).valid) return t('err.newPwRules');
    if (next !== again) return t('pw.errMatch');
    try {
      await backend.setNewPassword(next);
      return null;
    } catch (err) {
      // An old session can't change the password: sign in again, the check runs again then
      if (err?.code === 'auth/requires-recent-login') {
        await backend.logOut();
        return t('pw.signInAgain');
      }
      return errorText(err);
    }
  }

  function closeForcedPassword() {
    setMustChangePw(null);
    navigate('Home');
  }

  // Leave the link page: clean the address bar so a refresh doesn't reopen it
  function closePasswordLink() {
    try {
      window.history.replaceState(null, '', '/');
    } catch {}
    setPwLink(null);
    navigate('Home');
  }

  // Privacy (KVKK): optional anonymous reason, then delete everything
  async function deleteAccount({ password, reason, comment }) {
    try {
      if (reason || comment) {
        await backend.sendFeedback({ type: 'account-deleted', reason: reason || null, comment: (comment || '').slice(0, 1000), lang, createdAt: Date.now() });
      }
      await backend.deleteAccount(user.uid, password);
      setUser(null);
      setGames([]);
      return null;
    } catch (err) {
      return ERRORS[err?.code] === 'err.badLogin' ? t('err.currentPw') : errorText(err);
    }
  }

  // ---------- Profile ----------
  async function patchProfile(patch) {
    setUser((u) => ({ ...u, ...patch }));
    try {
      await backend.updateProfile(user.uid, patch);
    } catch (e) {
      console.warn('Saving profile failed', e);
    }
  }

  async function updateName(first, last) {
    if (!cleanNamePart(first)) return t('err.firstName');
    if (!cleanNamePart(last)) return t('err.lastName');
    if (!isNamePart(first) || !isNamePart(last)) return t('err.nameChars');
    const f = cleanNamePart(first);
    const l = cleanNamePart(last);
    await patchProfile({ firstName: f, lastName: l, fullName: `${f} ${l}` });
    backend.setLeaderboardName(user.uid, publicName(`${f} ${l}`, prefs.hideName)).catch(() => {});
    return null;
  }

  // Profile photo: a small JPEG (data URL) on the profile, or null for the automatic avatar
  const setPhoto = (photo) => patchProfile({ photo: photo || null });

  function closeWhatsNew() {
    setShowWhatsNew(false);
    storage.saveSeenVersion(APP_VERSION);
  }

  const prefs = { ...DEFAULT_PREFS, ...(user?.prefs || {}) };
  const updatePrefs = (change) => {
    // The leaderboard name follows the privacy setting
    if ('hideName' in change && user && !user.isAnonymous) backend.setLeaderboardName(user.uid, publicName(user.fullName, change.hideName)).catch(() => {});
    return patchProfile({ prefs: { ...prefs, ...change } });
  };

  // Holiday mode: pauses the play streak and weekly goal instead of deleting the account
  const holidays = user?.holidays || [];
  const activeHoliday = holidays.find((h) => h.from <= Date.now() && (h.to === null || h.to > Date.now())) || null;

  function startHoliday(days) {
    const now = Date.now();
    return patchProfile({ holidays: [...holidays, { from: now, to: days ? now + days * DAY : null }] });
  }

  function endHoliday() {
    const now = Date.now();
    return patchProfile({ holidays: holidays.map((h) => (h === activeHoliday ? { ...h, to: now } : h)) });
  }

  // ---------- Games ----------
  async function saveGame(game) {
    setGames((g) => [game, ...g]);
    try {
      await backend.addGame(user.uid, game);
      if (!user.isAnonymous) await backend.addToLeaderboard(user.uid, game, publicName(user.fullName, prefs.hideName));
    } catch (e) {
      console.warn('Saving game failed', e);
    }
  }

  // Leaderboard: top 20 overall or in one category
  async function loadLeaderboard(category) {
    try {
      return { rows: await backend.listLeaderboard(category) };
    } catch (err) {
      return { rows: [], error: errorText(err) };
    }
  }

  // ---------- Questions ----------
  const questions = useMemo(() => [...builtInQuestions, ...community], [community]);
  const questionMap = useMemo(() => Object.fromEntries(questions.map((q) => [q.id, q])), [questions]);

  async function refreshCommunity() {
    try {
      setCommunity((await backend.listApprovedQuestions()).map(fixQuestion));
    } catch (e) {
      console.warn(e);
    }
  }

  async function submitQuestion(q) {
    try {
      await backend.submitQuestion({ ...q, status: 'pending', submittedBy: user.uid, submittedByName: user.fullName, createdAt: Date.now() });
      return null;
    } catch (err) {
      return errorText(err);
    }
  }

  const listMySubmissions = () => backend.listMySubmissions(user.uid);
  const listPending = () => backend.listPending();

  async function moderate(id, approve, note) {
    await backend.moderate(id, { status: approve ? 'approved' : 'rejected', reviewedBy: user.uid, reviewedAt: Date.now(), reviewNote: note || null });
    if (approve) await refreshCommunity();
  }

  async function importQuestions(list) {
    const existing = new Set(questions.map((q) => q.id));
    const fresh = list.filter((q) => !existing.has(q.id)).map((q) => ({ ...q, status: 'approved', submittedBy: user.uid, submittedByName: user.fullName, createdAt: Date.now() }));
    await backend.importApproved(fresh);
    await refreshCommunity();
    return { added: fresh.length, skipped: list.length - fresh.length };
  }

  // Questions whose most recent attempt was wrong or timed out
  const toReview = useMemo(() => {
    const last = {};
    [...games].reverse().forEach((g) =>
      g.answers.forEach((a) => {
        last[a.id] = { status: a.chosen === null ? 'timeout' : a.chosen === a.correct ? 'correct' : 'wrong', date: g.date };
      })
    );
    return Object.entries(last)
      .filter(([id, v]) => v.status !== 'correct' && questionMap[id])
      .map(([id, v]) => ({ question: questionMap[id], ...v }));
  }, [games, questionMap]);

  const totalPoints = useMemo(() => games.reduce((s, g) => s + g.score, 0), [games]);

  // ---------- Live duels ----------
  // The photo is shown to opponents only when the player doesn't hide their name
  const sharedPhoto = () => (prefs.hideName ? null : user?.photo || null);

  // Picks the questions for a duel (online room or same device)
  function pickDuelQuestions(category, count) {
    const pool = questions.filter((q) => category === 'mixed' || q.category === category);
    return shuffle(pool).slice(0, count).map(({ id, category: c, difficulty, question, answers, correct, fact }) => ({ id, category: c, difficulty, question, answers, correct, fact }));
  }

  // ---------- Same-device duel (week-11 idea) ----------
  // Player 2 signs in with their own account just for this game; player 1 stays signed in.
  async function playerTwoLogIn(email, password) {
    const e = email.trim().toLowerCase();
    if (!isEmail(e)) return { error: t('err.email') };
    if (e === (user.email || '').toLowerCase()) return { error: t('local.same') };
    const attempts = await storage.attempts();
    const a = attempts[e] || { count: 0, level: 0, lockedUntil: 0 };
    if (a.lockedUntil > Date.now()) return { error: t('err.locked', { n: Math.ceil((a.lockedUntil - Date.now()) / 60000) }) };
    try {
      const p2 = await backend.playerTwoLogIn(e, password);
      if (p2.uid === user.uid) {
        await backend.playerTwoLogOut();
        return { error: t('local.same') };
      }
      delete attempts[e];
      await storage.saveAttempts(attempts);
      return { player: p2 };
    } catch (err) {
      if (ERRORS[err?.code] !== 'err.badLogin') return { error: errorText(err) };
      a.count += 1;
      let msg = t('err.wrongPw', { n: MAX_ATTEMPTS - a.count });
      if (a.count >= MAX_ATTEMPTS) {
        const min = LOCK_MINUTES[Math.min(a.level, LOCK_MINUTES.length - 1)];
        a.lockedUntil = Date.now() + min * 60000;
        a.level += 1;
        a.count = 0;
        msg = t('err.lockedNow', { n: min });
      }
      attempts[e] = a;
      await storage.saveAttempts(attempts);
      return { error: msg };
    }
  }

  const playerTwoLogOut = () => backend.playerTwoLogOut();

  // Saves the finished game to both accounts (a guest player 2 has nothing to save)
  async function saveLocalDuel(gameP1, p2, gameP2) {
    await saveGame(gameP1);
    if (!p2?.uid) return true;
    try {
      await backend.playerTwoSaveGame(p2.uid, gameP2, publicName(p2.fullName, p2.hideName));
      return true;
    } catch (e) {
      console.warn('Saving player 2 game failed', e);
      return false;
    }
  }
  // Week-12 feedback: the creator sets how many players fit (2–6) and whether the room is public
  async function createDuel({ category, count, timeLimit, maxPlayers = 2, visibility = 'private' }) {
    const picked = pickDuelQuestions(category, count);
    try {
      const code = await backend.createDuel({ hostUid: user.uid, hostName: user.fullName, hostPhoto: sharedPhoto(), category, timeLimit, questions: picked, maxPlayers, visibility });
      return { code };
    } catch (err) {
      return { error: errorText(err) };
    }
  }

  async function joinDuel(code) {
    const c = code.trim().toUpperCase();
    try {
      await backend.joinDuel(c, user.uid, user.fullName, sharedPhoto());
      return { code: c };
    } catch (err) {
      return { error: errorText(err) };
    }
  }

  async function listPublicDuels() {
    try {
      return { rooms: await backend.listPublicDuels() };
    } catch (err) {
      return { rooms: [], error: errorText(err) };
    }
  }

  const value = {
    loading, user, games, prefs, route, navigate, lang, setLang, tx: t, errorText,
    questions, questionMap, community, toReview, totalPoints, holidays, activeHoliday,
    signUp, logIn, guestLogIn, logOut, deleteAccount, sendPasswordReset, updateName, setPhoto,
    showWhatsNew, setShowWhatsNew, closeWhatsNew,
    pickDuelQuestions, playerTwoLogIn, playerTwoLogOut, saveLocalDuel,
    requestPasswordChange, pwLink, checkResetLink, finishPasswordChange, closePasswordLink,
    mustChangePw, setForcedPassword, closeForcedPassword,
    saveGame, updatePrefs, startHoliday, endHoliday,
    submitQuestion, listMySubmissions, listPending, moderate, importQuestions, refreshCommunity,
    createDuel, joinDuel, listPublicDuels, loadLeaderboard, isAdmin: user?.role === 'admin', isConfigured: backend.isConfigured,
  };

  const theme = THEMES[prefs.theme] || THEMES.day;

  return (
    <AppContext.Provider value={value}>
      <ThemeContext.Provider value={user ? theme : THEMES.day}>{children}</ThemeContext.Provider>
    </AppContext.Provider>
  );
}
