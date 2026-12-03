// Imports scripts/questions-1000.json into the Firestore "questions" collection as approved questions.
// Run from the project folder:  node scripts/import-questions.mjs
// You sign in with your ADMIN account (role: 'admin' in Firestore); the security rules only let admins import.
// Running it again is safe: every question has a fixed id, so it is overwritten, not duplicated.

import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { initializeApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { getFirestore, doc, getDoc, writeBatch } from 'firebase/firestore';

const root = new URL('../', import.meta.url);

// Read the config from src/firebaseConfig.js (it uses "export", so we read it as text)
const configText = readFileSync(new URL('src/firebaseConfig.js', root), 'utf8');
const match = configText.match(/firebaseConfig\s*=\s*({[\s\S]*?});/);
if (!match) throw new Error('Could not read src/firebaseConfig.js');
const firebaseConfig = Function(`return (${match[1]});`)();

const questions = JSON.parse(readFileSync(new URL('scripts/questions-1000.json', root), 'utf8'));

function ask(question, hidden = false) {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) {
      // Print stars instead of the password
      rl._writeToOutput = (s) => rl.output.write(s.includes(question) ? s : '*'.repeat(s.length ? 1 : 0));
    }
    rl.question(question, (answer) => {
      rl.close();
      if (hidden) process.stdout.write('\n');
      resolve(answer.trim());
    });
  });
}

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

console.log(`Kaboom! question import: ${questions.length} questions`);
const email = await ask('Admin e-posta: ');
const password = await ask('Şifre: ', true);

try {
  const { user } = await signInWithEmailAndPassword(auth, email, password);
  const profile = await getDoc(doc(db, 'users', user.uid));
  if (profile.data()?.role !== 'admin') {
    console.error('Bu hesap admin değil. Firestore → users → (senin uid) → role alanını "admin" yap ve tekrar dene.');
    process.exit(1);
  }
  const name = profile.data().fullName || 'Admin';
  const now = Date.now();
  let done = 0;
  for (let i = 0; i < questions.length; i += 400) {
    const batch = writeBatch(db);
    for (const q of questions.slice(i, i + 400)) {
      batch.set(doc(db, 'questions', q.id), { ...q, status: 'approved', submittedBy: user.uid, submittedByName: name, createdAt: now });
    }
    await batch.commit();
    done += Math.min(400, questions.length - i);
    console.log(`  ${done} / ${questions.length}`);
  }
  console.log('Tamamlandı! Uygulamadan çıkış yapıp tekrar giriş yapınca yeni sorular görünür.');
} catch (e) {
  console.error('Hata:', e.code || e.message);
  if (e.code === 'auth/invalid-credential') console.error('E-posta veya şifre yanlış.');
  if (e.code === 'permission-denied') console.error('Firestore kuralları yazmaya izin vermedi: hesabın admin mi, kurallar yayınlandı mı?');
  process.exitCode = 1;
} finally {
  await signOut(auth).catch(() => {});
  process.exit(process.exitCode || 0);
}
