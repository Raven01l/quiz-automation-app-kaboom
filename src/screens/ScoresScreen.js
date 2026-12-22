import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../AppContext';
import Shell from '../components/Shell';
import { Avatar, Button, Card, Chip, EmptyState, Pagination, Title } from '../components/ui';
import { CATEGORIES, MIXED, categoryInfo } from '../config';
import { font, makeStyles, space, useTheme } from '../theme';
import { formatDate, formatNumber, gameTitle, publicName } from '../utils';

const PAGE = 10;

export default function ScoresScreen() {
  const { games, navigate, tx, lang, user, prefs, loadLeaderboard } = useApp();
  const t = useTheme();
  const s = useStyles();
  const [category, setCategory] = useState('all');
  const [sort, setSort] = useState('top'); // top | recent
  const [page, setPage] = useState(1);
  // Week-12 feedback: besides my own games, a leaderboard of everyone's best scores
  const [view, setView] = useState('mine'); // mine | everyone
  const [rows, setRows] = useState(null);
  const [boardError, setBoardError] = useState('');

  useEffect(() => {
    if (view !== 'everyone') return;
    let alive = true;
    setRows(null);
    setBoardError('');
    loadLeaderboard(category).then((res) => {
      if (!alive) return;
      setRows(res.rows);
      if (res.error) setBoardError(res.error);
    });
    return () => {
      alive = false;
    };
  }, [view, category]);

  // My own best (from my history), shown when I'm not in the top 20
  const myBest = games.filter((g) => g.category !== 'review' && (category === 'all' || g.category === category)).reduce((m, g) => Math.max(m, g.score || 0), 0);

  const list = games
    .filter((g) => category === 'all' || g.category === category)
    .sort((a, b) => (sort === 'top' ? b.score - a.score : b.date - a.date));
  const shown = list.slice((page - 1) * PAGE, page * PAGE);

  function pick(fn) {
    return (v) => {
      fn(v);
      setPage(1);
    };
  }

  return (
    <Shell>
      <Title subtitle={tx(view === 'mine' ? 'scores.sub' : 'board.sub')}>{tx('scores.title')}</Title>
      <View style={s.row}>
        <Chip label={tx('board.mine')} icon="person" selected={view === 'mine'} onPress={() => setView('mine')} />
        <Chip label={tx('board.everyone')} icon="podium" selected={view === 'everyone'} onPress={() => setView('everyone')} />
      </View>
      {view === 'everyone' ? (
        <>
          <View style={s.row}>
            <Chip label={tx('scores.all')} selected={category === 'all'} onPress={() => setCategory('all')} />
            {[MIXED, ...Object.values(CATEGORIES)].map((c) => (
              <Chip key={c.id} label={tx(`cat.${c.id}`)} color={c.color} selected={category === c.id} onPress={() => setCategory(c.id)} />
            ))}
          </View>
          {rows === null ? <ActivityIndicator color={t.accent} style={{ marginTop: space.lg }} /> : null}
          {boardError ? <Text style={s.muted}>{boardError}</Text> : null}
          {rows && !rows.length && !boardError ? <Text style={s.muted}>{tx('board.empty')}</Text> : null}
          {(rows || []).map((r, i) => {
            const mine = r.uid === user.uid;
            const place = i + 1;
            return (
              <Card key={r.uid} style={[s.item, mine && { borderColor: t.accent, borderWidth: 2 }]}>
                <View style={[s.place, place === 1 && { backgroundColor: t.gold }, place === 2 && { backgroundColor: '#CBD5E1' }, place === 3 && { backgroundColor: '#D97706' }]}>
                  <Text style={[s.placeText, place <= 3 && { color: '#1A1033' }]}>{place}</Text>
                </View>
                <Avatar name={r.name || '?'} size={40} />
                <View style={{ flex: 1 }}>
                  <Text style={s.name}>
                    {r.name}
                    {mine ? ` (${tx('duel.you')})` : ''}
                  </Text>
                  <Text style={s.muted}>{tx('board.games', { n: r.games || 0, t: formatNumber(r.total || 0, lang) })}</Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={s.score}>{formatNumber(r.score, lang)}</Text>
                  <Text style={s.muted}>{tx('board.best')}</Text>
                </View>
              </Card>
            );
          })}
          {rows && rows.length > 0 && !rows.some((r) => r.uid === user.uid) && !user.isAnonymous ? (
            <Text style={[s.muted, { marginTop: space.sm }]}>{tx('board.notInTop', { n: formatNumber(myBest, lang), name: publicName(user.fullName, prefs.hideName) })}</Text>
          ) : null}
          {user.isAnonymous ? <Text style={[s.muted, { marginTop: space.sm }]}>{tx('board.guest')}</Text> : null}
        </>
      ) : games.length === 0 ? (
        <EmptyState icon="podium" title={tx('scores.empty')} message={tx('scores.emptyMsg')}>
          <Button title={tx('menu.Setup')} icon="play" onPress={() => navigate('Setup')} />
        </EmptyState>
      ) : (
        <>
          <View style={s.row}>
            <Chip label={tx('scores.top')} icon="trophy" selected={sort === 'top'} onPress={() => pick(setSort)('top')} />
            <Chip label={tx('scores.recent')} icon="time" selected={sort === 'recent'} onPress={() => pick(setSort)('recent')} />
          </View>
          <View style={s.row}>
            <Chip label={tx('scores.all')} selected={category === 'all'} onPress={() => pick(setCategory)('all')} />
            {[MIXED, ...Object.values(CATEGORIES)].map((c) => (
              <Chip key={c.id} label={tx(`cat.${c.id}`)} color={c.color} selected={category === c.id} onPress={() => pick(setCategory)(c.id)} />
            ))}
          </View>
          {shown.map((g, i) => {
            const c = categoryInfo(g.category);
            const place = (page - 1) * PAGE + i + 1;
            return (
              <Pressable key={g.id} onPress={() => navigate('Result', { gameId: g.id })}>
                <Card style={s.item}>
                  {sort === 'top' ? (
                    <View style={[s.place, place === 1 && { backgroundColor: t.gold }, place === 2 && { backgroundColor: '#CBD5E1' }, place === 3 && { backgroundColor: '#D97706' }]}>
                      <Text style={[s.placeText, place <= 3 && { color: '#1A1033' }]}>{place}</Text>
                    </View>
                  ) : null}
                  <View style={[s.icon, { backgroundColor: c.color + '33' }]}>
                    <Ionicons name={c.icon} size={20} color={c.color} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.name}>{gameTitle(g, tx)}</Text>
                    <Text style={s.muted}>{formatDate(g.date, lang, true)}</Text>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={s.score}>{formatNumber(g.score, lang)}</Text>
                    <Text style={s.muted}>{tx('correctOf', { c: g.correctCount, n: g.answers.length })}</Text>
                  </View>
                </Card>
              </Pressable>
            );
          })}
          {list.length === 0 ? <Text style={s.muted}>{tx('scores.noneCat')}</Text> : null}
          <Pagination page={page} total={list.length} pageSize={PAGE} onChange={setPage} />
        </>
      )}
    </Shell>
  );
}

const useStyles = makeStyles((t) => ({
  row: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: space.xs },
  item: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, marginBottom: space.sm },
  place: { width: 32, height: 32, borderRadius: 16, backgroundColor: t.surface2, alignItems: 'center', justifyContent: 'center' },
  placeText: { fontWeight: '900', color: t.text },
  icon: { width: 42, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  name: { fontWeight: '800', color: t.text },
  muted: { color: t.muted, fontSize: font.small, marginTop: 2 },
  score: { fontWeight: '900', color: t.goldText, fontSize: font.medium + 1 },
}));
