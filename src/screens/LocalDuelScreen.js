import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../AppContext';
import { Avatar, Button, ConfirmDialog, ProgressBar } from '../components/ui';
import { categoryInfo } from '../config';
import { ANSWER_TILES, font, makeStyles, space, useTheme } from '../theme';
import { firstName, formatNumber, maskName, pointsFor } from '../utils';
import { localize } from '../i18n';

const PLAYER_COLORS = ['#7C3AED', '#F97316'];

// Same-device duel (week-11 idea): two people, one phone, two separate accounts.
// For every question player 1 answers, the phone is handed over, player 2 answers the same question,
// then both answers are shown. Each player's game is saved to their own account at the end.
export default function LocalDuelScreen() {
  const { route, user, prefs, tx, lang, navigate, saveLocalDuel, playerTwoLogOut, pickDuelQuestions } = useApp();
  const t = useTheme();
  const s = useStyles();
  const { p2, category, count, timeLimit, questions } = route.params;

  const players = useMemo(
    () => [
      { name: prefs.hideName ? maskName(user.fullName) : firstName(user.fullName), photo: user.photo || null, fullName: user.fullName },
      {
        name: p2.guest ? tx('local.guestName') : p2.hideName ? maskName(p2.fullName) : firstName(p2.fullName),
        photo: p2.hideName ? null : p2.photo,
        fullName: p2.guest ? tx('local.guestName') : p2.fullName,
      },
    ],
    [user, p2, prefs.hideName, lang]
  );

  const [index, setIndex] = useState(0);
  const [turn, setTurn] = useState(0); // 0 = player 1, 1 = player 2
  const [phase, setPhase] = useState('handoff'); // handoff | question | reveal | done
  const [leftMs, setLeftMs] = useState(timeLimit * 1000);
  const [answers, setAnswers] = useState([[], []]);
  const [streaks, setStreaks] = useState([0, 0]);
  const [best, setBest] = useState([0, 0]);
  const [saveNote, setSaveNote] = useState('');
  const [confirmExit, setConfirmExit] = useState(false);
  const startedAt = useRef(0);
  const locked = useRef(false);
  const saved = useRef(false);
  const keepPlayerTwo = useRef(false); // true when starting a rematch

  const q = questions[index];
  const scores = answers.map((list) => list.reduce((n, a) => n + a.points, 0));

  // Player 2's login is only for this game
  useEffect(
    () => () => {
      if (!keepPlayerTwo.current) playerTwoLogOut();
    },
    []
  );

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setConfirmExit(true);
      return true;
    });
    return () => sub.remove();
  }, []);

  // Timer for the player whose turn it is
  useEffect(() => {
    if (phase !== 'question') return undefined;
    const id = setInterval(() => {
      const left = timeLimit * 1000 - (Date.now() - startedAt.current);
      if (left <= 0) {
        clearInterval(id);
        setLeftMs(0);
        answer(null);
      } else setLeftMs(left);
    }, 100);
    return () => clearInterval(id);
  }, [phase, index, turn]);

  function begin() {
    startedAt.current = Date.now();
    locked.current = false;
    setLeftMs(timeLimit * 1000);
    setPhase('question');
  }

  function answer(choice) {
    if (phase !== 'question' || locked.current) return;
    locked.current = true;
    const timeMs = Math.min(Date.now() - startedAt.current, timeLimit * 1000);
    const correct = choice !== null && choice === q.correct;
    const streak = correct ? streaks[turn] + 1 : 0;
    const pts = correct ? pointsFor(timeMs, timeLimit, streak, q.difficulty).total : 0;
    setStreaks((v) => v.map((x, i) => (i === turn ? streak : x)));
    setBest((v) => v.map((x, i) => (i === turn ? Math.max(x, streak) : x)));
    setAnswers((v) => v.map((list, i) => (i === turn ? [...list, { id: q.id, category: q.category, correct: q.correct, chosen: choice, timeMs, points: pts }] : list)));
    if (turn === 0) {
      setTurn(1);
      setPhase('handoff');
    } else setPhase('reveal');
  }

  function next() {
    if (index < questions.length - 1) {
      setIndex(index + 1);
      setTurn(0);
      setPhase('handoff');
    } else finish();
  }

  function gameFor(i, list, myScore, oppScore, oppName) {
    const correctCount = list.filter((a) => a.chosen === a.correct).length;
    const timeoutCount = list.filter((a) => a.chosen === null).length;
    return {
      id: `local-${Date.now()}-${i}`,
      date: Date.now(),
      category,
      difficulty: 0,
      timeLimit,
      source: 'duel',
      answers: list,
      score: myScore,
      correctCount,
      wrongCount: list.length - correctCount - timeoutCount,
      timeoutCount,
      bestStreak: best[i],
      duel: { code: 'local', local: true, opponent: oppName, opponentScore: oppScore, result: myScore > oppScore ? 'win' : myScore < oppScore ? 'lose' : 'draw' },
    };
  }

  async function finish() {
    setPhase('done');
    if (saved.current) return;
    saved.current = true;
    const g1 = gameFor(0, answers[0], scores[0], scores[1], players[1].fullName);
    const g2 = gameFor(1, answers[1], scores[1], scores[0], players[0].fullName);
    const ok = await saveLocalDuel(g1, p2.guest ? null : p2, g2);
    setSaveNote(p2.guest ? tx('local.savedOne') : ok ? tx('local.saved') : tx('local.saveFail'));
  }

  function rematch() {
    keepPlayerTwo.current = true;
    navigate('LocalDuel', { p2, category, count, timeLimit, questions: pickDuelQuestions(category, count) });
  }

  const header = (
    <View style={s.top}>
      <Pressable onPress={() => setConfirmExit(true)} style={{ padding: 4 }} accessibilityLabel={tx('game.quit')}>
        <Ionicons name="close" size={26} color={t.text} />
      </Pressable>
      <View style={s.board}>
        {players.map((p, i) => (
          <View key={i} style={[s.boardSide, { backgroundColor: PLAYER_COLORS[i] }, phase !== 'done' && turn === i && phase !== 'reveal' && s.boardOn]}>
            <Avatar name={p.name} photo={p.photo} size={26} />
            <View style={{ flexShrink: 1 }}>
              <Text style={s.boardName} numberOfLines={1}>{p.name}</Text>
              <Text style={s.boardScore}>{formatNumber(scores[i], lang)}</Text>
            </View>
          </View>
        ))}
      </View>
      <Text style={s.counter}>{phase === 'done' ? '' : `${index + 1}/${questions.length}`}</Text>
    </View>
  );

  const exitDialog = (
    <ConfirmDialog
      visible={confirmExit}
      title={tx('game.quitTitle')}
      message={tx('local.quitMsg')}
      confirmText={tx('game.quitBtn')}
      danger
      onCancel={() => setConfirmExit(false)}
      onConfirm={() => {
        setConfirmExit(false);
        navigate('Duel', { mode: 'local' });
      }}
    />
  );

  // Hand the phone over; the question stays hidden until the right person taps "I'm ready"
  if (phase === 'handoff') {
    const p = players[turn];
    return (
      <SafeAreaView style={s.root}>
        {header}
        <View style={[s.center, { flex: 1 }]}>
          <Avatar name={p.name} photo={p.photo} size={96} tilt style={{ borderWidth: 4, borderColor: PLAYER_COLORS[turn] }} />
          <Text style={[s.turnTitle, { color: PLAYER_COLORS[turn] }]}>{tx('local.turnTitle', { name: p.name })}</Text>
          <Text style={s.turnSub}>{tx('local.pass', { name: p.name })}</Text>
          {turn === 1 ? (
            <View style={s.hidden}>
              <Ionicons name="eye-off" size={16} color={t.muted} />
              <Text style={s.hiddenText}>{tx('local.waiting')}</Text>
            </View>
          ) : null}
          <Button title={tx('local.imReady')} icon="hand-left" big variant="gold" onPress={begin} style={{ marginTop: space.xl, minWidth: 240 }} />
        </View>
        {exitDialog}
      </SafeAreaView>
    );
  }

  if (phase === 'done') {
    const win = scores[0] === scores[1] ? null : scores[0] > scores[1] ? 0 : 1;
    return (
      <SafeAreaView style={s.root}>
        <ScrollView contentContainerStyle={[s.center, { padding: space.xl }]}>
          <Ionicons name={win === null ? 'ribbon' : 'trophy'} size={56} color={t.gold} />
          <Text style={s.resultTitle}>{win === null ? tx('local.draw') : tx('local.wins', { name: players[win].name })}</Text>
          <View style={s.finalRow}>
            {players.map((p, i) => (
              <View key={i} style={[s.finalCard, { borderColor: PLAYER_COLORS[i] }, win === i && { backgroundColor: PLAYER_COLORS[i] + '18' }]}>
                <Avatar name={p.name} photo={p.photo} size={56} />
                <Text style={s.finalName} numberOfLines={1}>{p.name}</Text>
                <Text style={[s.finalScore, { color: PLAYER_COLORS[i] }]}>{formatNumber(scores[i], lang)}</Text>
                <Text style={s.finalSub}>
                  {answers[i].filter((a) => a.chosen === a.correct).length}/{questions.length} ✓
                </Text>
              </View>
            ))}
          </View>
          {saveNote ? <Text style={s.saveNote}>{saveNote}</Text> : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md, justifyContent: 'center', marginTop: space.lg }}>
            <Button title={tx('local.again')} icon="refresh" variant="gold" onPress={rematch} />
            <Button title={tx('game.backHome')} icon="home" variant="secondary" onPress={() => navigate('Home')} />
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  const cat = categoryInfo(q.category);
  const lq = localize(q, lang);
  const reveal = phase === 'reveal';
  const timeRatio = leftMs / (timeLimit * 1000);
  const timerColor = timeRatio > 0.5 ? t.correct : timeRatio > 0.25 ? t.gold : t.wrong;
  const choiceOf = (i) => answers[i][index]?.chosen;

  return (
    <SafeAreaView style={s.root} edges={['top', 'bottom']}>
      {header}
      <View style={{ paddingHorizontal: space.lg }}>
        <ProgressBar value={reveal ? 0 : timeRatio} color={timerColor} height={8} />
      </View>
      <ScrollView contentContainerStyle={s.body}>
        <View style={s.inner}>
          <View style={s.metaRow}>
            <View style={[s.catChip, { backgroundColor: cat.color + '33' }]}>
              <Ionicons name={cat.icon} size={14} color={cat.color} />
              <Text style={[s.catText, { color: cat.color }]}>{tx(`cat.${cat.id}`)}</Text>
            </View>
            {!reveal ? (
              <View style={[s.turnPill, { backgroundColor: PLAYER_COLORS[turn] }]}>
                <Text style={s.turnPillText}>{players[turn].name}</Text>
                <Text style={[s.turnPillText, { color: '#fff', opacity: 0.9 }]}>{Math.ceil(leftMs / 1000)}</Text>
              </View>
            ) : null}
          </View>

          <View style={s.questionCard}>
            <Text style={s.question}>{lq.question}</Text>
          </View>

          {reveal ? <Text style={s.revealTitle}>{tx('local.reveal')}</Text> : null}

          <View style={s.tiles}>
            {lq.answers.map((text, i) => {
              const tile = ANSWER_TILES[i];
              const isCorrect = i === q.correct;
              const pickedBy = reveal ? [0, 1].filter((p) => choiceOf(p) === i) : [];
              return (
                <Pressable
                  key={i}
                  onPress={() => answer(i)}
                  disabled={reveal}
                  accessibilityLabel={tx('game.answer', { i: i + 1, text })}
                  style={({ pressed }) => [s.tile, { backgroundColor: tile.color }, reveal && !isCorrect && !pickedBy.length && { opacity: 0.3 }, reveal && isCorrect && s.tileCorrect, pressed && { transform: [{ scale: 0.97 }] }]}
                >
                  <View style={s.tileIcon}>
                    <Ionicons name={tile.icon} size={22} color={tile.color} />
                  </View>
                  <Text style={s.tileText}>{text}</Text>
                  {pickedBy.map((p) => (
                    <Avatar key={p} name={players[p].name} photo={players[p].photo} size={28} style={{ borderWidth: 2, borderColor: '#fff' }} />
                  ))}
                  {reveal && isCorrect ? <Ionicons name="checkmark-circle" size={28} color="#fff" /> : null}
                </Pressable>
              );
            })}
          </View>

          {reveal ? (
            <>
              <View style={s.revealRow}>
                {players.map((p, i) => {
                  const a = answers[i][index];
                  const ok = a && a.chosen === a.correct;
                  return (
                    <View key={i} style={[s.revealCard, { borderColor: PLAYER_COLORS[i] }]}>
                      <Text style={s.revealName} numberOfLines={1}>{p.name}</Text>
                      <Text style={[s.revealPts, { color: ok ? t.correct : t.wrong }]}>
                        {ok ? `+${formatNumber(a.points, lang)}` : a?.chosen === null ? tx('local.timeout') : '0'}
                      </Text>
                    </View>
                  );
                })}
              </View>
              <View style={s.fact}>
                <Ionicons name="bulb" size={18} color={t.gold} />
                <Text style={s.factText}>{lq.fact}</Text>
              </View>
              <Button
                title={index < questions.length - 1 ? tx('local.next') : tx('local.results')}
                icon={index < questions.length - 1 ? 'arrow-forward' : 'trophy'}
                variant={index < questions.length - 1 ? 'primary' : 'gold'}
                big
                onPress={next}
                style={{ marginTop: space.lg }}
              />
            </>
          ) : null}
        </View>
      </ScrollView>
      {exitDialog}
    </SafeAreaView>
  );
}

const useStyles = makeStyles((t) => ({
  root: { flex: 1, backgroundColor: t.bg },
  center: { alignItems: 'center', justifyContent: 'center', padding: space.xl },
  top: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg, height: 64 },
  board: { flex: 1, flexDirection: 'row', gap: 6, maxWidth: 520, alignSelf: 'center' },
  boardSide: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 12, opacity: 0.75 },
  boardOn: { opacity: 1, transform: [{ scale: 1.03 }] },
  boardName: { color: '#fff', fontWeight: '800', fontSize: 12 },
  boardScore: { color: '#fff', fontWeight: '900', fontSize: font.medium },
  counter: { color: t.text, fontWeight: '900', width: 40, textAlign: 'right' },
  turnTitle: { fontSize: 30, fontWeight: '900', marginTop: space.lg, textAlign: 'center' },
  turnSub: { color: t.muted, fontSize: font.medium, textAlign: 'center', marginTop: space.sm, maxWidth: 360 },
  hidden: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: space.md, backgroundColor: t.surface2, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999 },
  hiddenText: { color: t.muted, fontWeight: '700', fontSize: font.small },
  body: { padding: space.lg, paddingBottom: space.xl * 2 },
  inner: { width: '100%', maxWidth: 820, alignSelf: 'center' },
  metaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: space.md },
  catChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  catText: { fontWeight: '800', fontSize: font.small },
  turnPill: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 6, borderRadius: 999 },
  turnPillText: { color: '#fff', fontWeight: '900' },
  questionCard: { backgroundColor: t.surface, borderRadius: 20, paddingVertical: space.xl * 1.25, paddingHorizontal: space.xl, borderWidth: 1, borderColor: t.border, marginBottom: space.lg },
  question: { color: t.text, fontSize: 22, fontWeight: '800', textAlign: 'center', lineHeight: 30 },
  revealTitle: { color: t.muted, fontWeight: '800', marginBottom: space.sm },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
  tile: { flexGrow: 1, flexBasis: 260, minHeight: 76, flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: 16, borderBottomWidth: 5, borderBottomColor: 'rgba(0,0,0,0.28)' },
  tileCorrect: { borderWidth: 3, borderColor: '#fff', borderBottomWidth: 5 },
  tileIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  tileText: { flex: 1, color: '#fff', fontWeight: '800', fontSize: font.medium + 1 },
  revealRow: { flexDirection: 'row', gap: space.md, marginTop: space.lg },
  revealCard: { flex: 1, borderWidth: 2, borderRadius: 14, padding: space.md, backgroundColor: t.surface, alignItems: 'center' },
  revealName: { color: t.text, fontWeight: '800' },
  revealPts: { fontWeight: '900', fontSize: font.large, marginTop: 2 },
  fact: { flexDirection: 'row', gap: space.sm, backgroundColor: t.surface, borderRadius: 14, padding: space.md, marginTop: space.lg, borderWidth: 1, borderColor: t.border },
  factText: { flex: 1, color: t.text, lineHeight: 20 },
  resultTitle: { fontSize: 30, fontWeight: '900', color: t.text, marginTop: space.md, textAlign: 'center' },
  finalRow: { flexDirection: 'row', gap: space.md, marginTop: space.xl, width: '100%', maxWidth: 520 },
  finalCard: { flex: 1, alignItems: 'center', borderWidth: 2, borderRadius: 18, padding: space.lg, backgroundColor: t.surface, gap: 4 },
  finalName: { color: t.text, fontWeight: '800', marginTop: space.sm },
  finalScore: { fontWeight: '900', fontSize: 28 },
  finalSub: { color: t.muted, fontWeight: '700' },
  saveNote: { color: t.muted, marginTop: space.lg, textAlign: 'center' },
}));
