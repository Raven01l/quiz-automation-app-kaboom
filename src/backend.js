// All server communication goes through this file (Firebase Auth + Cloud Firestore).
// Screens never call Firebase directly, so the backend can be swapped or mocked in one place.
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { initializeApp, getApps } from 'firebase/app';
import {
  initializeAuth,
  getAuth,
  getReactNativePersistence,
  onAuthStateChanged,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInAnonymously,
  signOut,
  EmailAuthProvider,
  reauthenticateWithCredential,
  updatePassword,
  deleteUser,
  sendPasswordResetEmail,
  verifyPasswordResetCode,
  confirmPasswordReset,
  inMemoryPersistence,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  query,
  where,
  orderBy,
  limit,
  getDocs,
  addDoc,
  onSnapshot,
  runTransaction,
  writeBatch,
} from 'firebase/firestore';
import { firebaseConfig } from './firebaseConfig';
import { hashPassword, isRecent, randomHex, withPassword } from './passwordHistory';
import { WEB_URL } from './config';
import { addToEntry, checkPassword } from './utils';

export const isConfigured = Boolean(firebaseConfig.apiKey && !firebaseConfig.apiKey.includes('PASTE'));

let app = null;
let auth = null;
let db = null;

if (isConfigured) {
  app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
  try {
    // Keep users signed in between app launches on phones
    auth =
      Platform.OS !== 'web' && getReactNativePersistence
        ? initializeAuth(app, { persistence: getReactNativePersistence(AsyncStorage) })
        : getAuth(app);
  } catch {
    auth = getAuth(app);
  }
  db = getFirestore(app);
}

// Second player on the same device (week-11 idea): a separate Firebase app with its own login,
// kept only in memory, so player 1 stays signed in on this device.
let p2 = null;
function playerTwoApp() {
  if (!p2) {
    const app2 = getApps().find((a) => a.name === 'player2') || initializeApp(firebaseConfig, 'player2');
    let auth2;
    try {
      auth2 = initializeAuth(app2, { persistence: inMemoryPersistence });
    } catch {
      auth2 = getAuth(app2);
    }
    p2 = { auth: auth2, db: getFirestore(app2) };
  }
  return p2;
}

// Errors carry a short code that AppContext turns into a translated message
function fail(code) {
  const e = new Error(code);
  e.code = code;
  throw e;
}

// Private per-user data (password history, pending password change); only the owner can read it
const securityRef = (uid) => doc(db, 'users', uid, 'private', 'security');

async function readSecurity(uid) {
  const snap = await getDoc(securityRef(uid));
  return snap.exists() ? snap.data() : null;
}

// Saving the history must never block signing in (e.g. before the new rules are published)
async function rememberPassword(uid, password) {
  try {
    const sec = await readSecurity(uid);
    await setDoc(securityRef(uid), { ...withPassword(password, sec), pwSetAt: await pwStamp(), mustChange: null }, { merge: true });
  } catch (e) {
    console.warn('Password history not saved', e?.code || e);
  }
}

// When Firebase last changed this account's password (ms), from Firebase's public accounts:lookup API.
// null if it can't be read; logIn then falls back to comparing with the newest saved password.
async function passwordUpdatedAt(user) {
  try {
    const token = await user.getIdToken();
    const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${auth.app.options.apiKey}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken: token }),
    });
    const data = await res.json();
    const at = Number(data?.users?.[0]?.passwordUpdatedAt);
    return at > 0 ? at : null;
  } catch {
    return null;
  }
}

// Firebase's own time of the last password change (not the phone's clock, which can be wrong)
async function pwStamp() {
  return (auth.currentUser && (await passwordUpdatedAt(auth.currentUser))) || Date.now();
}

// Adds one finished game to a player's leaderboard entry (read-modify-write in a transaction)
async function addToLeaderboard(database, uid, game, name) {
  if (!game || game.category === 'review') return;
  const ref = doc(database, 'leaderboard', uid);
  await runTransaction(database, async (tx) => {
    const snap = await tx.get(ref);
    const entry = snap.exists() ? snap.data() : { best: 0, total: 0, games: 0, cat: {} };
    tx.set(ref, { ...addToEntry({ ...entry }, game), name });
  });
}

// Players still in the game (not left)
function activePlayers(d) {
  return (d.playerIds || []).filter((p) => !d.players?.[p]?.left);
}

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I to avoid mix-ups

function randomCode(length = 6) {
  let s = '';
  for (let i = 0; i < length; i++) s += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  return s;
}

export const backend = {
  isConfigured,

  // ---------- Accounts ----------
  onAuth(callback) {
    return onAuthStateChanged(auth, (u) => callback(u ? { uid: u.uid, email: u.email, isAnonymous: u.isAnonymous } : null));
  },

  async signUp({ email, password }) {
    const cred = await createUserWithEmailAndPassword(auth, email, password);
    await rememberPassword(cred.user.uid, password);
    return cred.user.uid;
  },

  // Returns { mustChange: true, reason } when the password was reset on Firebase's own page to one of
  // the last 5 passwords ('recent') or to one that breaks the app's rules ('rules'); the app then asks for a new one before anything else (see ForcedPasswordScreen).
  async logIn({ email, password }) {
    const cred = await signInWithEmailAndPassword(auth, email, password);
    const uid = cred.user.uid;
    const sec = await readSecurity(uid).catch(() => null);
    // Accounts made before the password history existed start their history here
    if (!sec?.history?.length) {
      await rememberPassword(uid, password);
      return { mustChange: false };
    }
    const hash = hashPassword(password, sec.salt);
    const updatedAt = await passwordUpdatedAt(cred.user);
    // Was the password changed outside the app (Firebase's reset page) since we last saved it?
    const changedOutside = updatedAt && sec.pwSetAt ? updatedAt > sec.pwSetAt + 2000 : hash !== sec.history[0];
    // Nothing changed since the last check: a pending "choose a new password" still stands
    if (!changedOutside) return sec.mustChange ? { mustChange: true, reason: sec.mustChange } : { mustChange: false };
    const reason = sec.history.includes(hash) ? 'recent' : !checkPassword(password).valid ? 'rules' : null;
    if (reason) {
      await setDoc(securityRef(uid), { mustChange: reason }, { merge: true }).catch(() => {});
      return { mustChange: true, reason };
    }
    await rememberPassword(uid, password);
    return { mustChange: false };
  },

  // After a reopen of the app: is this account still waiting for a new password?
  async mustChangePassword(uid) {
    const sec = await readSecurity(uid).catch(() => null);
    return sec?.mustChange || null; // 'recent' | 'rules' | null
  },

  // Sets a new password for the signed-in user (rules + not one of the last 5)
  async setNewPassword(next) {
    const u = auth.currentUser;
    const sec = await readSecurity(u.uid);
    if (isRecent(next, sec)) fail('pw/recent');
    await updatePassword(u, next);
    await setDoc(securityRef(u.uid), { ...withPassword(next, sec), pwSetAt: await pwStamp(), mustChange: null, pwChange: null }, { merge: true });
  },

  async guest() {
    const cred = await signInAnonymously(auth);
    return cred.user.uid;
  },

  logOut: () => signOut(auth),

  async reauth(password) {
    const u = auth.currentUser;
    if (!u || u.isAnonymous) return;
    await reauthenticateWithCredential(u, EmailAuthProvider.credential(u.email, password));
  },

  // ---------- Password reset (week 8 + week 11 feedback) ----------
  // Firebase's own reset links: one-time codes that expire after 1 hour (3,600 s).
  // The link opens Firebase's reset page; its "Continue" button comes back to Kaboom! (WEB_URL).
  // Firebase's page can't check our "not one of the last 5" rule, so it is checked at the next
  // sign-in (logIn above). If the action URL is ever pointed at our web app in the console,
  // PasswordLinkScreen handles the link inside the app instead; both ways work.

  // From Profile: knowing the password is not enough (someone may have seen it, or the laptop
  // was left open); the change itself happens through the link sent to the owner's inbox.
  async requestPasswordChange(current) {
    const u = auth.currentUser;
    await backend.reauth(current);
    // The current password goes into the history too, so it can't simply be chosen again
    const sec = await readSecurity(u.uid);
    await setDoc(securityRef(u.uid), withPassword(current, sec), { merge: true });
    await sendPasswordResetEmail(auth, u.email, { url: WEB_URL });
    return { email: u.email };
  },

  // "Şifremi unuttum" and the paused-device button. The answer is the same whether or not
  // the address has an account, so nobody can use it to find out who is registered.
  async sendPasswordReset(email) {
    try {
      await sendPasswordResetEmail(auth, email, { url: WEB_URL });
    } catch (e) {
      if (e?.code !== 'auth/user-not-found') throw e;
    }
  },

  // Returns { oobCode } when the page was opened from a reset email
  readResetLink(href) {
    if (!href) return null;
    const url = new URL(href);
    if (url.searchParams.get('mode') !== 'resetPassword') return null;
    const oobCode = url.searchParams.get('oobCode');
    return oobCode ? { oobCode } : null;
  },

  // Checks the code is real, unused and not expired; returns the account's email
  checkResetCode: (oobCode) => verifyPasswordResetCode(auth, oobCode),

  // Sets the new password. The last-5 history can only be read while signed in, so the code is
  // first used with a random temporary password, the user is signed in with it, and only then is
  // the chosen password checked and set. If it is one of the last 5, nothing is set and the user
  // stays here (signed in) to choose another one: the code can't be used twice.
  async finishReset(oobCode, email, next, codeUsed = false) {
    if (!codeUsed) {
      const temp = `${randomHex(12)}Kb9!`;
      await confirmPasswordReset(auth, oobCode, temp);
      await signInWithEmailAndPassword(auth, email, temp);
    }
    const u = auth.currentUser;
    const sec = await readSecurity(u.uid);
    if (isRecent(next, sec)) fail('pw/recent');
    await updatePassword(u, next);
    await setDoc(securityRef(u.uid), { ...withPassword(next, sec), pwSetAt: await pwStamp(), mustChange: null, pwChange: null }, { merge: true });
  },

  // Deletes games, profile and the login itself. Email users must confirm their password first.
  async deleteAccount(uid, password) {
    await backend.reauth(password);
    const games = await getDocs(collection(db, 'users', uid, 'games'));
    const docs = games.docs;
    for (let i = 0; i < docs.length; i += 400) {
      const batch = writeBatch(db);
      docs.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
    await deleteDoc(securityRef(uid)).catch(() => {});
    await deleteDoc(doc(db, 'leaderboard', uid)).catch(() => {});
    await deleteDoc(doc(db, 'users', uid));
    await deleteUser(auth.currentUser);
  },

  // ---------- Second player on the same device ----------
  async playerTwoLogIn(email, password) {
    const { auth: a2, db: d2 } = playerTwoApp();
    const cred = await signInWithEmailAndPassword(a2, email, password);
    const snap = await getDoc(doc(d2, 'users', cred.user.uid));
    if (!snap.exists()) {
      await signOut(a2);
      fail('link/no-account');
    }
    const prof = snap.data();
    return { uid: cred.user.uid, fullName: prof.fullName, photo: prof.photo || null, hideName: prof.prefs?.hideName !== false };
  },
  async playerTwoSaveGame(uid, game, name) {
    const d2 = playerTwoApp().db;
    await setDoc(doc(d2, 'users', uid, 'games', game.id), game);
    await addToLeaderboard(d2, uid, game, name).catch((e) => console.warn('Leaderboard not updated', e?.code || e));
  },
  async playerTwoLogOut() {
    if (p2) await signOut(p2.auth).catch(() => {});
  },

  // ---------- Profile ----------
  async getProfile(uid) {
    const snap = await getDoc(doc(db, 'users', uid));
    return snap.exists() ? snap.data() : null;
  },
  createProfile: (uid, data) => setDoc(doc(db, 'users', uid), data),
  updateProfile: (uid, patch) => updateDoc(doc(db, 'users', uid), patch),

  // ---------- Games ----------
  async listGames(uid) {
    const snap = await getDocs(query(collection(db, 'users', uid, 'games'), orderBy('date', 'desc'), limit(500)));
    return snap.docs.map((d) => d.data());
  },
  addGame: (uid, game) => setDoc(doc(db, 'users', uid, 'games', game.id), game),

  // ---------- Leaderboard (week-12 feedback) ----------
  // leaderboard/{uid}: { name (already masked if the player hides it), best, total, games, cat: { id: best } }.
  // Everyone signed in can read it; each player can only write their own entry.
  setLeaderboard: (uid, entry) => setDoc(doc(db, 'leaderboard', uid), entry),
  addToLeaderboard: (uid, game, name) => addToLeaderboard(db, uid, game, name),
  setLeaderboardName: (uid, name) => updateDoc(doc(db, 'leaderboard', uid), { name }),
  // Top players, by best single game overall or in one category
  async listLeaderboard(category = 'all', size = 20) {
    const field = category === 'all' ? 'best' : `cat.${category}`;
    const snap = await getDocs(query(collection(db, 'leaderboard'), orderBy(field, 'desc'), limit(size)));
    return snap.docs.map((d) => ({ ...d.data(), uid: d.id, score: category === 'all' ? d.data().best : d.data().cat?.[category] || 0 })).filter((r) => r.games > 0);
  },

  // ---------- Questions ----------
  async listApprovedQuestions() {
    const snap = await getDocs(query(collection(db, 'questions'), where('status', '==', 'approved')));
    return snap.docs.map((d) => ({ ...d.data(), id: d.id }));
  },
  async listMySubmissions(uid) {
    const snap = await getDocs(query(collection(db, 'questions'), where('submittedBy', '==', uid)));
    return snap.docs.map((d) => ({ ...d.data(), id: d.id })).sort((a, b) => b.createdAt - a.createdAt);
  },
  async listPending() {
    const snap = await getDocs(query(collection(db, 'questions'), where('status', '==', 'pending')));
    return snap.docs.map((d) => ({ ...d.data(), id: d.id })).sort((a, b) => a.createdAt - b.createdAt);
  },
  async submitQuestion(q) {
    const ref = doc(collection(db, 'questions'));
    await setDoc(ref, { ...q, id: ref.id });
    return ref.id;
  },
  moderate: (id, patch) => updateDoc(doc(db, 'questions', id), patch),
  async importApproved(list) {
    for (let i = 0; i < list.length; i += 400) {
      const batch = writeBatch(db);
      list.slice(i, i + 400).forEach((q) => batch.set(doc(db, 'questions', q.id), q));
      await batch.commit();
    }
  },

  // ---------- Feedback (anonymous: no user id is stored) ----------
  sendFeedback: (data) => addDoc(collection(db, 'feedback'), data),

  // ---------- Live duels (rooms) ----------
  // Week-12 feedback: a room holds 2–6 players (the creator sets the limit) and is either
  // private (join only with the code) or public (listed under "Açık Odalar" for anyone signed in).
  // duels/<code>: { hostUid, maxPlayers, visibility, playerIds: [uid], players: { uid: { name, photo, left } },
  //                 status: waiting | playing | finished | abandoned, current, questions, answers: { uid: { i: answer } } }
  async createDuel(data) {
    for (let tries = 0; tries < 5; tries++) {
      const code = randomCode();
      const ref = doc(db, 'duels', code);
      const exists = (await getDoc(ref)).exists();
      if (!exists) {
        const host = { name: data.hostName, photo: data.hostPhoto || null, left: false };
        await setDoc(ref, {
          ...data,
          code,
          maxPlayers: Math.min(6, Math.max(2, data.maxPlayers || 2)),
          visibility: data.visibility === 'public' ? 'public' : 'private',
          playerIds: [data.hostUid],
          players: { [data.hostUid]: host },
          status: 'waiting',
          current: 0,
          answers: {},
          createdAt: Date.now(),
        });
        return code;
      }
    }
    fail('duel/try-again');
  },

  async joinDuel(code, uid, name, photo = null) {
    const ref = doc(db, 'duels', code);
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) fail('duel/not-found');
      const d = snap.data();
      const ids = d.playerIds || [];
      if (ids.includes(uid)) {
        if (d.players?.[uid]?.left) fail('duel/started');
        return; // already in the room (e.g. opened the room again)
      }
      if (d.status !== 'waiting') fail('duel/started');
      if (ids.length >= (d.maxPlayers || 2)) fail('duel/full');
      tx.update(ref, { playerIds: [...ids, uid], [`players.${uid}`]: { name, photo, left: false } });
    });
  },

  // Public rooms that are still waiting for players (newest first, last 2 hours)
  async listPublicDuels() {
    const snap = await getDocs(query(collection(db, 'duels'), where('visibility', '==', 'public'), where('status', '==', 'waiting'), limit(30)));
    const since = Date.now() - 2 * 60 * 60000;
    return snap.docs
      .map((d) => d.data())
      .filter((d) => d.createdAt > since && (d.playerIds || []).length < (d.maxPlayers || 2))
      .sort((a, b) => b.createdAt - a.createdAt);
  },

  watchDuel(code, callback, onError) {
    return onSnapshot(
      doc(db, 'duels', code),
      (snap) => callback(snap.exists() ? snap.data() : null),
      (err) => onError?.(err)
    );
  },

  startDuel: (code) => updateDoc(doc(db, 'duels', code), { status: 'playing', current: 0, startedAt: Date.now() }),

  submitDuelAnswer: (code, uid, index, answer) => updateDoc(doc(db, 'duels', code), { [`answers.${uid}.${index}`]: answer }),

  // Moves everyone to the next question. Safe to call from every phone: the transaction only
  // advances once. Players who left are skipped; with force, missing answers count as timeouts.
  async advanceDuel(code, index, force = false) {
    const ref = doc(db, 'duels', code);
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) return;
      const d = snap.data();
      if (d.status !== 'playing' || d.current !== index) return;
      const active = activePlayers(d);
      const missing = active.filter((p) => !d.answers?.[p]?.[index]);
      if (missing.length && !force) return;
      const patch = {};
      missing.forEach((p) => {
        patch[`answers.${p}.${index}`] = { chosen: null, timeMs: d.timeLimit * 1000, points: 0 };
      });
      patch.current = index + 1;
      if (index + 1 >= d.questions.length) {
        patch.status = 'finished';
        patch.finishedAt = Date.now();
      }
      tx.update(ref, patch);
    });
  },

  // Leaving: the host closes a room that hasn't started; a guest just frees their seat.
  // During a game the player is marked as left; when fewer than 2 players remain, the game ends.
  async leaveDuel(code, uid) {
    const ref = doc(db, 'duels', code);
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) return;
      const d = snap.data();
      if (d.status === 'waiting') {
        if (d.hostUid === uid) {
          tx.update(ref, { status: 'abandoned', leftBy: uid });
        } else {
          const players = { ...d.players };
          delete players[uid];
          tx.update(ref, { playerIds: (d.playerIds || []).filter((p) => p !== uid), players });
        }
        return;
      }
      if (d.status !== 'playing') return;
      const left = activePlayers(d).filter((p) => p !== uid);
      tx.update(ref, left.length < 2 ? { [`players.${uid}.left`]: true, status: 'abandoned', leftBy: uid } : { [`players.${uid}.left`]: true });
    });
  },
};
