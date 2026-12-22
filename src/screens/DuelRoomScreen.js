import React, { useEffect, useRef, useState } from 'react';
import { BackHandler, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../AppContext';
import { backend } from '../backend';
import { Avatar, Button, Card, ConfirmDialog, ProgressBar } from '../components/ui';
import { categoryInfo } from '../config';
import { ANSWER_TILES, font, makeStyles, space, useTheme } from '../theme';
import { firstName, formatNumber, maskName, pointsFor } from '../utils';
import { localize } from '../i18n';
import { DifficultyTag } from './GameScreen';

const READY_SECONDS = 3;
const REVEAL_MS = 2500; // how long everyone's answers stay on screen before the next question
const GRACE_MS = 6000; // if someone hasn't answered this long after time is up, move on without them
const SIDE_COLORS = ['#F97316', '#0EA5E9', '#10B981', '#EC4899', '#EAB308'];

// Live duel room (2–6 players, week-12 feedback): every phone watches the same Firestore
// document (duels/<code>). Each player writes only their own answers; any phone may advance.
export default function DuelRoomScreen() {
  const { route, user, tx, lang, navigate, saveGame, prefs } = useApp();
  const t = useTheme();
  const s = useStyles();
  const code = route.params.code;
  const me = user.uid;

  const [duel, setDuel] = useState(undefined); // undefined = loading, null = room gone
  const [countdown, setCountdown] = useState(READY_SECONDS);
  const [leftMs, setLeftMs] = useState(0);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const startedAt = useRef(0);
  const startedIndex = useRef(-1);
  const sending = useRef(false);
  const saved = useRef(false);

  useEffect(() => backend.watchDuel(code, setDuel, () => setDuel(null)), [code]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setConfirmLeave(true);
      return true;
    });
    return () => sub.remove();
  }, []);

  const isHost = duel?.hostUid === me;
  const ids = duel?.playerIds || [];
  const players = duel?.players || {};
  const others = ids.filter((p) => p !== me);
  const active = ids.filter((p) => !players[p]?.left);
  const maxPlayers = duel?.maxPlayers || 2;
  const realName = (p) => players[p]?.name || '';
  // Names of others follow my privacy setting; "Sen" for me
  const nameOf = (p) => (p === me ? tx('duel.you') : prefs.hideName ? maskName(realName(p)) : firstName(realName(p)) || realName(p));
  // A player's photo is in the room only if they chose to share it (name not hidden)
  const photoOf = (p) => (p === me ? players[p]?.photo || user.photo || null : players[p]?.photo || null);
  const questions = duel?.questions || [];
  const index = duel?.current ?? 0;
  const timeLimit = duel?.timeLimit || 10;
  const answersOf = (p) => duel?.answers?.[p] || {};
  const myAnswers = answersOf(me);
  const myAnswer = myAnswers[index];
  const playing = duel?.status === 'playing';
  const inCountdown = playing && index === 0 && countdown >= 0;
  const answeredCount = active.filter((p) => answersOf(p)[index]).length;
  const allAnswered = active.length > 0 && answeredCount === active.length;

  const scoreOf = (p) => Object.values(answersOf(p)).reduce((n, a) => n + (a?.points || 0), 0);
  const correctOf = (p) => questions.filter((q, i) => answersOf(p)[i]?.chosen === q.correct).length;
  const ranking = [...ids].sort((a, b) => scoreOf(b) - scoreOf(a));
  const myScore = scoreOf(me);
  const myRank = 1 + ids.filter((p) => scoreOf(p) > myScore).length; // ties share a place
  const topTied = ids.filter((p) => scoreOf(p) === scoreOf(ranking[0])).length > 1;

  // 3-2-1 countdown before the first question
  useEffect(() => {
    if (!playing || index !== 0 || countdown < 0) return undefined;
    const id = setTimeout(() => setCountdown((c) => c - 1), 800);
    return () => clearTimeout(id);
  }, [playing, index, countdown]);

  // Start the local timer whenever a new question appears
  useEffect(() => {
    if (!playing || inCountdown || index >= questions.length) return;
    if (startedIndex.current !== index) {
      startedIndex.current = index;
      startedAt.current = Date.now();
      sending.current = false;
      setLeftMs(timeLimit * 1000);
    }
  }, [playing, inCountdown, index, questions.length, timeLimit]);

  // Question timer; when it runs out, record a timeout for me
  useEffect(() => {
    if (!playing || inCountdown || myAnswer || startedIndex.current !== index) return undefined;
    const id = setInterval(() => {
      const left = timeLimit * 1000 - (Date.now() - startedAt.current);
      if (left <= 0) {
        clearInterval(id);
        setLeftMs(0);
        answer(null);
      } else setLeftMs(left);
    }, 100);
    return () => clearInterval(id);
  }, [playing, inCountdown, index, Boolean(myAnswer)]);

  // Everyone answered: show the result briefly, then move on
  useEffect(() => {
    if (!playing || !allAnswered) return undefined;
    const id = setTimeout(() => backend.advanceDuel(code, index).catch(() => {}), REVEAL_MS);
    return () => clearTimeout(id);
  }, [playing, allAnswered, index]);

  // Someone stuck or disconnected: move on without them after the grace period
  useEffect(() => {
    if (!playing || !myAnswer || allAnswered) return undefined;
    const wait = Math.max(0, timeLimit * 1000 - (Date.now() - startedAt.current)) + GRACE_MS;
    const id = setTimeout(() => backend.advanceDuel(code, index, true).catch(() => {}), wait);
    return () => clearTimeout(id);
  }, [playing, Boolean(myAnswer), allAnswered, index]);

  // Save the finished duel to my history once
  useEffect(() => {
    if (duel?.status !== 'finished' || saved.current || !ids.includes(me)) return;
    saved.current = true;
    const answers = questions.map((q, i) => {
      const a = myAnswers[i] || { chosen: null, timeMs: timeLimit * 1000, points: 0 };
      return { id: q.id, category: q.category, correct: q.correct, chosen: a.chosen, timeMs: a.timeMs, points: a.points };
    });
    const correctCount = answers.filter((a) => a.chosen === a.correct).length;
    const timeoutCount = answers.filter((a) => a.chosen === null).length;
    let best = 0;
    let run = 0;
    answers.forEach((a) => {
      run = a.chosen === a.correct ? run + 1 : 0;
      best = Math.max(best, run);
    });
    const bestOther = Math.max(0, ...others.map(scoreOf));
    saveGame({
      id: `duel-${code}-${me}`,
      date: Date.now(),
      category: duel.category,
      difficulty: 0,
      timeLimit,
      source: 'duel',
      answers,
      score: myScore,
      correctCount,
      wrongCount: answers.length - correctCount - timeoutCount,
      timeoutCount,
      bestStreak: best,
      duel: {
        code,
        opponent: others.map(realName).join(', '),
        opponentScore: bestOther,
        result: myScore > bestOther ? 'win' : myScore < bestOther ? 'lose' : 'draw',
        rank: myRank,
        players: ids.length,
      },
    });
  }, [duel?.status]);

  function answer(choice) {
    if (!playing || myAnswer || sending.current) return;
    sending.current = true;
    const q = questions[index];
    const timeMs = Math.min(Date.now() - startedAt.current, timeLimit * 1000);
    const correct = choice !== null && choice === q.correct;
    let streak = 0;
    for (let i = index - 1; i >= 0 && myAnswers[i] && myAnswers[i].chosen === questions[i].correct; i--) streak += 1;
    const pts = correct ? pointsFor(timeMs, timeLimit, streak + 1, q.difficulty).total : 0;
    backend.submitDuelAnswer(code, me, index, { chosen: choice, timeMs, points: pts }).catch(() => {
      sending.current = false;
    });
  }

  async function leave() {
    setConfirmLeave(false);
    if (duel && ['waiting', 'playing'].includes(duel.status)) await backend.leaveDuel(code, me).catch(() => {});
    navigate('Duel');
  }

  // ---------- Screens ----------
  if (duel === undefined) {
    return <Centered><Text style={s.muted}>{tx('duel.loading')}</Text></Centered>;
  }

  // Room gone, I closed/left it, or I'm not in it (e.g. left the waiting room)
  if (duel === null || (duel.status === 'abandoned' && duel.leftBy === me) || players[me]?.left || (duel.status !== 'abandoned' && !ids.includes(me))) {
    return (
      <Centered>
        <Text style={s.bigTitle}>{tx('duel.closed')}</Text>
        <Button title={tx('duel.again')} onPress={() => navigate('Duel')} style={{ marginTop: space.lg }} />
      </Centered>
    );
  }

  if (duel.status === 'abandoned') {
    const hostClosed = duel.leftBy === duel.hostUid && !duel.startedAt;
    return (
      <Centered>
        <Ionicons name="exit-outline" size={48} color={t.accentStrong} />
        <Text style={s.bigTitle}>{tx('duel.abandoned')}</Text>
        <Text style={s.muted}>{tx(hostClosed ? 'room.hostClosed' : others.length > 1 ? 'room.othersLeft' : 'duel.oppLeft')}</Text>
        <Button title={tx('duel.again')} onPress={() => navigate('Duel')} style={{ marginTop: space.lg }} />
      </Centered>
    );
  }

  if (duel.status === 'waiting') {
    const cat = categoryInfo(duel.category);
    const enough = ids.length >= 2;
    const emptySeats = Math.max(0, maxPlayers - ids.length);
    return (
      <SafeAreaView style={s.root}>
        <ScrollView contentContainerStyle={s.lobby}>
          <Text style={s.muted}>{tx('duel.yourCode')}</Text>
          <Text style={s.code} selectable>
            {code}
          </Text>
          <Text style={[s.muted, { textAlign: 'center', marginBottom: space.md }]}>{tx('duel.shareCode')}</Text>
          <View style={s.roomInfo}>
            <Ionicons name={duel.visibility === 'public' ? 'globe-outline' : 'lock-closed'} size={14} color={t.muted} />
            <Text style={s.small}>{tx(duel.visibility === 'public' ? 'room.public' : 'room.private')}</Text>
            <Text style={s.small}>·</Text>
            <Ionicons name="people-outline" size={14} color={t.muted} />
            <Text style={s.small}>{tx('room.seats', { n: ids.length, max: maxPlayers })}</Text>
          </View>
          <Card style={s.lobbyCard}>
            {ids.map((p) => (
              <Player key={p} id={p} />
            ))}
            {Array.from({ length: emptySeats }).map((_, i) => (
              <View key={`empty-${i}`} style={s.player}>
                <View style={s.emptySeat}>
                  <Ionicons name="person-add-outline" size={22} color={t.muted} />
                </View>
                <Text style={s.small}>{tx('room.free')}</Text>
              </View>
            ))}
          </Card>
          <Text style={[s.muted, { marginTop: space.md }]}>
            {tx(`cat.${cat.id}`)} · {tx('questionsN', { n: questions.length })} · {tx('secondsN', { n: timeLimit })}
          </Text>
          {isHost ? (
            <>
              <Text style={[s.joined, !enough && { color: t.muted }]}>{enough ? tx('room.canStart', { n: ids.length }) : tx('duel.waiting')}</Text>
              <Button title={tx('duel.start')} icon="play" variant="gold" big onPress={() => backend.startDuel(code)} disabled={!enough} style={{ marginTop: space.md, alignSelf: 'stretch' }} />
            </>
          ) : (
            <Text style={s.joined}>{tx('duel.waitHost', { name: nameOf(duel.hostUid) })}</Text>
          )}
          <Button title={isHost ? tx('duel.cancel') : tx('duel.leave')} variant="secondary" onPress={leave} style={{ marginTop: space.lg, alignSelf: 'stretch' }} />
        </ScrollView>
      </SafeAreaView>
    );
  }

  if (duel.status === 'finished') {
    const two = ids.length === 2;
    const opp = others[0];
    const result = myRank === 1 ? (topTied ? 'draw' : 'win') : two ? 'lose' : 'rank';
    const color = result === 'win' ? t.correct : result === 'lose' || result === 'rank' ? t.wrong : t.accent;
    const icon = result === 'win' ? 'trophy' : result === 'draw' ? 'git-compare' : 'sad-outline';
    const title = result === 'rank' ? tx('room.rankTitle', { n: myRank }) : tx(`duel.${result}`);
    const sub = two
      ? tx(`duel.${result}Sub`, { name: nameOf(opp) })
      : result === 'win'
        ? tx('room.winMulti', { n: ids.length - 1 })
        : result === 'draw'
          ? tx('room.drawMulti')
          : tx('room.rankSub', { n: myRank, total: ids.length });
    return (
      <SafeAreaView style={s.root}>
        <ScrollView contentContainerStyle={s.lobby}>
          <View style={[s.resultHero, { backgroundColor: color }]}>
            <Ionicons name={icon} size={56} color="#fff" />
            <Text style={s.resultTitle}>{title}</Text>
            <Text style={s.resultSub}>{sub}</Text>
          </View>
          <View style={s.rankList}>
            {ranking.map((p) => {
              const place = 1 + ids.filter((x) => scoreOf(x) > scoreOf(p)).length;
              return (
                <Card key={p} style={[s.rankRow, p === me && { borderColor: t.accent, borderWidth: 2 }]}>
                  <Text style={[s.place, place === 1 && { color: t.goldText }]}>{place}.</Text>
                  <Avatar name={realName(p) || '?'} photo={photoOf(p)} size={36} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.playerName} numberOfLines={1}>
                      {nameOf(p)}
                      {players[p]?.left ? ` (${tx('room.leftTag')})` : ''}
                    </Text>
                    <Text style={s.small}>
                      {tx('duel.correctN', { n: correctOf(p) })} / {questions.length}
                    </Text>
                  </View>
                  {place === 1 ? <Ionicons name="trophy" size={18} color={t.goldText} /> : null}
                  <Text style={s.cardScore}>{formatNumber(scoreOf(p), lang)}</Text>
                </Card>
              );
            })}
          </View>
          <Button title={tx('duel.again')} icon="people" variant="gold" big onPress={() => navigate('Duel')} style={{ alignSelf: 'stretch', marginTop: space.lg }} />
          <Button title={tx('duel.home')} icon="home" variant="secondary" onPress={() => navigate('Home')} style={{ alignSelf: 'stretch', marginTop: space.sm }} />
        </ScrollView>
      </SafeAreaView>
    );
  }

  // ---------- Playing ----------
  if (inCountdown) {
    return (
      <Centered>
        <Text style={s.readyLabel}>{tx('game.ready')}</Text>
        <View style={s.readyCircle}>
          <Text style={s.readyNumber}>{countdown > 0 ? countdown : tx('game.go')}</Text>
        </View>
        <Text style={s.muted}>{others.length === 1 ? `${tx('duel.you')} ${tx('duel.vs')} ${nameOf(others[0])}` : tx('room.playersN', { n: ids.length })}</Text>
      </Centered>
    );
  }

  const q = questions[Math.min(index, questions.length - 1)];
  const lq = localize(q, lang);
  const cat = categoryInfo(q.category);
  const ratio = myAnswer ? 0 : leftMs / (timeLimit * 1000);
  const timerColor = ratio > 0.5 ? t.correct : ratio > 0.25 ? t.gold : t.wrong;
  const activeOthers = others.filter((p) => !players[p]?.left);

  let status = null;
  if (myAnswer && !allAnswered) {
    status = { text: activeOthers.length === 1 ? tx('duel.waitingOpp') : tx('room.waitingN', { n: answeredCount, total: active.length }), color: t.muted, icon: 'hourglass-outline' };
  }
  if (allAnswered) {
    if (activeOthers.length === 1) {
      const oa = answersOf(activeOthers[0])[index];
      const oc = oa?.chosen === q.correct;
      const name = nameOf(activeOthers[0]);
      status = {
        text: oc ? tx('duel.oppCorrect', { name }) : oa?.chosen === null ? tx('duel.oppTimeout', { name }) : tx('duel.oppWrong', { name }),
        color: oc ? t.correct : t.wrong,
        icon: oc ? 'checkmark-circle' : 'close-circle',
      };
    } else {
      const right = active.filter((p) => answersOf(p)[index]?.chosen === q.correct).length;
      status = { text: tx('room.rightN', { n: right, total: active.length }), color: right ? t.correct : t.wrong, icon: 'people' };
    }
  }
  // Players sorted by score for the board; me first when tied
  const board = [...ids].sort((a, b) => scoreOf(b) - scoreOf(a) || (a === me ? -1 : b === me ? 1 : 0));

  return (
    <SafeAreaView style={s.root} edges={['top', 'bottom']}>
      <View style={s.top}>
        <Pressable onPress={() => setConfirmLeave(true)} style={{ padding: 4 }} accessibilityLabel={tx('duel.leave')}>
          <Ionicons name="close" size={26} color={t.text} />
        </Pressable>
        <Text style={s.counter}>
          {index + 1} / {questions.length}
        </Text>
        <View style={{ width: 34 }} />
      </View>

      <View style={s.board}>
        {board.map((p, i) => {
          const done = Boolean(answersOf(p)[index]);
          const bg = p === me ? t.accent : SIDE_COLORS[others.indexOf(p) % SIDE_COLORS.length];
          return (
            <View key={p} style={[s.side, { backgroundColor: bg }, players[p]?.left && { opacity: 0.4 }]}>
              <Text style={s.sideName} numberOfLines={1}>
                {nameOf(p)}
                {!allAnswered && done && p !== me ? ' ✓' : ''}
              </Text>
              <Text style={s.sideScore}>{formatNumber(scoreOf(p), lang)}</Text>
            </View>
          );
        })}
      </View>

      <View style={{ paddingHorizontal: space.lg }}>
        <ProgressBar value={ratio} color={timerColor} height={8} />
      </View>

      <ScrollView contentContainerStyle={s.body}>
        <View style={s.inner}>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: space.md }}>
            <View style={[s.catChip, { backgroundColor: cat.color + '33' }]}>
              <Ionicons name={cat.icon} size={14} color={cat.color} />
              <Text style={[s.catText, { color: cat.color }]}>{tx(`cat.${cat.id}`)}</Text>
            </View>
            <DifficultyTag difficulty={q.difficulty} />
          </View>
          <View style={s.questionCard}>
            <Text style={s.question}>{lq.question}</Text>
          </View>

          {status ? (
            <View style={s.status}>
              <Ionicons name={status.icon} size={20} color={status.color} />
              <Text style={[s.statusText, { color: status.color }]}>{status.text}</Text>
            </View>
          ) : null}

          <View style={s.tiles}>
            {lq.answers.map((text, i) => {
              const tile = ANSWER_TILES[i];
              const reveal = allAnswered;
              const isCorrect = i === q.correct;
              const mine = myAnswer?.chosen === i;
              const dim = myAnswer && !mine && !(reveal && isCorrect);
              return (
                <Pressable
                  key={i}
                  onPress={() => answer(i)}
                  disabled={Boolean(myAnswer)}
                  accessibilityLabel={tx('game.answer', { i: i + 1, text })}
                  style={({ pressed }) => [s.tile, { backgroundColor: tile.color }, dim && { opacity: 0.3 }, mine && s.tileMine, pressed && { transform: [{ scale: 0.97 }] }]}
                >
                  <View style={s.tileIcon}>
                    <Ionicons name={tile.icon} size={22} color={tile.color} />
                  </View>
                  <Text style={s.tileText}>{text}</Text>
                  {reveal && isCorrect ? <Ionicons name="checkmark-circle" size={28} color="#fff" /> : null}
                  {reveal && mine && !isCorrect ? <Ionicons name="close-circle" size={28} color="#fff" /> : null}
                </Pressable>
              );
            })}
          </View>
        </View>
      </ScrollView>

      <ConfirmDialog
        visible={confirmLeave}
        title={tx('duel.leaveTitle')}
        message={tx(activeOthers.length > 1 ? 'room.leaveMsg' : 'duel.leaveMsg')}
        confirmText={tx('duel.leave')}
        danger
        onCancel={() => setConfirmLeave(false)}
        onConfirm={leave}
      />
    </SafeAreaView>
  );

  function Player({ id }) {
    return (
      <View style={s.player}>
        <Avatar name={realName(id) || '?'} photo={photoOf(id)} size={52} />
        <Text style={s.playerName} numberOfLines={1}>{nameOf(id)}</Text>
        {id === duel.hostUid ? <Ionicons name="star" size={14} color={t.goldText} /> : null}
      </View>
    );
  }

  function Centered({ children }) {
    return <SafeAreaView style={[s.root, s.center]}>{children}</SafeAreaView>;
  }
}

const useStyles = makeStyles((t) => ({
  root: { flex: 1, backgroundColor: t.bg },
  center: { alignItems: 'center', justifyContent: 'center', padding: space.xl },
  muted: { color: t.muted, fontSize: font.body, textAlign: 'center' },
  bigTitle: { color: t.text, fontSize: font.title, fontWeight: '900', marginTop: space.md, textAlign: 'center' },
  lobby: { padding: space.xl, alignItems: 'center', width: '100%', maxWidth: 520, alignSelf: 'center' },
  code: { fontSize: 48, fontWeight: '900', letterSpacing: 10, color: t.accentStrong, marginVertical: space.sm },
  lobbyCard: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', justifyContent: 'center', gap: space.lg, alignSelf: 'stretch', paddingVertical: space.xl },
  roomInfo: { flexDirection: 'row', alignItems: 'center', gap: 5, marginBottom: space.md },
  small: { color: t.muted, fontSize: font.small },
  emptySeat: { width: 52, height: 52, borderRadius: 16, borderWidth: 2, borderStyle: 'dashed', borderColor: t.border, alignItems: 'center', justifyContent: 'center' },
  rankList: { alignSelf: 'stretch', marginTop: space.lg, gap: space.sm },
  rankRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md },
  place: { color: t.muted, fontWeight: '900', fontSize: font.large, width: 30 },
  player: { alignItems: 'center', gap: 6, width: 96 },
  avatar: { width: 56, height: 56, borderRadius: 18, backgroundColor: t.gold, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 24, fontWeight: '900', color: '#1A1033' },
  playerName: { color: t.text, fontWeight: '800', fontSize: font.medium },
  vs: { color: t.muted, fontWeight: '900', fontSize: font.medium, marginHorizontal: space.md },
  joined: { color: t.correct, fontWeight: '800', marginTop: space.lg, textAlign: 'center' },
  readyLabel: { color: t.muted, fontWeight: '900', fontSize: font.large },
  readyCircle: { width: 170, height: 170, borderRadius: 85, backgroundColor: t.accent, alignItems: 'center', justifyContent: 'center', marginVertical: space.xl, borderWidth: 8, borderColor: t.accentSoft },
  readyNumber: { color: '#fff', fontSize: 64, fontWeight: '900' },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.lg, height: 56 },
  counter: { color: t.text, fontWeight: '900', fontSize: font.medium },
  board: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, paddingHorizontal: space.lg, marginBottom: space.md },
  side: { flexGrow: 1, flexBasis: 110, borderRadius: 14, paddingVertical: space.sm, paddingHorizontal: space.md, borderBottomWidth: 4, borderBottomColor: 'rgba(0,0,0,0.25)' },
  sideName: { color: 'rgba(255,255,255,0.9)', fontWeight: '800', fontSize: font.small },
  sideScore: { color: '#fff', fontWeight: '900', fontSize: font.large },
  body: { padding: space.lg, paddingBottom: space.xl * 2 },
  inner: { width: '100%', maxWidth: 820, alignSelf: 'center' },
  catChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, alignSelf: 'flex-start' },
  catText: { fontWeight: '800', fontSize: font.small },
  questionCard: { backgroundColor: t.surface, borderRadius: 20, paddingVertical: space.xl, paddingHorizontal: space.xl, borderWidth: 1, borderColor: t.border, marginBottom: space.lg },
  question: { color: t.text, fontSize: 21, fontWeight: '800', textAlign: 'center', lineHeight: 29 },
  status: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginBottom: space.md },
  statusText: { fontWeight: '800', fontSize: font.medium },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
  tile: { flexGrow: 1, flexBasis: 260, minHeight: 72, flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: 16, borderBottomWidth: 5, borderBottomColor: 'rgba(0,0,0,0.28)' },
  tileMine: { borderWidth: 3, borderColor: '#fff', borderBottomWidth: 5 },
  tileIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  tileText: { flex: 1, color: '#fff', fontWeight: '800', fontSize: font.medium + 1 },
  resultHero: { alignSelf: 'stretch', alignItems: 'center', borderRadius: 24, padding: space.xl, borderBottomWidth: 6, borderBottomColor: 'rgba(0,0,0,0.25)' },
  resultTitle: { color: '#fff', fontSize: 34, fontWeight: '900', marginTop: space.sm },
  resultSub: { color: 'rgba(255,255,255,0.92)', fontWeight: '700', marginTop: 4, textAlign: 'center' },
  scoreRow: { flexDirection: 'row', gap: space.md, alignSelf: 'stretch', marginTop: space.lg },
  scoreCard: { flex: 1, alignItems: 'center', gap: 4 },
  cardScore: { color: t.goldText, fontSize: font.large, fontWeight: '900' },
}));
