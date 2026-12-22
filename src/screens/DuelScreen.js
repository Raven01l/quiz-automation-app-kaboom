import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../AppContext';
import Shell from '../components/Shell';
import { Avatar, Button, Card, Chip, SectionTitle, Title } from '../components/ui';
import { firstName, maskName } from '../utils';
import { CATEGORIES, MIXED } from '../config';
import { font, makeStyles, space, useTheme } from '../theme';

const COUNTS = [5, 10];
const TIMES = [10, 20];
const MAX_PLAYERS = [2, 3, 4, 6];

// Duel lobby: create a room (pick settings, get a code) or join one with a code
export default function DuelScreen() {
  const { route, tx, createDuel, joinDuel, listPublicDuels, navigate, user, prefs, playerTwoLogIn, playerTwoLogOut, pickDuelQuestions } = useApp();
  const t = useTheme();
  const s = useStyles();
  const [mode, setMode] = useState(['join', 'local'].includes(route.params.mode) ? route.params.mode : 'create');
  // Same-device duel: player 2's login (only for this game)
  const [p2, setP2] = useState(null);
  const [p2Email, setP2Email] = useState('');
  const [p2Password, setP2Password] = useState('');
  const [category, setCategory] = useState('mixed');
  const [count, setCount] = useState(5);
  const [timeLimit, setTimeLimit] = useState(10);
  const [maxPlayers, setMaxPlayers] = useState(2);
  const [visibility, setVisibility] = useState('private');
  const [rooms, setRooms] = useState(null); // public rooms waiting for players (null = loading)
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function create() {
    setError('');
    setBusy(true);
    const res = await createDuel({ category, count, timeLimit, maxPlayers, visibility });
    setBusy(false);
    if (res.error) setError(res.error);
    else navigate('DuelRoom', { code: res.code });
  }

  async function addPlayerTwo() {
    setError('');
    setBusy(true);
    const res = await playerTwoLogIn(p2Email, p2Password);
    setBusy(false);
    setP2Password('');
    if (res.error) setError(res.error);
    else setP2(res.player);
  }

  function changePlayerTwo() {
    if (p2 && !p2.guest) playerTwoLogOut();
    setP2(null);
    setError('');
  }

  function startLocal() {
    navigate('LocalDuel', { p2, category, count, timeLimit, questions: pickDuelQuestions(category, count) });
  }

  // Public rooms are loaded when the "join" tab opens (and with the refresh button)
  async function loadRooms() {
    setRooms(null);
    const res = await listPublicDuels();
    setRooms(res.rooms);
  }

  useEffect(() => {
    if (mode === 'join') loadRooms();
  }, [mode]);

  async function join(roomCode = code) {
    setError('');
    setBusy(true);
    const res = await joinDuel(roomCode);
    setBusy(false);
    if (res.error) setError(res.error);
    else navigate('DuelRoom', { code: res.code });
  }

  return (
    <Shell>
      <Title subtitle={tx('duel.sub')}>{tx('duel.title')}</Title>

      <View style={s.tabs}>
        {[
          ['create', tx('duel.create'), 'add-circle'],
          ['join', tx('duel.join'), 'enter'],
          ['local', tx('duel.local'), 'phone-portrait'],
        ].map(([k, label, icon]) => (
          <Chip key={k} label={label} icon={icon} selected={mode === k} onPress={() => { setMode(k); setError(''); }} />
        ))}
      </View>

      {mode === 'local' ? (
        <>
          <Card style={{ marginTop: space.md }}>
            <Text style={s.localTitle}>{tx('local.title')}</Text>
            <Text style={s.muted}>{tx('local.sub')}</Text>
            <View style={s.players}>
              <PlayerBadge label={tx('local.p1')} name={prefs.hideName ? maskName(user.fullName) : firstName(user.fullName)} photo={user.photo} color="#7C3AED" />
              <Text style={s.vs}>VS</Text>
              {p2 ? (
                <PlayerBadge
                  label={tx('local.p2')}
                  name={p2.guest ? tx('local.guestName') : p2.hideName ? maskName(p2.fullName) : firstName(p2.fullName)}
                  photo={p2.hideName ? null : p2.photo}
                  color="#F97316"
                  onChange={changePlayerTwo}
                  changeText={tx('local.change')}
                />
              ) : (
                <PlayerBadge label={tx('local.p2')} name="?" color="#F97316" />
              )}
            </View>
            {!p2 ? (
              <>
                <Text style={[s.muted, { marginBottom: space.md }]}>{tx('local.p2Sub')}</Text>
                <TextInput style={s.input} value={p2Email} onChangeText={setP2Email} placeholder={tx('auth.emailPh')} placeholderTextColor={t.muted} keyboardType="email-address" autoCapitalize="none" accessibilityLabel={tx('auth.email')} />
                <TextInput style={s.input} value={p2Password} onChangeText={setP2Password} placeholder={tx('auth.password')} placeholderTextColor={t.muted} secureTextEntry autoCapitalize="none" accessibilityLabel={tx('auth.password')} />
                {error ? <ErrorLine text={error} /> : null}
                <Button title={tx('local.signIn')} icon="person-add" onPress={addPlayerTwo} disabled={busy || !p2Email || !p2Password} />
                <Pressable onPress={() => { setError(''); setP2({ guest: true }); }} style={{ alignSelf: 'center', paddingVertical: space.md }} accessibilityRole="button">
                  <Text style={s.linkText}>{tx('local.asGuest')}</Text>
                </Pressable>
              </>
            ) : null}
          </Card>
          {p2 ? (
            <>
              <SectionTitle>{tx('setup.category')}</SectionTitle>
              <View style={s.row}>
                {[MIXED, ...Object.values(CATEGORIES)].map((c) => (
                  <Chip key={c.id} label={tx(`cat.${c.id}`)} color={c.color} selected={category === c.id} onPress={() => setCategory(c.id)} />
                ))}
              </View>
              <SectionTitle>{tx('setup.questions')}</SectionTitle>
              <View style={s.row}>
                {COUNTS.map((n) => (
                  <Chip key={n} label={tx('questionsN', { n })} selected={count === n} onPress={() => setCount(n)} />
                ))}
              </View>
              <SectionTitle>{tx('setup.time')}</SectionTitle>
              <View style={s.row}>
                {TIMES.map((sec) => (
                  <Chip key={sec} label={tx('secondsN', { n: sec })} icon="timer-outline" selected={timeLimit === sec} onPress={() => setTimeLimit(sec)} />
                ))}
              </View>
              <Button title={tx('local.start')} icon="play" variant="gold" big onPress={startLocal} style={{ marginTop: space.xl }} />
            </>
          ) : null}
        </>
      ) : mode === 'create' ? (
        <>
          <SectionTitle>{tx('setup.category')}</SectionTitle>
          <View style={s.row}>
            {[MIXED, ...Object.values(CATEGORIES)].map((c) => (
              <Chip key={c.id} label={tx(`cat.${c.id}`)} color={c.color} selected={category === c.id} onPress={() => setCategory(c.id)} />
            ))}
          </View>
          <SectionTitle>{tx('setup.questions')}</SectionTitle>
          <View style={s.row}>
            {COUNTS.map((n) => (
              <Chip key={n} label={tx('questionsN', { n })} selected={count === n} onPress={() => setCount(n)} />
            ))}
          </View>
          <SectionTitle>{tx('setup.time')}</SectionTitle>
          <View style={s.row}>
            {TIMES.map((sec) => (
              <Chip key={sec} label={tx('secondsN', { n: sec })} icon="timer-outline" selected={timeLimit === sec} onPress={() => setTimeLimit(sec)} />
            ))}
          </View>
          <SectionTitle>{tx('room.size')}</SectionTitle>
          <View style={s.row}>
            {MAX_PLAYERS.map((n) => (
              <Chip key={n} label={tx('room.players', { n })} icon="people-outline" selected={maxPlayers === n} onPress={() => setMaxPlayers(n)} />
            ))}
          </View>
          <SectionTitle>{tx('room.visibility')}</SectionTitle>
          <View style={s.row}>
            <Chip label={tx('room.private')} icon="lock-closed" selected={visibility === 'private'} onPress={() => setVisibility('private')} />
            <Chip label={tx('room.public')} icon="globe-outline" selected={visibility === 'public'} onPress={() => setVisibility('public')} />
          </View>
          <Text style={s.hint}>{tx(visibility === 'public' ? 'room.publicHint' : 'room.privateHint')}</Text>
          {error ? <ErrorLine text={error} /> : null}
          <Button title={tx('duel.createBtn')} icon="people" variant="gold" big onPress={create} disabled={busy} style={{ marginTop: space.xl }} />
        </>
      ) : (
        <Card style={{ marginTop: space.md }}>
          <TextInput
            style={s.code}
            value={code}
            onChangeText={(v) => setCode(v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))}
            placeholder={tx('duel.codePh')}
            placeholderTextColor={t.muted}
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={6}
          />
          {error ? <ErrorLine text={error} /> : null}
          <Button title={tx('duel.joinBtn')} icon="enter" big onPress={() => join()} disabled={busy || code.length !== 6} />
        </Card>
      )}
      {mode === 'join' ? (
        <>
          <View style={s.roomsHead}>
            <SectionTitle>{tx('room.openRooms')}</SectionTitle>
            <Pressable onPress={loadRooms} accessibilityRole="button" accessibilityLabel={tx('room.refresh')} style={{ padding: 6 }}>
              <Ionicons name="refresh" size={20} color={t.accentStrong} />
            </Pressable>
          </View>
          {rooms === null ? <ActivityIndicator color={t.accent} /> : null}
          {rooms && !rooms.length ? <Text style={s.hint}>{tx('room.none')}</Text> : null}
          {(rooms || []).map((r) => {
            const host = r.players?.[r.hostUid]?.name || r.hostName || '';
            return (
              <Card key={r.code} style={s.roomCard}>
                <Avatar name={host} photo={r.players?.[r.hostUid]?.photo} size={40} />
                <View style={{ flex: 1 }}>
                  <Text style={s.roomTitle} numberOfLines={1}>{tx('room.hostedBy', { name: prefs.hideName ? maskName(host) : firstName(host) })}</Text>
                  <Text style={s.hint}>
                    {tx(`cat.${r.category}`)} · {tx('questionsN', { n: r.questions?.length || 0 })} · {tx('room.seats', { n: (r.playerIds || []).length, max: r.maxPlayers })}
                  </Text>
                </View>
                <Button title={tx('room.joinShort')} small onPress={() => join(r.code)} disabled={busy} />
              </Card>
            );
          })}
        </>
      ) : null}
    </Shell>
  );
}

function PlayerBadge({ label, name, photo, color, onChange, changeText }) {
  const s = useStyles();
  return (
    <View style={[s.badge, { borderColor: color }]}>
      <Text style={[s.badgeLabel, { color }]}>{label}</Text>
      <Avatar name={name} photo={photo} size={52} />
      <Text style={s.badgeName} numberOfLines={1}>{name}</Text>
      {onChange ? (
        <Pressable onPress={onChange} accessibilityRole="button">
          <Text style={s.linkText}>{changeText}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function ErrorLine({ text }) {
  const t = useTheme();
  const s = useStyles();
  return (
    <View style={s.error}>
      <Ionicons name="alert-circle" size={18} color={t.wrong} />
      <Text style={s.errorText}>{text}</Text>
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  hint: { color: t.muted, fontSize: font.small, lineHeight: 18, marginBottom: space.sm },
  roomsHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: space.lg },
  roomCard: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginBottom: space.sm },
  roomTitle: { color: t.text, fontWeight: '800', fontSize: font.body },
  tabs: { flexDirection: 'row', flexWrap: 'wrap' },
  localTitle: { fontSize: font.large, fontWeight: '900', color: t.text },
  muted: { color: t.muted, fontSize: font.body, lineHeight: 20, marginTop: 4 },
  players: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.md, marginVertical: space.lg },
  vs: { fontWeight: '900', fontSize: font.large, color: t.muted },
  badge: { width: 140, alignItems: 'center', gap: 6, borderWidth: 2, borderRadius: 18, padding: space.md, backgroundColor: t.bg },
  badgeLabel: { fontWeight: '900', fontSize: font.small },
  badgeName: { fontWeight: '800', color: t.text, maxWidth: 120 },
  linkText: { color: t.accentStrong, fontWeight: '800', fontSize: font.small },
  input: { borderWidth: 1, borderColor: t.border, borderRadius: 12, paddingHorizontal: space.md, paddingVertical: 12, marginBottom: space.sm, color: t.text, backgroundColor: t.bg },
  row: { flexDirection: 'row', flexWrap: 'wrap' },
  code: {
    borderWidth: 2,
    borderColor: t.border,
    borderRadius: 14,
    paddingVertical: 16,
    paddingHorizontal: space.lg,
    fontSize: 28,
    fontWeight: '900',
    letterSpacing: 8,
    textAlign: 'center',
    color: t.text,
    backgroundColor: t.bg,
    marginBottom: space.md,
  },
  error: { flexDirection: 'row', gap: 6, backgroundColor: t.wrongSoft, padding: space.md, borderRadius: 12, marginTop: space.md, marginBottom: space.md },
  errorText: { flex: 1, color: t.wrong, fontSize: font.small, fontWeight: '600' },
}));
